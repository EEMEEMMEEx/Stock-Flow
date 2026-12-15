import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from 'playwright/test';
import {
  DEFAULT_PERMISSIONS,
  MOCK_USER,
  loginWithMockedSession,
  setTestLanguage,
  setupApiMocks,
} from './helpers/supabaseMock';

const FIXTURES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const fixturePath = (name) => path.join(FIXTURES_DIR, name);

const PROJECT_CODE = '20317-9999, 25310-9999';
const PROJECT_NAME = 'DOPA-DTRS | USO-SHF';
const PROJECTS = [
  { id: 'proj-pawn', name: PROJECT_NAME, project_code: PROJECT_CODE, location: 'ตึกโรงรับจำนำ', description: '', status: 'active' },
  { id: 'proj-ems-sap', name: PROJECT_NAME, project_code: PROJECT_CODE, location: 'คลัง EMS (SAP)', description: '', status: 'active' },
  { id: 'proj-ems', name: PROJECT_NAME, project_code: PROJECT_CODE, location: 'คลัง EMS', description: '', status: 'active' },
  { id: 'proj-forth', name: PROJECT_NAME, project_code: PROJECT_CODE, location: 'คลัง Forth ชั้น 3', description: '', status: 'active' },
  { id: 'proj-factory', name: PROJECT_NAME, project_code: PROJECT_CODE, location: 'คลัง Factory C', description: '', status: 'active' },
];
const projectAt = (location) => PROJECTS.find((project) => project.location === location);
const PAWN = projectAt('ตึกโรงรับจำนำ');
const EMS_SAP = projectAt('คลัง EMS (SAP)');
const EMS = projectAt('คลัง EMS');
const FORTH = projectAt('คลัง Forth ชั้น 3');

const PERMISSIONS = [...DEFAULT_PERMISSIONS, 'stock_in.view', 'stock_in.create'];

const DOPA_FILE = 'DOPA_USO_Equipment_Template.csv';
const DOPA_ITEM = 'ขา L บาร์กราวด์ 4 ช่อง';
const ITEM_R = 'ขา R บาร์กราวด์ 4 ช่อง';
const ITEM_T = 'ขา T บาร์กราวด์ 4 ช่อง';
const UNMATCHED_WAREHOUSE = 'คลัง ไม่มีในระบบ';

const COPY = {
  th: {
    importCsv: 'นำเข้า CSV / Excel',
    importBtn: (count) => 'นำเข้า ' + count + ' รายการ',
    totalChip: 'รวมทั้งหมด',
    totalItems: (count) => 'รวมรายการ: ' + count,
    totalUnits: (count) => 'รวมจำนวนหน่วย: ' + count + ' ชิ้น',
    positiveFilter: 'แสดงเฉพาะรายการที่มียอดคงเหลือ (> 0)',
    allFilter: 'ทั้งหมด',
    autoMode: 'อัตโนมัติ (DOPA+USO)',
    customMode: 'จับคู่คอลัมน์เอง',
    editBtn: 'แก้ไข',
    searchPlaceholder: 'ค้นหาในรายการที่ประมวลผล...',
    noItemsMatch: 'ไม่พบรายการที่ตรงกับตัวกรองหรือการจับคู่คอลัมน์',
    noColumnHint:
      'ไม่พบคอลัมน์คลังสินค้าในไฟล์ ระบบเลือกสถานที่จัดเก็บเริ่มต้นให้ กรุณาเลือกสถานที่จัดเก็บปลายทางด้วยตนเอง',
    noMatchHint: (warehouse) =>
      'ไม่พบสถานที่จัดเก็บปลายทางที่ตรงกับคลังในไฟล์: ' + warehouse + ' ระบบเลือกค่าเริ่มต้นให้ กรุณาเลือกสถานที่จัดเก็บปลายทางด้วยตนเอง',
    unmatchedWarning: (warehouse) =>
      'ไม่พบสถานที่จัดเก็บที่ตรงกับคลังในไฟล์: ' + warehouse + ' กรุณาตรวจสอบหรือเลือกสถานที่จัดเก็บด้วยตนเอง',
  },
  en: {
    importCsv: 'Import CSV / Excel',
    // EN keeps the existing 'Import {{count}} Items' copy; accept singular/plural spelling in the assertion.
    importBtn: (count) => new RegExp('^Import ' + count + ' Items?$'),
    totalChip: 'Total',
    totalItems: (count) => 'Total Items: ' + count,
    totalUnits: (count) => 'Total Units: ' + count + ' Piece',
    positiveFilter: 'Show only items with positive balance (> 0)',
    allFilter: 'All',
    autoMode: 'Auto (DOPA+USO)',
    customMode: 'Column Mapping',
    editBtn: 'Edit',
    searchPlaceholder: 'Search in parsed items...',
    noItemsMatch: 'No items match the current filters or column mapping',
    noColumnHint:
      'No warehouse column was found in the file. The default storage location is selected; please choose the destination storage location manually.',
    noMatchHint: (warehouse) =>
      'No destination storage location matches the warehouse in the file: ' + warehouse + '. The default is selected; please choose the destination storage location manually.',
    unmatchedWarning: (warehouse) =>
      'No storage location matches the warehouse in the file: ' + warehouse + '. Please review or select the storage location manually.',
  },
};

