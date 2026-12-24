import { expect, test } from '@playwright/test';
import { openWorkspace, register, uniqueEmail } from './helpers';

test('holiday season: snow, logo hat and greeting; snow can be switched off and stays off', async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 11, 24, 10, 0) });
  await page.goto('/login');
  await expect(page.locator('[data-snowfall]')).toBeAttached();
  await expect(page.locator('[data-logo][data-festive]').first()).toBeAttached();

  await register(page, 'Holly Day', uniqueEmail('holly'));
  await expect(page.locator('[data-holiday-greeting]')).toHaveText(/Happy holidays from MagiDoc/);
  await expect(page.locator('[data-snowfall] .snowflake').first()).toBeAttached();
  // Snow never blocks clicks
  await expect(page.locator('[data-snowfall]')).toHaveCSS('pointer-events', 'none');

  const toggle = page.getByRole('button', { name: /^Snow (on|off)$/ });
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-snowfall]')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('[data-holiday-greeting]')).toBeVisible();
  await expect(page.locator('[data-snowfall]')).toHaveCount(0); // remembered

  // No snow inside the workspace (where people work)
  await toggle.click();
  await expect(page.locator('[data-snowfall]')).toBeAttached();
  await openWorkspace(page);
  await expect(page.locator('[data-snowfall]')).toHaveCount(0);
});

test('people who prefer reduced motion get no snow or toggle (but still the greeting)', async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 11, 25, 10, 0) });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await register(page, 'Calm Carol', uniqueEmail('calm'));
  await expect(page.locator('[data-holiday-greeting]')).toBeVisible();
  await expect(page.locator('[data-snowfall]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Snow (on|off)$/ })).toHaveCount(0);
});

test('outside the season everything is back to normal', async ({ page }) => {
  await page.clock.install({ time: new Date(2027, 0, 2, 10, 0) });
  await register(page, 'Jan Uary', uniqueEmail('jan'));
  await expect(page.locator('[data-holiday-greeting]')).toHaveCount(0);
  await expect(page.locator('[data-snowfall]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Snow (on|off)$/ })).toHaveCount(0);
  await expect(page.locator('[data-logo][data-festive]')).toHaveCount(0);
});
