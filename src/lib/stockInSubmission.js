import { isPlaceholderItemValue } from './itemValidation.js';

const trimOrNull = (value) => {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
};

const parseOptionalInt = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number.parseInt(String(value).trim(), 10);
  return Number.isFinite(parsed) ? parsed : null;
};

const parseQuantity = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) return null;
  return num;
};

const parseUnitPrice = (value) => {
  if (value === null || value === undefined || value === '') return 0;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
};

const fnv1aHex = (input, seed) => {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
};

const hashCanonicalString = (input) =>
  `${fnv1aHex(input, 0x811c9dc5)}${fnv1aHex(input, 0x9e3779b1)}`;

export function buildStockInPayload(rows, { defaultUnit = 'ชิ้น' } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { valid: false, errorCode: 'empty_items', invalidRowIndices: [], items: [] };
  }

  const safeDefaultUnit = isPlaceholderItemValue(defaultUnit) ? 'ชิ้น' : defaultUnit.trim();
  const normalizedItems = [];
  const invalidRowIndices = [];

  rows.forEach((row, index) => {
    const sku = trimOrNull(row?.sku);
    const rawName = trimOrNull(row?.name);
    const hasValidName = rawName !== null && !isPlaceholderItemValue(rawName);
    const hasValidSku = sku !== null && !isPlaceholderItemValue(sku);
    const quantity = parseQuantity(row?.quantity);
    const unitPrice = parseUnitPrice(row?.unit_price);

    if ((!hasValidName && !hasValidSku) || quantity === null || unitPrice === null) {
      invalidRowIndices.push(index);
      return;
    }

    const rawUnit = trimOrNull(row?.unit);
    const resolvedUnit = rawUnit && !isPlaceholderItemValue(rawUnit) ? rawUnit : safeDefaultUnit;
    const itemType = String(row?.item_type || 'PARENT').trim().toUpperCase() === 'CHILD' ? 'CHILD' : 'PARENT';

    normalizedItems.push({
      item_id: trimOrNull(row?.item_id),
      sku,
      parent_sku: trimOrNull(row?.parent_sku),
      item_type: itemType,
      seq_no: parseOptionalInt(row?.no ?? row?.seq_no),
      name: hasValidName ? rawName : sku,
      model: trimOrNull(row?.model),
      unit: resolvedUnit,
      quantity,
      delivery_to: trimOrNull(row?.delivery_to),
      serial_number: trimOrNull(row?.serial_number),
      part_number: trimOrNull(row?.part_number),
      notes: trimOrNull(row?.notes),
      unit_price: unitPrice,
    });
  });

  if (invalidRowIndices.length > 0) {
    return {
      valid: false,
      errorCode: 'invalid_rows',
      invalidRowIndices,
      items: [],
    };
  }

  return {
    valid: true,
    errorCode: null,
    invalidRowIndices: [],
    items: normalizedItems,
  };
}

export function createManualIdempotencyKey() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `manual:${globalThis.crypto.randomUUID()}`;
  }
  const randomPart = Math.random().toString(36).slice(2, 12);
  return `manual:${Date.now().toString(36)}-${randomPart}`;
}

export function computeCsvIdempotencyKey({
  projectId,
  fileName = '',
  fileSize = 0,
  fileLastModified = 0,
  qtySource = '',
  items = [],
}) {
  const canonicalItems = items.map((item) => ({
    item_type: item.item_type || 'PARENT',
    sku: item.sku || null,
    parent_sku: item.parent_sku || null,
    name: item.name || null,
    model: item.model || null,
    quantity: item.quantity,
    serial_number: item.serial_number || null,
    part_number: item.part_number || null,
    notes: item.notes || null,
    unit_price: item.unit_price || 0,
  }));

  const fingerprintSource = JSON.stringify({
    projectId: String(projectId || ''),
    fileName: String(fileName || ''),
    fileSize: Number(fileSize || 0),
    fileLastModified: Number(fileLastModified || 0),
    qtySource: String(qtySource || ''),
    items: canonicalItems,
  });

  return `csv:${String(projectId || 'none')}:${hashCanonicalString(fingerprintSource)}`;
}

export function classifyStockInRpcError(error) {
  const message = String(error?.message || error || '');
  const code = String(error?.code || '');

  if (code === '42501' || /unauthorized|permission/i.test(message)) {
    return { category: 'permission_denied', rawMessage: message };
  }
  if (/duplicate po number/i.test(message)) {
    return { category: 'duplicate_po', rawMessage: message };
  }
  if (/idempotency key conflict/i.test(message)) {
    return { category: 'idempotency_conflict', rawMessage: message };
  }
  if (/only active projects can receive stock|project not found/i.test(message)) {
    return { category: 'inactive_project', rawMessage: message };
  }
  if (
    code === '23514' ||
    /invalid quantity|invalid item|cannot be empty or a placeholder/i.test(message)
  ) {
    return { category: 'invalid_item', rawMessage: message };
  }
  if (code === 'PGRST202' || /could not find the function/i.test(message)) {
    return { category: 'rpc_unavailable', rawMessage: message };
  }
  return { category: 'unknown', rawMessage: message };
}