async function loginForLanguage(page, lang) {
  if (lang === 'en') {
    await loginWithMockedSession(page);
    return;
  }
  // loginWithMockedSession targets English labels; the Thai UI localizes them, so sign in via stable field ids.
  await page.goto('/login');
  await page.locator('#login-email').fill(MOCK_USER.email);
  await page.locator('#login-password').fill('mock-password-123');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL('**/dashboard');
}

async function openStockInPage(page, lang) {
  // The app loads Google Fonts in index.html; stub them so cold dev-server page loads do not stall on external CSS.
  await page.route('**/fonts.googleapis.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' })
  );
  await page.route('**/fonts.gstatic.com/**', (route) => route.abort());
  await setTestLanguage(page, lang);
  await setupApiMocks(page, { permissions: PERMISSIONS, projects: PROJECTS });
  await loginForLanguage(page, lang);
  await page.goto('/stock-in');
  await expect(page.getByRole('button', { name: COPY[lang].importCsv, exact: true })).toBeVisible();
  await expect(page.locator('#warehouse-filter-select option')).toHaveCount(PROJECTS.length + 1);
}

async function uploadCsv(page, fileName) {
  const fileInput = page.locator('input[type="file"][accept=".csv,.xlsx,.xls"]');
  await fileInput.setInputFiles(fixturePath(fileName));
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const selector = dialog.locator('#preview-project-selector');
  await expect(selector).toBeVisible();
  return { dialog, selector };
}

async function expectSelectedProject(selector, project) {
  await expect(selector).toHaveValue(project.id);
  const label = (await selector.evaluate((element) => {
    const option = element.selectedOptions && element.selectedOptions[0];
    return option ? String(option.textContent || '').trim() : '';
  })).trim();
  expect(label).toContain(project.location);
  if (project.id !== EMS_SAP.id) {
    expect(label).not.toContain('SAP');
  }
  return label;
}

async function expectChipStates(dialog, copy, { total, activeWarehouse, warehouses }) {
  const totalChip = dialog.getByRole('button', { name: copy.totalChip, exact: true });
  await expect(totalChip).toBeVisible();
  await expect(totalChip).toHaveAttribute('aria-pressed', total ? 'true' : 'false');
  for (const warehouse of warehouses) {
    const chip = dialog.getByRole('button', { name: warehouse, exact: true });
    await expect(chip).toBeVisible();
    await expect(chip).toHaveAttribute('aria-pressed', warehouse === activeWarehouse ? 'true' : 'false');
  }
}

async function expectPreviewItem(dialog, { name, qty }) {
  const row = dialog.getByRole('row').filter({ hasText: name });
  await expect(row).toBeVisible();
  await expect(row.getByText('+' + qty, { exact: true })).toBeVisible();
  return row;
}

async function expectNoPreviewItem(dialog, name) {
  await expect(dialog.getByRole('row').filter({ hasText: name })).toHaveCount(0);
}

async function expectPreviewTotals(dialog, copy, { items, units }) {
  await expect(dialog.locator('span').filter({ hasText: copy.totalItems(items) }).first()).toBeVisible();
  await expect(dialog.locator('span').filter({ hasText: copy.totalUnits(units) }).first()).toBeVisible();
}

