import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from 'playwright/test';
import {
  DEFAULT_PERMISSIONS,
  loginWithMockedSession,
  setTestLanguage,
  setupApiMocks,
} from './helpers/supabaseMock';

// Opt-in visual QA: VISUAL_QA=1 npx playwright test e2e/visual-qa.spec.js
const ENABLED = Boolean(globalThis.process?.env?.VISUAL_QA);
const OUT_DIR = globalThis.process?.env?.VISUAL_QA_OUT || path.resolve('test-results', 'visual-qa');

const VIEWPORTS = [
  { name: '375', width: 375, height: 812 },
  { name: '768', width: 768, height: 1024 },
  { name: '1440', width: 1440, height: 900 },
];
const THEMES = ['light', 'dark'];
const ROUTES = ['/dashboard', '/items', '/withdrawals', '/checkouts', '/projects'];
const PERMISSIONS = [...DEFAULT_PERMISSIONS, 'projects.view'];

test.describe('Visual QA matrix', () => {
  test.skip(!ENABLED, 'Set VISUAL_QA=1 to run');

  for (const theme of THEMES) {
    for (const vp of VIEWPORTS) {
      test(`${theme} @ ${vp.name}px`, async ({ page }) => {
        test.setTimeout(120000);
        fs.mkdirSync(OUT_DIR, { recursive: true });
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.emulateMedia({ colorScheme: theme });
        await page.addInitScript((t) => window.localStorage.setItem('stock-flow-theme-v2', t), theme);
        await setTestLanguage(page, 'en');
        await setupApiMocks(page, { permissions: PERMISSIONS });

        const consoleErrors = [];
        page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
        page.on('console', (m) => {
          if (m.type() === 'error') consoleErrors.push(m.text());
        });

        const report = [];
        await page.goto('/login');
        await page.waitForLoadState('networkidle');
        report.push({ route: '/login', ...(await measure(page, theme)) });
        await page.screenshot({ path: path.join(OUT_DIR, `${theme}-${vp.name}-login.png`), fullPage: true });

        await loginWithMockedSession(page);
        for (const route of ROUTES) {
          await page.goto(route);
          await page.waitForLoadState('networkidle');
          await page.waitForTimeout(400);
          report.push({ route, finalPath: new URL(page.url()).pathname, ...(await measure(page, theme)) });
          await page.screenshot({
            path: path.join(OUT_DIR, `${theme}-${vp.name}-${route.slice(1)}.png`),
            fullPage: true,
          });
        }

        fs.writeFileSync(
          path.join(OUT_DIR, `report-${theme}-${vp.name}.json`),
          JSON.stringify({ theme, viewport: vp, report, consoleErrors }, null, 2),
        );

        for (const r of report) {
          expect.soft(r.overflowX, `horizontal overflow on ${r.route}`).toBeFalsy();
          expect.soft(r.themeApplied, `theme class on ${r.route}`).toBeTruthy();
        }
      });
    }
  }
});

async function measure(page, theme) {
  return page.evaluate((expectedTheme) => {
    const doc = document.documentElement;
    const small = [...document.querySelectorAll('button, a[href], [role="tab"], input, select')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const visible = r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
        return visible && (r.height < 40 || r.width < 40);
      }).length;
    return {
      overflowX: doc.scrollWidth > window.innerWidth + 1,
      scrollWidth: doc.scrollWidth,
      innerWidth: window.innerWidth,
      themeApplied: expectedTheme === 'dark' ? doc.classList.contains('dark') : !doc.classList.contains('dark'),
      smallTargets: small,
    };
  }, theme);
}
