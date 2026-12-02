const SERIAL_DELIMITER_PATTERN = /[\r\n,;\t\s]+/;

const normalizeMode = (mode) => (mode === 'draft' ? 'draft' : 'submit');

const normalizeQuantity = (quantity) => {
  const num = Number(quantity);
  return Number.isInteger(num) && num > 0 ? num : 0;
};

/**
 * @typedef {Object} ParsedSerialInput
 * @property {string[]} rawTokens
 * @property {string[]} serials
 * @property {string[]} uniqueSerials
 * @property {string[]} duplicates
 * @property {number} count
 * @property {number} uniqueCount
 */

/**
 * Parse raw serial number input (string or array) into normalized uppercase tokens.
 * Supports newline, comma, semicolon, tab, and whitespace delimiters for bulk paste.
 * @param {string | string[] | null | undefined} raw
 * @returns {ParsedSerialInput}
 */
export function parseSerialInput(raw) {
  const chunks = [];
  if (typeof raw === 'string') {
    chunks.push(raw);
  } else if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === 'string') {
        chunks.push(entry);
      } else if (entry && typeof entry === 'object' && typeof entry.serial_number === 'string') {
        chunks.push(entry.serial_number);
      }
    }
  }

  const rawTokens = [];
  const serials = [];
  const uniqueSerials = [];
  const duplicates = [];
  const seen = new Set();
  const dupSet = new Set();

  for (const chunk of chunks) {
    const parts = chunk.split(SERIAL_DELIMITER_PATTERN);
    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      rawTokens.push(trimmed);
      const upper = trimmed.toUpperCase();
      serials.push(upper);
      if (seen.has(upper)) {
        if (!dupSet.has(upper)) {
          dupSet.add(upper);
          duplicates.push(upper);
        }
      } else {
        seen.add(upper);
        uniqueSerials.push(upper);
      }
    }
  }

  return {
    rawTokens,
    serials,
    uniqueSerials,
    duplicates,
    count: serials.length,
    uniqueCount: uniqueSerials.length,
  };
}

/**
 * Extract normalized ordered serial numbers from a DB row or form item row.
 * Supports stock_in_item_serials relation (sorted by seq_no), serial_numbers array,
 * and legacy serial_number string (single or multi-value).
 * @param {object | string | null | undefined} itemRow
 * @returns {string[]}
 */
export function extractItemSerials(itemRow) {
  if (!itemRow) return [];
  if (typeof itemRow === 'string') {
    return parseSerialInput(itemRow).serials;
  }

  if (Array.isArray(itemRow.stock_in_item_serials) && itemRow.stock_in_item_serials.length > 0) {
    const ordered = itemRow.stock_in_item_serials
      .map((entry, idx) => ({ entry, idx }))
      .sort((a, b) => {
        const seqA = Number.isFinite(Number(a.entry?.seq_no)) ? Number(a.entry.seq_no) : Number.MAX_SAFE_INTEGER;
        const seqB = Number.isFinite(Number(b.entry?.seq_no)) ? Number(b.entry.seq_no) : Number.MAX_SAFE_INTEGER;
        return seqA !== seqB ? seqA - seqB : a.idx - b.idx;
      })
      .map(({ entry }) => entry);

    const fromRelation = parseSerialInput(ordered).serials;
    if (fromRelation.length > 0) return fromRelation;
  }

  if (Array.isArray(itemRow.serial_numbers)) {
    const fromArray = parseSerialInput(itemRow.serial_numbers).serials;
    if (fromArray.length > 0) return fromArray;
  }

  if (typeof itemRow.serial_number === 'string' && itemRow.serial_number.trim() !== '') {
    return parseSerialInput(itemRow.serial_number).serials;
  }

  return [];
}

/**
 * Format serial numbers as newline-separated text for textarea editing.
 * @param {string | string[] | null | undefined} serials
 * @returns {string}
 */
export function formatSerialsMultiline(serials) {
  return parseSerialInput(serials).serials.join('\n');
}

/**
 * Format serial numbers as comma-space joined text for display/export (never truncated).
 * @param {string | string[] | null | undefined} serials
 * @returns {string}
 */
export function formatSerialsInline(serials) {
  return parseSerialInput(serials).serials.join(', ');
}

/**
 * Validate serial numbers for a single line item.
 * Empty serial list is always valid (S/N is optional).
 * @param {object} params
 * @param {string[] | string} [params.serials]
 * @param {string | string[]} [params.rawInput]
 * @param {number | string} params.quantity
 * @param {'draft' | 'submit' | 'pending_approval' | 'completed'} [params.mode='submit']
 */
