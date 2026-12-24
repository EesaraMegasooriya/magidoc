import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { openWorkspace, register, uniqueEmail } from './helpers';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

test('documents: create in a folder, write Markdown, save safely, see them in docs and exports', async ({ page }) => {
  await register(page, 'Dora Docs', uniqueEmail('docs'));
  await openWorkspace(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Import' });
  await dialog.locator('input[type=file][multiple]').setInputFiles(path.join(fixtures, 'bulk.magidoc.json'));
  await dialog.getByRole('button', { name: 'Import collection' }).click();
  const sidebar = page.locator('aside');
  await sidebar.getByText('Bulk API', { exact: true }).click();

  // Create a document inside the "Auth" folder from the folder's menu
  await sidebar.getByRole('button', { name: 'Folder Auth', exact: true }).getByRole('button', { name: 'Folder actions' }).click();
  await page.getByRole('menuitem', { name: 'Add document' }).click();
  await page.getByRole('dialog', { name: 'New document' }).getByRole('textbox').fill('Login flow');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Created “Login flow”')).toBeVisible();
  const docRow = sidebar.getByRole('button', { name: 'Document Login flow', exact: true });
  await expect(docRow).toBeVisible();

  // It opened in a tab, in Write mode: type Markdown and save with ⌘/Ctrl+S
  const editor = page.getByRole('textbox', { name: 'Document text' });
  await editor.fill('# Login flow\n\n1. Send OTP\n2. Verify OTP\n\n| Code | Meaning |\n| --- | --- |\n| 401 | Wrong password |');
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByText('Unsaved changes')).toBeHidden();
  await page.getByRole('tab', { name: 'Preview' }).click();
  await expect(page.locator('main').getByRole('heading', { name: 'Login flow', level: 1 })).toBeVisible();
  await expect(page.locator('main').getByRole('cell', { name: 'Wrong password' })).toBeVisible();

  // Saved on the server: survives a reload
  await page.reload();
  await expect(page.locator('main').getByRole('cell', { name: 'Wrong password' })).toBeVisible();
  await sidebar.getByText('Bulk API', { exact: true }).click();
  await sidebar.getByRole('button', { name: 'Folder Auth', exact: true }).click();
  await expect(docRow).toBeVisible();

  // A teammate saves first → this editor gets the conflict choices instead of overwriting them
  const pageInfo = await page.evaluate(async () => {
    const ws = location.pathname.split('/w/')[1];
    const cols = await (await fetch(`/api/workspaces/${ws}/collections`)).json();
    const detail = await (await fetch(`/api/collections/${cols.find((c: { name: string }) => c.name === 'Bulk API').id}`)).json();
    return detail.pages[0] as { id: string; version: number };
  });
  await page.getByRole('tab', { name: 'Write' }).click();
  await editor.fill('# My version');
  await page.evaluate(async ({ id, version }) => {
    await fetch(`/api/pages/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-MagiDoc-Client': 'web' }, body: JSON.stringify({ content: '# Teammate version', version }) });
  }, pageInfo);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert')).toContainText('A teammate saved this document while you were editing');
  await expect(editor).toHaveValue('# My version'); // nothing lost
  await page.getByRole('button', { name: 'Overwrite with mine' }).click();
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(page.getByText('Unsaved changes')).toBeHidden();

  // Shown in the collection docs
  await sidebar.getByRole('button', { name: 'Collection actions' }).first().click();
  await page.getByRole('menuitem', { name: 'View docs' }).click();
  await expect(page.locator('[data-doc-page="Login flow"]')).toContainText('My version');

  // Exported with the folder (full text), and Shift-click selects it with requests
  await sidebar.getByRole('button', { name: 'Folder Auth', exact: true }).getByRole('button', { name: 'Folder actions' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Export folder (MagiDoc JSON)' }).click()]);
  const data = JSON.parse(await readFile((await download.path())!, 'utf8'));
  expect(data.items[0].items[0]).toEqual({ type: 'page', name: 'Login flow', content: '# My version' });

  await docRow.click();
  await sidebar.getByRole('button', { name: 'POST Logout', exact: true }).click({ modifiers: ['Shift'] });
  await expect(sidebar.getByRole('region', { name: 'Selected items' })).toContainText('5 selected · 4 requests, 1 document');
  await page.keyboard.press('Escape');

  // Delete from its menu
  await docRow.getByRole('button', { name: 'Document actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('dialog', { name: 'Delete “Login flow”?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(docRow).toBeHidden();
});
