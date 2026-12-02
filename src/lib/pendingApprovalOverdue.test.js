import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_PENDING_APPROVAL_OVERDUE_HOURS,
  canShowPendingApprovers,
  evaluatePendingApprovalOverdue,
  filterApproversForOrder,
  formatWaitingDuration,
  normalizeRpcApproverRows,
  resolvePendingApprovalThresholdHours,
  resolveResponsibleApprovers,
} from './pendingApprovalOverdue.js';

const HOUR_MS = 60 * 60 * 1000;
const BASE_NOW = new Date('2026-12-02T12:00:00.000Z').getTime();

test('resolvePendingApprovalThresholdHours prioritizes system setting, then env, then default 24h', () => {
  assert.equal(resolvePendingApprovalThresholdHours(), DEFAULT_PENDING_APPROVAL_OVERDUE_HOURS);
  assert.equal(resolvePendingApprovalThresholdHours({ settingValue: '12', envValue: '48' }), 12);
  assert.equal(resolvePendingApprovalThresholdHours({ settingValue: '', envValue: '36' }), 36);
  assert.equal(resolvePendingApprovalThresholdHours({ settingValue: 0, envValue: '-5' }), 24);
  assert.equal(resolvePendingApprovalThresholdHours({ settingValue: 'abc', envValue: null }), 24);
  assert.equal(resolvePendingApprovalThresholdHours({ settingValue: '0.5' }), 0.5);
});

test('evaluatePendingApprovalOverdue flags only pending orders strictly exceeding the threshold', () => {
  const exact24hOrder = {
    status: 'pending',
    created_at: new Date(BASE_NOW - 24 * HOUR_MS).toISOString(),
  };
  const exactRes = evaluatePendingApprovalOverdue(exact24hOrder, {
    kind: 'checkout',
    thresholdHours: 24,
    nowMs: BASE_NOW,
  });
  assert.equal(exactRes.isPending, true);
  assert.equal(exactRes.isOverdue, false);

  const overdueOrder = {
    status: 'pending',
    created_at: new Date(BASE_NOW - (24 * HOUR_MS + 1)).toISOString(),
  };
  const overdueRes = evaluatePendingApprovalOverdue(overdueOrder, {
    kind: 'checkout',
    thresholdHours: 24,
    nowMs: BASE_NOW,
  });
  assert.equal(overdueRes.isPending, true);
  assert.equal(overdueRes.isOverdue, true);

  const withdrawalOverdue = evaluatePendingApprovalOverdue(
    {
      status: 'pending',
      requested_at: new Date(BASE_NOW - 51 * HOUR_MS).toISOString(),
    },
    { kind: 'withdrawal', thresholdHours: 24, nowMs: BASE_NOW }
  );
  assert.equal(withdrawalOverdue.isPending, true);
  assert.equal(withdrawalOverdue.isOverdue, true);
  assert.equal(withdrawalOverdue.elapsedMs, 51 * HOUR_MS);
});

test('evaluatePendingApprovalOverdue returns non-pending/non-overdue for approved, active, completed, rejected, and cancelled orders', () => {
  const oldTs = new Date(BASE_NOW - 72 * HOUR_MS).toISOString();
  for (const status of ['approved', 'active', 'partial_returned', 'completed', 'rejected', 'cancelled', 'overdue']) {
    const res = evaluatePendingApprovalOverdue(
      { status, requested_at: oldTs, created_at: oldTs },
      { kind: 'withdrawal', thresholdHours: 24, nowMs: BASE_NOW }
    );
    assert.equal(res.isPending, false, `status ${status} must not be pending`);
    assert.equal(res.isOverdue, false, `status ${status} must not be overdue`);
  }
});

test('formatWaitingDuration formats days+hours, days, hours+minutes, and minutes cleanly', () => {
  assert.equal(formatWaitingDuration((2 * 24 + 3) * HOUR_MS), 'waiting 2d 3h');
  assert.equal(formatWaitingDuration(24 * HOUR_MS), 'waiting 1d');
  assert.equal(formatWaitingDuration(5 * HOUR_MS + 20 * 60 * 1000), 'waiting 5h 20m');
  assert.equal(formatWaitingDuration(4 * HOUR_MS), 'waiting 4h');
  assert.equal(formatWaitingDuration(15 * 60 * 1000), 'waiting 15m');
  assert.equal(formatWaitingDuration(-1000), 'waiting 1m');
});