export function validateLineSerials({ serials, rawInput, quantity, mode = 'submit' } = {}) {
  const resolvedMode = normalizeMode(mode);
  const parsed = rawInput !== undefined ? parseSerialInput(rawInput) : parseSerialInput(serials);
  const qty = normalizeQuantity(quantity);
  const errors = [];
  const warnings = [];

  if (parsed.count === 0) {
    return {
      valid: true,
      mode: resolvedMode,
      serials: parsed.serials,
      uniqueSerials: parsed.uniqueSerials,
      duplicates: parsed.duplicates,
      count: 0,
      uniqueCount: 0,
      quantity: qty,
      error: null,
      warning: null,
      errors,
      warnings,
    };
  }

  if (parsed.duplicates.length > 0) {
    errors.push({
      code: 'duplicate_in_line',
      duplicates: parsed.duplicates,
    });
  }

  if (resolvedMode === 'draft') {
    if (parsed.count > qty) {
      errors.push({
        code: 'count_exceeds_quantity',
        count: parsed.count,
        quantity: qty,
      });
    } else if (parsed.count < qty) {
      warnings.push({
        code: 'incomplete_count',
        count: parsed.count,
        quantity: qty,
      });
    }
  } else if (parsed.count !== qty) {
    errors.push({
      code: 'count_mismatch',
      count: parsed.count,
      quantity: qty,
    });
  }

  return {
    valid: errors.length === 0,
    mode: resolvedMode,
    serials: parsed.serials,
    uniqueSerials: parsed.uniqueSerials,
    duplicates: parsed.duplicates,
    count: parsed.count,
    uniqueCount: parsed.uniqueCount,
    quantity: qty,
    error: errors[0]?.code || null,
    warning: warnings[0]?.code || null,
    errors,
    warnings,
  };
}

function normalizeExistingInStockMap(existingInStockMap) {
  const map = new Map();
  if (!existingInStockMap) return map;

  const addEntry = (rawKey, info) => {
    const key = String(rawKey ?? '').trim().toUpperCase();
    if (!key || map.has(key)) return;
    map.set(key, info && typeof info === 'object' ? info : { serial_number: key });
  };

  if (existingInStockMap instanceof Map) {
    for (const [key, value] of existingInStockMap.entries()) {
      addEntry(key, value);
    }
    return map;
  }

  if (existingInStockMap instanceof Set || Array.isArray(existingInStockMap)) {
    for (const entry of existingInStockMap) {
      if (typeof entry === 'string') {
        addEntry(entry, { serial_number: entry.trim().toUpperCase() });
      } else if (entry && typeof entry === 'object' && entry.serial_number) {
        addEntry(entry.serial_number, entry);
      }
    }
    return map;
  }

  if (typeof existingInStockMap === 'object') {
    for (const [key, value] of Object.entries(existingInStockMap)) {
      if (value) addEntry(key, value);
    }
  }

  return map;
}

function resolveRowSerialSource(row) {
  if (!row || typeof row !== 'object') return '';
  if (row.rawSerialInput !== undefined) return row.rawSerialInput;
  if (Array.isArray(row.stock_in_item_serials) && row.stock_in_item_serials.length > 0) {
    return extractItemSerials(row);
  }
  if (Array.isArray(row.serial_numbers)) {
    // Prefer serial_number textarea when it is explicitly populated and serial_numbers is empty
    if (row.serial_numbers.length === 0 && typeof row.serial_number === 'string' && row.serial_number.trim() !== '') {
      return row.serial_number;
    }
    return row.serial_numbers;
  }
  return row.serial_number ?? '';
}

/**
 * Validate serial numbers across all rows in a stock-in form.
 * Detects per-line count/duplicate issues, cross-row duplicates, and clashes against existing stock.
 * @param {object[]} rows
 * @param {object} [options]
 * @param {'draft' | 'submit' | 'pending_approval' | 'completed'} [options.mode='submit']
 * @param {Map | Set | Array | Record<string, any> | null} [options.existingInStockMap]
 */
