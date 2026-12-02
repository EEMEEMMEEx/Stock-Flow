import test from 'node:test';
import assert from 'node:assert/strict';

import {
  canUserApproveStockIn,
  DEFAULT_GLOBAL_APPROVER_EMAIL,
  isValidApproverEmail,
  normalizeBackupEmails,
  resolveAssignedStockInApprover,
} from './stockInApprovers.js';

test('email validation and backup list normalization reject malformed addresses and dedupe primary', () => {
  assert.equal(isValidApproverEmail('sureerat.r@forth.co.th'), true);
  assert.equal(isValidApproverEmail('  Sureerat.R@Forth.CO.TH  '), true);
  assert.equal(isValidApproverEmail('not-an-email'), false);
  assert.equal(isValidApproverEmail(''), false);

  const validBackups = normalizeBackupEmails(
    'backup1@forth.co.th, sureerat.r@forth.co.th; BACKUP2@forth.co.th, backup1@forth.co.th',
    'sureerat.r@forth.co.th'
  );
  assert.equal(validBackups.valid, true);
  assert.deepEqual(validBackups.emails, ['backup1@forth.co.th', 'backup2@forth.co.th']);

  const badBackups = normalizeBackupEmails('ok@forth.co.th, bad-email', 'sureerat.r@forth.co.th');
  assert.equal(badBackups.valid, false);
  assert.deepEqual(badBackups.invalidEmails, ['bad-email']);
});

test('resolveAssignedStockInApprover resolves warehouse override, global default, and missing user fallback', () => {
  const usersByEmail = new Map([
    [
      'sureerat.r@forth.co.th',
      {
        id: 'u-sureerat',
        full_name: 'สุรีรัตน์ รุ่งเรือง',
        position: 'ผู้จัดการฝ่ายคลังสินค้า',
        signature_url: 'avatars/sureerat-sig.png',
      },
    ],
    [
      'factoryc.lead@forth.co.th',
      {
        id: 'u-factoryc',
        full_name: 'สมชาย โรงงานซี',
        position: 'หัวหน้าคลัง Factory C',
        signature_url: 'avatars/factoryc-sig.png',
      },
    ],
  ]);

  const configs = [
    {
      project_id: null,
      primary_approver_email: DEFAULT_GLOBAL_APPROVER_EMAIL,
      backup_approver_emails: ['backup.global@forth.co.th'],
      is_active: true,
    },
    {
      project_id: 'proj-factory-c',
      primary_approver_email: 'factoryc.lead@forth.co.th',
      backup_approver_emails: ['sureerat.r@forth.co.th'],
      is_active: true,
    },
  ];

  // 1. Warehouse-specific override
  const whResolved = resolveAssignedStockInApprover({
    projectId: 'proj-factory-c',
    approverConfigs: configs,
    usersByEmail,
  });
  assert.equal(whResolved.scope, 'warehouse');
  assert.equal(whResolved.primaryEmail, 'factoryc.lead@forth.co.th');
  assert.equal(whResolved.displayName, 'สมชาย โรงงานซี');
  assert.equal(whResolved.position, 'หัวหน้าคลัง Factory C');
  assert.equal(whResolved.signatureUrl, 'avatars/factoryc-sig.png');
  assert.equal(whResolved.userFound, true);
  assert.deepEqual(whResolved.allowedEmails, [
    'factoryc.lead@forth.co.th',
    'sureerat.r@forth.co.th',
  ]);

  // 2. Fallback to global default for unmapped warehouse
  const globalResolved = resolveAssignedStockInApprover({
    projectId: 'proj-ems-sap',
    approverConfigs: configs,
    usersByEmail,
  });
  assert.equal(globalResolved.scope, 'global_default');
  assert.equal(globalResolved.primaryEmail, 'sureerat.r@forth.co.th');
  assert.equal(globalResolved.displayName, 'สุรีรัตน์ รุ่งเรือง');
  assert.equal(globalResolved.position, 'ผู้จัดการฝ่ายคลังสินค้า');

  // 3. Missing user record falls back cleanly to email (never recorder or System Administrator)
  const missingUser = resolveAssignedStockInApprover({
    projectId: 'proj-ems-sap',
    approverConfigs: [],
    usersByEmail: new Map(),
  });
  assert.equal(missingUser.scope, 'system_fallback');
  assert.equal(missingUser.primaryEmail, 'sureerat.r@forth.co.th');
  assert.equal(missingUser.userFound, false);
  assert.equal(missingUser.displayName, 'sureerat.r@forth.co.th');
  assert.equal(missingUser.signatureUrl, null);
});

test('canUserApproveStockIn allows only assigned primary, backup, or admin', () => {
  const assigned = resolveAssignedStockInApprover({
    projectId: 'proj-1',
    approverConfigs: [
      {
        project_id: null,
        primary_approver_email: 'sureerat.r@forth.co.th',
        backup_approver_emails: ['backup@forth.co.th'],
        is_active: true,
      },
    ],
  });

  assert.equal(canUserApproveStockIn({ userEmail: 'sureerat.r@forth.co.th', isAdmin: false, assignedApprover: assigned }), true);
  assert.equal(canUserApproveStockIn({ userEmail: 'BACKUP@FORTH.CO.TH', isAdmin: false, assignedApprover: assigned }), true);
  assert.equal(canUserApproveStockIn({ userEmail: 'other.staff@forth.co.th', isAdmin: false, assignedApprover: assigned }), false);
  assert.equal(canUserApproveStockIn({ userEmail: 'other.admin@forth.co.th', isAdmin: true, assignedApprover: assigned }), true);
});
