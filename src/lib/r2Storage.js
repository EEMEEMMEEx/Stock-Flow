import toast from 'react-hot-toast';
import { supabase } from './supabase.js';
import {
  ALLOWED_STORAGE_FOLDERS,
  ALLOWED_STORAGE_EXTENSIONS,
  STORAGE_PROVIDERS,
  sanitizeStorageFileName,
  buildStorageObjectKey,
  buildStoragePublicUrl,
  validateStorageFolder,
  normalizeStorageProvider,
  canDeleteStorageObject,
} from './storageKey.js';

export {
  ALLOWED_STORAGE_EXTENSIONS,
  STORAGE_PROVIDERS,
  sanitizeStorageFileName,
  buildStorageObjectKey,
  buildStoragePublicUrl,
  normalizeStorageProvider,
  canDeleteStorageObject,
};

export const ALLOWED_R2_FOLDERS = ALLOWED_STORAGE_FOLDERS;

export const R2_PUBLIC_URL = (
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_R2_PUBLIC_URL) ||
  (typeof globalThis !== 'undefined' && (globalThis.process?.env?.VITE_R2_PUBLIC_URL || globalThis.process?.env?.R2_PUBLIC_URL)) ||
  'https://pub-275b37eccbba4e63941708ae5dfa46a7.r2.dev'
).replace(/\/+$/, '');

export const SUPABASE_STORAGE_PUBLIC_URL = (
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) ||
  (typeof globalThis !== 'undefined' && (globalThis.process?.env?.VITE_SUPABASE_URL || globalThis.process?.env?.SUPABASE_URL)) ||
  'https://vrnutseacyejnzwcfamv.supabase.co'
).replace(/\/+$/, '') + '/storage/v1/object/public/stockflow-assets';

/**
 * Resolves a stored path or URL into a fully-qualified accessible media URL at read time from config.
 * Supports optional provider ('r2' | 'supabase-storage') so attachments stored on fallback storage resolve accurately.
 *
 * @param {string} pathOrUrl - Stored object key or absolute URL
 * @param {string|null} [provider] - Optional storage provider ('r2' | 'supabase-storage')
 * @returns {string} - Fully qualified URL or empty string
 */
export function resolveStorageUrl(pathOrUrl, provider = null) {
  return buildStoragePublicUrl(pathOrUrl, {
    provider,
    r2PublicUrl: R2_PUBLIC_URL,
    supabaseStoragePublicUrl: SUPABASE_STORAGE_PUBLIC_URL,
  });
}

/**
 * Resolves an attachment object ({ key, provider }) or raw key/URL into its read-time public URL.
 *
 * @param {string|{ key?: string, url?: string, provider?: string }} attachment
 * @returns {string}
 */
export function resolveAttachmentUrl(attachment) {
  if (!attachment) return '';
  if (typeof attachment === 'string') {
    return resolveStorageUrl(attachment);
  }
  const keyOrUrl = attachment.key || attachment.url || '';
  return resolveStorageUrl(keyOrUrl, attachment.provider || null);
}

const attachmentProbeCache = new Map();

export function clearAttachmentAvailabilityCache() {
  attachmentProbeCache.clear();
}

const isMissingHttpStatus = (status) => status === 404 || status === 400 || status === 410;

async function headUrlStatus(url, fetchImpl) {
  if (!url) return { ok: false, missing: true, status: 0, networkError: false };
  try {
    const res = await fetchImpl(url, { method: 'HEAD' });
    return {
      ok: Boolean(res?.ok),
      missing: isMissingHttpStatus(res?.status),
      status: res?.status || 0,
      networkError: false,
    };
  } catch {
    return { ok: false, missing: false, status: 0, networkError: true };
  }
}

/**
 * Probes an attachment via HEAD requests to detect missing objects (404/400)
 * and automatically recover legacy records whose object exists on fallback storage.
 *
 * @param {string|{ key?: string, url?: string, provider?: string }} attachment
 * @param {{ fetchImpl?: Function, bypassCache?: boolean }} [options]
 * @returns {Promise<{ status: 'available'|'missing'|'unknown', url: string, provider: string|null, recoveredFromFallback?: boolean, statusCode?: number }>}
 */