export function validateFormSerials(rows = [], { mode = 'submit', existingInStockMap = null } = {}) {
  const resolvedMode = normalizeMode(mode);
  const safeRows = Array.isArray(rows) ? rows : [];
  const inStockMap = normalizeExistingInStockMap(existingInStockMap);

  const errors = [];
  const warnings = [];
  const rowResults = [];
  const allUniqueSerials = [];
  const allUniqueSet = new Set();
  const duplicateSerials = [];
  const duplicateSet = new Set();
  const clashingSerials = [];
  const clashingSet = new Set();
  const clashingDetails = [];
  const rowIndicesBySerial = new Map();

  const addDuplicateSerial = (sn) => {
    if (!duplicateSet.has(sn)) {
      duplicateSet.add(sn);
      duplicateSerials.push(sn);
    }
  };

  safeRows.forEach((row, rowIndex) => {
    const source = resolveRowSerialSource(row);
    const lineResult = validateLineSerials({
      rawInput: source,
      quantity: row?.quantity,
      mode: resolvedMode,
    });

    const enrichedRowResult = {
      rowIndex,
      ...lineResult,
      crossRowDuplicates: [],
      clashingSerials: [],
      clashingDetails: [],
      errors: [...lineResult.errors],
      warnings: [...lineResult.warnings],
    };

    for (const dup of lineResult.duplicates) {
      addDuplicateSerial(dup);
    }

    for (const err of lineResult.errors) {
      errors.push({ ...err, rowIndex });
    }
    for (const warn of lineResult.warnings) {
      warnings.push({ ...warn, rowIndex });
    }

    for (const sn of lineResult.uniqueSerials) {
      if (!allUniqueSet.has(sn)) {
        allUniqueSet.add(sn);
        allUniqueSerials.push(sn);
      }
      if (!rowIndicesBySerial.has(sn)) {
        rowIndicesBySerial.set(sn, []);
      }
      rowIndicesBySerial.get(sn).push(rowIndex);

      if (inStockMap.has(sn)) {
        const existing = inStockMap.get(sn);
        const detail = { serial: sn, rowIndex, existing };
        enrichedRowResult.clashingSerials.push(sn);
        enrichedRowResult.clashingDetails.push(detail);
        clashingDetails.push(detail);
        if (!clashingSet.has(sn)) {
          clashingSet.add(sn);
          clashingSerials.push(sn);
        }
      }
    }

    if (enrichedRowResult.clashingSerials.length > 0) {
      const clashError = {
        code: 'serial_in_stock_conflict',
        rowIndex,
        serials: [...enrichedRowResult.clashingSerials],
        details: [...enrichedRowResult.clashingDetails],
      };
      enrichedRowResult.errors.push(clashError);
      enrichedRowResult.valid = false;
      enrichedRowResult.error = enrichedRowResult.error || clashError.code;
      errors.push(clashError);
    }

    rowResults.push(enrichedRowResult);
  });

  const crossRowByRowIndex = new Map();
  for (const [serial, indices] of rowIndicesBySerial.entries()) {
    if (indices.length > 1) {
      addDuplicateSerial(serial);
      errors.push({
        code: 'duplicate_across_rows',
        serial,
        rowIndices: [...indices],
      });
      for (const idx of indices) {
        if (!crossRowByRowIndex.has(idx)) {
          crossRowByRowIndex.set(idx, []);
        }
        crossRowByRowIndex.get(idx).push({ serial, rowIndices: [...indices] });
      }
    }
  }

  for (const [idx, entries] of crossRowByRowIndex.entries()) {
    const rowRes = rowResults[idx];
    const serials = entries.map((e) => e.serial);
    rowRes.crossRowDuplicates = serials;
    const crossErr = {
      code: 'duplicate_across_rows',
      duplicates: serials,
      rowIndices: Array.from(new Set(entries.flatMap((e) => e.rowIndices))).sort((a, b) => a - b),
    };
    rowRes.errors.push(crossErr);
    rowRes.valid = false;
    rowRes.error = rowRes.error || crossErr.code;
  }

  return {
    valid: errors.length === 0,
    mode: resolvedMode,
    errors,
    warnings,
    rowResults,
    allUniqueSerials,
    duplicateSerials,
    clashingSerials,
    clashingDetails,
  };
}

/**
 * Build a UTF-8 BOM CSV template including an S/N column with a multi-S/N example row.
 * Compatible with both parseDopaStockRows and parseStockRowsWithMapping.
 * @returns {string}
 */
export function buildStockInCsvTemplate() {
  const bom = '\uFEFF';
  const rows = [
    'ลำดับ,Part No.,ประเภท,รายการ,รุ่น/ยี่ห้อ,คลัง Factory C,คลัง EMS (SAP),เบิกใช้งาน,คงเหลือ,S/N,หมายเหตุ',
    '1,0290-0322-1,PARENT,"PMT2 Power Supply 348W,12VDC/29A",PMT-12V350W2BI,3,,,3,"SN-2026-0001, SN-2026-0002, SN-2026-0003",ตัวอย่างระบุหลาย S/N ในแถวเดียว (คั่นด้วยจุลภาคหรือขึ้นบรรทัดใหม่)',
    '2,,PARENT,ตู้ชุดDMO-GW+ขาตั้ง (ตั้งนอกอาคาร),-,7,,,7,,ส่งมอบกรมการปกครอง DMO (S/N ไม่บังคับกรอก)',
    ',,CHILD,    - Support ขายึด SC-489 (2ชุด/1ตู้),-,3,,,3,,',
    ',,CHILD,    - Lightning_arrestor NF-NF,Comsolution,5,,,5,,',
    '3,30207-0024-04412,PARENT,สายอากาศ SC-488-HF1LDF(D00),Sinclar/Base,,2,,2,"ANT-488-001, ANT-488-002",',
    '4,30207-0024-01903,PARENT,"CellFlex cable 1/2"" (500m.)",Comsolution,2317,1000,,3317,,2317 อยู่โรงสีรอขอย้ายเข้า EMS',
  ];
  return `${bom}${rows.join('\n')}\n`;
}
