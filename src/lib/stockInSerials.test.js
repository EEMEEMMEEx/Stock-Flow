import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildStockInCsvTemplate,
  extractItemSerials,
  formatSerialsInline,
  formatSerialsMultiline,
  parseSerialInput,
  validateFormSerials,
  validateLineSerials,
} from './stockInSerials.js';
import { buildStockInPayload } from './stockInSubmission.js';
import { parseCsvToRows, parseDopaStockRows } from './stock-in-parser.js';
import { detectSpreadsheetHeader, parseStockRowsWithMapping } from './stockInImport.js';

const ELEVEN_REAL_SERIALS = [
  'P612350BR0253401A8G',
  'P612350BR0253401AAG',
  'P612350BR0253401ABG',
  'P612350BR0253401AEG',
  'P612350BR0253401AFG',
  'P612350BR0253401AHG',
  'P612350BR0253401AJG',
  'P612350BR0253401AKG',
  'P612350BR0253401ALG',
  'P612350BR0253401AMG',
  'P612350BR0253401APG',
];

test('parseSerialInput parses mixed delimiters, trims, uppercases, drops blanks, and detects duplicates', () => {
  const bulk = ' sn-001, sn-002\r\n  SN-003 ; sn-004\tsn-005   sn-001 \n\n , ; sn-002 ';
  const parsed = parseSerialInput(bulk);

  assert.deepEqual(parsed.rawTokens, [
    'sn-001',
    'sn-002',
    'SN-003',
    'sn-004',
    'sn-005',
    'sn-001',
    'sn-002',
  ]);
  assert.deepEqual(parsed.serials, [
    'SN-001',
    'SN-002',
    'SN-003',
    'SN-004',
    'SN-005',
    'SN-001',
    'SN-002',
  ]);
  assert.deepEqual(parsed.uniqueSerials, ['SN-001', 'SN-002', 'SN-003', 'SN-004', 'SN-005']);
  assert.deepEqual(parsed.duplicates, ['SN-001', 'SN-002']);
  assert.equal(parsed.count, 7);
  assert.equal(parsed.uniqueCount, 5);

  const fromArray = parseSerialInput(['  ab-1 ', '', '   ', 'ab-2, ab-3', 'AB-1']);
  assert.deepEqual(fromArray.serials, ['AB-1', 'AB-2', 'AB-3', 'AB-1']);
  assert.deepEqual(fromArray.uniqueSerials, ['AB-1', 'AB-2', 'AB-3']);
  assert.deepEqual(fromArray.duplicates, ['AB-1']);

  assert.deepEqual(parseSerialInput(null), {
    rawTokens: [],
    serials: [],
    uniqueSerials: [],
    duplicates: [],
    count: 0,
    uniqueCount: 0,
  });
});

test('extractItemSerials supports stock_in_item_serials sorted by seq_no, serial_numbers array, and legacy serial_number', () => {
  const fromRelation = extractItemSerials({
    serial_number: 'LEGACY-IGNORED',
    stock_in_item_serials: [
      { seq_no: 3, serial_number: 'sn-3' },
      { seq_no: 1, serial_number: ' sn-1 ' },
      { seq_no: 2, serial_number: 'SN-2' },
    ],
  });
  assert.deepEqual(fromRelation, ['SN-1', 'SN-2', 'SN-3']);

  const fromArrayFallback = extractItemSerials({
    stock_in_item_serials: [],
    serial_numbers: ['sn-a', 'sn-b'],
    serial_number: 'OLD-1',
  });
  assert.deepEqual(fromArrayFallback, ['SN-A', 'SN-B']);

  const fromLegacySingle = extractItemSerials({
    stock_in_item_serials: [],
    serial_number: '  sn-998877  ',
  });
  assert.deepEqual(fromLegacySingle, ['SN-998877']);

  const fromLegacyMulti = extractItemSerials({
    serial_number: 'sn-10, sn-11; sn-12',
  });
  assert.deepEqual(fromLegacyMulti, ['SN-10', 'SN-11', 'SN-12']);

  assert.deepEqual(extractItemSerials({}), []);
  assert.deepEqual(extractItemSerials(null), []);
});

