import { expect, test } from '@playwright/test';
import { openWorkspace, register, uniqueEmail } from './helpers';

test('everyone starts with a random illustrated picture and can change it', async ({ page }) => {
  await register(page, 'Pia Picture', uniqueEmail('pic'));
  const header = page.getByRole('button', { name: 'Account menu' }).locator('[data-avatar]');
  await expect(header).toHaveAttribute('data-avatar', /^v1:[a-z0-9]{10}$/);
  const original = await header.getAttribute('data-avatar');

  // Pick another one from the gallery
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Edit profile' }).click();
  const dialog = page.getByRole('dialog', { name: 'Profile' });
  await expect(dialog.getByRole('radio', { name: 'Selected picture' })).toHaveAttribute('data-avatar-option', original!);
  await expect(dialog.locator('[data-avatar-option]')).toHaveCount(18);
  const choice = dialog.locator('[data-avatar-option]').nth(4);
  const chosen = await choice.getAttribute('data-avatar-option');
  await choice.click();
  await expect(choice).toHaveAttribute('aria-checked', 'true');

  // Shuffle brings new options but keeps the chosen one
  const before = await dialog.locator('[data-avatar-option]').nth(1).getAttribute('data-avatar-option');
  await dialog.getByRole('button', { name: 'Shuffle' }).click();
  await expect(dialog.locator('[data-avatar-option]').nth(1)).not.toHaveAttribute('data-avatar-option', before!);
  await expect(dialog.getByRole('radio', { name: 'Selected picture' })).toHaveAttribute('data-avatar-option', chosen!);

  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(header).toHaveAttribute('data-avatar', chosen!);
  await page.reload();
  await expect(header).toHaveAttribute('data-avatar', chosen!); // saved on the server

  // Teammates see it (members list)
  await openWorkspace(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.locator(`main [data-avatar="${chosen}"]`).first()).toBeVisible();

  // Switching to initials
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Edit profile' }).click();
  await dialog.getByRole('tab', { name: 'Initials' }).click();
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Account menu' })).toContainText('PP');
  await expect(page.getByRole('button', { name: 'Account menu' }).locator('[data-avatar]')).toHaveCount(0);
});
