import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeLanguage,
  formatDate,
  formatDateTime,
  formatShortDate,
  formatTime,
  formatNumber,
  formatI18nDate,
  formatI18nNumber,
  formatI18nCurrency,
} from './i18n-format.js';

test('normalizeLanguage resolves Thai and English variants cleanly', () => {
  assert.equal(normalizeLanguage('en'), 'en');
  assert.equal(normalizeLanguage('en-US'), 'en');
  assert.equal(normalizeLanguage('EN_GB'), 'en');
  assert.equal(normalizeLanguage('th'), 'th');
  assert.equal(normalizeLanguage('th-TH'), 'th');
});

test('formatDate respects en (Gregorian + English month) vs th (Buddhist Era + Thai month)', () => {
  const sample = new Date(2026, 2, 15, 14, 30, 0); // 15 Mar 2026
  const en = formatDate(sample, { lang: 'en' });
  const th = formatDate(sample, { lang: 'th' });

  assert.equal(en, '15 Mar 2026');
  assert.ok(th.includes('15'), `expected day 15 in "${th}"`);
  assert.ok(th.includes('2569'), `expected Buddhist year 2569 in "${th}"`);
  assert.ok(!th.includes('Mar'), `Thai date must not contain English month: "${th}"`);
  assert.equal(formatDate(sample, 'en'), '15 Mar 2026');
});

test('formatDateTime formats compact date + time with optional seconds and Buddhist Era in Thai', () => {
  const sample = new Date(2026, 5, 26, 14, 26, 26); // Day 26, Minute 26, Second 26 in year 2026
  assert.equal(formatDateTime(sample, { lang: 'en' }), '26/06/2026 14:26');
  assert.equal(formatDateTime(sample, { lang: 'en', includeSeconds: true }), '26/06/2026 14:26:26');
  // Regression guard: short year '26' must NOT corrupt day 26 or minute/second 26 into '69'
  assert.equal(formatDateTime(sample, { lang: 'th' }), '26/06/2569 14:26');
  assert.equal(formatDateTime(sample, { lang: 'th', includeSeconds: true }), '26/06/2569 14:26:26');
});

test('formatShortDate formats numeric dd/MM/yyyy and honors buddhistYear option', () => {
  assert.equal(formatShortDate('2026-01-05', { lang: 'en' }), '05/01/2026');
  assert.equal(formatShortDate('2026-01-05', { lang: 'th' }), '05/01/2569');
  assert.equal(formatShortDate('2026-01-05', { lang: 'th', buddhistYear: false }), '05/01/2026');
});

test('formatI18nDate handles 2-digit year yy without corrupting matching day numbers', () => {
  const sample = new Date(2026, 5, 26, 9, 26, 0);
  assert.equal(formatI18nDate(sample, 'dd/MM/yy HH:mm', { lang: 'th' }), '26/06/69 09:26');
  assert.equal(formatI18nDate(sample, 'dd/MM/yy HH:mm', { lang: 'en' }), '26/06/26 09:26');
});

test('formatTime formats HH:mm and HH:mm:ss safely', () => {
  const sample = new Date(2026, 0, 1, 8, 5, 9);
  assert.equal(formatTime(sample, { lang: 'en' }), '08:05');
  assert.equal(formatTime(sample, { lang: 'th', includeSeconds: true }), '08:05:09');
  assert.equal(formatTime(null, { fallback: '' }), '');
});

test('date helpers safely handle null, undefined, empty, and invalid values with custom fallback', () => {
  for (const bad of [null, undefined, '', '   ', 'not-a-date', new Date('invalid'), NaN, Infinity]) {
    assert.equal(formatDate(bad, { lang: 'en' }), '-');
    assert.equal(formatDateTime(bad, { lang: 'th' }), '-');
    assert.equal(formatShortDate(bad, { lang: 'en', fallback: '—' }), '—');
  }
});

test('formatNumber and formatI18nNumber format numbers safely across locales', () => {
  assert.equal(formatNumber(1234567, {}, 'en'), '1,234,567');
  assert.equal(formatNumber(1234567, {}, 'th'), '1,234,567');
  assert.equal(formatNumber(1234.5, { minimumFractionDigits: 2, maximumFractionDigits: 2 }, 'en'), '1,234.50');
  assert.equal(formatI18nNumber('4200', {}, 'th'), '4,200');
  assert.equal(formatNumber(null, {}, 'en'), '0');
  assert.equal(formatNumber(undefined, {}, 'en'), '0');
  assert.equal(formatNumber('', {}, 'en'), '0');
  assert.equal(formatNumber(NaN, {}, 'en'), '0');
  assert.equal(formatNumber(Infinity, {}, 'en'), '0');
});

test('formatI18nCurrency handles valid and invalid amounts cleanly', () => {
  assert.equal(formatI18nCurrency(null), '฿0.00');
  assert.equal(formatI18nCurrency(undefined), '฿0.00');
  assert.equal(formatI18nCurrency(NaN), '฿0.00');
  const thb = formatI18nCurrency(1500, 'THB', 'th');
  assert.ok(thb.includes('1,500.00'), `expected formatted amount in "${thb}"`);
});