export const STOCK_IN_STATUSES = Object.freeze({
  DRAFT: 'draft',
  PENDING_APPROVAL: 'pending_approval',
  COMPLETED: 'completed',
  REJECTED: 'rejected',
});

const HIDDEN_STOCK_IN_PROJECT_NAME_PATTERN = /^\s*dopa-dtrs\s*\|\s*uso-shf\s*$/i;

export function getStockInWarehouseName(project) {
  const location = trimOrNull(project?.location);
  if (location) return location;
  const name = trimOrNull(project?.name);
  if (!name || HIDDEN_STOCK_IN_PROJECT_NAME_PATTERN.test(name)) return '';
  return name;
}

export function normalizeAttachmentsPayload(attachments = []) {
  if (!Array.isArray(attachments)) return [];
  return attachments
    .map((entry) => {
      if (!entry) return null;
      if (typeof entry === 'string') {
        const key = trimOrNull(entry);
        return key ? { key, name: key.split('/').pop() || key, content_type: null, size: null } : null;
      }
      const key = trimOrNull(entry.key || entry.url);
      if (!key) return null;
      return {
        key,
        name: trimOrNull(entry.name) || key.split('/').pop() || key,
        content_type: trimOrNull(entry.content_type || entry.type),
        size: Number.isFinite(Number(entry.size)) ? Number(entry.size) : null,
      };
    })
    .filter(Boolean);
}

const wrapRpcError = (error, fallbackMessage) => {
  if (error instanceof Error) return error;
  return Object.assign(new Error(error?.message || fallbackMessage), error || {});
};

export async function submitStockInViaRpc({
  supabaseClient,
  projectId,
  supplier = null,
  poNumber = null,
  notes = null,
  items,
  idempotencyKey = null,
  status = STOCK_IN_STATUSES.COMPLETED,
  attachments = [],
}) {
  const normalizedStatus =
    status === STOCK_IN_STATUSES.DRAFT || status === STOCK_IN_STATUSES.PENDING_APPROVAL
      ? status
      : STOCK_IN_STATUSES.COMPLETED;
  const normalizedAttachments = normalizeAttachmentsPayload(attachments);

  const rpcPayload = {
    p_project_id: projectId,
    p_supplier: trimOrNull(supplier),
    p_po_number: trimOrNull(poNumber),
    p_notes: trimOrNull(notes),
    p_items: items,
    p_idempotency_key: trimOrNull(idempotencyKey),
  };

  if (normalizedStatus !== STOCK_IN_STATUSES.COMPLETED || normalizedAttachments.length > 0) {
    rpcPayload.p_status = normalizedStatus;
    rpcPayload.p_attachment_urls = normalizedAttachments;
  }

  const { data, error } = await supabaseClient.rpc('process_stock_in', rpcPayload);

  if (error) {
    throw wrapRpcError(error, 'Stock in RPC failed');
  }

  const orderId = data?.order_id || data?.id || null;
  if (!data?.success || !orderId) {
    throw new Error(data?.message || 'process_stock_in returned an invalid response without order_id');
  }

  return {
    orderId,
    status: data?.status || normalizedStatus,
    duplicate: Boolean(data.duplicate),
    itemsCount: Number(data.items_count ?? items.length),
    raw: data,
  };
}

export async function submitStockInForApprovalViaRpc({ supabaseClient, orderId }) {
  const { data, error } = await supabaseClient.rpc('submit_stock_in_for_approval', {
    p_order_id: orderId,
  });
  if (error) throw wrapRpcError(error, 'Failed to submit stock-in for approval');
  if (!data?.success) throw new Error(data?.message || 'submit_stock_in_for_approval failed');
  return data;
}

export async function approveStockInOrderViaRpc({ supabaseClient, orderId }) {
  const { data, error } = await supabaseClient.rpc('approve_stock_in_order', {
    p_order_id: orderId,
  });
  if (error) throw wrapRpcError(error, 'Failed to approve stock-in order');
  if (!data?.success) throw new Error(data?.message || 'approve_stock_in_order failed');
  return data;
}

export async function rejectStockInOrderViaRpc({ supabaseClient, orderId, reason = null }) {
  const { data, error } = await supabaseClient.rpc('reject_stock_in_order', {
    p_order_id: orderId,
    p_reason: trimOrNull(reason),
  });
  if (error) throw wrapRpcError(error, 'Failed to reject stock-in order');
  if (!data?.success) throw new Error(data?.message || 'reject_stock_in_order failed');
  return data;
}
