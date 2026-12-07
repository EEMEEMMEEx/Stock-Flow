function hasControlChar(str) {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function isSafeHttpUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || hasControlChar(trimmed)) return false;

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getSafeExternalUrl(url, fallback = null) {
  if (isSafeHttpUrl(url)) {
    return new URL(url.trim()).href;
  }
  if (fallback != null && isSafeHttpUrl(fallback)) {
    return new URL(fallback.trim()).href;
  }
  return null;
}
