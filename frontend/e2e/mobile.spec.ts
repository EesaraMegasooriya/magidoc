import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { openWorkspace, register, uniqueEmail } from './helpers';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

async function importBulk(page: Page, openImport: () => Promise<void>) {
  await openImport();
  const dialog = page.getByRole('dialog', { name: 'Import' });
  await dialog.locator('input[type=file][multiple]').setInputFiles(path.join(fixtures, 'bulk.magidoc.json'));
  await dialog.getByRole('button', { name: 'Import collection' }).click();
  await expect(dialog).toBeHidden();
}

test.describe('phone layout', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('bottom navigation, panels, request/response switch, tab list and docs contents', async ({ page }) => {
    await register(page, 'Mia Mobile', uniqueEmail('mobile'));
    await openWorkspace(page);

    const nav = page.locator('[data-mobile-nav]');
    await expect(nav).toBeVisible();
    await expect(page.locator('[data-mobile-tabbar]')).toBeVisible();

    // Nothing is wider than the screen
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    // "More" opens a bottom action sheet
    await importBulk(page, async () => {
      await nav.getByRole('button', { name: 'More' }).click();
      await page.getByRole('menuitem', { name: 'Import' }).click();
    });

    // Collections panel covers the content; picking a request opens it and closes the panel
    await nav.getByRole('button', { name: 'Collections' }).click();
    const panel = page.locator('aside:visible');
    await expect(panel).toBeVisible();
    await panel.getByText('Bulk API', { exact: true }).click();
    await panel.getByText('Ping', { exact: true }).click();
    await expect(panel).toBeHidden();

    // Request / Response are one pane at a time
    const pane = page.locator('[data-mobile-pane]');
    await expect(pane).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send' })).toBeVisible();
    await pane.getByRole('tab', { name: /Response/ }).click();
    await expect(pane.getByRole('tab', { name: /Response/ })).toHaveAttribute('aria-selected', 'true');
    await pane.getByRole('tab', { name: 'Request' }).click();

    // The tab list sheet shows the open request
    await page.locator('[data-mobile-tabbar]').getByRole('button', { name: 'Open tabs' }).click();
    const list = page.locator('[data-mobile-tablist]');
    await expect(list).toBeVisible();
    await expect(list.getByText('Ping')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
    await expect(list).toBeHidden();

    // Docs: floating Contents button opens the navigation sheet
    await nav.getByRole('button', { name: 'Collections' }).click();
    await panel.getByRole('button', { name: 'Collection actions' }).first().click();
    await page.getByRole('menuitem', { name: 'View docs' }).click();
    await expect(panel).toBeHidden();
    const toc = page.locator('[data-docs-toc]');
    await expect(toc).toBeVisible();
    await toc.click();
    const sheet = page.getByRole('dialog', { name: 'Bulk API' });
    await expect(sheet).toBeVisible();
    await sheet.getByText('Health', { exact: true }).first().click();
    await expect(sheet).toBeHidden();

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});

test('desktop layout keeps the rail and desktop tab bar', async ({ page }) => {
  await register(page, 'Dana Desktop', uniqueEmail('desktop'));
  await openWorkspace(page);
  await expect(page.locator('[data-mobile-nav]')).toBeHidden();
  await expect(page.locator('[data-mobile-tabbar]')).toHaveCount(0);
  await expect(page.locator('[data-docs-toc]')).toHaveCount(0);
});
