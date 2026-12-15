import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';

import {
  annotateItemsWithMasterMatch,
  columnIndexToLetter,
  decodeCsvArrayBuffer,
  detectSpreadsheetHeader,
  parseSheetWithAutoOrMapping,
  parseSpreadsheetArrayBuffer,
  parseStockRowsWithMapping,
} from './stockInImport.js';
import {
  filterAndAggregateWarehouseItems,
  matchLocationToWarehouseColumn,
  matchWarehouseToProject,
  normalizeWarehouseLabel,
  resolveWarehouseImportSelection,
} from './stock-in-parser.js';

test('decodeCsvArrayBuffer handles UTF-8 BOM, plain UTF-8, and Windows-874 Thai CSV bytes', () => {
  const utf8WithBom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('รายการ,จำนวน\nสายอากาศ,5')]);
  const bomResult = decodeCsvArrayBuffer(utf8WithBom.buffer);
  assert.equal(bomResult.encoding, 'utf-8-bom');
  assert.equal(bomResult.text, 'รายการ,จำนวน\nสายอากาศ,5');

  const plainUtf8 = new TextEncoder().encode('รายการ,จำนวน\nสวิตช์,3');
  const utf8Result = decodeCsvArrayBuffer(plainUtf8.buffer);
  assert.equal(utf8Result.encoding, 'utf-8');
  assert.equal(utf8Result.text, 'รายการ,จำนวน\nสวิตช์,3');

  // Windows-874 / TIS-620 bytes for "สาย,10" (ส=0xCA, า=0xD2, ย=0xC2)
  const tis620Bytes = new Uint8Array([0xca, 0xd2, 0xc2, 0x2c, 0x31, 0x30]);
  const thaiResult = decodeCsvArrayBuffer(tis620Bytes.buffer);
  assert.ok(['windows-874', 'tis-620'].includes(thaiResult.encoding));
  assert.equal(thaiResult.text, 'สาย,10');
});

test('parseSpreadsheetArrayBuffer reads multi-sheet .xlsx files with Thai text cleanly', async () => {
  const wb = XLSX.utils.book_new();
  const sheet1 = XLSX.utils.aoa_to_sheet([
    ['ลำดับ', 'Part No.', '', 'รายการ', 'รุ่น/ยี่ห้อ', 'คลัง Factory C', 'คงเหลือ', 'หมายเหตุ'],
    ['1', 'PN-100', 'PARENT', 'ตู้ชุด DMO', 'Comsolution', '4', '4', 'รับเข้าล็อตแรก'],
  ]);
  const sheet2 = XLSX.utils.aoa_to_sheet([
    ['รหัสพัสดุ', 'ชื่อสินค้า', 'จำนวนรับเข้า', 'หน่วย'],
    ['CAB-01', 'สายแลน Cat6', '25', 'กล่อง'],
  ]);
  XLSX.utils.book_append_sheet(wb, sheet1, 'DOPA');
  XLSX.utils.book_append_sheet(wb, sheet2, 'ERP_Export');

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const parsed = await parseSpreadsheetArrayBuffer(out, 'warehouse_import.xlsx');

  assert.equal(parsed.fileType, 'excel');
  assert.equal(parsed.encoding, 'xlsx');
  assert.deepEqual(parsed.sheetNames, ['DOPA', 'ERP_Export']);
  assert.equal(parsed.activeSheet, 'DOPA');
  assert.equal(parsed.sheets.DOPA.length, 2);
  assert.equal(parsed.sheets.ERP_Export[1][1], 'สายแลน Cat6');
});