async function interceptProcessStockIn(page) {
  const bodies = [];
  await page.route('**/rest/v1/rpc/process_stock_in', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
          'access-control-allow-methods': 'POST, OPTIONS',
        },
      });
      return;
    }
    if (request.method() !== 'POST') {
      await route.fallback();
      return;
    }
    bodies.push(request.postDataJSON());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        success: true,
        order_id: 'stock-in-e2e-order-1',
        status: 'completed',
        items_count: 1,
      }),
    });
  });
  return bodies;
}

// Run the 12 scenarios in order in one worker so the cold Vite dev server is warmed by the first test;
// each test keeps its own browser context/page and remains independently retryable.
test.describe.configure({ mode: 'default', timeout: 120_000 });
test.use({ navigationTimeout: 60_000 });

for (const lang of ['th', 'en']) {
  const copy = COPY[lang];

  test.describe('Stock-In CSV import preview (' + lang.toUpperCase() + ')', () => {
    test.beforeEach(async ({ page }) => {
      await openStockInPage(page, lang);
    });

    test('real DOPA template auto-selects คลัง EMS, keeps chips, previews +1 and submits p_project_id', async ({ page }) => {
      const { dialog, selector } = await uploadCsv(page, DOPA_FILE);

      await expect(selector.locator('option')).toHaveCount(PROJECTS.length);
      const firstOptionLabel = String((await selector.locator('option').first().textContent()) || '').trim();
      expect(firstOptionLabel).toContain(PAWN.location);

      const selectedLabel = await expectSelectedProject(selector, EMS);
      expect(selectedLabel).not.toContain('SAP');
      expect(selectedLabel).not.toContain(PAWN.location);

      await expectChipStates(dialog, copy, {
        total: false,
        activeWarehouse: EMS.location,
        warehouses: [EMS.location],
      });
      await expectPreviewItem(dialog, { name: DOPA_ITEM, qty: 1 });
      await expectPreviewTotals(dialog, copy, { items: 1, units: 1 });

      const importButton = dialog.getByRole('button', { name: copy.importBtn(1), exact: true });
      await expect(importButton).toBeEnabled();

      const rpcBodies = await interceptProcessStockIn(page);
      await importButton.click();
      await expect.poll(() => rpcBodies.length, { timeout: 10000 }).toBe(1);

      const payload = rpcBodies[0];
      expect(payload.p_project_id).toBe(EMS.id);
      expect(payload.p_project_id).not.toBe(EMS_SAP.id);
      expect(payload.p_project_id).not.toBe(PAWN.id);
      expect(payload.p_items).toHaveLength(1);
      expect(payload.p_items[0]).toMatchObject({ name: DOPA_ITEM, quantity: 1 });

      await expect(dialog).toBeHidden();
    });

    test('manual destination persists across positive filter, search, warehouse chips and direct submit', async ({ page }) => {
      const { dialog, selector } = await uploadCsv(page, DOPA_FILE);
      await expectSelectedProject(selector, EMS);

      await selector.selectOption(FORTH.id);
      await expectSelectedProject(selector, FORTH);

      const positiveFilter = dialog.getByRole('button', { name: copy.positiveFilter, exact: true });
      await expect(positiveFilter).toHaveAttribute('aria-pressed', 'true');
      await positiveFilter.click();
      const allFilter = dialog.getByRole('button', { name: copy.allFilter, exact: true });
      await expect(allFilter).toHaveAttribute('aria-pressed', 'false');
      await expectSelectedProject(selector, FORTH);
      await allFilter.click();
      await expect(dialog.getByRole('button', { name: copy.positiveFilter, exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expectSelectedProject(selector, FORTH);

      const search = dialog.getByPlaceholder(copy.searchPlaceholder);
      await search.fill('ขา L');
      await expectPreviewItem(dialog, { name: DOPA_ITEM, qty: 1 });
      await expectSelectedProject(selector, FORTH);
      await search.fill('zzz-no-such-item');
      await expect(dialog.getByRole('cell').filter({ hasText: copy.noItemsMatch })).toBeVisible();
      await expectSelectedProject(selector, FORTH);
      await search.fill('');
      await expectPreviewItem(dialog, { name: DOPA_ITEM, qty: 1 });
      await expectSelectedProject(selector, FORTH);

      const totalChip = dialog.getByRole('button', { name: copy.totalChip, exact: true });
      await totalChip.click();
      await expect(totalChip).toHaveAttribute('aria-pressed', 'true');
      await expect(dialog.getByRole('button', { name: EMS.location, exact: true })).toHaveAttribute('aria-pressed', 'false');
      await expectSelectedProject(selector, FORTH);
      await expectPreviewItem(dialog, { name: DOPA_ITEM, qty: 1 });

      const emsChip = dialog.getByRole('button', { name: EMS.location, exact: true });
      await emsChip.click();
      await expect(emsChip).toHaveAttribute('aria-pressed', 'true');
      await expect(totalChip).toHaveAttribute('aria-pressed', 'false');
      await expectSelectedProject(selector, FORTH);
      await expectPreviewItem(dialog, { name: DOPA_ITEM, qty: 1 });

      const rpcBodies = await interceptProcessStockIn(page);
      const importButton = dialog.getByRole('button', { name: copy.importBtn(1), exact: true });
      await expect(importButton).toBeEnabled();
      await importButton.click();
      await expect.poll(() => rpcBodies.length, { timeout: 10000 }).toBe(1);
      expect(rpcBodies[0].p_project_id).toBe(FORTH.id);
      expect(rpcBodies[0].p_items).toHaveLength(1);
      await expect(dialog).toBeHidden();
    });

    test('unmatched CSV keeps first project with hint, stays importable, and manual choice swaps hint for warning', async ({ page }) => {
      const { dialog, selector } = await uploadCsv(page, 'no-match-warehouse.csv');
      await expectSelectedProject(selector, PAWN);

      const notice = dialog.getByTestId('warehouse-match-notice');
      await expect(notice).toBeVisible();
      // No-match CSV renders the hint copy inside the warning-variant notice; the hint text is what asks for a manual choice.
      await expect(notice).toHaveAttribute('data-notice-variant', 'warning');
      await expect(notice).toContainText(copy.noMatchHint(UNMATCHED_WAREHOUSE));
      await expect(notice).not.toContainText(copy.unmatchedWarning(UNMATCHED_WAREHOUSE));

      await expectChipStates(dialog, copy, {
        total: true,
        activeWarehouse: null,
        warehouses: [UNMATCHED_WAREHOUSE],
      });
      await expectPreviewItem(dialog, { name: DOPA_ITEM, qty: 1 });
      await expectPreviewTotals(dialog, copy, { items: 1, units: 1 });
      const importButton = dialog.getByRole('button', { name: copy.importBtn(1), exact: true });
      await expect(importButton).toBeEnabled();

      await selector.selectOption(EMS.id);
      await expectSelectedProject(selector, EMS);
      await expect(notice).toBeVisible();
      await expect(notice).toHaveAttribute('data-notice-variant', 'warning');
      await expect(notice).toContainText(copy.unmatchedWarning(UNMATCHED_WAREHOUSE));
      await expect(notice).not.toContainText(copy.noMatchHint(UNMATCHED_WAREHOUSE));
      await expect(importButton).toBeEnabled();
      await expectPreviewItem(dialog, { name: DOPA_ITEM, qty: 1 });
    });

    test('multiple warehouses with one unmatched warn and select the next matched dominant warehouse', async ({ page }) => {
      const { dialog, selector } = await uploadCsv(page, 'unmatched-warehouse.csv');
      await expectSelectedProject(selector, EMS);

      const notice = dialog.getByTestId('warehouse-match-notice');
      await expect(notice).toBeVisible();
      await expect(notice).toHaveAttribute('data-notice-variant', 'warning');
      await expect(notice).toContainText(copy.unmatchedWarning(UNMATCHED_WAREHOUSE));
      await expect(notice).not.toContainText(copy.noMatchHint(UNMATCHED_WAREHOUSE));

      await expectChipStates(dialog, copy, {
        total: false,
        activeWarehouse: EMS.location,
        warehouses: [UNMATCHED_WAREHOUSE, EMS.location],
      });
      await expectPreviewItem(dialog, { name: DOPA_ITEM, qty: 3 });
      await expectPreviewItem(dialog, { name: ITEM_R, qty: 1 });
      await expectNoPreviewItem(dialog, ITEM_T);
      await expectPreviewTotals(dialog, copy, { items: 2, units: 4 });
      await expect(dialog.getByRole('button', { name: copy.importBtn(2), exact: true })).toBeEnabled();
    });

    test('dominant matched warehouse with the most positive rows is auto-selected', async ({ page }) => {
      const { dialog, selector } = await uploadCsv(page, 'dominant-warehouse.csv');
      await expectSelectedProject(selector, EMS_SAP);

      await expect(dialog.getByTestId('warehouse-match-notice')).toHaveCount(0);
      await expectChipStates(dialog, copy, {
        total: false,
        activeWarehouse: EMS_SAP.location,
        warehouses: [EMS.location, EMS_SAP.location, FORTH.location],
      });
      await expectPreviewItem(dialog, { name: DOPA_ITEM, qty: 1 });
      await expectPreviewItem(dialog, { name: ITEM_R, qty: 4 });
      await expectPreviewItem(dialog, { name: ITEM_T, qty: 3 });
      await expectPreviewTotals(dialog, copy, { items: 3, units: 8 });
      await expect(dialog.getByRole('button', { name: copy.importBtn(3), exact: true })).toBeEnabled();
    });

    test('CSV without a warehouse column keeps first project with hint and hides it after manual selection', async ({ page }) => {
      const { dialog, selector } = await uploadCsv(page, 'no-warehouse-column.csv');
      await expectSelectedProject(selector, PAWN);

      const notice = dialog.getByTestId('warehouse-match-notice');
      await expect(notice).toBeVisible();
      await expect(notice).toHaveAttribute('data-notice-variant', 'hint');
      await expect(notice).toContainText(copy.noColumnHint);

      await expectChipStates(dialog, copy, { total: true, activeWarehouse: null, warehouses: [] });
      await expect(dialog.getByRole('button', { name: EMS.location, exact: true })).toHaveCount(0);
      await expectPreviewItem(dialog, { name: DOPA_ITEM, qty: 1 });
      await expectPreviewTotals(dialog, copy, { items: 1, units: 1 });
      const importButton = dialog.getByRole('button', { name: copy.importBtn(1), exact: true });
      await expect(importButton).toBeEnabled();

      await selector.selectOption(EMS.id);
      await expectSelectedProject(selector, EMS);
      await expect(dialog.getByTestId('warehouse-match-notice')).toHaveCount(0);
      await expect(importButton).toBeEnabled();
      await expectPreviewItem(dialog, { name: DOPA_ITEM, qty: 1 });
    });

    test('custom-mapping CSV without a warehouse column shows the manual-choice hint and hides it on manual selection', async ({ page }) => {
      const { dialog, selector } = await uploadCsv(page, 'no-warehouse-custom.csv');
      await expectSelectedProject(selector, PAWN);

      const notice = dialog.getByTestId('warehouse-match-notice');
      await expect(notice).toBeVisible();
      await expect(notice).toHaveAttribute('data-notice-variant', 'hint');
      await expect(notice).toContainText(copy.noColumnHint);
      await expect(dialog.getByRole('button', { name: copy.totalChip, exact: true })).toHaveCount(0);

      await selector.selectOption(EMS.id);
      await expectSelectedProject(selector, EMS);
      await expect(dialog.getByTestId('warehouse-match-notice')).toHaveCount(0);
    });

    test('manual destination survives parse-mode switches and carries the selected id into the edit form', async ({ page }) => {
      const { dialog, selector } = await uploadCsv(page, DOPA_FILE);
      await expectSelectedProject(selector, EMS);

      await selector.selectOption(FORTH.id);
      await expectSelectedProject(selector, FORTH);

      await dialog.getByRole('button', { name: copy.customMode, exact: true }).click();
      await expectSelectedProject(selector, FORTH);
      await dialog.getByRole('button', { name: copy.autoMode, exact: true }).click();
      await expectSelectedProject(selector, FORTH);

      await dialog.getByRole('button', { name: copy.editBtn, exact: true }).click();
      await expect(page.locator('#preview-project-selector')).toBeHidden();
      const directSelector = page.locator('#direct-project-selector');
      await expect(directSelector).toBeVisible();
      await expect(directSelector).toHaveValue(FORTH.id);
    });
  });
}
