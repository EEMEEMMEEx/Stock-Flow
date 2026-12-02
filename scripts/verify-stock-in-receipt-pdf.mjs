import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { createServer } from 'vite';

const root = process.cwd();
const fontsDir = path.join(root, 'public', 'fonts');
const logoPath = path.join(root, 'public', 'images', 'logo.png');
const logoSrc = { data: fs.readFileSync(logoPath), format: 'png' };
const outDir = path.join(root, 'test-results');

// Minimal valid 1x1 navy PNG data URI for deterministic signature-slot render testing
const SAMPLE_SIGNATURE_DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAADCAIAAAA7762aAAAAEklEQVR4nGNgYGD4z8DAwAAHAAqAAQHYl4zVAAAAAElFTkSuQmCC';

function countPdfPages(buffer) {
  const latin1 = buffer.toString('latin1');
  const matches = latin1.match(/\/Type\s*\/Page\b(?!s)/g);
  return matches ? matches.length : 0;
}

function extractNodeText(node) {
  let text = '';
  if (node?.type === 'TEXT_INSTANCE' && node.value) {
    text += node.value;
  }
  if (Array.isArray(node?.children)) {
    for (const child of node.children) {
      text += extractNodeText(child);
    }
  }
  return text;
}

function collectTextLines(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node.lines)) {
    for (const line of node.lines) {
      if (line?.string) out.push(line.string);
    }
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectTextLines(child, out);
    }
  }
  return out;
}

