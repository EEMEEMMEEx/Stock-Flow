import test from 'node:test';
import assert from 'node:assert/strict';

import {
  approveStockInOrderViaRpc,
  buildStockInPayload,
  checkExistingStockInSerialsViaRpc,
  classifyStockInRpcError,
  computeCsvIdempotencyKey,
  createManualIdempotencyKey,
  getStockInWarehouseName,
  normalizeAttachmentsPayload,
  rejectStockInOrderViaRpc,
  STOCK_IN_STATUSES,
  submitStockInForApprovalViaRpc,
  submitStockInViaRpc,
  updateStockInDraftViaRpc,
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
    serial_numbers: [],
    part_number: 'PN-10',
    notes: 'Initial batch',
    source: null,
    vendor: null,
    category_id: null,
    image_url: null,
    unit_price: 0,
  });
  assert.equal(result.items[1].name, 'SKU-002');
  assert.equal(result.items[1].unit, 'ชิ้น');
  assert.equal(result.items[1].item_type, 'CHILD');
});

test('buildStockInPayload normalizes master item metadata (source, vendor, category_id, image_url) and strips placeholders', () => {
  const result = buildStockInPayload([
    {
      sku: 'SKU-META-1',
      name: 'Power Supply 348W',
      quantity: 2,
      source: ' Local ',
      vendor: ' ACME Corp ',
      category_id: ' 11111111-1111-4111-8111-111111111111 ',
      image_url: ' items/item-psu-1.png ',
    },
    {
      sku: 'SKU-META-2',
      name: 'Adapter',
      quantity: 1,
      source: '-',
      vendor: '---',
      category_id: '',
      image_url: '   ',
    },
  ]);

  assert.equal(result.valid, true);
  assert.equal(result.items[0].source, 'Local');
  assert.equal(result.items[0].vendor, 'ACME Corp');
  assert.equal(result.items[0].category_id, '11111111-1111-4111-8111-111111111111');
  assert.equal(result.items[0].image_url, 'items/item-psu-1.png');

  assert.equal(result.items[1].source, null);
  assert.equal(result.items[1].vendor, null);
  assert.equal(result.items[1].category_id, null);
  assert.equal(result.items[1].image_url, null);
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

test('buildStockInPayload and computeCsvIdempotencyKey populate and hash multi-S/N values', () => {
  const result = buildStockInPayload([
    {
      name: 'PMT2 Power Supply 348W,12VDC/29A',
      sku: '0290-0322-1',
      quantity: 3,
      serial_number: ' p612350br0253401a8g , p612350br0253401aag\np612350br0253401abg ',
    },
  ]);

  assert.equal(result.valid, true);
  assert.deepEqual(result.items[0].serial_numbers, [
    'P612350BR0253401A8G',
    'P612350BR0253401AAG',
    'P612350BR0253401ABG',
  ]);
  assert.equal(
    result.items[0].serial_number,
    'P612350BR0253401A8G, P612350BR0253401AAG, P612350BR0253401ABG'
  );

  const keyA = computeCsvIdempotencyKey({
    projectId: 'proj-1',
    fileName: 'import.csv',
    items: result.items,
  });
  const keyB = computeCsvIdempotencyKey({
    projectId: 'proj-1',
    fileName: 'import.csv',
    items: [
      {
        ...result.items[0],
        serial_numbers: ['P612350BR0253401A8G', 'P612350BR0253401AAG', 'P612350BR0253401ZZZ'],
      },
    ],
  });
  assert.notEqual(keyA, keyB);
});

test('classifyStockInRpcError classifies Migration 115 serial errors and extracts serial details', () => {
  const mismatch = classifyStockInRpcError({
    code: '23514',
    message: 'Serial number count mismatch for item "PMT2": provided 5 S/N(s), expected 11 to match quantity.',
  });
  assert.equal(mismatch.category, 'serial_count_mismatch');
  assert.equal(mismatch.count, 5);
  assert.equal(mismatch.quantity, 11);

  const exceed = classifyStockInRpcError({
    code: '23514',
    message: 'Serial number count for item "PMT2" (12) cannot exceed quantity 11.',
  });
  assert.equal(exceed.category, 'serial_count_mismatch');
  assert.equal(exceed.quantity, 11);

  const dup = classifyStockInRpcError({
    code: '23505',
    message: 'Duplicate serial numbers within order: P612350BR0253401A8G, P612350BR0253401AAG',
  });
  assert.equal(dup.category, 'duplicate_serial');
  assert.deepEqual(dup.serials, ['P612350BR0253401A8G', 'P612350BR0253401AAG']);

  const conflict = classifyStockInRpcError({
    code: '23505',
    message: 'Serial number conflict (already in stock): P612350BR0253401ABG, P612350BR0253401AEG',
  });
  assert.equal(conflict.category, 'serial_in_stock_conflict');
  assert.deepEqual(conflict.serials, ['P612350BR0253401ABG', 'P612350BR0253401AEG']);
});

test('updateStockInDraftViaRpc invokes update_stock_in_draft with exact parameters', async () => {
  const calls = [];
  const mockSupabase = {
    rpc: async (fnName, params) => {
      calls.push({ fnName, params });
      return {
        data: {
          success: true,
          order_id: params.p_order_id,
          status: params.p_status,
          items_count: 1,
          serials_count: 11,
        },
        error: null,
      };
    },
  };

  const res = await updateStockInDraftViaRpc({
    supabaseClient: mockSupabase,
    orderId: 'ord-draft-1',
    projectId: 'proj-1',
    supplier: '  Electronics Source  ',
    poNumber: ' PO-2026-99 ',
    notes: ' Updated draft ',
    items: [{ name: 'PMT2', quantity: 11, serial_numbers: ['SN-1'] }],
    status: STOCK_IN_STATUSES.DRAFT,
    attachments: [{ key: 'receipts/doc.pdf', name: 'doc.pdf' }],
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].fnName, 'update_stock_in_draft');
  assert.equal(calls[0].params.p_order_id, 'ord-draft-1');
  assert.equal(calls[0].params.p_project_id, 'proj-1');
  assert.equal(calls[0].params.p_supplier, 'Electronics Source');
  assert.equal(calls[0].params.p_po_number, 'PO-2026-99');
  assert.equal(calls[0].params.p_status, 'draft');
  assert.equal(calls[0].params.p_attachment_urls.length, 1);
  assert.equal(res.orderId, 'ord-draft-1');
  assert.equal(res.status, 'draft');
  assert.equal(res.serialsCount, 11);
});

test('checkExistingStockInSerialsViaRpc supports RPC, PGRST202 serials-table fallback, and legacy stock_in_items fallback', async () => {
  const noopRes = await checkExistingStockInSerialsViaRpc({
    supabaseClient: { rpc: () => { throw new Error('should not call rpc'); } },
    serialNumbers: [],
  });
  assert.equal(noopRes.source, 'noop');
  assert.equal(noopRes.clashes.length, 0);

  const rpcCalls = [];
  const rpcSupabase = {
    rpc: async (fnName, params) => {
      rpcCalls.push({ fnName, params });
      return {
        data: [
          {
            serial_number: 'P612350BR0253401A8G',
            order_id: 'ord-9',
            order_status: 'completed',
            item_id: 'item-1',
            item_name: 'PMT2',
            sku: '0290-0322-1',
            project_id: 'proj-1',
            project_name: 'คลังหลัก',
          },
        ],
        error: null,
      };
    },
  };

  const rpcRes = await checkExistingStockInSerialsViaRpc({
    supabaseClient: rpcSupabase,
    serialNumbers: ['p612350br0253401a8g', 'p612350br0253401aag'],
    excludeOrderId: 'ord-draft-1',
  });
  assert.equal(rpcRes.source, 'rpc');
  assert.equal(rpcCalls[0].fnName, 'check_existing_stock_in_serials');
  assert.deepEqual(rpcCalls[0].params.p_serial_numbers, [
    'P612350BR0253401A8G',
    'P612350BR0253401AAG',
  ]);
  assert.equal(rpcCalls[0].params.p_exclude_order_id, 'ord-draft-1');
  assert.equal(rpcRes.clashes.length, 1);
  assert.equal(rpcRes.clashMap.get('P612350BR0253401A8G')?.order_id, 'ord-9');

  const createQueryBuilder = (result) => {
    const builder = {
      select: () => builder,
      in: () => builder,
      not: () => builder,
      neq: () => builder,
      then: (resolve) => resolve(result),
    };
    return builder;
  };

  const serialsTableFallbackClient = {
    rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }),
    from: (table) => {
      assert.equal(table, 'stock_in_item_serials');
      return createQueryBuilder({
        data: [
          {
            serial_number: 'SN-CLASH-1',
            order_id: 'ord-prev',
            item_id: 'it-1',
            project_id: 'p-1',
            stock_in_orders: { id: 'ord-prev', status: 'completed' },
            items: { name: 'Router', sku: 'R-1' },
            projects: { name: 'Main WH' },
          },
        ],
        error: null,
      });
    },
  };
  const fb1 = await checkExistingStockInSerialsViaRpc({
    supabaseClient: serialsTableFallbackClient,
    serialNumbers: ['sn-clash-1'],
    excludeOrderId: 'ord-cur',
  });
  assert.equal(fb1.source, 'fallback_serials_table');
  assert.equal(fb1.clashMap.get('SN-CLASH-1')?.item_name, 'Router');

  const legacyFallbackClient = {
    rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }),
    from: (table) => {
      if (table === 'stock_in_item_serials') {
        return createQueryBuilder({
          data: null,
          error: { code: '42P01', message: 'relation "stock_in_item_serials" does not exist' },
        });
      }
      return createQueryBuilder({
        data: [
          {
            serial_number: 'SN-LEGACY-1, SN-LEGACY-2',
            order_id: 'ord-old',
            item_id: 'it-old',
            name: 'Legacy PSU',
            sku: 'L-1',
            stock_in_orders: {
              id: 'ord-old',
              status: 'pending_approval',
              project_id: 'p-1',
              projects: { name: 'Main WH' },
            },
          },
        ],
        error: null,
      });
    },
  };
  const fb2 = await checkExistingStockInSerialsViaRpc({
    supabaseClient: legacyFallbackClient,
    serialNumbers: ['sn-legacy-2', 'sn-clean'],
  });
  assert.equal(fb2.source, 'fallback_legacy_items');
  assert.equal(fb2.clashes.length, 1);
  assert.equal(fb2.clashes[0].serial_number, 'SN-LEGACY-2');
  assert.equal(fb2.clashes[0].order_status, 'pending_approval');
});

