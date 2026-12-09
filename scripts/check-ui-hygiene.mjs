#!/usr/bin/env node
/**
 * StockFlow UI Hygiene & Mobile Ergonomics Static Check
 *
 * Scans JSX/JS source files for:
 *  1. invalid-tailwind-py : Invalid Tailwind utility `py-0.2` (silently dropped in Tailwind v4)
 *  2. jsx-ui-emoji        : Raw pictorial UI emojis in JSX (violates SVG-only Lucide icon rule)
 *  3. input-ios-zoom      : `<Input` / text `<input` / `<select` / `<textarea` with unprefixed `text-xs`/`text-sm` (<16px triggers iOS Safari auto-zoom)
 *  4. button-mobile-height: `<Button` overriding mobile height below 44px (`h-5`..`h-10` / `h-[<44px]`) without `sm:` prefix or `min-h-[44px]`
 *
 * Usage:
 *   node scripts/check-ui-hygiene.mjs                     # strict check across src/ (exits 1 on violations)
 *   node scripts/check-ui-hygiene.mjs --warn-only         # report repo-wide violations and exit 0
 *   node scripts/check-ui-hygiene.mjs <file-or-dir...>    # strict check on specific paths (ideal for PR/phase gates)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const warnOnly = args.includes('--warn-only');
const targetArgs = args.filter((a) => !a.startsWith('--'));
const targets = targetArgs.length > 0 ? targetArgs : ['src'];

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
const INVALID_PY_RE = /\bpy-0\.2\b/;
const UNPREFIXED_SMALL_TEXT_RE = /(?<![a-z0-9:-])text-(?:xs|sm|\[(?:1[0-5]|[1-9])px\])\b/;
const UNPREFIXED_SMALL_BTN_H_RE = /(?<![a-z0-9:-])h-(?:5|6|7|8|9|10)\b|(?<![a-z0-9:-])h-\[(?:[1-3]\d|4[0-3])px\]/;
const MOBILE_44_GUARD_RE = /(?<![a-z0-9:-])(?:h-11|h-12|min-h-\[4[4-9]px\]|min-h-\[[5-9]\dpx\]|min-h-11|min-h-12)\b/;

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
      if (ch === inString) inString = null;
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

function extractOpeningTag(src, startIdx) {
  let i = startIdx;
  let braceDepth = 0;
  let inStr = null;

  while (i < src.length) {
    const ch = src[i];
    if (inStr) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === inStr) inStr = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = ch;
      i++;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      i++;
      continue;
    }
    if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      i++;
      continue;
    }
    if (ch === '>' && braceDepth === 0) {
      return src.slice(startIdx, i + 1);
    }
    i++;
  }
  return null;
}

function lineOf(src, idx) {
  return src.slice(0, idx).split(/\r?\n/).length;
}

function collectFiles(targetPath, out = []) {
  const absPath = path.resolve(ROOT_DIR, targetPath);
  if (!fs.existsSync(absPath)) {
    console.error(`[ERROR] Path not found: ${targetPath}`);
    process.exit(1);
  }
  const stat = fs.statSync(absPath);
  if (stat.isFile()) {
    if (/\.(js|jsx)$/.test(absPath) && !/\.(test|spec)\.(js|jsx)$/.test(absPath)) {
      out.push(absPath);
    }
    return out;
  }
  for (const entry of fs.readdirSync(absPath, { withFileTypes: true })) {
    const child = path.join(absPath, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      collectFiles(child, out);
    } else if (/\.(js|jsx)$/.test(entry.name) && !/\.(test|spec)\.(js|jsx)$/.test(entry.name)) {
      out.push(child);
    }
  }
  return out;
}

const files = [];
for (const t of targets) {
  collectFiles(t, files);
}

const violations = {
  'invalid-tailwind-py': [],
  'jsx-ui-emoji': [],
  'input-ios-zoom': [],
  'button-mobile-height': [],
};

for (const filePath of files) {
  const rel = path.relative(ROOT_DIR, filePath).replace(/\\/g, '/');
  const raw = fs.readFileSync(filePath, 'utf8');
  const cleaned = stripCommentsPreserveLines(raw);
  const lines = cleaned.split(/\r?\n/);

  // 1. Invalid Tailwind py-0.2
  for (let i = 0; i < lines.length; i++) {
    if (INVALID_PY_RE.test(lines[i])) {
      violations['invalid-tailwind-py'].push(`${rel}:${i + 1}`);
    }
  }

  // 2. Raw UI emojis in JSX files (skip locale dictionaries and non-JSX utilities)
  if (rel.endsWith('.jsx')) {
    for (let i = 0; i < lines.length; i++) {
      // Strip JSX comments {/* ... */} already stripped above
      const m = lines[i].match(EMOJI_RE);
      if (m) {
        violations['jsx-ui-emoji'].push(`${rel}:${i + 1} (${m[0]})`);
      }
    }
  }

  // 3 & 4. JSX tag-level checks
  if (rel.endsWith('.jsx')) {
    // 3. <Input / text <input / <select / <textarea with unprefixed text-xs / text-sm
    if (!rel.endsWith('components/ui/input.jsx')) {
      for (const m of cleaned.matchAll(/<(Input|input|select|textarea)\b/g)) {
        const tag = extractOpeningTag(cleaned, m.index);
        if (!tag) continue;
        if (/type\s*=\s*["'](?:hidden|checkbox|radio|file)["']/.test(tag)) continue;
        const smallMatch = tag.match(UNPREFIXED_SMALL_TEXT_RE);
        if (smallMatch) {
          violations['input-ios-zoom'].push(`${rel}:${lineOf(cleaned, m.index)} <${m[1]}> (${smallMatch[0]})`);
        }
      }
    }

    // 4. <Button overriding mobile height below h-11 without sm: or min-h-[44px]
    if (!rel.endsWith('components/ui/button.jsx')) {
      for (const m of cleaned.matchAll(/<Button\b/g)) {
        const tag = extractOpeningTag(cleaned, m.index);
        if (!tag) continue;
        const hMatch = tag.match(UNPREFIXED_SMALL_BTN_H_RE);
        if (hMatch && !MOBILE_44_GUARD_RE.test(tag)) {
          violations['button-mobile-height'].push(`${rel}:${lineOf(cleaned, m.index)} <Button> (${hMatch[0]})`);
        }
      }
    }
  }
}

const totalCount = Object.values(violations).reduce((sum, arr) => sum + arr.length, 0);

console.log('====================================================');
console.log('       StockFlow UI Hygiene & Ergonomics Check      ');
console.log('====================================================');
console.log(`Files Scanned : ${files.length} (mode: ${warnOnly ? 'warn-only' : 'strict'})`);
console.log(`  invalid-tailwind-py  : ${violations['invalid-tailwind-py'].length}`);
console.log(`  jsx-ui-emoji         : ${violations['jsx-ui-emoji'].length}`);
console.log(`  input-ios-zoom       : ${violations['input-ios-zoom'].length}`);
console.log(`  button-mobile-height : ${violations['button-mobile-height'].length}`);
console.log('----------------------------------------------------');

for (const [rule, list] of Object.entries(violations)) {
  if (list.length === 0) continue;
  const label = warnOnly ? 'WARN' : 'ERROR';
  console.log(`[${label}] ${rule} (${list.length}):`);
  list.slice(0, 25).forEach((item) => console.log(`  - ${item}`));
  if (list.length > 25) {
    console.log(`  ... and ${list.length - 25} more.`);
  }
}

if (totalCount === 0) {
  console.log('[PASS] Zero UI hygiene violations found!');
  process.exit(0);
}

if (warnOnly) {
  console.log(`[PASS WITH WARNINGS] ${totalCount} violation(s) reported (--warn-only).`);
  process.exit(0);
}

console.error(`\n[FAIL] ${totalCount} UI hygiene violation(s) found.`);
process.exit(1);
