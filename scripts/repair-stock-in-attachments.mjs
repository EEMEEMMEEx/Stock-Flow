/**
 * Safe repair script for recoverable /stock-in reference attachments.
 * Runs in --dry-run mode by default. Pass --apply to persist changes.
 *
 * Strategy for records whose object is missing on R2 (404) but present on Supabase Storage (200):
 *  1. If R2 S3 credentials are healthy (HeadBucket succeeds), copy the object into R2 under the
 *     exact same key and verify via HeadObject, keeping provider='r2'.
 *  2. Otherwise, annotate attachment_urls entry with provider='supabase-storage' so read-time
 *     URL resolution points directly to the live Supabase Storage object without a 404 hop.
 *
 * Never deletes any object from R2 or Supabase Storage.
 *
 * Usage:
 *   node scripts/repair-stock-in-attachments.mjs            # dry-run preview
 *   node scripts/repair-stock-in-attachments.mjs --apply    # apply recovery
 */
import dotenv from 'dotenv';
import { S3Client, HeadBucketCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { createClient } from '@supabase/supabase-js';
import {
  STORAGE_PROVIDERS,
  buildStoragePublicUrl,
  normalizeStorageProvider,
} from '../src/lib/storageKey.js';

dotenv.config();

const shouldApply = process.argv.includes('--apply');

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('[Repair] Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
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

async function isR2Writable() {
  if (!s3Client) return false;
  try {
    await s3Client.send(new HeadBucketCommand({ Bucket: bucketName }));
    return true;
  } catch {
    return false;
  }
}

async function headOk(url) {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

async function copySupabaseObjectToR2(key, contentType) {
  const sbUrl = buildStoragePublicUrl(key, {
    provider: STORAGE_PROVIDERS.SUPABASE,
    r2PublicUrl,
    supabaseStoragePublicUrl,
  });
  const downloadRes = await fetch(sbUrl);
  if (!downloadRes.ok) {
    throw new Error(`Failed to fetch source object from Supabase Storage (HTTP ${downloadRes.status})`);
  }
  const buffer = Buffer.from(await downloadRes.arrayBuffer());
  await s3Client.send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: key,
      Body: buffer,
      ContentType: contentType || downloadRes.headers.get('content-type') || 'application/octet-stream',
    })
  );
  await s3Client.send(new HeadObjectCommand({ Bucket: bucketName, Key: key }));
}

async function main() {
  const r2Writable = await isR2Writable();
  console.log(`[Repair] Mode: ${shouldApply ? 'APPLY' : 'DRY-RUN'} | R2 S3 Writable: ${r2Writable}`);

  const { data: orders, error } = await supabase
    .from('stock_in_orders')
    .select('id, status, attachment_urls')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('[Repair] Failed to query stock_in_orders:', error.message);
    process.exit(1);
  }

  let plannedActions = 0;
  let appliedActions = 0;

  for (const order of orders || []) {
    const list = Array.isArray(order.attachment_urls) ? order.attachment_urls : [];
    if (list.length === 0) continue;

    let orderDirty = false;
    const nextList = [];

    for (const rawEntry of list) {
      const entry = typeof rawEntry === 'string'
        ? { key: rawEntry, name: rawEntry.split('/').pop() || rawEntry, content_type: null, size: null }
        : { ...rawEntry };
      const key = String(entry.key || '').trim().replace(/^\/+/, '');
      const declaredProvider = normalizeStorageProvider(entry.provider) || STORAGE_PROVIDERS.R2;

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

      const [onR2, onSb] = await Promise.all([headOk(r2Url), headOk(sbUrl)]);

      const needsSyncToR2 = r2Writable && !onR2 && onSb;
      const needsSwitchProviderToR2 = r2Writable && onR2 && declaredProvider === STORAGE_PROVIDERS.SUPABASE;
      const needsFallbackProviderInDb = !r2Writable && declaredProvider === STORAGE_PROVIDERS.R2 && !onR2 && onSb;

      if (needsSyncToR2) {
        plannedActions += 1;
        console.log(`[Action] order=${order.id} key="${key}": sync Supabase Storage -> R2 and set provider="r2"`);
        if (shouldApply) {
          await copySupabaseObjectToR2(key, entry.content_type);
          appliedActions += 1;
        }
        nextList.push({ ...entry, key, provider: STORAGE_PROVIDERS.R2 });
        if (entry.provider !== STORAGE_PROVIDERS.R2) orderDirty = true;
      } else if (needsSwitchProviderToR2) {
        plannedActions += 1;
        console.log(`[Action] order=${order.id} key="${key}": object already on R2, set provider="r2"`);
        nextList.push({ ...entry, key, provider: STORAGE_PROVIDERS.R2 });
        orderDirty = true;
      } else if (needsFallbackProviderInDb) {
        plannedActions += 1;
        console.log(`[Action] order=${order.id} key="${key}": set provider="${STORAGE_PROVIDERS.SUPABASE}" (R2 S3 unavailable, live copy exists on Supabase Storage)`);
        nextList.push({ ...entry, key, provider: STORAGE_PROVIDERS.SUPABASE });
        orderDirty = true;
      } else {
        nextList.push(rawEntry);
      }
    }

    if (orderDirty && shouldApply) {
      const { error: updateErr } = await supabase
        .from('stock_in_orders')
        .update({ attachment_urls: nextList })
        .eq('id', order.id);

      if (updateErr) {
        console.error(`[Repair] Failed updating order=${order.id}:`, updateErr.message);
      } else {
        appliedActions += 1;
        console.log(`[Applied] Updated attachment_urls for order=${order.id}`);
      }
    }
  }

  console.log(`[Repair] Done. Planned=${plannedActions}, Applied=${appliedActions}`);
  if (!shouldApply && plannedActions > 0) {
    console.log('[Repair] Re-run with --apply to persist these changes.');
  }
}

main().catch((err) => {
  console.error('[Repair] Fatal error:', err.message);
  process.exit(1);
});
