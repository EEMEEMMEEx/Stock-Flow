import { parseCsvToRows, parseDopaStockRows } from './stock-in-parser.js';
import { formatSerialsMultiline, parseSerialInput } from './stockInSerials.js';

const normalizeText = (value) => String(value ?? '').trim();

const normalizeHeaderToken = (header) =>
  normalizeText(header)
    .toLowerCase()
    .replace(/["'\s*]/g, '');

const normalizeLooseName = (name) =>
  normalizeText(name)
    .toLowerCase()
    .replace(/[\s\-–—_.,/\\()[\]{}:;'"`]+/g, '');

const cleanNumber = (value) => {
  if (value === null || value === undefined || value === '') return 0;
  const cleaned = String(value).replace(/,/g, '').trim();
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const IMPORT_FIELD_SPECS = [
  { key: 'name', required: true },
  { key: 'quantity', required: true },
  { key: 'sku', required: false },
  { key: 'part_number', required: false },
  { key: 'model', required: false },
  { key: 'unit', required: false },
  { key: 'serial_number', required: false },
  { key: 'notes', required: false },
  { key: 'item_type', required: false },
  { key: 'parent_sku', required: false },
  { key: 'unit_price', required: false },
];

const HEADER_MATCHERS = {
  name: (h) =>
    h === 'รายการ' ||
    h === 'ชื่อวัสดุ' ||
    h === 'ชื่อพัสดุ' ||
    h === 'ชื่อสินค้า' ||
    h === 'ชื่อ' ||
    h === 'item_name' ||
    h === 'itemname' ||
    h === 'name' ||
    h === 'material' ||
    h === 'product' ||
    h === 'description' ||
    h.includes('ชื่อรายการ') ||
    h.includes('ชื่อวัสดุ'),
  quantity: (h) =>
    h.includes('คงเหลือ') ||
    h === 'จำนวน' ||
    h === 'จำนวนรับเข้า' ||
    h === 'quantity' ||
    h === 'qty' ||
    h === 'amount' ||
    h === 'count' ||
    h === 'balance' ||
    h === 'remaining',
  sku: (h) =>
    h === 'sku' ||
    h === 'item_code' ||
    h === 'itemcode' ||
    h === 'code' ||
    h.includes('รหัสวัสดุ') ||
    h.includes('รหัสพัสดุ') ||
    h === 'รหัส',
  part_number: (h) =>
    h === 'part_number' ||
    h === 'partnumber' ||
    h === 'part_no' ||
    h === 'partno' ||
    h === 'partno.' ||
    h === 'pn' ||
    h === 'part',
  model: (h) =>
    h === 'model' ||
    h === 'brand' ||
    h === 'spec' ||
    h.includes('รุ่น/ยี่ห้อ') ||
    h.includes('รุ่น') ||
    h.includes('ยี่ห้อ'),
  unit: (h) => h === 'unit' || h === 'uom' || h === 'หน่วย' || h.includes('หน่วยนับ'),
  serial_number: (h) =>
    h === 'serial_number' ||
    h === 'serialnumber' ||
    h === 'serial' ||
    h === 'serialno' ||
    h === 'serialno.' ||
    h === 's/n' ||
    h === 'sn' ||
    h.includes('serial') ||
    h.includes('ซีเรียล'),
  notes: (h) =>
    h === 'notes' ||
    h === 'note' ||
    h === 'remark' ||
    h === 'remarks' ||
    h === 'หมายเหตุ',
  item_type: (h) =>
    h === 'item_type' || h === 'itemtype' || h === 'type' || h.includes('ประเภท'),
  parent_sku: (h) =>
    h === 'parent_sku' || h === 'parentsku' || h === 'parent_id' || h === 'parent',
  unit_price: (h) =>
    h === 'unit_price' ||
    h === 'unitprice' ||
    h === 'price' ||
    h.includes('ราคาต่อหน่วย') ||
    h === 'ราคา',
};

export function columnIndexToLetter(index) {
  let num = index + 1;
  let letters = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    num = Math.floor((num - 1) / 26);
  }
  return letters || 'A';
}

export function decodeCsvArrayBuffer(arrayBuffer) {
  const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);

  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return {
      text: new TextDecoder('utf-8').decode(bytes.subarray(3)),
      encoding: 'utf-8-bom',
    };
  }

  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return {
      text: new TextDecoder('utf-16le').decode(bytes.subarray(2)),
      encoding: 'utf-16le',
    };
  }

  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return {
      text: new TextDecoder('utf-16be').decode(bytes.subarray(2)),
      encoding: 'utf-16be',
    };
  }

  try {
    const utf8Text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text: utf8Text, encoding: 'utf-8' };
  } catch {
    for (const thaiEncoding of ['windows-874', 'tis-620']) {
      try {
        const decoded = new TextDecoder(thaiEncoding).decode(bytes);
        return { text: decoded, encoding: thaiEncoding };
      } catch {
        // Try next encoding when runtime lacks specific label
      }
    }
    return {
      text: new TextDecoder('utf-8').decode(bytes),
      encoding: 'utf-8',
    };
  }
}

