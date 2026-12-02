import test from 'node:test';
import assert from 'node:assert/strict';

import { formatReportDateTime } from './reportPdfData.js';
import {
  buildStockInReceiptPdfData,
  DATE_PLACEHOLDER_LINE,
  formatSignedReportQuantity,
} from './stockInReceiptPdfData.js';

test('formatReportDateTime formats ISO timestamps in Buddhist Era and returns "-" on empty', () => {
  assert.equal(formatReportDateTime(null), '-');
  assert.equal(formatReportDateTime(''), '-');
  assert.equal(formatReportDateTime('2026-11-21'), '21/11/2569');

  const localSample = new Date(2026, 10, 21, 16, 7);
  assert.equal(formatReportDateTime(localSample), '21/11/2569 16:07');
});

test('formatSignedReportQuantity formats positive, negative, and zero quantities with separators', () => {
  assert.equal(formatSignedReportQuantity(1), '+1');
  assert.equal(formatSignedReportQuantity(1250), '+1,250');
  assert.equal(formatSignedReportQuantity(-3), '-3');
  assert.equal(formatSignedReportQuantity(0), '0');
});

test('buildStockInReceiptPdfData falls back to assigned global approver (sureerat.r@forth.co.th) with blank date for unapproved legacy SI-31600B12', () => {
  const order = {
    id: '31600b12-aaaa-4bbb-8ccc-111111111111',
    status: 'completed',
    supplier: null,
    po_number: '',
    notes: 'Stock balance adjusted (+1 ชิ้น) | Reason: นั้นสิ',
    created_by: 'u-admin',
    created_at: new Date(2026, 10, 21, 16, 7),
    approved_by: null,
    approved_at: null,
    projects: {
      project_code: '20317-9999, 25310-9999',
      name: 'DOPA-DTRS | USO-SHF',
      location: 'คลัง EMS (SAP)',
    },
    profiles: {
      id: 'u-admin',
      full_name: 'System Administrator',
      signature_url: 'avatars/admin-sig.png',
    },
    attachment_urls: [],
  };

  const items = [
    {
      id: 'item-1',
      item_type: 'PARENT',
      quantity: 1,
      model: 'Hytera/Base',
      notes: 'Stock balance increased | Reason: นั้นสิ',
      items: {
        sku: '30207-0024-01718',
        name: 'TETRA DIB-R5 outdoor, 1 carrier',
        model: 'Hytera/Base',
        unit: 'ชิ้น',
      },
    },
  ];

  const data = buildStockInReceiptPdfData(order, items, {
    resolveUrl: (key) => `https://cdn.example/${key}`,
  });

  assert.equal(data.docCode, 'SI-31600B12');
  assert.equal(data.warehouseDisplay, '[20317-9999, 25310-9999] คลัง EMS (SAP)');
  assert.equal(data.recorderName, 'System Administrator');
  assert.equal(data.recorderSignatureUrl, 'https://cdn.example/avatars/admin-sig.png');
  assert.equal(data.receiptDateStr, '21/11/2569 16:07');
  assert.equal(data.isApproved, false);
  assert.equal(data.approverDisplayName, 'sureerat.r@forth.co.th');
  assert.notEqual(data.approverDisplayName, 'System Administrator');
  assert.equal(data.approverSignatureUrl, null);
  assert.equal(data.approvedDateStr, null);
  assert.equal(data.approvedDateDisplay, DATE_PLACEHOLDER_LINE);
});

test('buildStockInReceiptPdfData shows assigned approver name & position with blank date/signature when pending approval', () => {
  const order = {
    id: 'fa1070d5-1111-4222-8333-444444444444',
    project_id: 'proj-ems-sap',
    status: 'pending_approval',
    created_by: 'u-staff',
    created_at: new Date(2026, 10, 22, 10, 30),
    approved_by: null,
    approved_at: null,
    profiles: { id: 'u-staff', full_name: 'วิชัย เจ้าหน้าที่คลัง', signature_url: 'avatars/staff.png' },
    projects: {
      id: 'proj-ems-sap',
      project_code: '20317-9999, 25310-9999',
      name: 'DOPA-DTRS | USO-SHF',
      location: 'คลัง EMS (SAP)',
    },
  };

  const assignedApprover = {
    scope: 'global_default',
    primary_email: 'sureerat.r@forth.co.th',
    backup_emails: [],
    primary: {
      user_id: 'u-sureerat',
      email: 'sureerat.r@forth.co.th',
      full_name: 'สุรีรัตน์ รุ่งเรือง',
      position: 'ผู้จัดการฝ่ายคลังสินค้า',
      signature_url: 'avatars/sureerat.png',
      found: true,
    },
  };

  const data = buildStockInReceiptPdfData(order, [], {
    assignedApprover,
    resolveUrl: (key) => `https://cdn.example/${key}`,
  });

  assert.equal(data.docCode, 'SI-FA1070D5');
  assert.equal(data.isApproved, false);
  assert.equal(data.approverDisplayName, 'สุรีรัตน์ รุ่งเรือง');
  assert.equal(data.approverPosition, 'ผู้จัดการฝ่ายคลังสินค้า');
  assert.equal(data.approverSignatureUrl, null);
  assert.equal(data.approvedDateDisplay, DATE_PLACEHOLDER_LINE);
});

test('buildStockInReceiptPdfData shows approver name, position, signature, and timestamp when explicitly approved', () => {
  const order = {
    id: 'fa1070d5-1111-4222-8333-444444444444',
    project_id: 'proj-ems-sap',
    status: 'completed',
    created_by: 'u-staff',
    created_at: new Date(2026, 10, 22, 10, 30),
    approved_by: 'u-sureerat',
    approved_by_name: 'สุรีรัตน์ รุ่งเรือง',
    approved_at: new Date(2026, 10, 22, 15, 10),
    profiles: { id: 'u-staff', full_name: 'วิชัย เจ้าหน้าที่คลัง', signature_url: 'avatars/staff.png' },
    approver: {
      id: 'u-sureerat',
      full_name: 'สุรีรัตน์ รุ่งเรือง',
      position: 'ผู้จัดการฝ่ายคลังสินค้า',
      signature_url: 'avatars/sureerat.png',
    },
  };

  const data = buildStockInReceiptPdfData(order, [], {
    resolveUrl: (key) => `https://cdn.example/${key}`,
  });

  assert.equal(data.recorderName, 'วิชัย เจ้าหน้าที่คลัง');
  assert.equal(data.recorderSignatureUrl, 'https://cdn.example/avatars/staff.png');
  assert.equal(data.receiptDateStr, '22/11/2569 10:30');
  assert.equal(data.isApproved, true);
  assert.equal(data.approverDisplayName, 'สุรีรัตน์ รุ่งเรือง');
  assert.equal(data.approverPosition, 'ผู้จัดการฝ่ายคลังสินค้า');
  assert.equal(data.approverSignatureUrl, 'https://cdn.example/avatars/sureerat.png');
  assert.equal(data.approvedDateStr, '22/11/2569 15:10');
  assert.equal(data.approvedDateDisplay, '22/11/2569 15:10');
});