test('detectSpreadsheetHeader and parseStockRowsWithMapping handle non-DOPA ERP exports', () => {
  const rows = [
    ['รายงานรับเข้าคลังสินค้า ประจำเดือน'],
    ['รหัสพัสดุ', 'ชื่อสินค้า', 'รุ่น', 'จำนวนรับเข้า', 'หน่วย', 'S/N', 'หมายเหตุ'],
    ['NET-01', 'Switch 24-Port', 'Cisco SG350', '12', 'เครื่อง', 'SN-001', 'ล็อตใหม่'],
    ['NET-02', 'Patch Cord 2m', '-', '50', 'เส้น', '', ''],
  ];

  const headerInfo = detectSpreadsheetHeader(rows);
  assert.equal(headerInfo.headerRowIndex, 1);
  assert.equal(headerInfo.suggestedMapping.sku, 0);
  assert.equal(headerInfo.suggestedMapping.name, 1);
  assert.equal(headerInfo.suggestedMapping.model, 2);
  assert.equal(headerInfo.suggestedMapping.quantity, 3);
  assert.equal(headerInfo.suggestedMapping.unit, 4);
  assert.equal(headerInfo.suggestedMapping.serial_number, 5);
  assert.equal(headerInfo.suggestedMapping.notes, 6);
  assert.equal(columnIndexToLetter(0), 'A');
  assert.equal(columnIndexToLetter(26), 'AA');

  const mapped = parseStockRowsWithMapping(rows, {
    headerRowIndex: headerInfo.headerRowIndex,
    mapping: headerInfo.suggestedMapping,
  });

  assert.equal(mapped.items.length, 2);
  assert.equal(mapped.items[0].sku, 'NET-01');
  assert.equal(mapped.items[0].name, 'Switch 24-Port');
  assert.equal(mapped.items[0].quantity, 12);
  assert.equal(mapped.items[0].unit, 'เครื่อง');
  assert.equal(mapped.items[0].serial_number, 'SN-001');
  assert.equal(mapped.items[1].model, '');
});

test('parseSheetWithAutoOrMapping selects auto for DOPA multi-warehouse and custom for generic sheets', () => {
  const dopaRows = [
    ['ลำดับ', 'Part No.', '', 'รายการ', 'รุ่น/ยี่ห้อ', 'คลัง Factory C', 'คงเหลือ'],
    ['1', 'PN-1', 'PARENT', 'สายอากาศ', 'Sinclar', '6', '6'],
  ];
  assert.equal(parseSheetWithAutoOrMapping(dopaRows).mode, 'auto');

  const genericRows = [
    ['ColA', 'ColB', 'ColC'],
    ['ABC-1', 'Widget Alpha', '10'],
  ];
  assert.equal(parseSheetWithAutoOrMapping(genericRows).mode, 'custom');
});

test('annotateItemsWithMasterMatch flags matched SKU, matched name, new items, and similar-name warnings', () => {
  const masterItems = [
    { id: 'id-1', sku: 'SKU-100', name: 'Fiber Cable 100m', model: 'FC100', unit: 'ม้วน' },
    { id: 'id-2', sku: null, name: 'RJ45 Connector', model: 'AMP', unit: 'ชิ้น' },
  ];

  const importRows = [
    { sku: 'sku-100', name: 'Different Label Same SKU', quantity: 2 },
    { sku: 'NEW-SKU', name: '  rj45 connector ', quantity: 10 },
    { sku: 'NEW-2', name: 'Fiber-Cable-100m', quantity: 5 },
    { sku: 'BRAND-NEW', name: 'Solar Inverter 5kW', quantity: 1 },
  ];

  const { items, summary } = annotateItemsWithMasterMatch(importRows, masterItems);

  assert.equal(summary.total, 4);
  assert.equal(summary.matched, 2);
  assert.equal(summary.matchedBySku, 1);
  assert.equal(summary.matchedByName, 1);
  assert.equal(summary.newCount, 2);
  assert.equal(summary.similarWarningCount, 1);

  assert.equal(items[0].match_status, 'matched');
  assert.equal(items[0].match_by, 'sku');
  assert.equal(items[0].item_id, 'id-1');

  assert.equal(items[1].match_status, 'matched');
  assert.equal(items[1].match_by, 'name');
  assert.equal(items[1].item_id, 'id-2');

  assert.equal(items[2].match_status, 'new');
  assert.equal(items[2].item_id, null);
  assert.equal(items[2].similar_item?.id, 'id-1');

  assert.equal(items[3].match_status, 'new');
  assert.equal(items[3].similar_item, null);
});

