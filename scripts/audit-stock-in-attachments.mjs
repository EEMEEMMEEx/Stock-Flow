/**
 * Read-only audit script for /stock-in reference attachments.
 * Lists every stock_in_orders attachment, checks R2 (S3 HeadObject + public HEAD)
 * and Supabase Storage (public HEAD), and reports missing or recoverable records.
 *
 * Usage:
 *   node scripts/audit-stock-in-attachments.mjs
 *   node scripts/audit-stock-in-attachments.mjs --json
 */
import dotenv from 'dotenv';
import { S3Client, HeadBucketCommand, HeadObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { createClient } from '@supabase/supabase-js';
import {
  STORAGE_PROVIDERS,
  buildStoragePublicUrl,
  normalizeStorageProvider,
} from '../src/lib/storageKey.js';

dotenv.config();

const jsonMode = process.argv.includes('--json');

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('[Audit] Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
  process.exit(1);
}

const bucketName = process.env.R2_BUCKET_NAME || 'stockflow-assets';
const r2PublicUrl = (
  process.env.VITE_R2_PUBLIC_URL ||
  process.env.R2_PUBLIC_URL ||
  'https://pub-275b37eccbba4e63941708ae5dfa46a7.r2.dev'
).replace(/\/+$/, '');
const supabaseStoragePublicUrl = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/stockflow-assets`;

const hasR2Creds = Boolean(
  process.env.R2_ACCOUNT_ID &&
  process.env.R2_ACCESS_KEY_ID &&
  process.env.R2_SECRET_ACCESS_KEY
);

const s3Client = hasR2Creds
  ? new S3Client({
      region: 'auto',
      endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID,
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
      },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    })
  : null;

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function extractCleanKey(att) {
  const raw = typeof att === 'string' ? att : (att?.key || att?.url || '');
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (trimmed.includes('/storage/v1/object/public/stockflow-assets/')) {
    return (trimmed.split('/storage/v1/object/public/stockflow-assets/')[1] || '').split('?')[0].replace(/^\/+/, '');
  }
  if (/^https?:\/\/[^/]+\/(.+)$/i.test(trimmed)) {
    try {
      return new URL(trimmed).pathname.replace(/^\/+/, '').split('?')[0];
    } catch {
      return trimmed.split('?')[0].replace(/^\/+/, '');
    }
  }
  return trimmed.split('?')[0].replace(/^\/+/, '');
}

async function headHttp(url) {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return {
      ok: res.ok,
      status: res.status,
      contentType: res.headers.get('content-type') || null,
      contentLength: Number(res.headers.get('content-length') || 0),
    };
  } catch (err) {
    return { ok: false, status: 0, error: err.message };
  }
}

async function checkR2Diagnostics() {
  const result = {
    bucketName,
    r2PublicUrl,
    s3ApiReachable: false,
    s3ApiError: null,
    r2ReceiptsPrefixCount: null,
  };

  if (!s3Client) {
    result.s3ApiError = 'R2 credentials not configured in local environment';
    return result;
  }

  try {
    await s3Client.send(new HeadBucketCommand({ Bucket: bucketName }));
    result.s3ApiReachable = true;
    const list = await s3Client.send(
      new ListObjectsV2Command({ Bucket: bucketName, Prefix: 'receipts/', MaxKeys: 1000 })
    );
    result.r2ReceiptsPrefixCount = list.KeyCount ?? (list.Contents?.length || 0);
  } catch (err) {
    result.s3ApiError = `${err.name || 'Error'} (HTTP ${err.$metadata?.httpStatusCode || 'N/A'}): ${err.message}`;
  }

  return result;
}

async function checkS3Key(key) {
  if (!s3Client) return { checked: false, exists: null };
  try {
    const head = await s3Client.send(new HeadObjectCommand({ Bucket: bucketName, Key: key }));
    return { checked: true, exists: true, size: Number(head.ContentLength || 0) };
  } catch (err) {
    const code = err.$metadata?.httpStatusCode;
    if (code === 404) return { checked: true, exists: false, status: 404 };
    return { checked: false, exists: null, status: code || 0, error: err.message };
  }
}

async function main() {
  const r2Diag = await checkR2Diagnostics();

  const { data: orders, error } = await supabase
    .from('stock_in_orders')
    .select('id, status, supplier, po_number, created_at, attachment_urls')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('[Audit] Failed to query stock_in_orders:', error.message);
    process.exit(1);
  }

  const findings = [];
  let totalAttachments = 0;

  for (const order of orders || []) {
    const list = Array.isArray(order.attachment_urls) ? order.attachment_urls : [];
    for (const att of list) {
      totalAttachments += 1;
      const key = extractCleanKey(att);
      const declaredProvider = typeof att === 'object' ? normalizeStorageProvider(att.provider) : null;
      const name = typeof att === 'object' ? (att.name || key.split('/').pop()) : key.split('/').pop();

      const r2Url = buildStoragePublicUrl(key, {
        provider: STORAGE_PROVIDERS.R2,
        r2PublicUrl,
        supabaseStoragePublicUrl,
      });
      const sbUrl = buildStoragePublicUrl(key, {
        provider: STORAGE_PROVIDERS.SUPABASE,
        r2PublicUrl,
        supabaseStoragePublicUrl,
      });

      const [r2Head, sbHead, s3Head] = await Promise.all([
        headHttp(r2Url),
        headHttp(sbUrl),
        r2Diag.s3ApiReachable ? checkS3Key(key) : Promise.resolve({ checked: false, exists: null }),
      ]);

      const onR2 = r2Head.ok || s3Head.exists === true;
      const onSupabase = sbHead.ok;
      const effectiveProvider = declaredProvider || STORAGE_PROVIDERS.R2;

      let classification = 'MISSING_EVERYWHERE';
      if (effectiveProvider === STORAGE_PROVIDERS.R2 && onR2) {
        classification = 'OK_R2';
      } else if (effectiveProvider === STORAGE_PROVIDERS.SUPABASE && onSupabase) {
        classification = 'OK_SUPABASE';
      } else if (!onR2 && onSupabase) {
        classification = 'RECOVERABLE_SUPABASE_ONLY';
      } else if (onR2 && !onSupabase) {
        classification = 'RECOVERABLE_R2_ONLY';
      }

      findings.push({
        orderId: order.id,
        orderStatus: order.status,
        poNumber: order.po_number || null,
        createdAt: order.created_at,
        name,
        key,
        declaredProvider: declaredProvider || '(none -> defaults to r2)',
        classification,
        r2PublicStatus: r2Head.status,
        supabasePublicStatus: sbHead.status,
        r2S3Exists: s3Head.exists,
        resolvedWorkingUrl: onR2 ? r2Url : onSupabase ? sbUrl : null,
      });
    }
  }

  const summary = {
    totalOrdersScanned: (orders || []).length,
    totalAttachments,
    okR2: findings.filter((f) => f.classification === 'OK_R2').length,
    okSupabase: findings.filter((f) => f.classification === 'OK_SUPABASE').length,
    recoverableSupabaseOnly: findings.filter((f) => f.classification === 'RECOVERABLE_SUPABASE_ONLY').length,
    recoverableR2Only: findings.filter((f) => f.classification === 'RECOVERABLE_R2_ONLY').length,
    missingEverywhere: findings.filter((f) => f.classification === 'MISSING_EVERYWHERE').length,
  };

  if (jsonMode) {
    console.log(JSON.stringify({ r2Diagnostics: r2Diag, summary, findings }, null, 2));
    return;
  }

  console.log('=== Stock-In Attachments Read-Only Audit ===');
  console.log('R2 Diagnostics:', JSON.stringify(r2Diag, null, 2));
  console.log('Summary:', JSON.stringify(summary, null, 2));

  const problematic = findings.filter((f) => !f.classification.startsWith('OK_'));
  if (problematic.length === 0) {
    console.log('\nAll attachment objects are reachable on their declared storage provider.');
  } else {
    console.log(`\nBroken or Recoverable Attachments (${problematic.length}):`);
    for (const item of problematic) {
      console.log(
        `- [${item.classification}] order=${item.orderId} (${item.orderStatus}) file="${item.name}" key="${item.key}" R2=${item.r2PublicStatus} Supabase=${item.supabasePublicStatus}`
      );
    }
  }
}

main().catch((err) => {
  console.error('[Audit] Fatal error:', err.message);
  process.exit(1);
});
