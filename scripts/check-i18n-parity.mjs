import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import en from '../src/i18n/locales/en.js';
import th from '../src/i18n/locales/th.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');

function flattenKeys(obj, prefix = '') {
  let keys = [];
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      keys = keys.concat(flattenKeys(value, fullKey));
    } else {
      keys.push({ key: fullKey, value });
    }
  }
  return keys;
}

function extractPlaceholders(value) {
  if (typeof value !== 'string') return [];
  const matches = [...value.matchAll(/\{\{\s*([^}\s]+)\s*\}\}/g)].map((m) => m[1]);
  return [...new Set(matches)].sort();
}

function stripCommentsPreserveLines(source) {
  let out = '';
  let i = 0;
  let inString = null;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (inString) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === inString) {
        inString = null;
      }
      i++;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      inString = ch;
      out += ch;
      i++;
      continue;
    }

    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < source.length) {
        out += '  ';
        i += 2;
      }
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

function walkSourceFiles(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (fullPath === path.join(SRC_DIR, 'i18n', 'locales')) continue;
      walkSourceFiles(fullPath, results);
    } else if (/\.(js|jsx)$/.test(entry.name) && !/\.(test|spec)\.(js|jsx)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

const enFlat = flattenKeys(en);
const thFlat = flattenKeys(th);

const enKeyMap = new Map(enFlat.map((item) => [item.key, item.value]));
const thKeyMap = new Map(thFlat.map((item) => [item.key, item.value]));

const missingInTh = [];
const emptyInEn = [];
const emptyInTh = [];
const orphanInTh = [];
const interpolationMismatches = [];

// 1. Check en.js -> th.js parity, non-empty values, and interpolation parity
for (const [key, enVal] of enKeyMap.entries()) {
  if (enVal === '' || enVal === null || enVal === undefined) {
    emptyInEn.push(key);
  }
  if (!thKeyMap.has(key)) {
    missingInTh.push(key);
  } else {
    const thVal = thKeyMap.get(key);
    if (thVal === '' || thVal === null || thVal === undefined) {
      emptyInTh.push(key);
    } else if (typeof enVal === 'string' && typeof thVal === 'string') {
      const enVars = extractPlaceholders(enVal);
      const thVars = extractPlaceholders(thVal);
      if (enVars.join(',') !== thVars.join(',')) {
        interpolationMismatches.push({ key, enVars, thVars });
      }
    }
  }
}

// 2. Check orphan keys in th.js
for (const key of thKeyMap.keys()) {
  if (!enKeyMap.has(key)) {
    orphanInTh.push(key);
  }
}

// 3. Scan src/**/*.{js,jsx} for static t('key') / t("key") references missing from locales
const missingReferencedKeys = new Map();
let totalStaticReferences = 0;

for (const filePath of walkSourceFiles(SRC_DIR)) {
  const raw = fs.readFileSync(filePath, 'utf8');
  if (!/\buseTranslation\b|\bi18n\.t\b/.test(raw)) continue;

  const cleaned = stripCommentsPreserveLines(raw);
  const relPath = path.relative(ROOT_DIR, filePath).replace(/\\/g, '/');
  const callRegex = /(?<![A-Za-z0-9_.$])(?:i18n\.)?t\(\s*(['"])([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_-]+)+)\1/g;

  let match;
  while ((match = callRegex.exec(cleaned)) !== null) {
    const key = match[2];
    totalStaticReferences++;
    if (!enKeyMap.has(key) || !thKeyMap.has(key)) {
      const line = raw.slice(0, match.index).split(/\r?\n/).length;
      if (!missingReferencedKeys.has(key)) {
        missingReferencedKeys.set(key, `${relPath}:${line}`);
      }
    }
  }
}

console.log('====================================================');
console.log('         i18n Key Parity & Health Verification       ');
console.log('====================================================');
console.log(`Total Keys in SSOT (en.js): ${enKeyMap.size}`);
console.log(`Total Keys in Target (th.js): ${thKeyMap.size}`);
console.log(`Static t() References Scanned in src/: ${totalStaticReferences}`);
console.log('----------------------------------------------------');

let hasError = false;

if (missingInTh.length > 0) {
  hasError = true;
  console.error(`[ERROR] Missing in th.js (${missingInTh.length} keys):`);
  missingInTh.slice(0, 30).forEach((k) => console.error(`  - ${k}`));
  if (missingInTh.length > 30) {
    console.error(`  ... and ${missingInTh.length - 30} more.`);
  }
}

if (emptyInEn.length > 0) {
  hasError = true;
  console.error(`[ERROR] Empty translations in en.js (${emptyInEn.length} keys):`);
  emptyInEn.slice(0, 20).forEach((k) => console.error(`  - ${k}`));
}

if (emptyInTh.length > 0) {
  hasError = true;
  console.error(`[ERROR] Empty translations in th.js (${emptyInTh.length} keys):`);
  emptyInTh.slice(0, 20).forEach((k) => console.error(`  - ${k}`));
}

if (interpolationMismatches.length > 0) {
  hasError = true;
  console.error(`[ERROR] Interpolation placeholder mismatches (${interpolationMismatches.length} keys):`);
  interpolationMismatches.slice(0, 20).forEach(({ key, enVars, thVars }) => {
    console.error(`  - ${key}: en=[${enVars.join(', ')}] vs th=[${thVars.join(', ')}]`);
  });
}

if (missingReferencedKeys.size > 0) {
  hasError = true;
  console.error(`[ERROR] Static t() keys in src/ missing from locales (${missingReferencedKeys.size} keys):`);
  [...missingReferencedKeys.entries()].slice(0, 30).forEach(([key, loc]) => {
    console.error(`  - ${key} (${loc})`);
  });
  if (missingReferencedKeys.size > 30) {
    console.error(`  ... and ${missingReferencedKeys.size - 30} more.`);
  }
}

if (orphanInTh.length > 0) {
  console.warn(`[WARNING] Orphan keys in th.js not in SSOT (${orphanInTh.length} keys):`);
  orphanInTh.slice(0, 20).forEach((k) => console.warn(`  - ${k}`));
}

if (!hasError && orphanInTh.length === 0) {
  console.log('[PASS] 100% Key Parity, Interpolation Parity, and Source Key Coverage achieved!');
  process.exit(0);
} else if (!hasError) {
  console.log(`[PASS WITH WARNINGS] No errors, but ${orphanInTh.length} orphan keys exist.`);
  process.exit(0);
} else {
  console.error('\n[FAIL] i18n verification failed. Please resolve the errors above.');
  process.exit(1);
}
