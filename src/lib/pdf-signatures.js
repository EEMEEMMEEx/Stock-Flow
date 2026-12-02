// Shared field resolvers for the PDF document templates.
// Kept as plain JS (no JSX) so they can be verified with `npm run verify:pdf`.

const firstOf = (value) => (Array.isArray(value) ? value[0] : value) || null;

/**
 * Requester (ผู้ขอเบิก) of a withdrawal order.
 * Tolerates PostgREST returning the embedded profile as an object, an array or null.
 */
export function resolveWithdrawalRequester(order, profile = null) {
  const requester = firstOf(order?.profiles) || firstOf(order?.requester);

  return {
    name: requester?.full_name || order?.requester_name || '...................................................',
    signatureUrl: requester?.signature_url
      || order?.requester_signature_url
      || (order?.requested_by && order.requested_by === profile?.id ? profile?.signature_url : null)
      || null,
  };
}

/**
 * Borrower (ผู้ขอยืม) of a checkout order.
 * `order.borrower` is enriched by Checkouts.jsx from profiles.signature_url of borrower_id.
 */
export function resolveCheckoutBorrower(order) {
  const borrower = firstOf(order?.borrower) || firstOf(order?.borrower_profile);

  return {
    name: order?.borrower_name || borrower?.full_name || '...................................................',
    signatureUrl: order?.borrower_signature_url
      || order?.signature_url
      || borrower?.signature_url
      || null,
  };
}

/**
 * Document number shown in the meta section.
 * withdrawal_orders has no order_number column: work_order_no is the document number.
 */
export function resolveDocumentNumber(order, mode = 'withdrawal') {
  if (mode === 'checkout') return order?.order_number || '—';
  return order?.work_order_no || (order?.id ? `#${order.id.slice(0, 8)}` : '—');
}

export const SIGNATURE_DOTTED_LINE = '...................................................';

const trimOrNull = (value) => {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
};

/**
 * Recorder (ผู้บันทึกรับเข้าพัสดุ) and Approver (ผู้อนุมัติ / ผู้ตรวจสอบคลัง)
 * of a stock-in receipt order.
 *
 * Rules:
 * - Recorder resolves strictly from created_by / order.profiles / received_by_name.
 * - Approver shows name, position, digital signature, and approval date/time ONLY
 *   when status === 'completed' AND explicit approval metadata exists (approved_by,
 *   approver profile, approved_by_name, or approved_at).
 * - When pending approval, draft, or unapproved legacy order, shows the assigned
 *   approver's displayName (warehouse-specific or global default sureerat.r@forth.co.th)
 *   and position in parentheses with NO signature image and blank date line for manual
 *   signing. Never falls back to recorder or "System Administrator".
 */
export function resolveStockInSignatures(order, viewerProfile = null, assignedApprover = null) {
  const recorderProfile = firstOf(order?.profiles) || firstOf(order?.creator);
  const approverProfile = firstOf(order?.approver) || firstOf(order?.approved_by_profile);
  const status = String(order?.status || 'completed').trim().toLowerCase() || 'completed';

  const recorderName =
    trimOrNull(recorderProfile?.full_name) ||
    trimOrNull(order?.received_by_name) ||
    null;

  const recorderPosition = trimOrNull(recorderProfile?.position) || null;

  const recorderSignatureUrl =
    trimOrNull(recorderProfile?.signature_url) ||
    trimOrNull(order?.recorder_signature_url) ||
    (order?.created_by && order.created_by === viewerProfile?.id
      ? trimOrNull(viewerProfile?.signature_url)
      : null) ||
    null;

  const hasExplicitApproval = Boolean(
    order?.approved_by ||
      trimOrNull(approverProfile?.full_name) ||
      trimOrNull(order?.approved_by_name) ||
      order?.approved_at
  );
  const isApproved = status === 'completed' && hasExplicitApproval;

  const assignedDisplayName =
    trimOrNull(assignedApprover?.displayName) ||
    trimOrNull(assignedApprover?.fullName) ||
    trimOrNull(assignedApprover?.primaryEmail) ||
    null;
  const assignedPosition = trimOrNull(assignedApprover?.position) || null;

  const matchesAssignedApprover =
    Boolean(assignedApprover?.userId) &&
    Boolean(order?.approved_by) &&
    order.approved_by === assignedApprover.userId;

  const approvedName =
    trimOrNull(approverProfile?.full_name) ||
    trimOrNull(order?.approved_by_name) ||
    (matchesAssignedApprover ? assignedDisplayName : null) ||
    null;

  const approvedPosition =
    trimOrNull(approverProfile?.position) ||
    (matchesAssignedApprover ? assignedPosition : null) ||
    null;

  const approverName = isApproved ? approvedName : assignedDisplayName;
  const approverPosition = isApproved ? approvedPosition : assignedPosition;

  const approverSignatureUrl = isApproved
    ? trimOrNull(approverProfile?.signature_url) ||
      trimOrNull(order?.approver_signature_url) ||
      (matchesAssignedApprover ? trimOrNull(assignedApprover?.signatureUrl) : null) ||
      (order?.approved_by && order.approved_by === viewerProfile?.id
        ? trimOrNull(viewerProfile?.signature_url)
        : null) ||
      null
    : null;

  return {
    recorder: {
      name: recorderName,
      displayName: recorderName || SIGNATURE_DOTTED_LINE,
      position: recorderPosition,
      signatureUrl: recorderSignatureUrl,
      dateValue: order?.created_at || order?.received_date || null,
    },
    approver: {
      isApproved,
      name: approverName,
      displayName: approverName || SIGNATURE_DOTTED_LINE,
      position: approverPosition,
      signatureUrl: approverSignatureUrl,
      dateValue: isApproved ? order?.approved_at || null : null,
    },
  };
}
