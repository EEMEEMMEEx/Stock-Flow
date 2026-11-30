import test from 'node:test';
import assert from 'node:assert/strict';

import { findExactMasterMatch, searchMasterItems } from './stockInCatalogSearch.js';

const SAMPLE_ITEMS = [
  { id: '1', sku: 'CAB-001', name: 'สายแลน Cat6 305m', model: 'AMP', unit: 'กล่อง' },
  { id: '2', sku: 'CAB-010', name: 'สายไฟเบอร์ 12 Core', model: 'Link', unit: 'ม้วน' },
  { id: '3', sku: 'SW-24P', name: 'Switch 24 Port Gigabit', model: 'Cisco SG350', unit: 'เครื่อง' },
  { id: '4', sku: null, name: 'หัวต่อ RJ45 Cat6', model: 'AMP', unit: 'ชิ้น' },
];

test('searchMasterItems ranks exact SKU, prefix SKU, prefix name, and multi-token matches', () => {
  const exactSku = searchMasterItems(SAMPLE_ITEMS, 'cab-001');
  assert.equal(exactSku[0]?.id, '1');

  const prefixSku = searchMasterItems(SAMPLE_ITEMS, 'CAB');
  assert.deepEqual(
    prefixSku.map((i) => i.id),
    ['1', '2']
  );

  const multiToken = searchMasterItems(SAMPLE_ITEMS, 'cat6 amp');
  assert.deepEqual(
    multiToken.map((i) => i.id),
    ['1', '4']
  );

  const limited = searchMasterItems(SAMPLE_ITEMS, '', { limit: 2 });
  assert.equal(limited.length, 2);
});

test('findExactMasterMatch resolves by item_id, then case-insensitive SKU, then name', () => {
  assert.equal(findExactMasterMatch(SAMPLE_ITEMS, { item_id: '3' })?.id, '3');
  assert.equal(findExactMasterMatch(SAMPLE_ITEMS, { sku: ' sw-24p ', name: 'Other' })?.id, '3');
  assert.equal(findExactMasterMatch(SAMPLE_ITEMS, { sku: '', name: '  หัวต่อ RJ45 Cat6 ' })?.id, '4');
  assert.equal(findExactMasterMatch(SAMPLE_ITEMS, { sku: 'UNKNOWN', name: 'New Item' }), null);
});
