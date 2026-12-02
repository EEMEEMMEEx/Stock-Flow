export const ALLOWED_STORAGE_FOLDERS = Object.freeze([
  'avatars',
  'items',
  'documents',
  'receipts',
  'attachments',
  'uploads',
]);

export const ALLOWED_STORAGE_EXTENSIONS = Object.freeze([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'svg',
  'pdf',
  'csv',
  'xlsx',
  'txt',
]);

export const STORAGE_PROVIDERS = Object.freeze({
  R2: 'r2',
  SUPABASE: 'supabase-storage',
});

export const MAX_STORAGE_BASENAME_LENGTH = 80;

export function normalizeStorageProvider(provider) {
  if (!provider || typeof provider !== 'string') return null;
  const normalized = provider.trim().toLowerCase();
  if (normalized === STORAGE_PROVIDERS.R2) return STORAGE_PROVIDERS.R2;
  if (normalized === STORAGE_PROVIDERS.SUPABASE || normalized === 'supabase') {
    return STORAGE_PROVIDERS.SUPABASE;
  }
  return null;
}

export function validateStorageFolder(folder) {
  if (!folder || typeof folder !== 'string') {
    return {
      isValid: false,
      cleanFolder: 'uploads',
      error: `Destination folder is required. Allowed folders: ${ALLOWED_STORAGE_FOLDERS.join(', ')}`,
    };
  }

  const cleanFolder = String(folder).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (!ALLOWED_STORAGE_FOLDERS.includes(cleanFolder) || cleanFolder.length === 0) {
    return {
      isValid: false,
      cleanFolder,
      error: `Invalid destination folder "${folder}". Allowed folders: ${ALLOWED_STORAGE_FOLDERS.join(', ')}`,
    };
  }

  return { isValid: true, cleanFolder };
}

/**
 * Shared single-source-of-truth filename sanitizer used by both frontend and upload API.
 * Idempotent: sanitizing an already-sanitized filename returns the exact same value.
 */
export function sanitizeStorageFileName(rawFileName, { allowedExtensions = ALLOWED_STORAGE_EXTENSIONS } = {}) {
  if (!rawFileName || typeof rawFileName !== 'string') {
    return {
      valid: false,
      error: 'fileName is required and must be a string',
      baseName: '',
      extension: '',
      sanitizedFileName: '',
    };
  }

  const trimmed = rawFileName.trim();
  if (!trimmed) {
    return {
      valid: false,
      error: 'fileName is required and must be a non-empty string',
      baseName: '',
      extension: '',
      sanitizedFileName: '',
    };
  }

  if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
    return {
      valid: false,
      error: 'Invalid fileName: Path traversal characters are not permitted.',
      baseName: '',
      extension: '',
      sanitizedFileName: '',
    };
  }

  const extMatch = trimmed.toLowerCase().match(/\.([a-z0-9]+)$/);
  const extension = extMatch ? extMatch[1] : '';
  if (!extension || !allowedExtensions.includes(extension)) {
    return {
      valid: false,
      error: `File extension ".${extension}" is not permitted. Allowed extensions: ${allowedExtensions.join(', ')}`,
      baseName: '',
      extension,
      sanitizedFileName: '',
    };
  }

  const rawBase = trimmed.replace(/\.[^/.]+$/, '');
  const cleanBase = rawBase.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, MAX_STORAGE_BASENAME_LENGTH);
  const baseName = cleanBase || 'file';

  return {
    valid: true,
    error: null,
    baseName,
    extension,
    sanitizedFileName: `${baseName}.${extension}`,
  };
}

/**
 * Builds the canonical object key "<folder>/<uniqueId>-<sanitizedBase>.<ext>".
 */
export function buildStorageObjectKey({ folder = 'uploads', fileName, uniqueId }) {
  const folderResult = validateStorageFolder(folder);
  if (!folderResult.isValid) {
    return { valid: false, error: folderResult.error, key: '', sanitizedFileName: '' };
  }

  const nameResult = sanitizeStorageFileName(fileName);
  if (!nameResult.valid) {
    return { valid: false, error: nameResult.error, key: '', sanitizedFileName: '' };
  }

  const cleanUniqueId = String(uniqueId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanUniqueId) {
    return { valid: false, error: 'uniqueId is required to build a storage object key', key: '', sanitizedFileName: '' };
  }

  return {
    valid: true,
    error: null,
    folder: folderResult.cleanFolder,
    sanitizedFileName: nameResult.sanitizedFileName,
    key: `${folderResult.cleanFolder}/${cleanUniqueId}-${nameResult.sanitizedFileName}`,
  };
}

/**
 * Builds a public URL at read time from the stored object key and active storage config.
 */
export function buildStoragePublicUrl(
  pathOrUrl,
  { provider = null, r2PublicUrl = '', supabaseStoragePublicUrl = '' } = {}
) {
  if (!pathOrUrl || typeof pathOrUrl !== 'string') return '';
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return '';

  if (/^(https?:|data:|blob:)/i.test(trimmed)) {
    return trimmed;
  }

  const cleanKey = trimmed.replace(/^\/+/, '');
  const normalizedProvider = normalizeStorageProvider(provider);
  const baseUrl = (
    normalizedProvider === STORAGE_PROVIDERS.SUPABASE
      ? supabaseStoragePublicUrl || r2PublicUrl
      : r2PublicUrl || supabaseStoragePublicUrl
  ).replace(/\/+$/, '');

  return baseUrl ? `${baseUrl}/${cleanKey}` : cleanKey;
}

/**
 * Safety guard ensuring an object key is never deleted while referenced by any draft or receipt.
 */
export function canDeleteStorageObject(objectKey, referencedKeys = []) {
  if (!objectKey || typeof objectKey !== 'string') return false;
  const cleanKey = objectKey.trim().replace(/^\/+/, '');
  if (!cleanKey) return false;

  const normalizedSet = new Set(
    (Array.isArray(referencedKeys) ? referencedKeys : [...(referencedKeys || [])])
      .filter((k) => typeof k === 'string')
      .map((k) => k.trim().replace(/^\/+/, ''))
      .filter(Boolean)
  );

  return !normalizedSet.has(cleanKey);
}