export async function parseSpreadsheetArrayBuffer(arrayBuffer, fileName = '') {
  const lowerName = String(fileName || '').toLowerCase();
  const isExcel = lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls');

  if (!isExcel) {
    const { text, encoding } = decodeCsvArrayBuffer(arrayBuffer);
    const rows = parseCsvToRows(text);
    return {
      fileType: 'csv',
      encoding,
      sheetNames: ['CSV'],
      activeSheet: 'CSV',
      sheets: { CSV: rows },
    };
  }

  const XLSX = await import('xlsx');
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });
  const sheetNames = Array.isArray(workbook.SheetNames) ? workbook.SheetNames : [];
  const sheets = {};

  for (const sheetName of sheetNames) {
    const worksheet = workbook.Sheets[sheetName];
    const rawRows = XLSX.utils.sheet_to_json(worksheet, {
      header: 1,
      raw: false,
      defval: '',
    });
    const normalizedRows = rawRows
      .map((row) => (Array.isArray(row) ? row.map((cell) => normalizeText(cell)) : []))
      .filter((row) => row.some((cell) => cell !== ''));
    sheets[sheetName] = normalizedRows;
  }

  const firstNonEmptySheet =
    sheetNames.find((name) => (sheets[name] || []).length > 0) || sheetNames[0] || '';

  return {
    fileType: 'excel',
    encoding: lowerName.endsWith('.xls') ? 'xls' : 'xlsx',
    sheetNames,
    activeSheet: firstNonEmptySheet,
    sheets,
  };
}

export function buildHeadersForRow(rows = [], headerRowIndex = 0) {
  const safeIndex = Math.max(0, Math.min(headerRowIndex, Math.max(0, rows.length - 1)));
  const headerRow = rows[safeIndex] || [];
  const maxCols = rows
    .slice(safeIndex, Math.min(rows.length, safeIndex + 25))
    .reduce((max, r) => Math.max(max, Array.isArray(r) ? r.length : 0), headerRow.length);

  const sampleRow =
    rows.slice(safeIndex + 1).find((r) => Array.isArray(r) && r.some((cell) => normalizeText(cell) !== '')) ||
    [];

  const headers = [];
  const suggestedMapping = {};

  for (let colIdx = 0; colIdx < maxCols; colIdx += 1) {
    const rawHeader = normalizeText(headerRow[colIdx]);
    const letter = columnIndexToLetter(colIdx);
    const label = rawHeader ? `${letter}: ${rawHeader}` : `${letter}: Column ${colIdx + 1}`;
    const sample = normalizeText(sampleRow[colIdx]);
    headers.push({ index: colIdx, label, rawHeader, sample });

    const token = normalizeHeaderToken(rawHeader);
    if (!token) continue;

    for (const [fieldKey, matcher] of Object.entries(HEADER_MATCHERS)) {
      if (suggestedMapping[fieldKey] === undefined && matcher(token)) {
        suggestedMapping[fieldKey] = colIdx;
      }
    }
  }

  return {
    headerRowIndex: safeIndex,
    headers,
    suggestedMapping,
    dataRowCount: Math.max(0, rows.length - safeIndex - 1),
  };
}

