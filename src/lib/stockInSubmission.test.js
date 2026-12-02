import test from 'node:test';
import assert from 'node:assert/strict';

import {
  approveStockInOrderViaRpc,
  buildStockInPayload,
  classifyStockInRpcError,
  computeCsvIdempotencyKey,
  createManualIdempotencyKey,
  getStockInWarehouseName,
  normalizeAttachmentsPayload,
  rejectStockInOrderViaRpc,
  STOCK_IN_STATUSES,
  submitStockInForApprovalViaRpc,
  submitStockInViaRpc,
} from './stockInSubmission.js';

test('buildStockInPayload normalizes valid rows and applies default unit', () => {
  const result = buildStockInPayload(
    [
      {
        no: '1',
        item_type: 'parent',
        sku: ' SKU-001 ',
        name: '  Router AX  ',
        model: ' M1 ',
        quantity: '5',
        part_number: ' PN-10 ',
        notes: ' Initial batch ',
      },
      {
        item_type: 'CHILD',
        sku: 'SKU-002',
        parent_sku: 'SKU-001',
        name: '-',
        quantity: 2,
        unit: '-',
      },
    ],
    { defaultUnit: 'ชิ้น' }
  );

  assert.equal(result.valid, true);
  assert.equal(result.items.length, 2);
  assert.deepEqual(result.items[0], {
    item_id: null,
    sku: 'SKU-001',
    parent_sku: null,
    item_type: 'PARENT',
    seq_no: 1,
    name: 'Router AX',
    model: 'M1',
    unit: 'ชิ้น',
    quantity: 5,
    delivery_to: null,
    serial_number: null,
    part_number: 'PN-10',
    notes: 'Initial batch',
    unit_price: 0,
  });
  assert.equal(result.items[1].name, 'SKU-002');
  assert.equal(result.items[1].unit, 'ชิ้น');
  assert.equal(result.items[1].item_type, 'CHILD');
});

test('buildStockInPayload rejects empty list, placeholder-only names without SKU, and invalid quantities', () => {
  assert.equal(buildStockInPayload([]).errorCode, 'empty_items');

  const invalid = buildStockInPayload([
    { name: '---', sku: '', quantity: 3 },
    { name: 'Cable', sku: 'C-1', quantity: 0 },
    { name: 'Switch', sku: 'S-1', quantity: 1.5 },
    { name: 'Valid Item', sku: 'V-1', quantity: 4 },
  ]);

  assert.equal(invalid.valid, false);
  assert.equal(invalid.errorCode, 'invalid_rows');
  assert.deepEqual(invalid.invalidRowIndices, [0, 1, 2]);
});

test('computeCsvIdempotencyKey is deterministic for identical imports and changes when content or target changes', () => {
  const base = {
    projectId: 'proj-1',
    fileName: 'dopa.csv',
    fileSize: 2048,
    fileLastModified: 1700000000000,
    qtySource: 'คลัง Factory C',
    items: [
      { item_type: 'PARENT', sku: 'SKU-1', name: 'Cabinet', quantity: 5 },
    ],
  };

  const keyA = computeCsvIdempotencyKey(base);
  const keyB = computeCsvIdempotencyKey({ ...base });
  const keyDifferentQty = computeCsvIdempotencyKey({
    ...base,
    items: [{ item_type: 'PARENT', sku: 'SKU-1', name: 'Cabinet', quantity: 6 }],
  });
  const keyDifferentWarehouse = computeCsvIdempotencyKey({
    ...base,
    projectId: 'proj-2',
  });

  assert.equal(keyA, keyB);
  assert.match(keyA, /^csv:proj-1:[0-9a-f]{16}$/);
  assert.notEqual(keyA, keyDifferentQty);
  assert.notEqual(keyA, keyDifferentWarehouse);
});

test('createManualIdempotencyKey produces distinct prefixed keys', () => {
  const k1 = createManualIdempotencyKey();
  const k2 = createManualIdempotencyKey();
  assert.match(k1, /^manual:/);
  assert.notEqual(k1, k2);
});

test('classifyStockInRpcError maps duplicate PO, permission, conflict, and validation errors', () => {
  assert.equal(
    classifyStockInRpcError({ message: 'Duplicate PO number: "PO-001" already exists in this warehouse' }).category,
    'duplicate_po'
  );
  assert.equal(
    classifyStockInRpcError({ message: 'Unauthorized: Requires stock_in.create permission.' }).category,
    'permission_denied'
  );
  assert.equal(
    classifyStockInRpcError({ message: 'Idempotency key conflict: "manual:123" is already bound' }).category,
    'idempotency_conflict'
  );
  assert.equal(
    classifyStockInRpcError({ code: '23514', message: 'Invalid quantity: 0' }).category,
    'invalid_item'
  );
  assert.equal(
    classifyStockInRpcError({ code: 'PGRST202', message: 'Could not find the function public.process_stock_in' }).category,
    'rpc_unavailable'
  );
});