test('formatSerialsMultiline and formatSerialsInline format all serials without truncation', () => {
  const multiline = formatSerialsMultiline(ELEVEN_REAL_SERIALS);
  assert.equal(multiline.split('\n').length, 11);
  assert.equal(multiline.split('\n')[0], ELEVEN_REAL_SERIALS[0]);
  assert.equal(multiline.split('\n')[10], ELEVEN_REAL_SERIALS[10]);

  const inline = formatSerialsInline(ELEVEN_REAL_SERIALS);
  assert.equal(inline, ELEVEN_REAL_SERIALS.join(', '));
  for (const sn of ELEVEN_REAL_SERIALS) {
    assert.ok(inline.includes(sn));
  }
  assert.equal(formatSerialsMultiline([]), '');
  assert.equal(formatSerialsInline(null), '');
});

test('validateLineSerials enforces optional empty, draft warning/block, submit exact count, and in-line duplicates', () => {
  const emptySubmit = validateLineSerials({ rawInput: '   \n  ', quantity: 11, mode: 'submit' });
  assert.equal(emptySubmit.valid, true);
  assert.equal(emptySubmit.error, null);
  assert.equal(emptySubmit.warning, null);

  const emptyDraft = validateLineSerials({ serials: [], quantity: 11, mode: 'draft' });
  assert.equal(emptyDraft.valid, true);
  assert.equal(emptyDraft.warning, null);

  const draftPartial = validateLineSerials({
    serials: ELEVEN_REAL_SERIALS.slice(0, 5),
    quantity: 11,
    mode: 'draft',
  });
  assert.equal(draftPartial.valid, true);
  assert.equal(draftPartial.error, null);
  assert.equal(draftPartial.warning, 'incomplete_count');
  assert.deepEqual(draftPartial.warnings, [{ code: 'incomplete_count', count: 5, quantity: 11 }]);

  const draftExceeds = validateLineSerials({
    serials: [...ELEVEN_REAL_SERIALS, 'EXTRA-12'],
    quantity: 11,
    mode: 'draft',
  });
  assert.equal(draftExceeds.valid, false);
  assert.equal(draftExceeds.error, 'count_exceeds_quantity');
  assert.deepEqual(draftExceeds.errors, [{ code: 'count_exceeds_quantity', count: 12, quantity: 11 }]);

  const submitUnder = validateLineSerials({
    serials: ELEVEN_REAL_SERIALS.slice(0, 10),
    quantity: 11,
    mode: 'submit',
  });
  assert.equal(submitUnder.valid, false);
  assert.equal(submitUnder.error, 'count_mismatch');
  assert.deepEqual(submitUnder.errors, [{ code: 'count_mismatch', count: 10, quantity: 11 }]);

  const submitOver = validateLineSerials({
    serials: [...ELEVEN_REAL_SERIALS, 'EXTRA-12'],
    quantity: 11,
    mode: 'completed',
  });
  assert.equal(submitOver.valid, false);
  assert.equal(submitOver.error, 'count_mismatch');

  const submitExact = validateLineSerials({
    serials: ELEVEN_REAL_SERIALS,
    quantity: 11,
    mode: 'pending_approval',
  });
  assert.equal(submitExact.valid, true);
  assert.equal(submitExact.count, 11);

  const inLineDup = validateLineSerials({
    rawInput: 'sn-1\nsn-2\nSN-1',
    quantity: 3,
    mode: 'draft',
  });
  assert.equal(inLineDup.valid, false);
  assert.equal(inLineDup.error, 'duplicate_in_line');
  assert.deepEqual(inLineDup.duplicates, ['SN-1']);
});

