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