test('submitStockInViaRpc sends single RPC call with p_idempotency_key and throws on error without fallback', async () => {
  const calls = [];
  const mockSupabase = {
    rpc: async (fnName, params) => {
      calls.push({ fnName, params });
      return {
        data: { success: true, duplicate: false, order_id: 'ord-123', items_count: 1 },
        error: null,
      };
    },
  };

  const res = await submitStockInViaRpc({
    supabaseClient: mockSupabase,
    projectId: 'proj-1',
    supplier: ' ACME ',
    poNumber: ' PO-100 ',
    notes: '',
    items: [{ name: 'Switch', quantity: 2 }],
    idempotencyKey: 'manual:abc',
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].fnName, 'process_stock_in');
  assert.equal(calls[0].params.p_supplier, 'ACME');
  assert.equal(calls[0].params.p_po_number, 'PO-100');
  assert.equal(calls[0].params.p_notes, null);
  assert.equal(calls[0].params.p_idempotency_key, 'manual:abc');
  assert.deepEqual(res, {
    orderId: 'ord-123',
    status: 'completed',
    duplicate: false,
    itemsCount: 1,
    raw: { success: true, duplicate: false, order_id: 'ord-123', items_count: 1 },
  });

  const duplicateSupabase = {
    rpc: async () => ({
      data: { success: true, duplicate: true, order_id: 'ord-123' },
      error: null,
    }),
  };
  const dupRes = await submitStockInViaRpc({
    supabaseClient: duplicateSupabase,
    projectId: 'proj-1',
    items: [{ name: 'Switch', quantity: 2 }],
    idempotencyKey: 'manual:abc',
  });
  assert.equal(dupRes.duplicate, true);
  assert.equal(dupRes.orderId, 'ord-123');

  const failingSupabase = {
    rpc: async () => ({
      data: null,
      error: { message: 'Duplicate PO number: "PO-100" already exists in this warehouse' },
    }),
  };
  await assert.rejects(
    () =>
      submitStockInViaRpc({
        supabaseClient: failingSupabase,
        projectId: 'proj-1',
        poNumber: 'PO-100',
        items: [{ name: 'Switch', quantity: 2 }],
        idempotencyKey: 'manual:def',
      }),
    /Duplicate PO number/
  );
});

test('normalizeAttachmentsPayload & workflow RPCs forward status, attachments, and approval actions', async () => {
  const normalized = normalizeAttachmentsPayload([
    { key: 'receipts/abc-po.pdf', name: 'po.pdf', content_type: 'application/pdf', size: 1200 },
    'receipts/photo.jpg',
    { key: '' },
  ]);
  assert.equal(normalized.length, 2);
  assert.equal(normalized[0].key, 'receipts/abc-po.pdf');
  assert.equal(normalized[1].name, 'photo.jpg');

  const calls = [];
  const mockSupabase = {
    rpc: async (fnName, params) => {
      calls.push({ fnName, params });
      return {
        data: { success: true, order_id: 'ord-999', status: params.p_status || 'completed' },
        error: null,
      };
    },
  };

  const draftRes = await submitStockInViaRpc({
    supabaseClient: mockSupabase,
    projectId: 'proj-1',
    items: [{ name: 'Router', quantity: 1 }],
    status: STOCK_IN_STATUSES.PENDING_APPROVAL,
    attachments: normalized,
  });
  assert.equal(draftRes.status, 'pending_approval');
  assert.equal(calls[0].params.p_status, 'pending_approval');
  assert.equal(calls[0].params.p_attachment_urls.length, 2);

  await submitStockInForApprovalViaRpc({ supabaseClient: mockSupabase, orderId: 'ord-999' });
  await approveStockInOrderViaRpc({ supabaseClient: mockSupabase, orderId: 'ord-999' });
  await rejectStockInOrderViaRpc({
    supabaseClient: mockSupabase,
    orderId: 'ord-999',
    reason: 'Wrong quantity',
  });

  assert.deepEqual(
    calls.slice(1).map((c) => c.fnName),
    ['submit_stock_in_for_approval', 'approve_stock_in_order', 'reject_stock_in_order']
  );
  assert.equal(calls[3].params.p_reason, 'Wrong quantity');
});

test('getStockInWarehouseName prefers location and hides DOPA-DTRS | USO-SHF project label', () => {
  assert.equal(
    getStockInWarehouseName({
      project_code: '20317-9999, 25310-9999',
      name: 'DOPA-DTRS | USO-SHF',
      location: 'คลัง EMS (SAP)',
    }),
    'คลัง EMS (SAP)'
  );
  assert.equal(
    getStockInWarehouseName({
      name: 'DOPA-DTRS | USO-SHF',
      location: '',
    }),
    ''
  );
  assert.equal(
    getStockInWarehouseName({
      name: 'Custom Project',
      location: null,
    }),
    'Custom Project'
  );
});
