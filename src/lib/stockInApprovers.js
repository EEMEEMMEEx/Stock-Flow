export const DEFAULT_GLOBAL_APPROVER_EMAIL = 'sureerat.r@forth.co.th';

const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export const normalizeEmail = (value) => String(value ?? '').trim().toLowerCase();

export function isValidApproverEmail(email) {
  const norm = normalizeEmail(email);
  return norm.length > 0 && EMAIL_PATTERN.test(norm);
}

export function normalizeBackupEmails(input, primaryEmail = '') {
  const normPrimary = normalizeEmail(primaryEmail);
  const rawTokens = Array.isArray(input)
    ? input
    : String(input ?? '')
        .split(/[\s,;]+/)
        .filter(Boolean);

  const emails = [];
  const invalidEmails = [];

  for (const raw of rawTokens) {
    const norm = normalizeEmail(raw);
    if (!norm) continue;
    if (!EMAIL_PATTERN.test(norm)) {
      invalidEmails.push(String(raw).trim());
      continue;
    }
    if (norm !== normPrimary && !emails.includes(norm)) {
      emails.push(norm);
    }
  }

  return {
    valid: invalidEmails.length === 0,
    emails,
    invalidEmails,
  };
}

/**
 * Normalize an RPC response from `resolve_stock_in_approver` OR resolve locally
 * from a list of `stock_in_approvers` rows + optional `usersByEmail` lookup map.
 *
 * Precedence:
 * 1. Active warehouse-specific config (project_id === projectId)
 * 2. Active global default config (project_id == null)
 * 3. System fallback ('sureerat.r@forth.co.th')
 */
export function resolveAssignedStockInApprover({
  projectId = null,
  approverConfigs = [],
  rpcResolved = null,
  usersByEmail = null,
  fallbackEmail = DEFAULT_GLOBAL_APPROVER_EMAIL,
} = {}) {
  const resolveProfileByEmail = (email, embeddedProfile = null) => {
    const norm = normalizeEmail(email);
    const fromMap =
      usersByEmail instanceof Map
        ? usersByEmail.get(norm)
        : usersByEmail && typeof usersByEmail === 'object'
          ? usersByEmail[norm]
          : null;
    const src = embeddedProfile?.found || embeddedProfile?.user_id || embeddedProfile?.full_name
      ? embeddedProfile
      : fromMap || embeddedProfile || null;

    const fullName = src?.full_name ? String(src.full_name).trim() : '';
    const position = src?.position ? String(src.position).trim() : '';
    const signatureUrl = src?.signature_url ? String(src.signature_url).trim() : '';
    const userId = src?.user_id || src?.id || null;
    const userFound = Boolean(src?.found || userId || fullName);

    return {
      userId,
      email: norm,
      fullName: fullName || null,
      displayName: fullName || norm || fallbackEmail,
      position: position || null,
      signatureUrl: signatureUrl || null,
      userFound,
    };
  };

  if (rpcResolved && typeof rpcResolved === 'object' && rpcResolved.primary_email) {
    const primaryEmail = normalizeEmail(rpcResolved.primary_email) || fallbackEmail;
    const backupEmails = Array.isArray(rpcResolved.backup_emails)
      ? rpcResolved.backup_emails.map(normalizeEmail).filter(Boolean)
      : [];
    const primary = resolveProfileByEmail(primaryEmail, rpcResolved.primary || null);

    return {
      scope: rpcResolved.scope || 'global_default',
      projectId: rpcResolved.project_id ?? projectId ?? null,
      primaryEmail,
      backupEmails,
      allowedEmails: Array.from(new Set([primaryEmail, ...backupEmails])),
      ...primary,
    };
  }

  const activeConfigs = (Array.isArray(approverConfigs) ? approverConfigs : []).filter(
    (row) => row && row.is_active !== false && isValidApproverEmail(row.primary_approver_email)
  );

  const warehouseConfig = projectId
    ? activeConfigs.find((row) => row.project_id === projectId) || null
    : null;
  const globalConfig = activeConfigs.find((row) => !row.project_id) || null;
  const chosen = warehouseConfig || globalConfig || null;

  const scope = warehouseConfig
    ? 'warehouse'
    : globalConfig
      ? 'global_default'
      : 'system_fallback';
  const primaryEmail = chosen
    ? normalizeEmail(chosen.primary_approver_email)
    : normalizeEmail(fallbackEmail);
  const backupEmails = chosen
    ? normalizeBackupEmails(chosen.backup_approver_emails || [], primaryEmail).emails
    : [];
  const primary = resolveProfileByEmail(primaryEmail, chosen?.primary || null);

  return {
    scope,
    projectId: chosen?.project_id ?? projectId ?? null,
    primaryEmail,
    backupEmails,
    allowedEmails: Array.from(new Set([primaryEmail, ...backupEmails])),
    ...primary,
  };
}

export function canUserApproveStockIn({
  userEmail = '',
  isAdmin = false,
  assignedApprover = null,
} = {}) {
  if (isAdmin) return true;
  const norm = normalizeEmail(userEmail);
  if (!norm || !assignedApprover) return false;
  const allowed = Array.isArray(assignedApprover.allowedEmails)
    ? assignedApprover.allowedEmails
    : [assignedApprover.primaryEmail, ...(assignedApprover.backupEmails || [])]
        .map(normalizeEmail)
        .filter(Boolean);
  return allowed.includes(norm);
}