test('resolveResponsibleApprovers matches active RBAC approvers for checkouts and withdrawals', () => {
  const roles = [
    { id: 'r-staff', code: 'STAFF', name: 'Staff / Requester' },
    { id: 'r-sup', code: 'SUPERVISOR', name: 'Supervisor / Approver' },
    { id: 'r-admin', code: 'ADMIN', name: 'Administrator' },
    { id: 'r-super', code: 'SUPER', name: 'System Administrator' },
    { id: 'r-custom', code: 'LEAD', name: 'Warehouse Lead' },
  ];
  const permissions = [
    { id: 'p-w-app', code: 'withdrawals.approve' },
    { id: 'p-c-app', code: 'checkouts.approve' },
  ];
  const rolePermissions = [
    { role_id: 'r-sup', permission_id: 'p-w-app' },
    { role_id: 'r-sup', permission_id: 'p-c-app' },
    { role_id: 'r-custom', permission_id: 'p-w-app' },
  ];
  const profiles = [
    { id: 'u-staff', full_name: 'Staff One', role: 'staff', role_id: 'r-staff', status: 'active', phone: '080-000-0001' },
    { id: 'u-sup', full_name: 'Somchai Supervisor', role: 'supervisor', role_id: 'r-sup', status: 'active', phone: '081-111-1111' },
    { id: 'u-inactive', full_name: 'Inactive Sup', role: 'supervisor', role_id: 'r-sup', status: 'inactive', phone: '082-222-2222' },
    { id: 'u-admin', full_name: 'Alice Admin', role: 'admin', role_id: 'r-admin', status: 'active', phone: '083-333-3333' },
    { id: 'u-super', full_name: 'Root Super', role: 'super', role_id: 'r-super', status: 'active', phone: null },
    { id: 'u-lead', full_name: 'Lead Approver', role: 'lead', role_id: 'r-custom', status: 'active', phone: '084-444-4444' },
  ];
  const emailsByUserId = {
    'u-sup': 'somchai@example.com',
    'u-admin': 'alice@example.com',
    'u-super': 'super@example.com',
  };

  // Withdrawals: supervisor (withdrawals.approve), lead (withdrawals.approve) — excludes SUPER / System Administrator, staff, inactive, and admin without withdrawals.approve
  const withdrawalApprovers = resolveResponsibleApprovers({
    kind: 'withdrawal',
    profiles,
    roles,
    permissions,
    rolePermissions,
    emailsByUserId,
  });
  assert.deepEqual(
    withdrawalApprovers.map((a) => a.id),
    ['u-sup', 'u-lead']
  );
  assert.equal(withdrawalApprovers[0].phone, '081-111-1111');
  assert.equal(withdrawalApprovers[0].email, 'somchai@example.com');

  // Checkouts: supervisor (checkouts.approve), admin (delegate) — excludes SUPER / System Administrator, lead, staff, and inactive
  const checkoutApprovers = resolveResponsibleApprovers({
    kind: 'checkout',
    profiles,
    roles,
    permissions,
    rolePermissions,
    emailsByUserId,
  });
  assert.deepEqual(
    checkoutApprovers.map((a) => a.id),
    ['u-sup', 'u-admin']
  );
});

test('normalizeRpcApproverRows preserves email/phone and excludes System Administrator (SUPER)', () => {
  const rows = [
    {
      id: 'u-admin-1',
      full_name: 'sureerat.r',
      role_code: 'ADMIN',
      role_name: 'Administrator',
      phone: null,
      email: 'sureerat.r@forth.co.th',
    },
    {
      id: 'u-admin-2',
      full_name: 'sakdipath sawangnath',
      role_code: 'ADMIN',
      role_name: 'Administrator',
      phone: '0887103820',
      email: 'sakdipath@forth.co.th',
    },
    {
      id: 'u-super',
      full_name: 'System Administrator',
      role_code: 'SUPER',
      role_name: 'System Administrator',
      phone: '0863631845',
      email: 'admin@stockflow.com',
    },
  ];

  const normalized = normalizeRpcApproverRows(rows);
  assert.deepEqual(
    normalized.map((a) => ({ id: a.id, fullName: a.fullName, phone: a.phone, email: a.email })),
    [
      { id: 'u-admin-2', fullName: 'sakdipath sawangnath', phone: '0887103820', email: 'sakdipath@forth.co.th' },
      { id: 'u-admin-1', fullName: 'sureerat.r', phone: null, email: 'sureerat.r@forth.co.th' },
    ]
  );
});

test('filterApproversForOrder excludes requester when other approvers exist, keeping sole approver fallback', () => {
  const approvers = [
    { id: 'u-sup', fullName: 'Somchai' },
    { id: 'u-admin', fullName: 'Alice' },
  ];
  const filtered = filterApproversForOrder(approvers, { requested_by: 'u-sup' }, 'withdrawal');
  assert.deepEqual(filtered.map((a) => a.id), ['u-admin']);

  const sole = filterApproversForOrder([{ id: 'u-sup', fullName: 'Somchai' }], { requested_by: 'u-sup' }, 'withdrawal');
  assert.deepEqual(sole.map((a) => a.id), ['u-sup']);
});

test('canShowPendingApprovers permits requester and authorized roles only on pending orders', () => {
  const pendingWithdrawal = { id: 'w1', status: 'pending', requested_by: 'u-req' };
  const approvedWithdrawal = { id: 'w2', status: 'approved', requested_by: 'u-req' };
  const pendingCheckout = { id: 'c1', status: 'pending', created_by: 'u-req', borrower_id: 'u-bor' };

  const requesterAuth = { profile: { id: 'u-req', role: 'staff' }, permissions: ['withdrawals.view'] };
  const otherStaffAuth = { profile: { id: 'u-other', role: 'staff' }, permissions: ['withdrawals.view'] };
  const supervisorAuth = { profile: { id: 'u-sup', role: 'supervisor' }, permissions: ['withdrawals.approve'] };

  assert.equal(canShowPendingApprovers({ order: pendingWithdrawal, kind: 'withdrawal', authContext: requesterAuth }), true);
  assert.equal(canShowPendingApprovers({ order: pendingWithdrawal, kind: 'withdrawal', authContext: supervisorAuth }), true);
  assert.equal(canShowPendingApprovers({ order: pendingWithdrawal, kind: 'withdrawal', authContext: otherStaffAuth }), false);
  assert.equal(canShowPendingApprovers({ order: approvedWithdrawal, kind: 'withdrawal', authContext: requesterAuth }), false);
  assert.equal(canShowPendingApprovers({ order: approvedWithdrawal, kind: 'withdrawal', authContext: supervisorAuth }), false);

  const borrowerAuth = { profile: { id: 'u-bor', role: 'staff' }, permissions: ['checkouts.view'] };
  assert.equal(canShowPendingApprovers({ order: pendingCheckout, kind: 'checkout', authContext: borrowerAuth }), true);
  assert.equal(canShowPendingApprovers({ order: pendingCheckout, kind: 'checkout', authContext: otherStaffAuth }), false);
});