test('normalizeAttachmentsPayload stores object key + provider and strips hardcoded URLs', () => {
  const normalized = normalizeAttachmentsPayload([
    {
      key: 'receipts/cadccdd8-Quotation_19_11_26_Forth_Corp__K_Wiriya__1_.pdf',
      provider: 'supabase-storage',
      name: 'Quotation_19.11.26_Forth Corp (K.Wiriya)(1).pdf',
      content_type: 'application/pdf',
      size: 112804,
    },
    {
      url: 'https://vrnutseacyejnzwcfamv.supabase.co/storage/v1/object/public/stockflow-assets/receipts/legacy.pdf?t=123',
      name: 'legacy.pdf',
    },
    {
      url: 'https://pub-275b37eccbba4e63941708ae5dfa46a7.r2.dev/receipts/photo.jpg?t=456',
      name: 'photo.jpg',
    },
  ]);

  assert.equal(normalized.length, 3);
  assert.equal(normalized[0].key, 'receipts/cadccdd8-Quotation_19_11_26_Forth_Corp__K_Wiriya__1_.pdf');
  assert.equal(normalized[0].provider, 'supabase-storage');
  assert.equal(normalized[1].key, 'receipts/legacy.pdf');
  assert.equal(normalized[1].provider, 'supabase-storage');
  assert.equal(normalized[2].key, 'receipts/photo.jpg');
  assert.equal(normalized[2].provider, 'r2');
});
