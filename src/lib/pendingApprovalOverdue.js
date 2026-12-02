import {
  canAccessCheckoutRecord,
  canAccessWithdrawalRecord,
  isSameId,
} from './orderHistoryAuth.js';
import { getRoleLabel, isSuperRole, normalizeRoleCode } from './roleUtils.js';

export const DEFAULT_PENDING_APPROVAL_OVERDUE_HOURS = 24;
export const PENDING_APPROVAL_OVERDUE_SETTING_KEY = 'pending_approval_overdue_hours';

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const CHECKOUT_APPROVER_PERMISSIONS = new Set(['checkouts.approve']);
const CHECKOUT_DELEGATE_ROLES = new Set(['ADMIN']);

const WITHDRAWAL_APPROVER_PERMISSIONS = new Set(['withdrawals.approve', 'inventory.approve']);
const WITHDRAWAL_DELEGATE_ROLES = new Set([]);

const FALLBACK_APPROVER_ROLES = new Set(['SUPERVISOR', 'ADMIN']);

const ROLE_DISPLAY_PRIORITY = {
  SUPERVISOR: 0,
  ADMIN: 1,
};

const isExcludedSystemAdmin = ({ roleCode, fullName, email }) => {
  if (isSuperRole(roleCode)) return true;
  if (String(email || '').trim().toLowerCase() === 'admin@stockflow.com') return true;
  if (String(fullName || '').trim().toLowerCase() === 'system administrator') return true;
  return false;
};

export const parsePositiveHours = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
};

export const resolvePendingApprovalThresholdHours = ({
  settingValue,
  envValue,
  fallbackHours = DEFAULT_PENDING_APPROVAL_OVERDUE_HOURS,
} = {}) => {
  return (
    parsePositiveHours(settingValue) ??
    parsePositiveHours(envValue) ??
    parsePositiveHours(fallbackHours) ??
    DEFAULT_PENDING_APPROVAL_OVERDUE_HOURS
  );
};

export const isPendingApprovalOrder = (order) => {
  if (!order || typeof order !== 'object') return false;
  return String(order.status || '').toLowerCase().trim() === 'pending';
};

export const getPendingStartTimestamp = (order, kind = 'withdrawal') => {
  if (!order || typeof order !== 'object') return null;
  if (kind === 'checkout') {
    return order.created_at || order.checkout_date || null;
  }
  return order.requested_at || order.created_at || null;
};

export const evaluatePendingApprovalOverdue = (
  order,
  {
    kind = 'withdrawal',
    thresholdHours = DEFAULT_PENDING_APPROVAL_OVERDUE_HOURS,
    nowMs = Date.now(),
  } = {}
) => {
  const safeThresholdHours = resolvePendingApprovalThresholdHours({
    settingValue: thresholdHours,
  });
  const thresholdMs = safeThresholdHours * HOUR_MS;

  if (!isPendingApprovalOrder(order)) {
    return {
      isPending: false,
      isOverdue: false,
      waitingSince: null,
      elapsedMs: 0,
      thresholdMs,
      thresholdHours: safeThresholdHours,
    };
  }

  const startRaw = getPendingStartTimestamp(order, kind);
  if (!startRaw) {
    return {
      isPending: true,
      isOverdue: false,
      waitingSince: null,
      elapsedMs: 0,
      thresholdMs,
      thresholdHours: safeThresholdHours,
    };
  }

  const startDate = new Date(startRaw);
  const startMs = startDate.getTime();
  if (Number.isNaN(startMs)) {
    return {
      isPending: true,
      isOverdue: false,
      waitingSince: null,
      elapsedMs: 0,
      thresholdMs,
      thresholdHours: safeThresholdHours,
    };
  }

  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const elapsedMs = Math.max(0, safeNowMs - startMs);

  return {
    isPending: true,
    isOverdue: elapsedMs > thresholdMs,
    waitingSince: startDate,
    elapsedMs,
    thresholdMs,
    thresholdHours: safeThresholdHours,
  };
};

export const splitWaitingDuration = (elapsedMs) => {
  const safeMs = Math.max(0, Number(elapsedMs) || 0);
  const totalMinutes = Math.floor(safeMs / MINUTE_MS);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  return { days, hours, minutes, totalMinutes };
};

