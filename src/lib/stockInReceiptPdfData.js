import {
  formatReportDateTime,
  formatReportQuantity,
  toFiniteNumber,
} from './reportPdfData.js';
import {
  getStockInWarehouseName,
  normalizeAttachmentsPayload,
} from './stockInSubmission.js';
import { extractItemSerials, formatSerialsInline } from './stockInSerials.js';
import { resolveStockInSignatures } from './pdf-signatures.js';
import { resolveAssignedStockInApprover } from './stockInApprovers.js';

export const STOCK_IN_PDF_STATUS_LABELS = Object.freeze({
  completed: 'รับเข้าคลังสำเร็จ (Completed)',
  pending_approval: 'รออนุมัติ (Pending Approval)',
  draft: 'แบบร่าง (Draft)',
  rejected: 'ถูกปฏิเสธ / ยกเลิก (Rejected)',
});

export const DATE_PLACEHOLDER_LINE = '....../....../...........';

const textOrDash = (value) => {
  if (value === null || value === undefined) return '-';
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : '-';
};

export function formatSignedReportQuantity(value) {
  const num = toFiniteNumber(value);
  const absFormatted = formatReportQuantity(Math.abs(num));
  if (num > 0) return `+${absFormatted}`;
  if (num < 0) return `-${absFormatted}`;
  return '0';
}

export function buildStockInReceiptPdfData(order = {}, items = [], options = {}) {
  const safeOrder = order || {};
  const safeItems = Array.isArray(items) ? items : [];
  const {
    viewerProfile = null,
    assignedApprover = null,
    approverConfigs = null,
    resolveUrl = (url) => url || '',
  } = options || {};

  const status = String(safeOrder.status || 'completed').trim().toLowerCase() || 'completed';
  const statusLabel = STOCK_IN_PDF_STATUS_LABELS[status] || status;
  const docCode = safeOrder.id
    ? `SI-${String(safeOrder.id).slice(0, 8).toUpperCase()}`
    : 'SI-RECEIPT';

  const projectCode = safeOrder.projects?.project_code
    ? String(safeOrder.projects.project_code).trim()
    : '';
  const warehouseName = getStockInWarehouseName(safeOrder.projects);
  const warehouseDisplay =
    [projectCode ? `[${projectCode}]` : '', warehouseName].filter(Boolean).join(' ') || '-';

  const normalizedAssignedApprover = assignedApprover
    ? assignedApprover.displayName
      ? assignedApprover
      : resolveAssignedStockInApprover({
          projectId: safeOrder.project_id || safeOrder.projects?.id || null,
          rpcResolved: assignedApprover,
        })
    : Array.isArray(approverConfigs)
      ? resolveAssignedStockInApprover({
          projectId: safeOrder.project_id || safeOrder.projects?.id || null,
          approverConfigs,
        })
      : resolveAssignedStockInApprover({
          projectId: safeOrder.project_id || safeOrder.projects?.id || null,
        });

  const signatures = resolveStockInSignatures(
    safeOrder,
    viewerProfile,
    normalizedAssignedApprover
  );
  const receiptDateStr = formatReportDateTime(signatures.recorder.dateValue);
  const approvedDateStr = signatures.approver.dateValue
    ? formatReportDateTime(signatures.approver.dateValue)
    : null;

  const recorderName = textOrDash(signatures.recorder.name);
  const recorderDisplayName = signatures.recorder.displayName;
  const recorderPosition = signatures.recorder.position || null;
  const recorderSignatureUrl = signatures.recorder.signatureUrl
    ? resolveUrl(signatures.recorder.signatureUrl) || null
    : null;

  const approverName = signatures.approver.name;
  const approverDisplayName = signatures.approver.displayName;
  const approverPosition = signatures.approver.position || null;
  const approverSignatureUrl = signatures.approver.signatureUrl
    ? resolveUrl(signatures.approver.signatureUrl) || null
    : null;

  const attachments = normalizeAttachmentsPayload(safeOrder.attachment_urls || []);

  let netReceivedQty = 0;
  const rows = safeItems.map((item, idx) => {
    const quantity = toFiniteNumber(item?.quantity);
    netReceivedQty += quantity;

    const isChild =
      String(item?.item_type || '').toUpperCase() === 'CHILD' || Boolean(item?.parent_sku);
    const rawMasterName = item?.items?.name ? String(item.items.name).trim() : '';
    const rawMasterSku = item?.items?.sku ? String(item.items.sku).trim() : '';
    const rawNotes = item?.notes ? String(item.notes).trim() : '';

    const itemName =
      rawMasterName && rawMasterName !== rawMasterSku
        ? rawMasterName
        : rawNotes || rawMasterName || rawMasterSku || '-';

    const skuText = textOrDash(rawMasterSku || item?.sku || item?.part_number);
    const modelText = textOrDash(item?.model || item?.items?.model);
    const unitText = textOrDash(item?.items?.unit || item?.unit || 'ชิ้น');

    const serialNumbers = extractItemSerials(item);
    const serialLabel =
      serialNumbers.length > 0
        ? `S/N (${serialNumbers.length}): ${formatSerialsInline(serialNumbers)}`
        : '';
    const partStr = item?.part_number ? String(item.part_number).trim() : '';
    const otherRemarks = [
      partStr && partStr !== skuText ? `PN: ${partStr}` : '',
      rawNotes && rawNotes !== itemName ? rawNotes : '',
    ].filter(Boolean);
    const noteParts = [serialLabel, ...otherRemarks].filter(Boolean);

    return {
      id: item?.id || `row-${idx}`,
      seq: idx + 1,
      isChild,
      itemType: isChild ? 'CHILD' : 'PARENT',
      parentSku: item?.parent_sku ? String(item.parent_sku).trim() : '',
      sku: skuText,
      itemName,
      model: modelText,
      quantity,
      signedQuantity: formatSignedReportQuantity(quantity),
      unit: unitText,
      serialNumbers,
      otherRemarks,
      remarks: noteParts.length > 0 ? noteParts.join(' | ') : '-',
    };
  });

  return {
    docCode,
    status,
    statusLabel,
    warehouseDisplay,
    warehouseName: warehouseName || '-',
    projectCode,
    supplier: textOrDash(safeOrder.supplier),
    poNumber: textOrDash(safeOrder.po_number),
    recorderName,
    recorderDisplayName,
    recorderPosition,
    recorderSignatureUrl,
    receiptDateStr,
    receiptDateDisplay: receiptDateStr !== '-' ? receiptDateStr : DATE_PLACEHOLDER_LINE,
    notes: textOrDash(safeOrder.notes),
    rejectionReason: safeOrder.rejection_reason ? String(safeOrder.rejection_reason).trim() : '',
    isApproved: signatures.approver.isApproved,
    assignedApprover: normalizedAssignedApprover,
    approverName,
    approverDisplayName,
    approverPosition,
    approverSignatureUrl,
    approvedDateStr,
    approvedDateDisplay: approvedDateStr || DATE_PLACEHOLDER_LINE,
    attachments,
    rows,
    totalItemCount: rows.length,
    netReceivedQty,
    signedNetReceivedQty: formatSignedReportQuantity(netReceivedQty),
    formattedNetReceivedQty: formatReportQuantity(netReceivedQty),
  };
}