test('validateFormSerials detects cross-row duplicates and existing-in-stock clashes', () => {
  const rows = [
    { name: 'PSU A', quantity: 2, serial_number: 'sn-100\nsn-200' },
    { name: 'PSU B', quantity: 2, serial_number: 'SN-200\nSN-300' },
    { name: 'Cable', quantity: 5, serial_number: '' },
  ];

  const existingClashes = [
    {
      serial_number: 'sn-100',
      order_id: 'ord-existing-1',
      order_status: 'completed',
      item_name: 'Old PSU',
      project_name: 'คลังหลัก',
    },
    {
      serial_number: 'SN-300',
      order_id: 'ord-existing-2',
      order_status: 'pending_approval',
      item_name: 'Pending PSU',
      project_name: 'คลังหลัก',
    },
  ];

  const result = validateFormSerials(rows, {
    mode: 'submit',
    existingInStockMap: existingClashes,
  });

  assert.equal(result.valid, false);
  assert.deepEqual(result.allUniqueSerials, ['SN-100', 'SN-200', 'SN-300']);
  assert.deepEqual(result.duplicateSerials, ['SN-200']);
  assert.deepEqual(result.clashingSerials, ['SN-100', 'SN-300']);
  assert.equal(result.clashingDetails.length, 2);
  assert.equal(result.rowResults[0].valid, false);
  assert.deepEqual(result.rowResults[0].crossRowDuplicates, ['SN-200']);
  assert.deepEqual(result.rowResults[0].clashingSerials, ['SN-100']);
  assert.equal(result.rowResults[1].valid, false);
  assert.deepEqual(result.rowResults[1].crossRowDuplicates, ['SN-200']);
  assert.deepEqual(result.rowResults[1].clashingSerials, ['SN-300']);
  assert.equal(result.rowResults[2].valid, true);

  const setResult = validateFormSerials(
    [{ name: 'PSU', quantity: 1, serial_number: 'SN-999' }],
    { mode: 'draft', existingInStockMap: new Set(['sn-999']) }
  );
  assert.equal(setResult.valid, false);
  assert.deepEqual(setResult.clashingSerials, ['SN-999']);

  const mapResult = validateFormSerials(
    [{ name: 'PSU', quantity: 1, serial_number: 'SN-888' }],
    { mode: 'draft', existingInStockMap: new Map([['SN-888', { order_id: 'ord-x' }]]) }
  );
  assert.equal(mapResult.valid, false);
  assert.deepEqual(mapResult.clashingSerials, ['SN-888']);
});

test('draft save and reload roundtrip preserves all 11 real S/Ns in exact order', () => {
  const formRows = [
    {
      item_id: '2efc7134-439b-4a19-b90d-6c540d07379c',
      name: 'PMT2 Power Supply 348W,12VDC/29A',
      sku: '0290-0322-1',
      model: 'PMT-12V350W2BI',
      unit: 'ชิ้น',
      quantity: 11,
      serial_number: ELEVEN_REAL_SERIALS.join('\n').toLowerCase(),
    },
  ];

  const formCheck = validateFormSerials(formRows, { mode: 'draft' });
  assert.equal(formCheck.valid, true);
  assert.equal(formCheck.warnings.length, 0);

  const payload = buildStockInPayload(formRows);
  assert.equal(payload.valid, true);
  assert.deepEqual(payload.items[0].serial_numbers, ELEVEN_REAL_SERIALS);
  assert.equal(payload.items[0].serial_number, ELEVEN_REAL_SERIALS.join(', '));

  const simulatedDbRow = {
    ...payload.items[0],
    stock_in_item_serials: payload.items[0].serial_numbers
      .map((sn, idx) => ({ id: `ser-${idx + 1}`, seq_no: idx + 1, serial_number: sn }))
      .reverse(),
  };

  const reloadedSerials = extractItemSerials(simulatedDbRow);
  assert.deepEqual(reloadedSerials, ELEVEN_REAL_SERIALS);
  const reloadedTextarea = formatSerialsMultiline(reloadedSerials);
  assert.deepEqual(parseSerialInput(reloadedTextarea).serials, ELEVEN_REAL_SERIALS);
});

test('buildStockInCsvTemplate produces UTF-8 BOM CSV compatible with both DOPA and custom mapping parsers', () => {
  const csv = buildStockInCsvTemplate();
  assert.ok(csv.startsWith('\uFEFF'));

  const rawRows = parseCsvToRows(csv);
  assert.ok(rawRows.length >= 4);

  const dopaResult = parseDopaStockRows(rawRows);
  assert.ok(dopaResult.items.length >= 4);
  const multiSnItem = dopaResult.items[0];
  assert.equal(multiSnItem.quantity, 3);
  assert.deepEqual(multiSnItem.serial_numbers, ['SN-2026-0001', 'SN-2026-0002', 'SN-2026-0003']);
  assert.equal(multiSnItem.serial_number, 'SN-2026-0001\nSN-2026-0002\nSN-2026-0003');

  const headerInfo = detectSpreadsheetHeader(rawRows);
  assert.notEqual(headerInfo.suggestedMapping.serial_number, undefined);
  const mappedResult = parseStockRowsWithMapping(rawRows, {
    headerRowIndex: headerInfo.headerRowIndex,
    mapping: headerInfo.suggestedMapping,
  });
  assert.deepEqual(mappedResult.items[0].serial_numbers, ['SN-2026-0001', 'SN-2026-0002', 'SN-2026-0003']);
  assert.equal(mappedResult.items[0].quantity, 3);
});