const interpolateTemplate = (template, params = {}) => {
  return String(template).replace(/\{\{(\w+)\}\}/g, (_, key) =>
    params[key] !== undefined ? String(params[key]) : ''
  );
};

export const formatWaitingDuration = (elapsedMs, t = null) => {
  const { days, hours, minutes } = splitWaitingDuration(elapsedMs);
  const translate = (key, fallback, params) => {
    if (typeof t === 'function') {
      return t(key, fallback, params);
    }
    return interpolateTemplate(fallback, params);
  };

  if (days > 0 && hours > 0) {
    return translate('pendingApprovalOverdue.waitingDaysHours', 'waiting {{days}}d {{hours}}h', {
      days,
      hours,
    });
  }
  if (days > 0) {
    return translate('pendingApprovalOverdue.waitingDays', 'waiting {{days}}d', { days });
  }
  if (hours > 0 && minutes > 0) {
    return translate(
      'pendingApprovalOverdue.waitingHoursMinutes',
      'waiting {{hours}}h {{minutes}}m',
      { hours, minutes }
    );
  }
  if (hours > 0) {
    return translate('pendingApprovalOverdue.waitingHours', 'waiting {{hours}}h', { hours });
  }
  return translate('pendingApprovalOverdue.waitingMinutes', 'waiting {{minutes}}m', {
    minutes: Math.max(1, minutes),
  });
};