export async function probeAttachmentAvailability(attachment, { fetchImpl = globalThis.fetch, bypassCache = false } = {}) {
  const rawKey = typeof attachment === 'string' ? attachment : (attachment?.key || attachment?.url || '');
  const provider = typeof attachment === 'object' && attachment ? normalizeStorageProvider(attachment.provider) : null;
  const primaryUrl = resolveStorageUrl(rawKey, provider);

  if (!primaryUrl) {
    return { status: 'missing', url: '', provider: null, statusCode: 404 };
  }

  if (/^(blob:|data:)/i.test(primaryUrl)) {
    return { status: 'available', url: primaryUrl, provider };
  }

  const cacheKey = `${provider || 'auto'}::${rawKey}`;
  if (!bypassCache && attachmentProbeCache.has(cacheKey)) {
    return attachmentProbeCache.get(cacheKey);
  }

  if (typeof fetchImpl !== 'function') {
    return { status: 'unknown', url: primaryUrl, provider };
  }

  const primaryCheck = await headUrlStatus(primaryUrl, fetchImpl);
  let outcome;

  if (primaryCheck.ok) {
    outcome = {
      status: 'available',
      url: primaryUrl,
      provider: provider || STORAGE_PROVIDERS.R2,
      recoveredFromFallback: false,
      statusCode: primaryCheck.status,
    };
  } else if (primaryCheck.missing) {
    const cleanKey = extractStorageKey(rawKey);
    const alternateProvider =
      provider === STORAGE_PROVIDERS.SUPABASE ? STORAGE_PROVIDERS.R2 : STORAGE_PROVIDERS.SUPABASE;
    const alternateUrl = cleanKey ? resolveStorageUrl(cleanKey, alternateProvider) : '';

    if (alternateUrl && alternateUrl !== primaryUrl) {
      const altCheck = await headUrlStatus(alternateUrl, fetchImpl);
      if (altCheck.ok) {
        outcome = {
          status: 'available',
          url: alternateUrl,
          provider: alternateProvider,
          recoveredFromFallback: true,
          statusCode: altCheck.status,
        };
      } else if (altCheck.missing) {
        outcome = {
          status: 'missing',
          url: primaryUrl,
          provider: provider || STORAGE_PROVIDERS.R2,
          recoveredFromFallback: false,
          statusCode: primaryCheck.status,
        };
      } else {
        outcome = {
          status: 'unknown',
          url: primaryUrl,
          provider: provider || STORAGE_PROVIDERS.R2,
          recoveredFromFallback: false,
          statusCode: primaryCheck.status,
        };
      }
    } else {
      outcome = {
        status: 'missing',
        url: primaryUrl,
        provider: provider || STORAGE_PROVIDERS.R2,
        recoveredFromFallback: false,
        statusCode: primaryCheck.status,
      };
    }
  } else {
    outcome = {
      status: 'unknown',
      url: primaryUrl,
      provider: provider || STORAGE_PROVIDERS.R2,
      recoveredFromFallback: false,
      statusCode: primaryCheck.status,
    };
  }

  if (!bypassCache && outcome.status !== 'unknown') {
    attachmentProbeCache.set(cacheKey, outcome);
  }

  return outcome;
}

/**
 * Returns the fallback storage URL (Supabase Storage bucket) for a given storage key or URL.
 * Used when the primary object storage CDN returns 404 or encounters network issues.
 *
 * @param {string} pathOrUrl
 * @returns {string}
 */
export function getFallbackStorageUrl(pathOrUrl) {
  if (!pathOrUrl || typeof pathOrUrl !== 'string') return '';
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return '';

  if (trimmed.includes('/storage/v1/object/public/stockflow-assets/')) {
    return trimmed;
  }

  const cleanKey = extractStorageKey(trimmed);
  if (!cleanKey) return '';
  return `${SUPABASE_STORAGE_PUBLIC_URL}/${cleanKey}`;
}

/**
 * Image onError handler to seamlessly fallback from primary storage CDN to fallback storage bucket.
 * Prevents broken images when assets have not yet synced or when primary storage returns 404.
 * Includes loop guards for repeated error events, percent-encoded URLs, spaces, and non-ASCII/Thai file names.
 *
 * @param {Event} event - Image error event
 * @param {string} pathOrUrl - Original key or URL
 * @param {Function} [onFallbackExhausted] - Optional callback triggered if fallback was already attempted or is unavailable
 */
