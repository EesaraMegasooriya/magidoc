import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';
import { openWorkspace, register, uniqueEmail } from './helpers';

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
    if (req.url?.startsWith('/login')) return res.end(JSON.stringify({ token: `run-${++logins}` }));
    if (req.url?.startsWith('/me')) return res.end(JSON.stringify({ auth: req.headers.authorization ?? null }));
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
});

test.afterAll(() => api?.close());

const check = (id: string, source: string, path: string, op: string, value: string) => ({ id, enabled: true, source, path, op, value });

async function importFlow(page: Page) {
  const collection = {
    magidoc: '1.0',
    name: 'Login Flow',
    items: [
      {
        type: 'request', name: 'Login', method: 'POST', url: `${base()}/login`,
        tests: { assertions: [check('a1', 'status', '', 'eq', '200')], captures: [{ id: 'c1', enabled: true, source: 'body', path: 'token', variable: 'token', scope: 'collection' }] },
      },
      {
        type: 'request', name: 'Me', method: 'GET', url: `${base()}/me`,
        headers: [{ id: 'h1', key: 'Authorization', value: 'Bearer {{token}}', enabled: true }],
        tests: { assertions: [check('a2', 'body', 'auth', 'matches', '^Bearer run-\\d+$')], captures: [] },
      },
      { type: 'request', name: 'Broken', method: 'GET', url: `${base()}/other`, tests: { assertions: [check('a3', 'status', '', 'eq', '201')], captures: [] } },
      { type: 'request', name: 'Down', method: 'GET', url: 'http://localhost:1/nothing' },
    ],
  };
  await page.evaluate(async (body) => {
    const ws = location.pathname.split('/')[2];
    const r = await fetch(`/api/workspaces/${ws}/collections/import`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MagiDoc-Client': 'web' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`import failed: ${r.status}`);
  }, collection);
  await page.reload();
}

const row = (page: Page, name: string) => page.locator('[data-run-row]').filter({ has: page.getByText(name, { exact: true }) });

test('runs a collection in order, passes a saved token along, and reports results', async ({ page }) => {
  await register(page, 'Rita Runner', uniqueEmail('runner'));
  await openWorkspace(page);
  await importFlow(page);

  await expect(page.locator('aside').getByText('Login Flow', { exact: true })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('dialog', { name: 'Command palette' }).getByRole('combobox').fill('Run Login Flow');
  await page.keyboard.press('Enter');

  const runner = page.locator('[data-runner]');
  await expect(runner.getByRole('heading', { name: 'Run Login Flow' })).toBeVisible();
  await expect(page.locator('[data-run-row]')).toHaveCount(4);
  await runner.getByRole('button', { name: 'Run 4' }).click();

  await expect(page.locator('[data-run-status]')).toContainText('Finished', { timeout: 20_000 });
  await expect(page.locator('[data-stat="Passed"]')).toHaveText('2');
  await expect(page.locator('[data-stat="Failed"]')).toHaveText('1');
  await expect(page.locator('[data-stat="Errors"]')).toHaveText('1');
  await expect(row(page, 'Login')).toHaveAttribute('data-run-row', 'passed');
  await expect(row(page, 'Me')).toHaveAttribute('data-run-row', 'passed'); // used the token Login just saved
  await expect(row(page, 'Broken')).toHaveAttribute('data-run-row', 'failed');
  await expect(row(page, 'Down')).toHaveAttribute('data-run-row', 'error');

  // Details of a failure
  await row(page, 'Broken').getByRole('button', { name: /Broken/ }).click();
  await expect(row(page, 'Broken').locator('[data-step-details]')).toContainText('Status equals 201');
  await expect(row(page, 'Broken').locator('[data-step-details]')).toContainText('Got 200');

  // Only failures
  await runner.getByRole('tab', { name: /Failed/ }).click();
  await expect(page.locator('[data-run-row]')).toHaveCount(2);
  await runner.getByRole('tab', { name: 'All' }).click();

  // The report never includes the token itself
  const download = page.waitForEvent('download');
  await runner.getByRole('button', { name: /Report/ }).click();
  const file = await (await download).path();
  const report = JSON.parse(await (await import('node:fs/promises')).readFile(file!, 'utf8'));
  expect(report.summary).toMatchObject({ total: 4, passed: 2, failed: 1, errors: 1 });
  expect(JSON.stringify(report)).not.toMatch(/run-\d/);

  // Stop at the first failure, with Login left out (Me still works: the token stays saved in the collection)
  await runner.getByRole('switch', { name: 'Stop at the first failure' }).click();
  await row(page, 'Login').getByRole('checkbox').uncheck();
  await expect(runner.getByText('3 of 4 selected')).toBeVisible();
  await runner.getByRole('button', { name: 'Run again' }).click();
  await expect(page.locator('[data-run-status]')).toContainText('Finished', { timeout: 20_000 });
  await expect(page.locator('[data-run-status]')).toContainText('1 skipped');
  await expect(row(page, 'Me')).toHaveAttribute('data-run-row', 'passed');
  await expect(row(page, 'Broken')).toHaveAttribute('data-run-row', 'failed');
  await expect(row(page, 'Down')).toHaveAttribute('data-run-row', 'skipped');
  await expect(row(page, 'Login')).toHaveAttribute('data-run-row', 'idle');
});