async function inspectLayout(pdfFn, layoutFn, Font, element) {
  const instance = pdfFn(element);
  const layout = await layoutFn(instance.container.document, Font);
  const pages = layout.children || [];
  return {
    pages,
    pageTexts: pages.map((page) => extractNodeText(page)),
    pageLines: pages.map((page) => collectTextLines(page)),
  };
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  console.log('Running @react-pdf/renderer verification for StockInReceiptPDF...');

  const vite = await createServer({
    root,
    logLevel: 'error',
    server: { middlewareMode: true },
    appType: 'custom',
  });

  try {
    const reactPdf = await vite.ssrLoadModule('@react-pdf/renderer');
    const layoutMod = await vite.ssrLoadModule('@react-pdf/layout');
    const { Font, pdf, renderToBuffer } = reactPdf;
    const layoutFn = layoutMod.default;

    const sharedMod = await vite.ssrLoadModule('/src/lib/pdf-report-shared.jsx');
    const receiptMod = await vite.ssrLoadModule('/src/lib/stockInReceiptPdf.jsx');
    const templatesMod = await vite.ssrLoadModule('/src/lib/pdf-templates.jsx');
    const { StockInReceiptPDF } = receiptMod;
    const { GoodsReceiptReportPDF } = templatesMod;

    sharedMod.registerThaiPdfFonts({ fontBasePath: fontsDir, force: true });

    const assignedSureerat = {
      scope: 'global_default',
      primary_email: 'sureerat.r@forth.co.th',
      backup_emails: [],
      primary: {
        user_id: 'u-sureerat',
        email: 'sureerat.r@forth.co.th',
        full_name: 'สุรีรัตน์ รุ่งเรือง',
        position: 'ผู้จัดการฝ่ายคลังสินค้า',
        signature_url: SAMPLE_SIGNATURE_DATA_URI,
        found: true,
      },
    };

    const baseProject = {
      id: 'proj-ems-sap',
      project_code: '20317-9999, 25310-9999',
      name: 'DOPA-DTRS | USO-SHF',
      location: 'คลัง EMS (SAP)',
    };

    const sampleItems = [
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

    // Scenario 1: Legacy SI-31600B12 (approved_by & approved_at NULL -> shows global default approver with blank date)
    const legacyOrder = {
      id: '31600b12-aaaa-4bbb-8ccc-111111111111',
      project_id: 'proj-ems-sap',
      status: 'completed',
      supplier: null,
      po_number: null,
      notes: 'Stock balance adjusted (+1 ชิ้น) | Reason: นั้นสิ',
      created_by: 'u-admin',
      created_at: new Date(2026, 10, 21, 16, 7),
      approved_by: null,
      approved_at: null,
      projects: baseProject,
      profiles: { id: 'u-admin', full_name: 'System Administrator', signature_url: null },
      attachment_urls: [],
    };

    const legacyElement = React.createElement(StockInReceiptPDF, {
      order: legacyOrder,
      items: sampleItems,
      assignedApprover: assignedSureerat,
      logoSrc,
      printDateStr: '2 ธันวาคม 2569 08:45',
    });

    const legacyBuffer = await renderToBuffer(legacyElement);
    const legacyOutPath = path.join(outDir, 'stock-in-receipt-SI-31600B12.pdf');
    fs.writeFileSync(legacyOutPath, legacyBuffer);

    const legacyLayout = await inspectLayout(pdf, layoutFn, Font, legacyElement);
    assert.equal(countPdfPages(legacyBuffer), 1);
    const page1Text = legacyLayout.pageTexts[0];
    const page1LinesText = legacyLayout.pageLines[0].join('\n');

    assert(!page1LinesText.includes('bal-ance') && !page1LinesText.includes('in-creased'));
    assert(!page1Text.includes('จำนวนรายการ (ITEMS)'));
    assert(page1Text.includes('( System Administrator )'));
    assert(page1Text.includes('( สุรีรัตน์ รุ่งเรือง )'));
    assert(page1Text.includes('วันที่: ....../....../...........'));
    assert.equal((page1Text.match(/\( System Administrator \)/g) || []).length, 1);

    // Scenario 2: Pending Approval receipt SI-FA1070D5 (assigned approver name shown, date blank, no approver signature)
    const pendingOrder = {
      id: 'fa1070d5-1111-4222-8333-444444444444',
      project_id: 'proj-ems-sap',
      status: 'pending_approval',
      supplier: 'บริษัท ฟอร์ท คอร์ปอเรชั่น จำกัด (มหาชน)',
      po_number: 'PO-2569-0107',
      notes: 'นำเข้าอุปกรณ์สื่อสารล็อตใหม่ รอหัวหน้าคลังตรวจรับ',
      created_by: 'u-staff',
      created_at: new Date(2026, 10, 22, 10, 15),
      approved_by: null,
      approved_at: null,
      projects: baseProject,
      profiles: {
        id: 'u-staff',
        full_name: 'วิชัย เจ้าหน้าที่คลัง',
        position: 'เจ้าหน้าที่คลังสินค้า',
        signature_url: SAMPLE_SIGNATURE_DATA_URI,
      },
      attachment_urls: [],
    };

    const pendingElement = React.createElement(StockInReceiptPDF, {
      order: pendingOrder,
      items: sampleItems,
      assignedApprover: assignedSureerat,
      logoSrc,
      printDateStr: '2 ธันวาคม 2569 08:45',
    });

    const pendingBuffer = await renderToBuffer(pendingElement);
    const pendingOutPath = path.join(outDir, 'stock-in-receipt-SI-FA1070D5-pending.pdf');
    fs.writeFileSync(pendingOutPath, pendingBuffer);

    const pendingLayout = await inspectLayout(pdf, layoutFn, Font, pendingElement);
    const pendingText = pendingLayout.pageTexts[0];
    assert(pendingText.includes('SI-FA1070D5'));
    assert(pendingText.includes('รออนุมัติ (Pending Approval)'));
    assert(pendingText.includes('( วิชัย เจ้าหน้าที่คลัง )'));
    assert(pendingText.includes('วันที่: 22/11/2569 10:15'));
    assert(pendingText.includes('( สุรีรัตน์ รุ่งเรือง )'));
    assert(pendingText.includes('ผู้จัดการฝ่ายคลังสินค้า'));
    assert(pendingText.includes('วันที่: ....../....../...........'));

    // Scenario 3: Approved receipt SI-FA1070D5 (approved by sureerat.r@forth.co.th with signature + approval timestamp)
    const approvedOrder = {
      ...pendingOrder,
      status: 'completed',
      approved_by: 'u-sureerat',
      approved_by_name: 'สุรีรัตน์ รุ่งเรือง',
      approved_at: new Date(2026, 10, 22, 15, 30),
      approver: {
        id: 'u-sureerat',
        full_name: 'สุรีรัตน์ รุ่งเรือง',
        position: 'ผู้จัดการฝ่ายคลังสินค้า',
        signature_url: SAMPLE_SIGNATURE_DATA_URI,
      },
    };

    const approvedElement = React.createElement(StockInReceiptPDF, {
      order: approvedOrder,
      items: sampleItems,
      assignedApprover: assignedSureerat,
      logoSrc,
      printDateStr: '2 ธันวาคม 2569 08:45',
    });

    const approvedBuffer = await renderToBuffer(approvedElement);
    const approvedOutPath = path.join(outDir, 'stock-in-receipt-SI-FA1070D5-approved.pdf');
    fs.writeFileSync(approvedOutPath, approvedBuffer);

    const approvedLayout = await inspectLayout(pdf, layoutFn, Font, approvedElement);
    const approvedText = approvedLayout.pageTexts[0];
    assert(approvedText.includes('รับเข้าคลังสำเร็จ (Completed)'));
    assert(approvedText.includes('( สุรีรัตน์ รุ่งเรือง )'));
    assert(approvedText.includes('วันที่: 22/11/2569 15:30'));
    assert(!approvedText.includes('วันที่: ....../....../...........'));

    // Scenario 4: Multi-page approved stress test
    const multiItems = Array.from({ length: 40 }, (_, i) => ({
      id: `mp-${i + 1}`,
      item_type: i % 5 === 1 ? 'CHILD' : 'PARENT',
      parent_sku: i % 5 === 1 ? `SKU-${String(i).padStart(4, '0')}` : null,
      quantity: i + 1,
      serial_number: i % 3 === 0 ? `SN-2026-${String(i + 1).padStart(4, '0')}` : null,
      part_number: `PN-${String(i + 1).padStart(4, '0')}`,
      model: 'Forth/DMO',
      notes: 'Stock balance increased',
      items: {
        sku: `SKU-${String(i + 1).padStart(4, '0')}`,
        name: `อุปกรณ์สื่อสารชุดที่ ${i + 1}`,
        model: 'Forth/DMO',
        unit: 'ชุด',
      },
    }));

    const multiElement = React.createElement(StockInReceiptPDF, {
      order: {
        ...approvedOrder,
        id: '99887766-aaaa-4bbb-8ccc-111111111111',
        attachment_urls: [
          { key: 'receipts/dn-0088.pdf', name: 'Delivery_Note_0088.pdf' },
        ],
      },
      items: multiItems,
      assignedApprover: assignedSureerat,
      logoSrc,
      printDateStr: '2 ธันวาคม 2569 08:45',
    });

    const multiBuffer = await renderToBuffer(multiElement);
    const multiOutPath = path.join(outDir, 'stock-in-receipt-multipage.pdf');
    fs.writeFileSync(multiOutPath, multiBuffer);
    const totalPages = countPdfPages(multiBuffer);
    assert(totalPages >= 2, `Expected >= 2 pages, got ${totalPages}`);

    // Also render /reports sample for comparison
    const reportElement = React.createElement(GoodsReceiptReportPDF, {
      data: [
        {
          id: 'gr-1',
          quantity: 1,
          received_date: '2026-11-21',
          po_number: 'SI-31600B12',
          supplier: '-',
          project_id: 'proj-ems-sap',
          items: {
            sku: '30207-0024-01718',
            name: 'TETRA DIB-R5 outdoor, 1 carrier',
            unit: 'ชิ้น',
            category_id: '793d55c3-4750-42e1-a82e-438e7be131c8',
          },
        },
      ],
      projects: [baseProject],
      categories: [{ id: '793d55c3-4750-42e1-a82e-438e7be131c8', name: 'BS (Base Station)' }],
      logoSrc,
      printDateStr: '2 ธันวาคม 2569 08:45',
    });
    fs.writeFileSync(
      path.join(outDir, 'goods-receipt-report-sample.pdf'),
      await renderToBuffer(reportElement)
    );

    console.log(`[PASS] SI-31600B12 legacy verified -> ${legacyOutPath}`);
    console.log(`[PASS] SI-FA1070D5 pending verified -> ${pendingOutPath}`);
    console.log(`[PASS] SI-FA1070D5 approved verified -> ${approvedOutPath}`);
    console.log(`[PASS] Multipage verified (${totalPages} pages) -> ${multiOutPath}`);
  } finally {
    await vite.close();
  }
}

main().catch((err) => {
  console.error('[FAIL] verify-stock-in-receipt-pdf failed:', err);
  process.exit(1);
});