export function handleStorageImageError(event, pathOrUrl, onFallbackExhausted) {
  if (!event || !event.currentTarget) return;
  const el = event.currentTarget;

  // Prevent infinite retry loop if this element has already attempted fallback
  if (el.dataset?.fallbackAttempted) {
    el.onerror = null;
    if (typeof onFallbackExhausted === 'function') {
      onFallbackExhausted();
    }
    return;
  }

  const fallbackUrl = getFallbackStorageUrl(pathOrUrl);
  if (!fallbackUrl) {
    el.onerror = null;
    if (typeof onFallbackExhausted === 'function') {
      onFallbackExhausted();
    }
    return;
  }

  // Check if current target src already points to fallback (handling URL encoding / Thai characters / spaces)
  const currentSrc = el.src || '';
  let isAlreadyFallback =
    currentSrc === fallbackUrl ||
    currentSrc === encodeURI(fallbackUrl);

  if (!isAlreadyFallback) {
    try {
      isAlreadyFallback = decodeURI(currentSrc) === decodeURI(fallbackUrl);
    } catch {
      // Ignore malformed URI errors
    }
  }

  if (isAlreadyFallback) {
    el.onerror = null;
    if (typeof onFallbackExhausted === 'function') {
      onFallbackExhausted();
    }
    return;
  }

  if (el.dataset) {
    el.dataset.fallbackAttempted = 'true';
  }
  el.src = fallbackUrl;
}

/**
 * Normalizes any storage URL (Supabase Storage, R2 CDN, or raw path) into a clean object key.
 *
 * @param {string} urlOrKey - Full URL or key
 * @returns {string} - Relative object key (e.g. 'attachments/xyz.jpg')
 */
export function extractStorageKey(urlOrKey) {
  if (!urlOrKey || typeof urlOrKey !== 'string') return '';
  const trimmed = urlOrKey.trim();
  if (!trimmed) return '';

  // In-memory browser URLs (blob:, data:) are client-only assets, not remote storage keys
  if (/^(blob:|data:)/i.test(trimmed)) return '';

  // Supabase Storage URL: .../stockflow-assets/attachments/...
  if (trimmed.includes('/stockflow-assets/')) {
    const afterBucket = trimmed.split('/stockflow-assets/')[1] || '';
    return afterBucket.split('?')[0].replace(/^\/+/, '');
  }

  // Standard absolute URL: extract pathname
  if (/^https?:\/\/[^/]+\/(.+)$/i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return parsed.pathname.replace(/^\/+/, '').split('?')[0];
    } catch {
      // Fallback to manual split
    }
  }

  // Raw key or path
  return trimmed.split('?')[0].replace(/^\/+/, '');
}

/**
 * Extracts a human-friendly display file name from an object key or URL.
 * Strips directory prefixes and random UUID prefixes when present.
 *
 * @param {string} urlOrKey
 * @returns {string}
 */
export function extractFileName(urlOrKey) {
  if (!urlOrKey || typeof urlOrKey !== 'string') return '';
  const key = extractStorageKey(urlOrKey);
  const base = key.split('/').pop() || '';

  // Match return photo pattern: return_CHK-XXXX-XXXX
  const returnMatch = base.match(/(return_[A-Za-z0-9_-]+)/);
  if (returnMatch) {
    const ext = base.split('.').pop();
    return ext && ext !== base ? `${returnMatch[1]}.${ext}` : returnMatch[1];
  }

  // Match 36-char UUID prefix: e.g. 5d7384d2-e361-4305-8e5e-e33f1413dae2-filename.jpg
  const uuidPrefixMatch = base.match(/^[0-9a-fA-F-]{36}-(.+)$/);
  if (uuidPrefixMatch) {
    return uuidPrefixMatch[1];
  }

  return base;
}

const MAX_INLINE_UPLOAD_BYTES = 3.5 * 1024 * 1024; // 3.5 MB limit for single-request serverless upload

/**
 * Validates whether a destination folder is in the Cloudflare R2 allowed whitelist
 * @param {string} folder - Destination folder name
 * @returns {{ isValid: boolean, cleanFolder: string, error?: string }}
 */
export function validateR2Folder(folder) {
  return validateStorageFolder(folder);
}

/**
 * Convert a File or Blob to a Base64 string so the Serverless API can upload directly to R2
 * without requiring browser-to-R2 CORS preflight.
 * @param {File|Blob} file
 * @returns {Promise<string|null>}
 */
async function fileToBase64(file) {
  if (!file) return null;
  if (typeof file.size === 'number' && file.size > MAX_INLINE_UPLOAD_BYTES) {
    return null;
  }

  try {
    if (typeof FileReader !== 'undefined' && (typeof Blob === 'undefined' || file instanceof Blob)) {
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          const base64 = result.includes(',') ? result.split(',')[1] : result;
          resolve(base64 || null);
        };
        reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
        reader.readAsDataURL(file);
      });
    }

    if (typeof file.arrayBuffer === 'function') {
      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
      }
      if (typeof btoa === 'function') {
        return btoa(binary);
      }
    }
  } catch (err) {
    console.warn('[r2Storage] Could not encode file to base64 for inline upload:', err);
  }

  return null;
}

