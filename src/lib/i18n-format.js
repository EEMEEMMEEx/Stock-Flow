import { format, parseISO, isValid } from 'date-fns';
import { th, enUS } from 'date-fns/locale';
import i18n from '../i18n/i18n.js';

/**
 * Normalize a language tag (e.g. 'en', 'en-US', 'th', 'th-TH') to 'en' | 'th'.
 * Falls back to the active i18next language when omitted.
 * @param {string} [lang]
 * @returns {'th' | 'en'}
 */
export const normalizeLanguage = (lang) => {
  const candidate = typeof lang === 'string' && lang.trim()
    ? lang.trim().toLowerCase()
    : String(i18n?.language || 'th').toLowerCase();
  return candidate.startsWith('en') ? 'en' : 'th';
};

/**
 * Get the currently active application language
 * @returns {'th' | 'en'}
 */
export const getCurrentLanguage = () => normalizeLanguage();

/**
 * Parse Date / ISO string / timestamp safely into a valid Date or null.
 * @param {Date | string | number | null | undefined} value
 * @returns {Date | null}
 */
const parseDateValue = (value) => {
  if (value === null || value === undefined || value === '') return null;
  let dateObj = value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    dateObj = parseISO(trimmed);
    if (!isValid(dateObj)) {
      dateObj = new Date(trimmed);
    }
  } else if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    dateObj = new Date(value);
  }
  return dateObj instanceof Date && isValid(dateObj) ? dateObj : null;
};

/**
 * Replace date-fns year tokens (`yyyy`, `yy`) outside single-quoted literals with
 * escaped Buddhist Era year literals so day/minute digits (e.g. 26 in 2026) are never mutated.
 * @param {string} formatStr
 * @param {number} budYear
 * @returns {string}
 */
