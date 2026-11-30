import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { openWorkspace, register, uniqueEmail } from './helpers';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

test.beforeEach(async ({ page }) => {
  await register(page, 'Hana Hopp', uniqueEmail('hopp'));
  await openWorkspace(page);
});

async function importFile(page: Page, file: string, into?: string) {
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Import' });
  await dialog.locator('input[type=file][multiple]').setInputFiles(path.join(fixtures, file));
  await expect(dialog.getByText('Hoppscotch', { exact: true })).toBeVisible(); // format detected
  if (into) {
    await dialog.getByRole('radio', { name: /Merge into an existing collection/ }).check();
    await dialog.getByRole('combobox', { name: 'Collection to merge into' }).selectOption({ label: `${into} (5 requests)` }); // both merges start from the 5-request version
    await dialog.getByRole('button', { name: `Merge into ${into}` }).click();
  } else {
    await dialog.getByRole('button', { name: 'Import collection' }).click();
  }
}

test('a Hoppscotch export imports, merges with a preview, and can be rolled back', async ({ page }) => {
  const sidebar = page.locator('aside');
  await importFile(page, 'cms.hoppscotch.json');
  await sidebar.getByText('CMS Hopp', { exact: true }).click();
  await sidebar.getByRole('button', { name: 'Folder Internal User' }).click();
  await sidebar.getByRole('button', { name: 'Folder Conferences' }).click();
  await sidebar.getByRole('button', { name: 'Folder Upload' }).click();
  for (const n of ['Feature Image', 'Footer Image', 'Header Image']) {
    await expect(sidebar.getByRole('button', { name: `POST ${n}`, exact: true })).toBeVisible();
  }
  // <<variables>> became {{variables}} and enabled params went into the URL
  await sidebar.getByRole('button', { name: 'GET Conference List', exact: true }).click();
  await expect(page.getByLabel('Request URL')).toHaveValue('{{baseUrl}}/api/v2/internal/conference/list?year=2026');

  // Merging the same file again: the preview says nothing changes
  await importFile(page, 'cms.hoppscotch.json', 'CMS Hopp');
  const sameDialog = page.getByRole('dialog', { name: 'Merge into “CMS Hopp”?' });
  await expect(sameDialog).toContainText('Everything already matches (5 requests unchanged)');
  await sameDialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('dialog', { name: 'Import' }).getByRole('button', { name: 'Close' }).click();

  // A newer version: one request edited, one added — the three same-URL uploads stay separate
  await importFile(page, 'cms-v2.hoppscotch.json', 'CMS Hopp');
  const confirm = page.getByRole('dialog', { name: 'Merge into “CMS Hopp”?' });
  await expect(confirm).toContainText('1 request added, 1 updated, 4 unchanged');
  await expect(confirm).toContainText('A restore point is saved first');
  await confirm.getByRole('button', { name: 'Merge' }).click();
  await expect(page.getByText(/1 request added, 1 updated, 4 unchanged · restore point saved/)).toBeVisible();
  await expect(sidebar.getByRole('button', { name: 'POST Banner Image', exact: true })).toBeVisible();
  for (const n of ['Feature Image', 'Footer Image', 'Header Image']) {
    await expect(sidebar.getByRole('button', { name: `POST ${n}`, exact: true })).toBeVisible();
  }

  // Roll the merge back from the collection's Restore points tab
  await page.getByRole('tab', { name: 'Restore points' }).click();
  const point = page.locator('[data-restore-point="Before merging “CMS Hopp”"]');
  await expect(point).toContainText('5 requests');
  await point.getByRole('button', { name: 'Restore Before merging “CMS Hopp”' }).click();
  await page.getByRole('dialog', { name: 'Restore “Before merging “CMS Hopp””?' }).getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText(/Restored “CMS Hopp”: 5 requests in 5 folders/)).toBeVisible();
  await expect(sidebar.getByRole('button', { name: 'POST Banner Image', exact: true })).toBeHidden();
  await expect(sidebar.getByRole('button', { name: 'POST Footer Image', exact: true })).toBeVisible();

  // The restore saved the merged state first, so it can be undone too
  await expect(page.locator('[data-restore-point="Before restoring “Before merging “CMS Hopp””"]')).toContainText('6 requests');
});