test('multi-S/N CSV & Excel rows parse cleanly in both auto-detection and custom mapping modes', async () => {
  const csvText =
    'ลำดับ,Part No.,ประเภท,รายการ,รุ่น/ยี่ห้อ,คลัง Factory C,คงเหลือ,S/N,หมายเหตุ\n' +
    '1,0290-0322-1,PARENT,"PMT2 Power Supply",PMT-12V350W2BI,3,3,"p612350br0253401a8g, p612350br0253401aag; p612350br0253401abg",Batch A\n' +
    '2,0290-0322-2,PARENT,"Single S/N Item",M-1,1,1,sn-single-01,\n' +
    '3,0290-0322-3,PARENT,"No S/N Item",M-2,5,5,-,Optional\n';

  const csvParsed = await parseSpreadsheetArrayBuffer(new TextEncoder().encode(csvText).buffer, 'multi.csv');
  const auto = parseSheetWithAutoOrMapping(csvParsed.sheets.CSV);
  assert.equal(auto.mode, 'auto');
  assert.equal(auto.autoResult.items.length, 3);
  assert.deepEqual(auto.autoResult.items[0].serial_numbers, [
    'P612350BR0253401A8G',
    'P612350BR0253401AAG',
    'P612350BR0253401ABG',
  ]);
  assert.equal(
    auto.autoResult.items[0].serial_number,
    'P612350BR0253401A8G\nP612350BR0253401AAG\nP612350BR0253401ABG'
  );
  assert.deepEqual(auto.autoResult.items[1].serial_numbers, ['SN-SINGLE-01']);
  assert.equal(auto.autoResult.items[1].serial_number, 'SN-SINGLE-01');
  assert.deepEqual(auto.autoResult.items[2].serial_numbers, []);
  assert.equal(auto.autoResult.items[2].serial_number, '');

  const wb = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ['SKU', 'Name', 'Qty', 'Serial Numbers'],
    ['PSU-1', 'Power Supply', '3', 'sn-x1\nsn-x2   sn-x3'],
    ['CBL-1', 'Single Serial Cable', '1', 'sn-only-1'],
  ]);
  XLSX.utils.book_append_sheet(wb, sheet, 'Sheet1');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const xlsxParsed = await parseSpreadsheetArrayBuffer(buf, 'multi.xlsx');
  const headerInfo = detectSpreadsheetHeader(xlsxParsed.sheets.Sheet1);
  const mapped = parseStockRowsWithMapping(xlsxParsed.sheets.Sheet1, {
    headerRowIndex: headerInfo.headerRowIndex,
    mapping: headerInfo.suggestedMapping,
  });

  assert.deepEqual(mapped.items[0].serial_numbers, ['SN-X1', 'SN-X2', 'SN-X3']);
  assert.equal(mapped.items[0].serial_number, 'SN-X1\nSN-X2\nSN-X3');
  assert.deepEqual(mapped.items[1].serial_numbers, ['SN-ONLY-1']);
  assert.equal(mapped.items[1].serial_number, 'SN-ONLY-1');
});

const DOPA_EMS_CSV =
  'ลำดับ,Part No.,ประเภท,รายการ,รุ่น/ยี่ห้อ,คลัง EMS,เบิกใช้งาน,คงเหลือ,S/N,หมายเหตุ\n' +
  '1,,PARENT,ขา L บาร์กราวด์ 4 ช่อง,-,1,,1,,\n';

const IMPORT_PROJECTS = [
  { id: 'proj-pawn', name: 'DOPA-DTRS | USO-SHF', project_code: '20317-9999, 25310-9999', location: 'ตึกโรงรับจำนำ' },
  { id: 'proj-ems-sap', name: 'DOPA-DTRS | USO-SHF', project_code: '20317-9999, 25310-9999', location: 'คลัง EMS (SAP)' },
  { id: 'proj-ems', name: 'DOPA-DTRS | USO-SHF', project_code: '20317-9999, 25310-9999', location: 'คลัง EMS' },
  { id: 'proj-forth', name: 'DOPA-DTRS | USO-SHF', project_code: '20317-9999, 25310-9999', location: 'คลัง Forth ชั้น 3' },
  { id: 'proj-factory', name: 'DOPA-DTRS | USO-SHF', project_code: '20317-9999, 25310-9999', location: 'คลัง Factory C' },
];