const applyBuddhistYearTokens = (formatStr, budYear) => {
  const fullBud = String(budYear);
  const shortBud = fullBud.slice(-2);
  let out = '';
  let i = 0;

  while (i < formatStr.length) {
    const ch = formatStr[i];
    // Preserve single-quoted date-fns literal segments verbatim
    if (ch === "'") {
      let j = i + 1;
      while (j < formatStr.length) {
        if (formatStr[j] === "'") {
          if (formatStr[j + 1] === "'") {
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        j += 1;
      }
      out += formatStr.slice(i, j);
      i = j;
      continue;
    }

    if (ch === 'y') {
      let j = i;
      while (j < formatStr.length && formatStr[j] === 'y') j += 1;
      const runLen = j - i;
      if (runLen >= 4) {
        out += `'${fullBud}'`;
      } else if (runLen === 2) {
        out += `'${shortBud}'`;
      } else {
        out += `'${fullBud}'`;
      }
      i = j;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
};

const normalizeFormatOptions = (optionsOrLang) => {
  if (typeof optionsOrLang === 'string') {
    return { lang: optionsOrLang };
  }
  return optionsOrLang && typeof optionsOrLang === 'object' ? optionsOrLang : {};
};

/**
 * Format a Date object or ISO string to localized representation.
 * Supports Buddhist Era (B.E. / พ.ศ.) for Thai when specified or standard localized dates.
 *
 * @param {Date | string | number | null | undefined} date - Date to format
 * @param {string} formatStr - date-fns format string (e.g., 'dd MMM yyyy', 'dd/MM/yyyy HH:mm')
 * @param {object | string} [options] - { buddhistYear?: boolean, lang?: 'th' | 'en', fallback?: string } or lang string
 * @returns {string} Formatted date string
 */
export const formatI18nDate = (date, formatStr = 'dd MMM yyyy', options = {}) => {
  const opts = normalizeFormatOptions(options);
  const fallback = opts.fallback !== undefined ? opts.fallback : '-';
  const dateObj = parseDateValue(date);
  if (!dateObj) return fallback;

  const lang = normalizeLanguage(opts.lang);
  const locale = lang === 'th' ? th : enUS;
  const isThai = lang === 'th';

  if (isThai && (opts.buddhistYear ?? true)) {
    const budYear = dateObj.getFullYear() + 543;
    const patchedFormat = applyBuddhistYearTokens(formatStr, budYear);
    return format(dateObj, patchedFormat, { locale });
  }

  return format(dateObj, formatStr, { locale });
};

/**
 * Format a date in medium locale-aware style (e.g. '15 Mar 2026' / '15 มี.ค. 2569').
 * @param {Date | string | number | null | undefined} value
 * @param {object | string} [options]
 * @returns {string}
 */
export const formatDate = (value, options = {}) => {
  const opts = normalizeFormatOptions(options);
  return formatI18nDate(value, opts.formatStr || 'dd MMM yyyy', opts);
};

/**
 * Format a date and time in compact locale-aware style (e.g. '15/03/2026 14:30' / '15/03/2569 14:30').
 * Pass `{ includeSeconds: true }` for `'dd/MM/yyyy HH:mm:ss'`.
 * @param {Date | string | number | null | undefined} value
 * @param {object | string} [options]
 * @returns {string}
 */
export const formatDateTime = (value, options = {}) => {
  const opts = normalizeFormatOptions(options);
  const pattern = opts.formatStr || (opts.includeSeconds ? 'dd/MM/yyyy HH:mm:ss' : 'dd/MM/yyyy HH:mm');
  return formatI18nDate(value, pattern, opts);
};

/**
 * Format a date in short numeric style (e.g. '15/03/2026' / '15/03/2569').
 * @param {Date | string | number | null | undefined} value
 * @param {object | string} [options]
 * @returns {string}
 */
export const formatShortDate = (value, options = {}) => {
  const opts = normalizeFormatOptions(options);
  return formatI18nDate(value, opts.formatStr || 'dd/MM/yyyy', opts);
};

/**
 * Format time only (e.g. '14:30' or '14:30:45' with `{ includeSeconds: true }`).
 * @param {Date | string | number | null | undefined} value
 * @param {object | string} [options]
 * @returns {string}
 */
export const formatTime = (value, options = {}) => {
  const opts = normalizeFormatOptions(options);
  const pattern = opts.formatStr || (opts.includeSeconds ? 'HH:mm:ss' : 'HH:mm');
  return formatI18nDate(value, pattern, opts);
};

/**
 * Format numbers with localized separators and decimal places
 * @param {number | string | null | undefined} value
 * @param {Intl.NumberFormatOptions} [options]
 * @param {string} [lang]
 * @returns {string}
 */
export const formatI18nNumber = (value, options = {}, lang) => {
  if (value === null || value === undefined || value === '') return '0';
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  const targetLang = normalizeLanguage(lang);
  const locale = targetLang === 'th' ? 'th-TH' : 'en-US';
  return new Intl.NumberFormat(locale, options).format(num);
};

/**
 * Canonical alias for locale-aware number formatting.
 * @param {number | string | null | undefined} value
 * @param {Intl.NumberFormatOptions} [options]
 * @param {string} [lang]
 * @returns {string}
 */
export const formatNumber = (value, options = {}, lang) => formatI18nNumber(value, options, lang);

/**
 * Format currency amounts with proper currency symbol
 * @param {number | string} amount
 * @param {string} [currency] - Default 'THB'
 * @param {string} [lang]
 * @returns {string}
 */
export const formatI18nCurrency = (amount, currency = 'THB', lang) => {
  const num = Number(amount);
  if (amount === null || amount === undefined || amount === '' || !Number.isFinite(num)) return '฿0.00';
  const targetLang = normalizeLanguage(lang);
  const locale = targetLang === 'th' ? 'th-TH' : 'en-US';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
};

/**
 * Helper for Recharts Tooltip formatting with active language awareness
 * @param {Function} t - translation function
 * @returns {Function} Tooltip formatter callback
 */
export const createRechartsTooltipFormatter = (t) => {
  return (value, name, item) => {
    const formattedVal = formatI18nNumber(value);
    const unit = item?.payload?.unit || t('common.defaultUnit', 'ชิ้น');
    const translatedName = typeof name === 'string' && name.includes('.') ? t(name) : name;
    return [`${formattedVal} ${unit}`, translatedName];
  };
};

/**
 * Helper for Recharts X/Y Axis date/number ticks
 * @param {'date' | 'number'} [type]
 * @param {string} [formatPattern]
 * @returns {Function} Tick formatter callback
 */
export const createRechartsAxisFormatter = (type = 'number', formatPattern = 'dd MMM') => {
  return (value) => {
    if (type === 'date') {
      return formatI18nDate(value, formatPattern);
    }
    return formatI18nNumber(value);
  };
};
