import { expect, test } from '@playwright/test';
import { register, uniqueEmail } from './helpers';

const intro = (page: import('@playwright/test').Page) => page.getByRole('dialog', { name: 'MagiDoc v2' });

test('existing (v1) users get the upgrade animation once, new users do not', async ({ page }) => {
  await register(page, 'Vera Veteran', uniqueEmail('v1user'));
  // Brand-new account: no intro
  await page.waitForTimeout(800);
  await expect(intro(page)).toHaveCount(0);

  // Pretend this account is from the v1 days
  await page.route('**/api/users/me', async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    await route.fulfill({ response: res, json: { ...body, createdAt: '2025-06-01T10:00:00Z' } });
  });
  await page.reload();
  const dialog = intro(page);
  await expect(dialog).toHaveAttribute('data-v2-stage', 'v1');
  await expect(dialog.locator('[data-v1-logo]')).toBeVisible();
  await expect(dialog.getByLabel('version 1')).toBeVisible();
  await expect(dialog).toHaveAttribute('data-v2-stage', 'upgrade', { timeout: 3000 });
  await expect(dialog.getByText(/Saving your workspaces|Installing the new look/)).toBeVisible();
  await expect(dialog).toHaveAttribute('data-v2-stage', 'reveal', { timeout: 4000 });
  await expect(dialog.locator('[data-v2-logo]')).toBeVisible();
  await expect(dialog.getByLabel('version 2')).toBeVisible();
  await expect(dialog).toHaveAttribute('data-v2-stage', 'welcome', { timeout: 4000 });
  await expect(dialog.getByRole('heading', { name: 'Welcome to MagiDoc v2' })).toBeVisible();
  await expect(dialog.getByRole('listitem')).toHaveCount(6);
  await expect(dialog.getByRole('button', { name: "Let's go" })).toBeFocused();
  await dialog.getByRole('button', { name: "Let's go" }).click();
  await expect(dialog).toHaveCount(0);

  // Only once per browser
  await page.reload();
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
  await page.waitForTimeout(800);
  await expect(intro(page)).toHaveCount(0);
});

test('Skip jumps to the welcome card, Esc closes, and it can be replayed from the account menu', async ({ page }) => {
  await register(page, 'Rhea Replay', uniqueEmail('v2replay'));
  await page.getByRole('button', { name: 'Account menu' }).click();
  await expect(page.getByRole('menuitem', { name: /About MagiDoc/ })).toContainText('v2.0');
  await page.getByRole('menuitem', { name: "What's new in v2" }).click();
  const dialog = intro(page);
  await expect(dialog).toHaveAttribute('data-v2-stage', 'v1');
  await dialog.getByRole('button', { name: 'Skip' }).click();
  await expect(dialog).toHaveAttribute('data-v2-stage', 'welcome');
  await expect(dialog.getByRole('heading', { name: 'Welcome to MagiDoc v2' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('magidoc-v2-intro'))).toBe('seen');
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('shows only the welcome card', async ({ page }) => {
    await register(page, 'Remy Reduced', uniqueEmail('v2calm'));
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: "What's new in v2" }).click();
    await expect(intro(page)).toHaveAttribute('data-v2-stage', 'welcome');
    await intro(page).getByRole('button', { name: "Let's go" }).click();
    await expect(intro(page)).toHaveCount(0);
  });
});