test('matchWarehouseToProject follows exact -> normalized -> partial and never maps คลัง EMS to คลัง EMS (SAP)', () => {
  const exact = matchWarehouseToProject('คลัง EMS', IMPORT_PROJECTS);
  assert.equal(exact?.project.id, 'proj-ems');
  assert.equal(exact?.matchType, 'exact');

  // Exact location name wins even when a code-prefixed normalized candidate appears first.
  const exactPreferred = matchWarehouseToProject('คลัง EMS', [
    { id: 'prefixed', location: '[20317-9999, 25310-9999] คลัง EMS', project_code: '20317-9999, 25310-9999' },
    { id: 'exact', location: 'คลัง EMS', project_code: '20317-9999, 25310-9999' },
  ]);
  assert.equal(exactPreferred?.project.id, 'exact');
  assert.equal(exactPreferred?.matchType, 'exact');

  // Normalized: trim, case-insensitive, collapse whitespace, project-code prefix stripped.
  assert.equal(normalizeWarehouseLabel('  [20317-9999, 25310-9999]   คลัง   ems  '), 'คลัง ems');
  assert.equal(
    normalizeWarehouseLabel('20317-9999, 25310-9999 — คลัง EMS', '20317-9999, 25310-9999'),
    'คลัง ems'
  );
  assert.equal(matchWarehouseToProject('  คลัง   EMS  ', IMPORT_PROJECTS)?.project.id, 'proj-ems');
  assert.equal(matchWarehouseToProject('  คลัง   EMS  ', IMPORT_PROJECTS)?.matchType, 'normalized');
  assert.equal(matchWarehouseToProject('คลัง ems', IMPORT_PROJECTS)?.matchType, 'normalized');
  assert.equal(
    matchWarehouseToProject('คลัง EMS', [
      { id: 'prefixed', location: '[20317-9999, 25310-9999] คลัง EMS', project_code: '20317-9999, 25310-9999' },
    ])?.matchType,
    'normalized'
  );
  assert.equal(
    matchWarehouseToProject('20317-9999, 25310-9999 — คลัง EMS', [
      { id: 'plain', location: 'คลัง EMS', project_code: '20317-9999, 25310-9999' },
    ])?.project.id,
    'plain'
  );

  // Partial: generic warehouse prefix difference / safe containment only.
  const partial = matchWarehouseToProject('EMS', IMPORT_PROJECTS);
  assert.equal(partial?.project.id, 'proj-ems');
  assert.equal(partial?.matchType, 'partial');
  assert.equal(matchWarehouseToProject('โรงรับจำนำ', IMPORT_PROJECTS)?.project.id, 'proj-pawn');
  assert.equal(matchWarehouseToProject('โรงงาน C', IMPORT_PROJECTS)?.project.id, 'proj-factory');
  assert.equal(matchWarehouseToProject('Forth ชั้น 3', IMPORT_PROJECTS)?.project.id, 'proj-forth');
  assert.equal(matchWarehouseToProject('Forth ชั้น 3', IMPORT_PROJECTS)?.matchType, 'partial');
  // A bare base name must not select a different branch that adds a suffix.
  assert.equal(matchWarehouseToProject('Forth', IMPORT_PROJECTS), null);
  assert.equal(matchWarehouseToProject('EMS', [{ id: 'ems2', location: 'คลัง EMS 2' }]), null);
  assert.equal(matchWarehouseToProject('EMS', [{ id: 'ems-sap', location: 'คลัง EMS SAP' }]), null);
  assert.equal(matchWarehouseToProject('EMS', [{ id: 'ems-floor', location: 'คลัง EMS ชั้น 2' }]), null);
  assert.equal(
    matchLocationToWarehouseColumn('ตึก Forth (โรงรับจำนำ)', ['คลัง Forth ชั้น 3', 'ตึกโรงรับจำนำ']),
    'ตึกโรงรับจำนำ'
  );
  // Thai/Latin aliases that the previous keyword matcher supported stay usable.
  assert.equal(
    matchLocationToWarehouseColumn('คลัง ฟอร์ท ชั้น 3', ['คลัง Forth ชั้น 3']),
    'คลัง Forth ชั้น 3'
  );
  assert.equal(
    matchLocationToWarehouseColumn('อีเอ็มเอส', ['คลัง EMS (SAP)', 'คลัง EMS']),
    'คลัง EMS'
  );
  assert.equal(matchLocationToWarehouseColumn('Pawnshop', ['ตึกโรงรับจำนำ']), 'ตึกโรงรับจำนำ');
  assert.equal(matchLocationToWarehouseColumn('FactoryC', ['คลัง Factory C']), 'คลัง Factory C');

  // Distinct branch: never fall back from คลัง EMS to คลัง EMS (SAP).
  const sapOnly = [IMPORT_PROJECTS[1]];
  assert.equal(matchWarehouseToProject('คลัง EMS', sapOnly), null);
  assert.equal(matchWarehouseToProject('EMS', sapOnly), null);
  assert.equal(matchLocationToWarehouseColumn('คลัง EMS', ['คลัง EMS (SAP)']), null);
  assert.equal(
    matchLocationToWarehouseColumn('คลัง EMS', ['คลัง EMS (SAP)', 'คลัง EMS'], '20317-9999, 25310-9999'),
    'คลัง EMS'
  );
});

