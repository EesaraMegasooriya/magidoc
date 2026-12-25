import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';
import { openWorkspace, register, uniqueEmail } from './helpers';

/** A local API (any origin): /count answers with a growing number, /echo returns the request body it got. */
let api: http.Server;
let count = 0;
const base = () => `http://localhost:${(api.address() as AddressInfo).port}`;

test.beforeAll(async () => {
  api = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Headers', '*');
      res.setHeader('Access-Control-Allow-Methods', '*');
      res.writeHead(204);
      return res.end();
    }
    res.setHeader('Content-Type', 'application/json');
    if (req.url?.startsWith('/count')) return res.end(JSON.stringify({ name: 'counter', n: ++count, ok: true }));
    if (req.url?.startsWith('/echo')) {
      let data = '';
      req.on('data', (c) => (data += c));
      return req.on('end', () => res.end(JSON.stringify({ contentType: req.headers['content-type'], got: JSON.parse(data || 'null') })));
    }
    res.writeHead(404);
    res.end('{}');
  });
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
});

test.afterAll(() => api?.close());

async function importCollection(page: Page, collection: unknown) {
  await page.evaluate(async (body) => {
    const ws = location.pathname.split('/')[2];
    const r = await fetch(`/api/workspaces/${ws}/collections/import`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MagiDoc-Client': 'web' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`import failed: ${r.status}`);
  }, collection);
  await page.reload();
}

const openFromPalette = async (page: Page, text: string) => {
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('dialog', { name: 'Command palette' }).getByRole('combobox').fill(text);
  await page.keyboard.press('Enter');
};

test('Changes compares a response with the previous one; GraphQL bodies are sent as JSON', async ({ page }) => {
  await register(page, 'Cora Compare', uniqueEmail('compare'));
  await openWorkspace(page);
  await importCollection(page, {
    magidoc: '1.0',
    name: 'Extras',
    items: [
      { type: 'request', name: 'Counter', method: 'GET', url: `${base()}/count` },
      { type: 'request', name: 'Graph', method: 'POST', url: `${base()}/echo`, body: { mode: 'graphql', raw: 'query { me { id } }', variables: '{"id": 7}' } },
    ],
  });
  await expect(page.locator('aside').getByText('Extras', { exact: true })).toBeVisible();

  await openFromPalette(page, 'Counter');
  const send = page.getByRole('button', { name: 'Send' });
  await send.click();
  const firstBody = page.locator('.cm-content, pre').filter({ hasText: '"counter"' }).first();
  await expect(firstBody).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Changes' })).toHaveCount(0); // nothing to compare yet
  const n = Number((await firstBody.textContent())!.match(/"n":\s*(\d+)/)![1]);
  await send.click();
  await expect(page.locator('.cm-content, pre').filter({ hasText: `"n": ${n + 1}` }).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Changes' }).click();
  const changes = page.locator('[data-response-changes]');
  await expect(changes.locator('[data-diff="del"]')).toContainText('"n":');
  await expect(changes.locator('[data-diff="add"]')).toHaveCount(1);
  await expect(changes.locator('[data-diff="same"]').first()).toBeVisible();

  await openFromPalette(page, 'Graph');
  await send.click();
  await expect(page.locator('.cm-content, pre').filter({ hasText: '"query"' }).first()).toContainText('query { me { id } }');
  await expect(page.locator('.cm-content, pre').filter({ hasText: '"query"' }).first()).toContainText('application/json');
});

test('comments on requests and documents, document search, and the mock server', async ({ page }) => {
  await register(page, 'Milo Mock', uniqueEmail('mock'));
  await openWorkspace(page);
  await importCollection(page, {
    magidoc: '1.0',
    name: 'Shop API',
    items: [
      {
        type: 'request', name: 'Get product', method: 'GET', url: '{{baseUrl}}/products/:id',
        examples: [
          { id: 'e1', name: 'Found', status: 200, body: '{"id":5,"name":"Lamp"}', contentType: 'application/json', createdAt: '2026-01-01T00:00:00Z' },
          { id: 'e2', name: 'Gone', status: 404, body: '{"error":"gone"}', contentType: 'application/json', createdAt: '2026-01-01T00:00:00Z' },
        ],
      },
      { type: 'page', name: 'Onboarding', content: '# Onboarding\n\nEvery new teammate must rotate the staging keys before their first deploy.' },
    ],
  });
  await expect(page.locator('aside').getByText('Shop API', { exact: true })).toBeVisible();

  // Comment on a request
  await openFromPalette(page, 'Get product');
  await page.getByRole('tab', { name: /^Comments/ }).click();
  await page.getByLabel('Write a comment').fill('Does this need auth?');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(page.locator('[data-comment]')).toContainText('Does this need auth?');
  await expect(page.locator('[data-comment]')).toContainText('Milo Mock');
  await expect(page.getByRole('tab', { name: /^Comments/ })).toContainText('1');

  // Find a document by its text, then comment on it
  await page.keyboard.press('ControlOrMeta+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByRole('combobox').fill('rotate the staging');
  await expect(palette.getByRole('option', { name: /Onboarding/ })).toContainText('rotate the staging keys');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-doc-preview]')).toContainText('Every new teammate');
  await page.getByLabel('Write a comment').fill('Link the key rotation runbook');
  await page.getByLabel('Write a comment').press('ControlOrMeta+Enter');
  await expect(page.locator('[data-comment]')).toContainText('Link the key rotation runbook');
  await page.locator('[data-comment]').hover();
  await page.getByRole('button', { name: 'Delete comment' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('[data-comment]')).toHaveCount(0);

  // Mock server from a share link
  await openFromPalette(page, 'Shop API');
  await page.getByRole('tab', { name: 'Share & publish' }).click();
  await page.getByRole('button', { name: 'Create public link' }).click();
  const mockUrl = (await page.locator('[data-mock-url] code').textContent())!;
  expect(mockUrl).toContain('/api/public/mock/');
  const result = await page.evaluate(async (url) => {
    const ok = await fetch(`${url}/products/5`);
    const gone = await fetch(`${url}/products/5`, { headers: { 'X-Mock-Example': 'Gone' } });
    const none = await fetch(`${url}/orders`, { method: 'POST' });
    return { ok: [ok.status, await ok.json()], gone: gone.status, none: none.status };
  }, mockUrl);
  expect(result.ok).toEqual([200, { id: 5, name: 'Lamp' }]);
  expect(result.gone).toBe(404);
  expect(result.none).toBe(404);
});
