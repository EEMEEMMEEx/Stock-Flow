import { isPlaceholderItemValue } from './itemValidation.js';
import {
  extractItemSerials,
  formatSerialsInline,
  parseSerialInput,
} from './stockInSerials.js';
import {
  STORAGE_PROVIDERS,
  normalizeStorageProvider,
} from './storageKey.js';

const trimOrNull = (value) => {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
};

const trimNonPlaceholderOrNull = (value) => {
  const trimmed = trimOrNull(value);
  return trimmed && !isPlaceholderItemValue(trimmed) ? trimmed : null;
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
    const serialNumbers = extractItemSerials(row);
    const serialSummary = serialNumbers.length > 0 ? formatSerialsInline(serialNumbers) : null;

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
      serial_number: serialSummary,
      serial_numbers: serialNumbers,
      part_number: trimOrNull(row?.part_number),
      notes: trimOrNull(row?.notes),
      source: trimNonPlaceholderOrNull(row?.source),
      vendor: trimNonPlaceholderOrNull(row?.vendor),
      category_id: trimOrNull(row?.category_id),
      image_url: trimOrNull(row?.image_url),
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
  const canonicalItems = items.map((item) => {
    const serialNumbers = extractItemSerials(item);
    return {
      item_type: item.item_type || 'PARENT',
      sku: item.sku || null,
      parent_sku: item.parent_sku || null,
      name: item.name || null,
      model: item.model || null,
      quantity: item.quantity,
      serial_number: serialNumbers.length > 0 ? formatSerialsInline(serialNumbers) : null,
      serial_numbers: serialNumbers,
      part_number: item.part_number || null,
      notes: item.notes || null,
      unit_price: item.unit_price || 0,
    };
  });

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

const extractSerialsFromErrorText = (message, details = '') => {
  const candidates = [];

  if (details) {
    const detailSerialsMatch = details.match(/serials?\s*=\s*([^\n;]+)/i);
    if (detailSerialsMatch) {
      candidates.push(...parseSerialInput(detailSerialsMatch[1]).uniqueSerials);
    }
    const pgKeyMatch = details.match(/Key\s*\([^)]*serial_number[^)]*\)\s*=\s*\(([^)]+)\)/i);
    if (pgKeyMatch) {
      const parts = pgKeyMatch[1].split(',').map((p) => p.trim());
      if (parts.length > 0) {
        candidates.push(...parseSerialInput(parts[parts.length - 1]).uniqueSerials);
      }
    }
  }

  if (candidates.length === 0 && message) {
    const bracketMatch = message.match(/\[([^\]]+)\]/);
    if (bracketMatch) {
      candidates.push(...parseSerialInput(bracketMatch[1]).uniqueSerials);
    } else {
      const colonIdx = message.lastIndexOf(':');
      if (colonIdx !== -1) {
        const afterColon = message
          .slice(colonIdx + 1)
          .replace(/\(.*?\)/g, ' ')
          .replace(/\.$/, '')
          .trim();
        if (afterColon) {
          const commaParts = afterColon
            .split(/[,;\r\n]+/)
            .map((part) => part.replace(/^["'\s]+|["'\s]+$/g, '').trim())
            .filter((part) => part.length > 0 && !/\s/.test(part));
          if (commaParts.length > 0) {
            candidates.push(...parseSerialInput(commaParts).uniqueSerials);
          }
        }
      }
    }
  }

  if (candidates.length === 0 && message) {
    const quoted = [...message.matchAll(/["']([^"'\s]+)["']/g)].map((m) => m[1]);
    if (quoted.length > 0) {
      candidates.push(...parseSerialInput(quoted).uniqueSerials);
    }
  }

  return parseSerialInput(candidates).uniqueSerials;
};

const extractCountMismatchFromErrorText = (text) => {
  const countMatch =
    text.match(/(?:provided|got|entered|found|have)\s+(\d+)/i) ||
    text.match(/(\d+)\s*(?:s\/n|serial)/i);
  const qtyMatch =
    text.match(/(?:expected|quantity|qty|requires?)\s*(?:=|:|of)?\s*(\d+)/i);
  const count = countMatch ? Number.parseInt(countMatch[1], 10) : null;
  const quantity = qtyMatch ? Number.parseInt(qtyMatch[1], 10) : null;
  return {
    count: Number.isFinite(count) ? count : null,
    quantity: Number.isFinite(quantity) ? quantity : null,
  };
};

export function classifyStockInRpcError(error) {
  const message = String(error?.message || error || '');
  const details = String(error?.details || '');
  const hint = String(error?.hint || '');
  const code = String(error?.code || '');
  const combined = [message, details, hint].filter(Boolean).join(' ');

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
    /serial number conflict|serial.*already.*in stock|already exists in stock|in[- ]stock.*serial|clashing serial|serial_in_stock_conflict|serial.*already.*received/i.test(
      combined
    )
  ) {
    return {
      category: 'serial_in_stock_conflict',
      rawMessage: message,
      serials: extractSerialsFromErrorText(message, details),
    };
  }
  if (
    /duplicate serial|serial.*duplicate|stock_in_item_serials_order_id_serial_number_key|duplicate_serial/i.test(
      combined
    )
  ) {
    return {
      category: 'duplicate_serial',
      rawMessage: message,
      serials: extractSerialsFromErrorText(message, details),
    };
  }
  if (
    /serial.*count|s\/n.*count|serial_count_mismatch|serial.*exceeds? quantity|cannot exceed quantity|serial.*must match quantity|expected\s+\d+.*serial/i.test(
      combined
    )
  ) {
    const { count, quantity } = extractCountMismatchFromErrorText(combined);
    return {
      category: 'serial_count_mismatch',
      rawMessage: message,
      count,
      quantity,
    };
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

const extractObjectKeyAndProvider = (rawValue, explicitProvider = null) => {
  const trimmed = trimOrNull(rawValue);
  if (!trimmed) return { key: null, provider: null };

  let provider = normalizeStorageProvider(explicitProvider);
  let key = trimmed;

  if (trimmed.includes('/storage/v1/object/public/stockflow-assets/')) {
    key = (trimmed.split('/storage/v1/object/public/stockflow-assets/')[1] || '')
      .split('?')[0]
      .replace(/^\/+/, '');
    if (!provider) provider = STORAGE_PROVIDERS.SUPABASE;
  } else if (/^https?:\/\/[^/]+\/(.+)$/i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      key = parsed.pathname.replace(/^\/+/, '').split('?')[0];
      if (!provider && parsed.hostname.endsWith('.r2.dev')) {
        provider = STORAGE_PROVIDERS.R2;
      }
    } catch {
      key = trimmed.split('?')[0].replace(/^\/+/, '');
    }
  } else {
    key = trimmed.split('?')[0].replace(/^\/+/, '');
  }

  return { key: key || null, provider };
};

export function normalizeAttachmentsPayload(attachments = []) {
  if (!Array.isArray(attachments)) return [];
  return attachments
    .map((entry) => {
      if (!entry) return null;
      if (typeof entry === 'string') {
        const { key, provider } = extractObjectKeyAndProvider(entry);
        if (!key) return null;
        return {
          key,
          name: key.split('/').pop() || key,
          content_type: null,
          size: null,
          ...(provider ? { provider } : {}),
        };
      }
      const { key, provider } = extractObjectKeyAndProvider(entry.key || entry.url, entry.provider);
      if (!key) return null;
      return {
        key,
        name: trimOrNull(entry.name) || key.split('/').pop() || key,
        content_type: trimOrNull(entry.content_type || entry.type),
        size: Number.isFinite(Number(entry.size)) ? Number(entry.size) : null,
        ...(provider ? { provider } : {}),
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

export async function updateStockInDraftViaRpc({
  supabaseClient,
  orderId,
  projectId,
  supplier = null,
  poNumber = null,
  notes = null,
  items,
  status = STOCK_IN_STATUSES.DRAFT,
  attachments = [],
}) {
  const normalizedStatus =
    status === STOCK_IN_STATUSES.DRAFT || status === STOCK_IN_STATUSES.PENDING_APPROVAL
      ? status
      : STOCK_IN_STATUSES.COMPLETED;
  const normalizedAttachments = normalizeAttachmentsPayload(attachments);

  const { data, error } = await supabaseClient.rpc('update_stock_in_draft', {
    p_order_id: orderId,
    p_project_id: projectId,
    p_supplier: trimOrNull(supplier),
    p_po_number: trimOrNull(poNumber),
    p_notes: trimOrNull(notes),
    p_items: items,
    p_status: normalizedStatus,
    p_attachment_urls: normalizedAttachments,
  });

  if (error) {
    throw wrapRpcError(error, 'Failed to update stock-in draft');
  }

  const resolvedOrderId = data?.order_id || data?.id || orderId || null;
  if (!data?.success || !resolvedOrderId) {
    throw new Error(data?.message || 'update_stock_in_draft returned an invalid response');
  }

  return {
    orderId: resolvedOrderId,
    status: data?.status || normalizedStatus,
    itemsCount: Number(data.items_count ?? (Array.isArray(items) ? items.length : 0)),
    serialsCount: Number(data.serials_count ?? 0),
    raw: data,
  };
}

const isMissingRpcError = (error) => {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  return code === 'PGRST202' || /could not find the function/i.test(message);
};

const isMissingRelationError = (error) => {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  return (
    code === '42P01' ||
    code === 'PGRST200' ||
    code === 'PGRST205' ||
    /does not exist|could not find the table|could not find a relationship/i.test(message)
  );
};

const buildClashResult = (rows, source) => {
  const clashMap = new Map();
  const clashes = [];

  for (const row of Array.isArray(rows) ? rows : []) {
    const serial = trimOrNull(row?.serial_number)?.toUpperCase();
    if (!serial) continue;
    const normalized = {
      serial_number: serial,
      order_id: row?.order_id ?? null,
      order_status: row?.order_status ?? null,
      item_id: row?.item_id ?? null,
      item_name: row?.item_name ?? null,
      sku: row?.sku ?? null,
      project_id: row?.project_id ?? null,
      project_name: row?.project_name ?? null,
    };
    clashes.push(normalized);
    if (!clashMap.has(serial)) {
      clashMap.set(serial, normalized);
    }
  }

  return { clashes, clashMap, source };
};

export async function checkExistingStockInSerialsViaRpc({
  supabaseClient,
  serialNumbers = [],
  excludeOrderId = null,
}) {
  const uniqueSerials = parseSerialInput(serialNumbers).uniqueSerials;
  if (uniqueSerials.length === 0) {
    return { clashes: [], clashMap: new Map(), source: 'noop' };
  }

  const normalizedExcludeId = trimOrNull(excludeOrderId);

  const { data, error } = await supabaseClient.rpc('check_existing_stock_in_serials', {
    p_serial_numbers: uniqueSerials,
    p_exclude_order_id: normalizedExcludeId,
  });

  if (!error) {
    const rawRows = Array.isArray(data)
      ? data
      : Array.isArray(data?.clashes)
        ? data.clashes
        : [];
    return buildClashResult(rawRows, 'rpc');
  }

  if (!isMissingRpcError(error) || typeof supabaseClient?.from !== 'function') {
    throw wrapRpcError(error, 'Failed to check existing stock-in serial numbers');
  }

  let serialsQuery = supabaseClient
    .from('stock_in_item_serials')
    .select(
      'serial_number, order_id, item_id, project_id, stock_in_orders!inner(id, status), items(name, sku), projects(name)'
    )
    .in('serial_number', uniqueSerials)
    .in('stock_in_orders.status', [
      STOCK_IN_STATUSES.COMPLETED,
      STOCK_IN_STATUSES.PENDING_APPROVAL,
    ]);

  if (normalizedExcludeId) {
    serialsQuery = serialsQuery.neq('order_id', normalizedExcludeId);
  }

  const serialsRes = await serialsQuery;
  if (!serialsRes.error) {
    const mapped = (serialsRes.data || []).map((row) => ({
      serial_number: row.serial_number,
      order_id: row.order_id,
      order_status: row.stock_in_orders?.status ?? null,
      item_id: row.item_id ?? null,
      item_name: row.items?.name ?? null,
      sku: row.items?.sku ?? null,
      project_id: row.project_id ?? null,
      project_name: row.projects?.name ?? null,
    }));
    return buildClashResult(mapped, 'fallback_serials_table');
  }

  if (!isMissingRelationError(serialsRes.error)) {
    throw wrapRpcError(serialsRes.error, 'Failed to check stock_in_item_serials');
  }

  let legacyQuery = supabaseClient
    .from('stock_in_items')
    .select(
      'serial_number, order_id, item_id, name, sku, stock_in_orders!inner(id, status, project_id, projects(name))'
    )
    .not('serial_number', 'is', null)
    .in('stock_in_orders.status', [
      STOCK_IN_STATUSES.COMPLETED,
      STOCK_IN_STATUSES.PENDING_APPROVAL,
    ]);

  if (normalizedExcludeId) {
    legacyQuery = legacyQuery.neq('order_id', normalizedExcludeId);
  }

  const legacyRes = await legacyQuery;
  if (legacyRes.error) {
    throw wrapRpcError(legacyRes.error, 'Failed to check legacy stock_in_items serials');
  }

  const targetSet = new Set(uniqueSerials);
  const matched = [];
  for (const row of legacyRes.data || []) {
    const rowSerials = parseSerialInput(row.serial_number).uniqueSerials;
    for (const sn of rowSerials) {
      if (targetSet.has(sn)) {
        matched.push({
          serial_number: sn,
          order_id: row.order_id,
          order_status: row.stock_in_orders?.status ?? null,
          item_id: row.item_id ?? null,
          item_name: row.name ?? null,
          sku: row.sku ?? null,
          project_id: row.stock_in_orders?.project_id ?? null,
          project_name: row.stock_in_orders?.projects?.name ?? null,
        });
      }
    }
  }

  return buildClashResult(matched, 'fallback_legacy_items');
}