test('resolveWarehouseImportSelection auto-selects คลัง EMS from the real DOPA template and keeps totals', async () => {
  const parsed = await parseSpreadsheetArrayBuffer(new TextEncoder().encode(DOPA_EMS_CSV).buffer, 'DOPA_USO_Equipment_Template(1).csv');
  const auto = parseSheetWithAutoOrMapping(parsed.sheets.CSV);
  assert.equal(auto.mode, 'auto');
  assert.deepEqual(auto.autoResult.detectedWarehouses, ['คลัง EMS']);
  assert.equal(auto.autoResult.items.length, 1);

  const selection = resolveWarehouseImportSelection({
    detectedWarehouses: auto.autoResult.detectedWarehouses,
    items: auto.autoResult.items,
    projects: IMPORT_PROJECTS,
    fallbackProjectId: 'proj-pawn',
  });

  assert.equal(selection.status, 'matched');
  assert.equal(selection.selectedProjectId, 'proj-ems');
  assert.equal(selection.selectedQtySource, 'คลัง EMS');
  assert.equal(selection.matchType, 'exact');
  assert.deepEqual(selection.unmatchedWarehouses, []);

  // A matched warehouse whose rows are all zero must not produce an empty preview.
  const zeroRowSelection = resolveWarehouseImportSelection({
    detectedWarehouses: ['คลัง EMS'],
    items: [{ warehouse_quantities: { 'คลัง EMS': 0 }, original_qty: 5, quantity: 5 }],
    projects: IMPORT_PROJECTS,
    fallbackProjectId: 'proj-pawn',
  });
  assert.equal(zeroRowSelection.status, 'matched');
  assert.equal(zeroRowSelection.selectedProjectId, 'proj-ems');
  assert.equal(zeroRowSelection.selectedWarehouse, 'คลัง EMS');
  assert.equal(zeroRowSelection.selectedQtySource, 'คงเหลือ');

  const emsItems = filterAndAggregateWarehouseItems(auto.autoResult.items, selection.selectedQtySource, {
    filterZeroQty: true,
  });
  assert.equal(emsItems.length, 1);
  assert.equal(emsItems[0].quantity, 1);
  assert.equal(emsItems.reduce((sum, item) => sum + item.quantity, 0), 1);

  const totalItems = filterAndAggregateWarehouseItems(auto.autoResult.items, 'คงเหลือ', {
    filterZeroQty: true,
  });
  assert.equal(totalItems.length, 1);
  assert.equal(totalItems[0].quantity, 1);
});