export function detectSpreadsheetHeader(rows = []) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      headerRowIndex: 0,
      headers: [],
      suggestedMapping: {},
      dataRowCount: 0,
    };
  }

  const scanLimit = Math.min(rows.length, 15);
  let bestRowIndex = 0;
  let bestScore = -1;

  for (let r = 0; r < scanLimit; r += 1) {
    const row = rows[r] || [];
    let matchedFields = 0;
    let nonEmptyCells = 0;
    const matchedKeys = new Set();

    row.forEach((cell) => {
      const token = normalizeHeaderToken(cell);
      if (!token) return;
      nonEmptyCells += 1;
      for (const [fieldKey, matcher] of Object.entries(HEADER_MATCHERS)) {
        if (!matchedKeys.has(fieldKey) && matcher(token)) {
          matchedKeys.add(fieldKey);
          matchedFields += fieldKey === 'name' || fieldKey === 'quantity' ? 3 : 2;
        }
      }
    });

    const score = matchedFields * 10 + nonEmptyCells;
    if (score > bestScore) {
      bestScore = score;
      bestRowIndex = r;
    }
  }

  return buildHeadersForRow(rows, bestRowIndex);
}

export function parseStockRowsWithMapping(rows = [], { headerRowIndex = 0, mapping = {} } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { items: [], detectedWarehouses: [], totalRows: 0 };
  }

  const getCol = (row, key) => {
    const idx = mapping[key];
    if (idx === undefined || idx === null || idx === '' || Number(idx) < 0) return '';
    const numIdx = Number(idx);
    if (!Number.isInteger(numIdx) || numIdx >= row.length) return '';
    return normalizeText(row[numIdx]);
  };

  const parsedItems = [];
  let lastSeenParent = null;
  let parentSeq = 1;

  for (let i = headerRowIndex + 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (!Array.isArray(row) || row.every((cell) => normalizeText(cell) === '')) continue;

    const rawName = getCol(row, 'name');
    const rawSku = getCol(row, 'sku');
    const rawPart = getCol(row, 'part_number');
    if (!rawName && !rawSku && !rawPart) continue;

    const rawType = getCol(row, 'item_type').toUpperCase();
    const isIndentedChild =
      rawName.startsWith('-') || rawName.startsWith('—') || rawName.includes('   -');
    const isChild = rawType === 'CHILD' || (isIndentedChild && Boolean(lastSeenParent));
    const finalType = isChild ? 'CHILD' : 'PARENT';

    const cleanedName = rawName.replace(/^[\s\-—•]+/, '').trim() || rawSku || rawPart;
    const rawQty = getCol(row, 'quantity');
    const parsedQty = cleanNumber(rawQty);
    const validQty = parsedQty > 0 ? Math.round(parsedQty) : 0;

    const rawModel = getCol(row, 'model');
    const rawUnit = getCol(row, 'unit');
    const rawSerial = getCol(row, 'serial_number');
    const parsedSerials = parseSerialInput(rawSerial === '-' ? '' : rawSerial);
    const rawNotes = getCol(row, 'notes');
    const rawParentSku = getCol(row, 'parent_sku');
    const rawUnitPrice = getCol(row, 'unit_price');

    const effectiveSku = rawSku || rawPart || '';
    const effectiveParentSku =
      finalType === 'CHILD'
        ? rawParentSku || lastSeenParent?.sku || lastSeenParent?.part_number || ''
        : '';

    const itemObj = {
      tempId: `mapped-${i}-${effectiveSku || cleanedName}`,
      no: finalType === 'PARENT' ? parentSeq++ : null,
      item_type: finalType,
      sku: effectiveSku,
      parent_sku: effectiveParentSku,
      name: cleanedName,
      raw_name: rawName || cleanedName,
      model: rawModel === '-' ? '' : rawModel,
      unit: rawUnit === '-' ? '' : rawUnit,
      quantity: validQty,
      original_qty: validQty,
      warehouse_quantities: {},
      serial_numbers: parsedSerials.serials,
      serial_number: formatSerialsMultiline(parsedSerials.serials),
      part_number: rawPart,
      notes: rawNotes,
      unit_price: rawUnitPrice ? Math.max(0, cleanNumber(rawUnitPrice)) : 0,
    };

    if (finalType === 'PARENT') {
      lastSeenParent = itemObj;
    }

    parsedItems.push(itemObj);
  }

  return {
    items: parsedItems,
    detectedWarehouses: [],
    totalRows: parsedItems.length,
  };
}