/**
 * Upload any File or Blob via Serverless API / Presigned URL and return verified object key, provider, and public URL.
 *
 * @param {File|Blob} file - The file object to upload
 * @param {string} folder - Destination folder name (must be one of ALLOWED_R2_FOLDERS)
 * @param {string} [customFileName] - Optional explicit file name or path
 * @param {boolean} [silent] - If true, do not display error toast
 * @param {{ throwOnError?: boolean, fetchImpl?: Function, verifyUpload?: boolean }} [options]
 * @returns {Promise<{ key: string, publicUrl: string, provider: string, verified: boolean }|null>}
 */
export async function uploadFileWithKey(
  file,
  folder = 'uploads',
  customFileName = null,
  silent = false,
  options = {}
) {
  const {
    throwOnError = false,
    fetchImpl = globalThis.fetch,
    verifyUpload = true,
  } = options || {};

  if (!file) {
    throw new Error('No file provided for upload');
  }

  // 1. Validate destination folder against whitelist before network request
  const folderValidation = validateR2Folder(folder);
  if (!folderValidation.isValid) {
    const errorMsg = folderValidation.error;
    console.error('[r2Storage] Destination folder validation error:', errorMsg);
    if (!silent) {
      toast.error('Failed to upload file: ' + errorMsg);
    }
    if (throwOnError) {
      throw new Error(errorMsg);
    }
    return null;
  }
  const cleanFolder = folderValidation.cleanFolder;

  // 2. Sanitize file name using the single shared sanitizer (identical to server)
  const rawFileName = customFileName || file.name || `file_${Date.now()}.png`;
  const nameCheck = sanitizeStorageFileName(rawFileName);
  if (!nameCheck.valid) {
    const errorMsg = nameCheck.error;
    console.error('[r2Storage] File name validation error:', errorMsg);
    if (!silent) {
      toast.error('Failed to upload file: ' + errorMsg);
    }
    if (throwOnError) {
      throw new Error(errorMsg);
    }
    return null;
  }
  const sanitizedFileName = nameCheck.sanitizedFileName;

  // Determine API endpoint: prefer local /api endpoint on localhost / full-stack servers
  const isBrowser = typeof window !== 'undefined';
  const isGithubPages = isBrowser && (
    window.location.hostname === 'github.io' ||
    window.location.hostname.endsWith('.github.io')
  );
  const isLocalhost = isBrowser && (
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    window.location.hostname === '0.0.0.0'
  );

  const customServiceUrl = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_R2_SERVICE_URL : null;
  const productionEndpoint = (isBrowser && !isGithubPages && window.location.origin)
    ? `${window.location.origin}/api/r2-upload-url`
    : 'https://www.stockflowth.online/api/r2-upload-url';

  // When running locally on Vite or production domain, use relative or dynamically resolved endpoint
  const targetEndpoint = customServiceUrl || (isLocalhost ? '/api/r2-upload-url' : productionEndpoint);

  const verifyObjectAtEndpoint = async (endpoint, authHeaders, key, provider, publicUrl) => {
    if (!verifyUpload) return true;

    try {
      const verifyRes = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({ action: 'verify', key, provider }),
      });
      if (verifyRes?.ok) {
        const verifyData = await verifyRes.json().catch(() => ({}));
        if (verifyData?.success) {
          return Boolean(verifyData.exists);
        }
      }
    } catch {
      // Fallback to direct public HEAD verification below
    }

    const headCheck = await headUrlStatus(publicUrl, fetchImpl);
    if (headCheck.ok) return true;
    if (headCheck.missing) return false;
    // Network/CORS-only failure on HEAD after a confirmed HTTP 200 PUT: treat as indeterminate rather than false-negative
    return false;
  };

  const finalizeUploadResponse = async (endpoint, authHeaders, data) => {
    const resolvedKey = extractStorageKey(data?.key || '');
    if (!resolvedKey) {
      throw new Error('Storage API response did not include a valid object key');
    }
    const provider = normalizeStorageProvider(data?.provider) || STORAGE_PROVIDERS.R2;
    const basePublicUrl =
      (typeof data?.publicUrl === 'string' && data.publicUrl.trim()) ||
      resolveStorageUrl(resolvedKey, provider);

    if (data.uploaded) {
      if (!data.verified && verifyUpload) {
        const exists = await verifyObjectAtEndpoint(endpoint, authHeaders, resolvedKey, provider, basePublicUrl);
        if (!exists) {
          throw new Error(`Upload verification failed: object "${resolvedKey}" was not found after upload`);
        }
      }
      attachmentProbeCache.set(`${provider}::${resolvedKey}`, {
        status: 'available',
        url: resolveStorageUrl(resolvedKey, provider),
        provider,
        recoveredFromFallback: false,
        statusCode: 200,
      });
      return {
        key: resolvedKey,
        provider,
        verified: true,
        publicUrl: `${basePublicUrl}?t=${Date.now()}`,
      };
    }

    if (data.uploadUrl) {
      const publicUrl = await executeDirectPutUpload(file, data.uploadUrl, basePublicUrl, fetchImpl);
      if (verifyUpload) {
        const exists = await verifyObjectAtEndpoint(endpoint, authHeaders, resolvedKey, provider, basePublicUrl);
        if (!exists) {
          throw new Error(`Upload verification failed: object "${resolvedKey}" was not found in storage after PUT`);
        }
      }
      attachmentProbeCache.set(`${provider}::${resolvedKey}`, {
        status: 'available',
        url: resolveStorageUrl(resolvedKey, provider),
        provider,
        recoveredFromFallback: false,
        statusCode: 200,
      });
      return {
        key: resolvedKey,
        provider,
        verified: true,
        publicUrl,
      };
    }

    throw new Error(data?.message || 'Storage API did not complete upload or provide an upload URL');
  };

  try {
    const authHeaders = {};
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.access_token) {
        authHeaders['Authorization'] = `Bearer ${session.access_token}`;
      }
    } catch (authErr) {
      console.warn('[r2Storage] Could not retrieve session token:', authErr);
    }

    const fileBase64 = await fileToBase64(file);
    const requestPayload = {
      fileName: sanitizedFileName,
      contentType: file.type || 'application/octet-stream',
      folder: cleanFolder,
      ...(fileBase64 ? { fileBase64 } : {}),
    };

    // 3. Request Server-Side Upload or Presigned Upload URL from Serverless API
    const presignResponse = await fetchImpl(targetEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify(requestPayload),
    });

    const presignData = await presignResponse.json().catch(() => ({}));

    if (presignResponse.ok && presignData.success) {
      return await finalizeUploadResponse(targetEndpoint, authHeaders, presignData);
    }

    // If relative/custom endpoint failed and we are not already on productionEndpoint, retry with production endpoint
    if (targetEndpoint !== productionEndpoint) {
      try {
        const fallbackRes = await fetchImpl(productionEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders,
          },
          body: JSON.stringify(requestPayload),
        });
        const fallbackData = await fallbackRes.json().catch(() => ({}));
        if (fallbackRes.ok && fallbackData.success) {
          return await finalizeUploadResponse(productionEndpoint, authHeaders, fallbackData);
        }
      } catch {
        // Ignore secondary fallback network error and throw original error
      }
    }

    throw new Error(presignData.message || `Storage API error (HTTP ${presignResponse.status})`);
  } catch (error) {
    console.error('[r2Storage] Upload error:', error);
    if (!silent) {
      toast.error('Failed to upload file: ' + (error.message || 'An error occurred'));
    }
    if (throwOnError) {
      throw error;
    }
    return null;
  }
}

/**
 * Upload any File or Blob directly to storage via Serverless API / Presigned URL
 *
 * @param {File|Blob} file - The file object to upload
 * @param {string} folder - Destination folder name (must be one of ALLOWED_R2_FOLDERS)
 * @param {string} [customFileName] - Optional explicit file name or path
 * @param {boolean} [silent] - If true, do not display error toast (useful when caller has fallback)
 * @returns {Promise<string|null>} - Returns the public CDN URL of the uploaded file
 */
export async function uploadFileToR2(file, folder = 'uploads', customFileName = null, silent = false) {
  const result = await uploadFileWithKey(file, folder, customFileName, silent);
  return result?.publicUrl || null;
}

/**
 * Execute HTTP PUT upload directly from browser to storage endpoint
 */
async function executeDirectPutUpload(file, uploadUrl, publicUrl, fetchImpl = globalThis.fetch) {
  const putResponse = await fetchImpl(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
    },
    body: file,
  });

  if (!putResponse.ok) {
    throw new Error(`Upload endpoint returned status ${putResponse.status} ${putResponse.statusText}`);
  }

  // Append timestamp to bypass browser cache on immediate reload
  const cacheBustUrl = `${publicUrl}?t=${Date.now()}`;
  return cacheBustUrl;
}