test('resolveWarehouseImportSelection defaults to the warehouse with the most rows and warns unmatched values', () => {
  const projects = IMPORT_PROJECTS;
  const multiItems = [
    { warehouse_quantities: { 'คลัง EMS': 2, 'คลัง EMS (SAP)': 1, 'คลัง Forth ชั้น 3': 0 } },
    { warehouse_quantities: { 'คลัง EMS': 0, 'คลัง EMS (SAP)': 4, 'คลัง Forth ชั้น 3': 1 } },
    { warehouse_quantities: { 'คลัง EMS': 1, 'คลัง EMS (SAP)': 3, 'คลัง Forth ชั้น 3': 0 } },
  ];

  const dominant = resolveWarehouseImportSelection({
    detectedWarehouses: ['คลัง EMS', 'คลัง EMS (SAP)', 'คลัง Forth ชั้น 3'],
    items: multiItems,
    projects,
    fallbackProjectId: 'proj-pawn',
  });
  assert.equal(dominant.status, 'matched');
  assert.deepEqual(dominant.detectedWarehouses, ['คลัง EMS', 'คลัง EMS (SAP)', 'คลัง Forth ชั้น 3']);
  assert.equal(dominant.selectedProjectId, 'proj-ems-sap');
  assert.equal(dominant.selectedQtySource, 'คลัง EMS (SAP)');
  assert.deepEqual(dominant.unmatchedWarehouses, []);

  const withUnmatched = resolveWarehouseImportSelection({
    detectedWarehouses: ['คลัง EMS', 'คลัง ไม่มีในระบบ'],
    items: [
      { warehouse_quantities: { 'คลัง EMS': 3, 'คลัง ไม่มีในระบบ': 9 } },
      { warehouse_quantities: { 'คลัง EMS': 1, 'คลัง ไม่มีในระบบ': 2 } },
      { warehouse_quantities: { 'คลัง EMS': 0, 'คลัง ไม่มีในระบบ': 1 } },
    ],
    projects,
    fallbackProjectId: 'proj-pawn',
  });
  assert.equal(withUnmatched.status, 'matched');
  assert.equal(withUnmatched.selectedProjectId, 'proj-ems');
  assert.equal(withUnmatched.selectedQtySource, 'คลัง EMS');
  assert.equal(withUnmatched.dominantWarehouse, 'คลัง ไม่มีในระบบ');
  assert.deepEqual(withUnmatched.unmatchedWarehouses, ['คลัง ไม่มีในระบบ']);

  // All unmatched: keep fallback project + total column and report no-match for hint.
  const noMatch = resolveWarehouseImportSelection({
    detectedWarehouses: ['คลัง ไม่มีในระบบ'],
    items: [{ warehouse_quantities: { 'คลัง ไม่มีในระบบ': 5 } }],
    projects,
    fallbackProjectId: 'proj-pawn',
  });
  assert.equal(noMatch.status, 'no-match');
  assert.equal(noMatch.selectedProjectId, 'proj-pawn');
  assert.equal(noMatch.selectedQtySource, 'คงเหลือ');
  assert.deepEqual(noMatch.unmatchedWarehouses, ['คลัง ไม่มีในระบบ']);

  // No warehouse column: keep fallback project + total column.
  const noColumn = resolveWarehouseImportSelection({
    detectedWarehouses: [],
    items: [{ warehouse_quantities: {} }],
    projects,
    fallbackProjectId: 'proj-pawn',
  });
  assert.equal(noColumn.status, 'no-warehouse');
  assert.equal(noColumn.selectedProjectId, 'proj-pawn');
  assert.equal(noColumn.selectedQtySource, 'คงเหลือ');
  assert.deepEqual(noColumn.unmatchedWarehouses, []);
});

test('parseDopaStockRows records values for English/case-insensitive warehouse headers', async () => {
  const csv =
    'ลำดับ,Part No.,ประเภท,รายการ,รุ่น/ยี่ห้อ,Warehouse Main,คงเหลือ\n' +
    '1,,PARENT,Router X,-,4,4\n';
  const parsed = await parseSpreadsheetArrayBuffer(new TextEncoder().encode(csv).buffer, 'warehouse.csv');
  const auto = parseSheetWithAutoOrMapping(parsed.sheets.CSV);
  assert.equal(auto.mode, 'auto');
  assert.deepEqual(auto.autoResult.detectedWarehouses, ['Warehouse Main']);
  assert.equal(auto.autoResult.items[0].warehouse_quantities['Warehouse Main'], 4);

  const projects = [{ id: 'p-main', location: 'Warehouse Main', project_code: 'WH-01' }];
  const selection = resolveWarehouseImportSelection({
    detectedWarehouses: auto.autoResult.detectedWarehouses,
    items: auto.autoResult.items,
    projects,
    fallbackProjectId: 'p-main',
  });
  assert.equal(selection.selectedProjectId, 'p-main');
  assert.equal(selection.selectedQtySource, 'Warehouse Main');
  const preview = filterAndAggregateWarehouseItems(auto.autoResult.items, selection.selectedQtySource, {
    filterZeroQty: true,
  });
  assert.equal(preview.length, 1);
  assert.equal(preview[0].quantity, 4);
});
