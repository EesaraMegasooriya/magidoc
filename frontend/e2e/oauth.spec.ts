import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { openWorkspace, register, uniqueEmail } from './helpers';

/** A tiny OAuth server: /token checks the client's Basic credentials and hands out numbered tokens; /me echoes Authorization. */
let server: http.Server;
let issued = 0;
const base = () => `http://localhost:${(server.address() as AddressInfo).port}`;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/token') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const ok = req.headers.authorization === `Basic ${Buffer.from('web-app:top-secret').toString('base64')}` && new URLSearchParams(body).get('grant_type') === 'client_credentials';
        if (!ok) return res.writeHead(401).end(JSON.stringify({ error: 'invalid_client', error_description: 'Wrong secret' }));
        res.end(JSON.stringify({ access_token: `oauth-${++issued}`, token_type: 'bearer', expires_in: 3600 }));
      });
      return;
    }
    res.end(JSON.stringify({ auth: req.headers.authorization ?? null }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});
test.afterAll(() => server?.close());

test('OAuth 2.0 client credentials: get a token, send it, and explain bad secrets', async ({ page }) => {
  await register(page, 'Olly OAuth', uniqueEmail('oauth'));
  await openWorkspace(page);
  await page.getByRole('button', { name: /New request/ }).first().click();
  await page.getByLabel('Request URL').fill(`${base()}/me`);
  await page.getByRole('tab', { name: 'Auth' }).first().click();
  await page.getByLabel('Auth type').selectOption('oauth2');
  const oauth = page.locator('[data-oauth]');
  await oauth.getByLabel('Token URL').fill(`${base()}/token`);
  await oauth.getByLabel('Client ID').fill('web-app');
  await oauth.getByLabel('Client secret').fill('wrong');
  await oauth.getByRole('button', { name: 'Get new token' }).click();
  await expect(oauth.locator('[data-oauth-token]')).toContainText('invalid_client: Wrong secret');

  await oauth.getByLabel('Client secret').fill('top-secret');
  // Sending without a token fetches one first
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('"Bearer oauth-1"')).toBeVisible();
  await expect(oauth.locator('[data-oauth-token]')).toContainText('Token ready');
  // The cached token is reused
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('"Bearer oauth-1"')).toBeVisible();
  // A fresh one on request
  await oauth.getByRole('button', { name: 'Get new token' }).click();
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('"Bearer oauth-2"')).toBeVisible();
});
