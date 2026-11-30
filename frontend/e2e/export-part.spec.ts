import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { openWorkspace, register, uniqueEmail } from './helpers';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

test('a folder exports as a complete JSON file that imports back', async ({ page }) => {
  await register(page, 'Ezra Export', uniqueEmail('export'));
  await openWorkspace(page);
  const importFile = async (file: string) => {
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Import' });
    await dialog.locator('input[type=file][multiple]').setInputFiles(file);
    await dialog.getByRole('button', { name: 'Import collection' }).click();
  };
  await importFile(path.join(fixtures, 'cms.hoppscotch.json'));
  const sidebar = page.locator('aside');
  await sidebar.getByText('CMS Hopp', { exact: true }).click();
  await sidebar.getByRole('button', { name: 'Folder External User', exact: true }).click();

  // Give the request docs and a status, so we can check they're exported too
  await sidebar.getByRole('button', { name: 'Folder Auth', exact: true }).click();
  await sidebar.getByRole('button', { name: 'POST Login', exact: true }).getByRole('button', { name: /^Integration status/ }).click();
  await page.getByRole('menuitemradio', { name: 'Integrating' }).click();

  await sidebar.getByRole('button', { name: 'Folder Auth', exact: true }).getByRole('button', { name: 'Folder actions' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Export folder (MagiDoc JSON)' }).click()]);
  expect(download.suggestedFilename()).toBe('cms-hopp-auth.magidoc.json');
  const file = (await download.path())!;
  const data = JSON.parse(await readFile(file, 'utf8'));

  expect(data.magidoc).toBe('1.0');
  expect(data.name).toBe('CMS Hopp – Auth');
  expect(data.description).toBe('Synthetic Hoppscotch export for tests');
  expect(data.variables.map((v: { key: string }) => v.key)).toContain('baseUrl');
  expect(data.auth).toEqual({ type: 'bearer', token: '{{token}}' });
  // Wrapped in its parent folder so it merges back into the same place
  expect(data.items).toHaveLength(1);
  expect(data.items[0]).toMatchObject({ type: 'folder', name: 'External User' });
  const auth = data.items[0].items[0];
  expect(auth).toMatchObject({ type: 'folder', name: 'Auth' });
  const login = auth.items[0];
  expect(login).toMatchObject({
    type: 'request',
    name: 'Login',
    method: 'POST',
    url: '{{baseUrl}}/api/v2/external/auth/login',
    auth: { type: 'none' },
    body: { mode: 'form-data', fields: [{ key: 'username', value: 'demo', enabled: true }] },
    examples: [{ name: 'OK', status: 200, body: '{"success":true}', contentType: 'application/json' }],
    integrationStatus: 'IN_PROGRESS',
  });

  // The file imports back as a working collection
  await importFile(file);
  await sidebar.getByText('CMS Hopp – Auth', { exact: true }).click();
  await sidebar.getByRole('button', { name: 'Folder External User', exact: true }).last().click();
  await sidebar.getByRole('button', { name: 'Folder Auth', exact: true }).last().click();
  await sidebar.getByRole('button', { name: 'POST Login', exact: true }).last().click();
  await expect(page.getByLabel('Request URL')).toHaveValue('{{baseUrl}}/api/v2/external/auth/login');
});