export const getOrderRequesterIds = (order, kind = 'withdrawal') => {
  if (!order || typeof order !== 'object') return [];
  const rawIds =
    kind === 'checkout'
      ? [order.created_by, order.borrower_id]
      : [order.requested_by];

  const seen = new Set();
  const result = [];
  for (const rawId of rawIds) {
    if (!rawId) continue;
    const trimmed = String(rawId).trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
};

export const canShowPendingApprovers = ({ order, kind = 'withdrawal', authContext } = {}) => {
  if (!isPendingApprovalOrder(order) || !authContext) return false;
  if (kind === 'checkout') {
    return canAccessCheckoutRecord(order, authContext);
  }
  if (kind === 'withdrawal') {
    return canAccessWithdrawalRecord(order, authContext);
  }
  return false;
};

const normalizeContactText = (value) => {
  const trimmed = String(value ?? '').trim();
  return trimmed || null;
};

const lookupEmail = (emailsByUserId, userId) => {
  if (!emailsByUserId || !userId) return null;
  if (emailsByUserId instanceof Map) {
    return (
      normalizeContactText(emailsByUserId.get(userId)) ||
      normalizeContactText(emailsByUserId.get(String(userId).toLowerCase()))
    );
  }
  return (
    normalizeContactText(emailsByUserId[userId]) ||
    normalizeContactText(emailsByUserId[String(userId).toLowerCase()])
  );
};

export const filterApproversForOrder = (approvers = [], order, kind = 'withdrawal') => {
  if (!Array.isArray(approvers) || approvers.length === 0) return [];
  const requesterIds = getOrderRequesterIds(order, kind);
  if (requesterIds.length === 0) return approvers;

  const withoutRequester = approvers.filter(
    (approver) => !requesterIds.some((reqId) => isSameId(approver.id, reqId))
  );
  return withoutRequester.length > 0 ? withoutRequester : approvers;
};

export const resolveResponsibleApprovers = ({
  kind = 'withdrawal',
  profiles = [],
  roles = [],
  permissions = [],
  rolePermissions = [],
  emailsByUserId = null,
  excludeUserIds = [],
} = {}) => {
  if (!Array.isArray(profiles) || profiles.length === 0) return [];

  const requiredPermissions =
    kind === 'checkout' ? CHECKOUT_APPROVER_PERMISSIONS : WITHDRAWAL_APPROVER_PERMISSIONS;
  const delegateRoles =
    kind === 'checkout' ? CHECKOUT_DELEGATE_ROLES : WITHDRAWAL_DELEGATE_ROLES;

  const roleById = new Map();
  const roleByCode = new Map();
  for (const role of roles || []) {
    if (!role) continue;
    if (role.id) roleById.set(String(role.id).toLowerCase(), role);
    if (role.code) roleByCode.set(normalizeRoleCode(role.code), role);
  }

  const permCodeById = new Map();
  for (const perm of permissions || []) {
    if (perm?.id && perm?.code) {
      permCodeById.set(String(perm.id).toLowerCase(), String(perm.code).trim());
    }
  }

  const permCodesByRoleId = new Map();
  for (const rp of rolePermissions || []) {
    if (!rp?.role_id || !rp?.permission_id) continue;
    const permCode = permCodeById.get(String(rp.permission_id).toLowerCase());
    if (!permCode) continue;
    const roleKey = String(rp.role_id).toLowerCase();
    if (!permCodesByRoleId.has(roleKey)) {
      permCodesByRoleId.set(roleKey, new Set());
    }
    permCodesByRoleId.get(roleKey).add(permCode);
  }

  const hasDynamicRbacData = permCodeById.size > 0 && permCodesByRoleId.size > 0;
  const deduped = new Map();

  for (const profile of profiles) {
    if (!profile?.id) continue;
    if (String(profile.status || '').toLowerCase().trim() !== 'active') continue;

    const matchedRole =
      (profile.role_id ? roleById.get(String(profile.role_id).toLowerCase()) : null) ||
      (profile.role ? roleByCode.get(normalizeRoleCode(profile.role)) : null) ||
      null;

    const roleCode = normalizeRoleCode(matchedRole?.code || profile.role);
    const email = lookupEmail(emailsByUserId, profile.id);

    if (isExcludedSystemAdmin({ roleCode, fullName: profile.full_name, email })) {
      continue;
    }

    let canApprove = delegateRoles.has(roleCode);

    if (!canApprove && hasDynamicRbacData && matchedRole?.id) {
      const rolePerms = permCodesByRoleId.get(String(matchedRole.id).toLowerCase());
      if (rolePerms) {
        for (const reqPerm of requiredPermissions) {
          if (rolePerms.has(reqPerm)) {
            canApprove = true;
            break;
          }
        }
      }
    } else if (!canApprove && !hasDynamicRbacData) {
      canApprove = FALLBACK_APPROVER_ROLES.has(roleCode);
    }

    if (!canApprove) continue;

    const idKey = String(profile.id).trim().toLowerCase();
    if (deduped.has(idKey)) continue;

    const fullName = normalizeContactText(profile.full_name) || getRoleLabel(roleCode, matchedRole?.name);
    deduped.set(idKey, {
      id: String(profile.id).trim(),
      fullName,
      roleCode,
      roleLabel: getRoleLabel(roleCode, matchedRole?.name),
      phone: normalizeContactText(profile.phone),
      email,
    });
  }

  const sorted = Array.from(deduped.values()).sort((a, b) => {
    const prioA = ROLE_DISPLAY_PRIORITY[a.roleCode] ?? 3;
    const prioB = ROLE_DISPLAY_PRIORITY[b.roleCode] ?? 3;
    if (prioA !== prioB) return prioA - prioB;
    return a.fullName.localeCompare(b.fullName);
  });

  if (!Array.isArray(excludeUserIds) || excludeUserIds.length === 0) {
    return sorted;
  }

  const filtered = sorted.filter(
    (approver) => !excludeUserIds.some((excludedId) => isSameId(approver.id, excludedId))
  );
  return filtered.length > 0 ? filtered : sorted;
};

export const normalizeRpcApproverRows = (rows = []) => {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const deduped = new Map();
  for (const row of rows) {
    if (!row?.id) continue;
    const roleCode = normalizeRoleCode(row.role_code || row.role);
    const email = normalizeContactText(row.email);
    const rawName = normalizeContactText(row.full_name);

    if (isExcludedSystemAdmin({ roleCode, fullName: rawName, email })) {
      continue;
    }

    const idKey = String(row.id).trim().toLowerCase();
    if (deduped.has(idKey)) continue;

    const roleLabel = getRoleLabel(roleCode, row.role_name);
    deduped.set(idKey, {
      id: String(row.id).trim(),
      fullName: rawName || roleLabel,
      roleCode,
      roleLabel,
      phone: normalizeContactText(row.phone),
      email,
    });
  }

  return Array.from(deduped.values()).sort((a, b) => {
    const prioA = ROLE_DISPLAY_PRIORITY[a.roleCode] ?? 3;
    const prioB = ROLE_DISPLAY_PRIORITY[b.roleCode] ?? 3;
    if (prioA !== prioB) return prioA - prioB;
    return a.fullName.localeCompare(b.fullName);
  });
};
