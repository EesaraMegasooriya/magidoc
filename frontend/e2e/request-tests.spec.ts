import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { openWorkspace, register, uniqueEmail } from './helpers';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

/** A local API that allows any origin: /login hands out a new token each time, /me echoes the Authorization header. */
let api: http.Server;
let logins = 0;
const base = () => `http://localhost:${(api.address() as AddressInfo).port}`;

test.beforeAll(async () => {
  api = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Headers', '*');
      res.writeHead(204);
      return res.end();
    }
    res.setHeader('Content-Type', 'application/json');
    if (req.url?.startsWith('/login')) {
      logins++;
      return res.end(JSON.stringify({ token: `tok-${logins}`, user: { id: 42, roles: ['admin'] } }));
    }
    if (req.url?.startsWith('/me')) return res.end(JSON.stringify({ auth: req.headers.authorization ?? null }));
    res.writeHead(404);
    res.end('{}');
  });
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
});

test.afterAll(() => api?.close());

const sectionTab = (page: Page) => page.getByRole('tab', { name: /^Tests/ }).first();

async function newRequest(page: Page, url: string) {
  await page.getByRole('button', { name: /New request/ }).first().click();
  await page.getByLabel('Request URL').fill(url);
}

test('checks pass or fail after Send, and a saved token is used by the next request', async ({ page }) => {
  await register(page, 'Tia Tester', uniqueEmail('tests'));
  await openWorkspace(page);
  await newRequest(page, `${base()}/login`);

  await sectionTab(page).click();
  const editor = page.locator('[data-tests-editor]');
  await editor.getByRole('button', { name: 'Status is 200' }).click();
  await editor.getByRole('button', { name: 'Add check' }).click();
  const second = editor.locator('[data-check-row]').nth(1);
  await second.getByLabel('Check what').selectOption('body');
  await second.getByLabel('JSON path').fill('user.id');
  await second.getByLabel('Expected value').fill('42');
  await editor.getByRole('button', { name: 'Add check' }).click();
  const third = editor.locator('[data-check-row]').nth(2);
  await third.getByLabel('Check what').selectOption('body');
  await third.getByLabel('JSON path').fill('user.roles');
  await third.getByLabel('Condition').selectOption('contains');
  await third.getByLabel('Expected value').fill('owner'); // fails on purpose
  await editor.getByRole('button', { name: 'Save token from the body' }).click();
  await expect(editor.locator('[data-capture-row]').getByLabel('Variable name')).toHaveValue('token');

  await page.getByRole('button', { name: 'Send' }).click();
  const summary = page.locator('[data-tests-summary]');
  await expect(summary).toContainText('2/3');
  await summary.click();
  const results = page.locator('[data-test-results]');
  await expect(results.locator('[data-result="pass"]')).toHaveCount(2);
  await expect(results.locator('[data-result="fail"]')).toContainText('Got ["admin"]');
  // No environment is picked, so the token goes into Globals
  await expect(results.locator('[data-capture-result="saved"]')).toContainText('tok-1');
  await expect(results.locator('[data-capture-result="saved"]')).toContainText('Saved to Globals (no environment selected)');

  // The next request uses {{token}}
  await newRequest(page, `${base()}/me`);
  await page.getByRole('tab', { name: /^Headers/ }).first().click();
  await page.getByPlaceholder('Key').first().fill('Authorization');
  await page.getByPlaceholder('Value').first().fill('Bearer {{token}}');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('"Bearer tok-1"')).toBeVisible();
  // A request without checks shows no Tests tab in the response
  await expect(summary).toHaveCount(0);
});

test('tests are saved with the request, and values can go into the collection', async ({ page }) => {
  await register(page, 'Sam Saver', uniqueEmail('tests-save'));
  await openWorkspace(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Import' });
  await dialog.locator('input[type=file][multiple]').setInputFiles(path.join(fixtures, 'bulk.magidoc.json'));
  await dialog.getByRole('button', { name: 'Import collection' }).click();
  const sidebar = page.locator('aside');
  await sidebar.getByText('Bulk API', { exact: true }).click();
  await sidebar.getByText('Ping', { exact: true }).click();

  await page.getByLabel('Request URL').fill(`${base()}/login`);
  await sectionTab(page).click();
  const editor = page.locator('[data-tests-editor]');
  await editor.getByRole('button', { name: 'Status is 200' }).click();
  await editor.getByRole('button', { name: 'Save an id' }).click();
  const capture = editor.locator('[data-capture-row]');
  await capture.getByLabel('JSON path').fill('user.id');
  await capture.getByLabel('Variable name').fill('userId');
  await capture.getByLabel('Save in').selectOption('collection');
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).not.toHaveClass(/bg-accent/);

  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('[data-tests-summary]')).toContainText('1/1');
  await page.locator('[data-tests-summary]').click();
  await expect(page.locator('[data-capture-result="saved"]')).toContainText('Saved to Collection · Bulk API');

  // Survives a reload: the checks come from the server, and the collection has the variable
  await page.reload();
  await sidebar.getByText('Bulk API', { exact: true }).click();
  await sidebar.getByText('Ping', { exact: true }).click();
  await sectionTab(page).click();
  await expect(editor.locator('[data-check-row]')).toHaveCount(1);
  await expect(editor.locator('[data-capture-row]').getByLabel('Variable name')).toHaveValue('userId');
  await expect(editor.locator('[data-capture-row]').getByLabel('Save in')).toHaveValue('collection');
  const vars = await page.evaluate(async () => {
    const ws = location.pathname.split('/')[2];
    const cols = await (await fetch(`/api/workspaces/${ws}/collections`)).json();
    const detail = await (await fetch(`/api/collections/${cols.find((c: { name: string }) => c.name === 'Bulk API').id}`)).json();
    return detail.collection.variables as { key: string; value: string }[];
  });
  expect(vars).toContainEqual(expect.objectContaining({ key: 'userId', value: '42' }));
});