export function parseSheetWithAutoOrMapping(rows = []) {
  const autoResult = parseDopaStockRows(rows);
  const headerInfo = detectSpreadsheetHeader(rows);
  const hasDopaSignals =
    autoResult.detectedWarehouses.length > 0 ||
    (autoResult.items.length > 0 &&
      headerInfo.suggestedMapping.name !== undefined &&
      headerInfo.suggestedMapping.quantity !== undefined);

  if (autoResult.items.length > 0 && hasDopaSignals) {
    return {
      mode: 'auto',
      autoResult,
      headerInfo,
    };
  }

  return {
    mode: 'custom',
    autoResult,
    headerInfo,
  };
}

export function annotateItemsWithMasterMatch(importItems = [], masterItems = []) {
  const bySku = new Map();
  const byName = new Map();
  const byLooseName = new Map();

  for (const item of masterItems || []) {
    if (!item?.id) continue;
    const skuKey = normalizeText(item.sku).toLowerCase();
    const nameKey = normalizeText(item.name).toLowerCase();
    const looseKey = normalizeLooseName(item.name);

    if (skuKey && !bySku.has(skuKey)) bySku.set(skuKey, item);
    if (nameKey && !byName.has(nameKey)) byName.set(nameKey, item);
    if (looseKey && !byLooseName.has(looseKey)) byLooseName.set(looseKey, item);
  }

  let matchedBySku = 0;
  let matchedByName = 0;
  let newCount = 0;
  let similarWarningCount = 0;

  const annotated = (importItems || []).map((row) => {
    const skuKey = normalizeText(row?.sku).toLowerCase();
    const nameKey = normalizeText(row?.name).toLowerCase();
    const looseKey = normalizeLooseName(row?.name);

    let matchedItem = null;
    let matchBy = null;

    if (skuKey && bySku.has(skuKey)) {
      matchedItem = bySku.get(skuKey);
      matchBy = 'sku';
      matchedBySku += 1;
    } else if (nameKey && byName.has(nameKey)) {
      matchedItem = byName.get(nameKey);
      matchBy = 'name';
      matchedByName += 1;
    } else {
      newCount += 1;
    }

    let similarItem = null;
    if (!matchedItem && looseKey && byLooseName.has(looseKey)) {
      similarItem = byLooseName.get(looseKey);
      similarWarningCount += 1;
    }

    return {
      ...row,
      item_id: matchedItem?.id || null,
      match_status: matchedItem ? 'matched' : 'new',
      match_by: matchBy,
      matched_item: matchedItem
        ? {
            id: matchedItem.id,
            name: matchedItem.name,
            sku: matchedItem.sku || null,
            model: matchedItem.model || null,
            unit: matchedItem.unit || null,
          }
        : null,
      similar_item: similarItem
        ? {
            id: similarItem.id,
            name: similarItem.name,
            sku: similarItem.sku || null,
          }
        : null,
    };
  });

  return {
    items: annotated,
    summary: {
      total: annotated.length,
      matched: matchedBySku + matchedByName,
      matchedBySku,
      matchedByName,
      newCount,
      similarWarningCount,
    },
  };
}
