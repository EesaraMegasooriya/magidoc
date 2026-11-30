import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { openWorkspace, register, uniqueEmail } from './helpers';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

test.beforeEach(async ({ page }) => {
  await register(page, 'Bea Bulk', uniqueEmail('bulk'));
  await openWorkspace(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Import' });
  await dialog.locator('input[type=file][multiple]').setInputFiles(path.join(fixtures, 'bulk.magidoc.json'));
  await dialog.getByRole('button', { name: 'Import collection' }).click();
  await page.locator('aside').getByText('Bulk API', { exact: true }).click();
});

test('shift-click selects a range, cmd/ctrl-click picks items; move and delete them together', async ({ page }) => {
  const sidebar = page.locator('aside');
  const row = (name: string) => sidebar.getByRole('button', { name, exact: true });
  const bar = sidebar.getByRole('region', { name: 'Selected items' });

  // Plain click opens the request; Shift-click selects everything between
  await row('GET Ping').click();
  await row('GET Status').click({ modifiers: ['Shift'] });
  await expect(bar).toContainText('3 selected · 3 requests');
  for (const n of ['GET Ping', 'GET Health', 'GET Status']) await expect(row(n)).toHaveAttribute('data-selected', 'true');

  // Esc clears; select again and move into Auth
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();
  await row('GET Ping').click();
  await row('GET Status').click({ modifiers: ['Shift'] });
  await bar.getByRole('button', { name: 'Move…' }).click();
  const move = page.getByRole('dialog', { name: 'Move 3 items' });
  await move.getByRole('combobox', { name: 'Destination folder' }).selectOption({ label: 'Auth' });
  await move.getByRole('button', { name: 'Move' }).click();
  await expect(page.getByText('Moved 3 requests · restore point saved')).toBeVisible();
  await expect(bar).toBeHidden();
  await expect(row('GET Ping')).toBeHidden(); // now inside the (collapsed) Auth folder
  await row('Folder Auth').click();
  await expect(row('GET Ping')).toBeVisible();

  // Cmd/Ctrl-click picks a folder and a request; delete removes the folder with its contents
  await row('Folder Old').click({ modifiers: ['ControlOrMeta'] });
  await row('POST Logout').click({ modifiers: ['ControlOrMeta'] });
  await expect(bar).toContainText('2 selected · 1 request, 1 folder');
  await bar.getByRole('button', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete 1 request, 1 folder?' });
  await expect(confirm).toContainText("The selected folders' contents go too: 2 requests and 1 sub-folder.");
  await expect(confirm).toContainText('A restore point is saved first');
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Deleted 3 requests and 2 folders · undo from Restore points')).toBeVisible();
  await expect(row('Folder Old')).toBeHidden();
  await expect(row('POST Logout')).toBeHidden();

  // Both changes can be rolled back
  await sidebar.getByRole('button', { name: 'Collection actions' }).first().click();
  await page.getByRole('menuitem', { name: 'Overview' }).click();
  await page.getByRole('tab', { name: 'Restore points' }).click();
  await expect(page.locator('[data-restore-point="Before deleting 2 items"]')).toBeVisible();
  await expect(page.locator('[data-restore-point="Before moving 3 items"]')).toBeVisible();
});

test('group same-name requests puts GET/POST/PATCH of one name into a folder', async ({ page }) => {
  const sidebar = page.locator('aside');
  await sidebar.getByRole('button', { name: 'Collection actions' }).first().click();
  await page.getByRole('menuitem', { name: 'Group same-name requests' }).click();
  const dialog = page.getByRole('dialog', { name: 'Group same-name requests in “Bulk API”?' });
  await expect(dialog).toContainText('1 name is used by more than one request: “Login” (3)');
  await dialog.getByRole('button', { name: 'Group' }).click();
  await expect(page.getByText('Grouped 3 requests into 1 folder · restore point saved')).toBeVisible();

  await sidebar.getByRole('button', { name: 'Folder Auth', exact: true }).click();
  await sidebar.getByRole('button', { name: 'Folder Login', exact: true }).click();
  for (const m of ['GET', 'POST', 'PATCH']) await expect(sidebar.getByRole('button', { name: `${m} Login`, exact: true })).toBeVisible();

  // Running it again finds nothing to do
  await sidebar.getByRole('button', { name: 'Collection actions' }).first().click();
  await page.getByRole('menuitem', { name: 'Group same-name requests' }).click();
  await expect(page.getByText('No requests share a name in the same folder, so there is nothing to group.')).toBeVisible();
});
