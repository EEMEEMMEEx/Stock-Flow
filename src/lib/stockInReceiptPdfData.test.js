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

test('buildStockInReceiptPdfData preserves all 11 S/Ns ordered by seq_no without truncation', () => {
  const elevenSerials = [
    'P612350BR0253401A8G',
    'P612350BR0253401AAG',
    'P612350BR0253401ABG',
    'P612350BR0253401AEG',
    'P612350BR0253401AFG',
    'P612350BR0253401AHG',
    'P612350BR0253401AJG',
    'P612350BR0253401AKG',
    'P612350BR0253401ALG',
    'P612350BR0253401AMG',
    'P612350BR0253401APG',
  ];

  const shuffledRelation = [
    { serial_number: elevenSerials[10], seq_no: 11 },
    { serial_number: elevenSerials[0].toLowerCase(), seq_no: 1 },
    { serial_number: elevenSerials[5], seq_no: 6 },
    { serial_number: elevenSerials[2], seq_no: 3 },
    { serial_number: elevenSerials[1], seq_no: 2 },
    { serial_number: elevenSerials[3], seq_no: 4 },
    { serial_number: elevenSerials[4], seq_no: 5 },
    { serial_number: elevenSerials[7], seq_no: 8 },
    { serial_number: elevenSerials[6], seq_no: 7 },
    { serial_number: elevenSerials[9], seq_no: 10 },
    { serial_number: elevenSerials[8], seq_no: 9 },
  ];

  const data = buildStockInReceiptPdfData(
    { id: 'cfb61b3d-2fb9-437e-9d55-73d8f34b66b6', status: 'completed', supplier: 'บริษัท อีเลคทรอนิคส์ ซอร์ซ จำกัด' },
    [
      {
        id: 'line-11',
        quantity: 11,
        model: 'PMT-12V350W2BI',
        serial_number: elevenSerials.join(', '),
        stock_in_item_serials: shuffledRelation,
        items: {
          sku: '0290-0322-1',
          name: 'PMT2 Power Supply 348W,12VDC/29A',
          model: 'PMT-12V350W2BI',
          unit: 'ชิ้น',
        },
      },
    ]
  );

  assert.equal(data.rows.length, 1);
  assert.deepEqual(data.rows[0].serialNumbers, elevenSerials);
  assert.equal(data.rows[0].serialNumbers.length, 11);
  assert.match(data.rows[0].remarks, /^S\/N \(11\): /);
  for (const sn of elevenSerials) {
    assert.ok(data.rows[0].remarks.includes(sn), `remarks must include ${sn}`);
  }
  assert.ok(!data.rows[0].remarks.includes('...'));
});

test('buildStockInReceiptPdfData supports serial_numbers array and legacy single serial_number', () => {
  const data = buildStockInReceiptPdfData(
    { id: 'aa112233-0000-4000-8000-000000000001', status: 'completed' },
    [
      {
        id: 'line-arr',
        quantity: 2,
        serial_numbers: ['sn-a', 'sn-b'],
        items: { sku: 'SKU-A', name: 'Item A', unit: 'ชิ้น' },
      },
      {
        id: 'line-legacy',
        quantity: 1,
        serial_number: 'legacy-sn-01',
        part_number: 'PN-99',
        notes: 'Batch 1',
        items: { sku: 'SKU-B', name: 'Item B', unit: 'ชิ้น' },
      },
    ]
  );

  assert.deepEqual(data.rows[0].serialNumbers, ['SN-A', 'SN-B']);
  assert.equal(data.rows[0].remarks, 'S/N (2): SN-A, SN-B');

  assert.deepEqual(data.rows[1].serialNumbers, ['LEGACY-SN-01']);
  assert.deepEqual(data.rows[1].otherRemarks, ['PN: PN-99', 'Batch 1']);
  assert.equal(data.rows[1].remarks, 'S/N (1): LEGACY-SN-01 | PN: PN-99 | Batch 1');
});
