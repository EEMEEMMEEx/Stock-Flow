import { S3Client, PutObjectCommand, HeadObjectCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import {
  STORAGE_PROVIDERS,
  buildStorageObjectKey,
  buildStoragePublicUrl,
  normalizeStorageProvider,
} from '../src/lib/storageKey.js';

const FALLBACK_STORAGE_BUCKET = 'stockflow-assets';

function createR2Client({ accountId, accessKeyId, secretAccessKey }) {
  return new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

async function verifyR2ObjectExists(s3Client, bucketName, key) {
  const head = await s3Client.send(
    new HeadObjectCommand({
      Bucket: bucketName,
      Key: key,
    })
  );
  return {
    exists: true,
    contentLength: Number(head?.ContentLength ?? 0),
    contentType: head?.ContentType || null,
  };
}

async function verifyPublicUrlExists(publicUrl) {
  if (!publicUrl) return { exists: false, status: 0 };
  const res = await fetch(publicUrl, { method: 'HEAD' });
  return {
    exists: res.ok,
    status: res.status,
    contentLength: Number(res.headers.get('content-length') || 0),
    contentType: res.headers.get('content-type') || null,
  };
}

export default async function handler(req, res) {
  // 1. Set robust CORS and Security headers
  const origin = req.headers?.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, X-Internal-Secret'
  );
  res.setHeader('Access-Control-Max-Age', '86400');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method Not Allowed' });
  }

  try {
    const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const supabaseKey =
      serviceRoleKey ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.SUPABASE_ANON_KEY;

    // 2. Authenticate Caller via Supabase JWT Bearer Token or Internal Secret
    const authHeader = req.headers.authorization || req.headers.Authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.substring(7).trim() : null;
    const internalSecret = req.headers['x-internal-secret'];

    let isAuthorized = false;

    if (internalSecret && process.env.INTERNAL_SERVICE_KEY && internalSecret === process.env.INTERNAL_SERVICE_KEY) {
      isAuthorized = true;
    } else if (token && supabaseUrl && supabaseKey) {
      try {
        const supabaseAuthClient = createClient(supabaseUrl, supabaseKey, {
          auth: { autoRefreshToken: false, persistSession: false }
        });
        const { data: { user }, error: authErr } = await supabaseAuthClient.auth.getUser(token);
        if (!authErr && user) {
          isAuthorized = true;
        }
      } catch (authEx) {
        console.warn('[R2 API] Auth token verification error:', authEx.message);
      }
    }

    if (!isAuthorized) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized: Valid authentication token required to request upload URLs.'
      });
    }

    const parsedBody = typeof req.body === 'string'
      ? JSON.parse(req.body || '{}')
      : (req.body || {});
    const {
      action = 'upload',
      fileName,
      contentType,
      folder = 'uploads',
      fileBase64 = null,
      key: requestedKey = null,
      provider: requestedProvider = null,
    } = parsedBody;

    // 3. Load R2 & public URL config from environment variables
    const accountId = process.env.R2_ACCOUNT_ID;
    const accessKeyId = process.env.R2_ACCESS_KEY_ID;
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
    const bucketName = process.env.R2_BUCKET_NAME || 'stockflow-assets';
    const publicBaseUrl = (
      process.env.VITE_R2_PUBLIC_URL ||
      process.env.R2_PUBLIC_URL ||
      'https://pub-275b37eccbba4e63941708ae5dfa46a7.r2.dev'
    ).replace(/\/+$/, '');
    const supabaseStoragePublicUrl = supabaseUrl
      ? `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${FALLBACK_STORAGE_BUCKET}`
      : '';
    const hasR2Credentials = Boolean(accountId && accessKeyId && secretAccessKey);

    // 3b. Verification action for presigned direct PUT uploads
    if (action === 'verify') {
      const cleanKey = typeof requestedKey === 'string' ? requestedKey.trim().replace(/^\/+/, '') : '';
      if (!cleanKey || cleanKey.includes('..')) {
        return res.status(400).json({ success: false, exists: false, message: 'Valid object key is required' });
      }
      const provider = normalizeStorageProvider(requestedProvider) || STORAGE_PROVIDERS.R2;
      const publicUrl = buildStoragePublicUrl(cleanKey, {
        provider,
        r2PublicUrl: publicBaseUrl,
        supabaseStoragePublicUrl,
      });

      if (provider === STORAGE_PROVIDERS.R2 && hasR2Credentials) {
        try {
          const s3Client = createR2Client({ accountId, accessKeyId, secretAccessKey });
          const check = await verifyR2ObjectExists(s3Client, bucketName, cleanKey);
          return res.status(200).json({
            success: true,
            exists: check.exists,
            key: cleanKey,
            publicUrl,
            provider,
          });
        } catch (err) {
          const status = err?.$metadata?.httpStatusCode || 404;
          if (status === 404) {
            return res.status(200).json({
              success: true,
              exists: false,
              key: cleanKey,
              publicUrl,
              provider,
            });
          }
        }
      }

      const httpCheck = await verifyPublicUrlExists(publicUrl);
      return res.status(200).json({
        success: true,
        exists: httpCheck.exists,
        status: httpCheck.status,
        key: cleanKey,
        publicUrl,
        provider,
      });
    }

    // 4. Shared single-source-of-truth folder, path traversal, extension, and filename sanitization
    const uniqueId = crypto.randomUUID();
    const keyResult = buildStorageObjectKey({ folder, fileName, uniqueId });
    if (!keyResult.valid) {
      return res.status(400).json({
        success: false,
        message: keyResult.error,
      });
    }

    const { key } = keyResult;
    const effectiveContentType = contentType || 'application/octet-stream';

    // 5. Direct Server-Side Upload when fileBase64 is provided (eliminates browser CORS & checksum mismatch)
    if (fileBase64 && typeof fileBase64 === 'string') {
      const cleanBase64 = fileBase64.replace(/^data:[^;]+;base64,/, '');
      const fileBuffer = Buffer.from(cleanBase64, 'base64');

      if (fileBuffer.length > 0) {
        let r2Error = null;
        let fallbackError = null;

        if (hasR2Credentials) {
          try {
            const s3Client = createR2Client({ accountId, accessKeyId, secretAccessKey });

            const directPutCommand = new PutObjectCommand({
              Bucket: bucketName,
              Key: key,
              Body: fileBuffer,
              ContentType: effectiveContentType,
            });
            await s3Client.send(directPutCommand);

            // Verify object exists in R2 via HeadObject before claiming success
            await verifyR2ObjectExists(s3Client, bucketName, key);

            const publicUrl = buildStoragePublicUrl(key, {
              provider: STORAGE_PROVIDERS.R2,
              r2PublicUrl: publicBaseUrl,
              supabaseStoragePublicUrl,
            });

            return res.status(200).json({
              success: true,
              uploaded: true,
              verified: true,
              uploadUrl: null,
              publicUrl,
              key,
              provider: STORAGE_PROVIDERS.R2,
            });
          } catch (err) {
            r2Error = err;
            console.warn('[R2 API] Direct R2 upload failed, attempting Supabase Storage fallback:', err.message);
          }
        }

        // Automatic fallback to Supabase Storage if R2 credentials are missing or R2 upload failed
        if (supabaseUrl && serviceRoleKey) {
          try {
            const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
              auth: { autoRefreshToken: false, persistSession: false }
            });

            await supabaseAdmin.storage.createBucket(FALLBACK_STORAGE_BUCKET, {
              public: true,
            }).catch(() => {});

            const { error: uploadErr } = await supabaseAdmin.storage
              .from(FALLBACK_STORAGE_BUCKET)
              .upload(key, fileBuffer, {
                contentType: effectiveContentType,
                upsert: true,
              });

            if (uploadErr) {
              throw uploadErr;
            }

            const { data: pubData } = supabaseAdmin.storage
              .from(FALLBACK_STORAGE_BUCKET)
              .getPublicUrl(key);

            const resolvedFallbackUrl =
              pubData?.publicUrl ||
              buildStoragePublicUrl(key, {
                provider: STORAGE_PROVIDERS.SUPABASE,
                r2PublicUrl: publicBaseUrl,
                supabaseStoragePublicUrl,
              });

            const headCheck = await verifyPublicUrlExists(resolvedFallbackUrl);
            if (!headCheck.exists) {
              throw new Error(`Uploaded file verification failed on fallback storage (HTTP ${headCheck.status})`);
            }

            return res.status(200).json({
              success: true,
              uploaded: true,
              verified: true,
              uploadUrl: null,
              publicUrl: resolvedFallbackUrl,
              key,
              provider: STORAGE_PROVIDERS.SUPABASE,
            });
          } catch (fallbackErr) {
            fallbackError = fallbackErr;
            console.error('[R2 API] Supabase Storage fallback error:', fallbackErr.message);
          }
        }

        const combinedError = fallbackError || r2Error || new Error('File upload failed on all storage providers');
        throw combinedError;
      }
    }

    // 6. Presigned URL generation when fileBase64 is not sent (e.g. files > 3.5MB)
    const createSupabaseSignedUploadResponse = async () => {
      if (!(supabaseUrl && serviceRoleKey)) return null;
      const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false }
      });
      await supabaseAdmin.storage.createBucket(FALLBACK_STORAGE_BUCKET, {
        public: true,
      }).catch(() => {});

      const { data: signedData, error: signedErr } = await supabaseAdmin.storage
        .from(FALLBACK_STORAGE_BUCKET)
        .createSignedUploadUrl(key);

      if (!signedErr && signedData?.signedUrl) {
        const { data: pubData } = supabaseAdmin.storage
          .from(FALLBACK_STORAGE_BUCKET)
          .getPublicUrl(key);

        return {
          success: true,
          uploaded: false,
          verified: false,
          uploadUrl: signedData.signedUrl,
          publicUrl:
            pubData?.publicUrl ||
            buildStoragePublicUrl(key, {
              provider: STORAGE_PROVIDERS.SUPABASE,
              r2PublicUrl: publicBaseUrl,
              supabaseStoragePublicUrl,
            }),
          key,
          provider: STORAGE_PROVIDERS.SUPABASE,
        };
      }
      return null;
    };

    if (!hasR2Credentials) {
      const supabasePayload = await createSupabaseSignedUploadResponse();
      if (supabasePayload) {
        return res.status(200).json(supabasePayload);
      }

      console.error('[Storage API] Missing credentials in environment variables');
      return res.status(500).json({
        success: false,
        message: 'Server configuration error: Storage credentials not configured.',
      });
    }

    const s3Client = createR2Client({ accountId, accessKeyId, secretAccessKey });

    // Confirm R2 bucket credentials are valid before issuing a presigned R2 URL;
    // otherwise fall back to Supabase Storage signed upload URL instead of handing out a 401 URL.
    try {
      await s3Client.send(new HeadBucketCommand({ Bucket: bucketName }));
    } catch (r2AccessErr) {
      console.warn('[R2 API] R2 bucket check failed before presign, attempting Supabase fallback:', r2AccessErr.message);
      const supabasePayload = await createSupabaseSignedUploadResponse();
      if (supabasePayload) {
        return res.status(200).json(supabasePayload);
      }
      throw r2AccessErr;
    }

    const putCommand = new PutObjectCommand({
      Bucket: bucketName,
      Key: key,
      ContentType: effectiveContentType,
    });

    const uploadUrl = await getSignedUrl(s3Client, putCommand, { expiresIn: 300 });
    const publicUrl = buildStoragePublicUrl(key, {
      provider: STORAGE_PROVIDERS.R2,
      r2PublicUrl: publicBaseUrl,
      supabaseStoragePublicUrl,
    });

    return res.status(200).json({
      success: true,
      uploaded: false,
      verified: false,
      uploadUrl,
      publicUrl,
      key,
      provider: STORAGE_PROVIDERS.R2,
    });
  } catch (error) {
    console.error('[R2 API] Error generating presigned URL or uploading:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to generate upload URL',
    });
  }
}
