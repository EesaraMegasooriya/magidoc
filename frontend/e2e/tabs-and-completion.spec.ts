import { expect, test } from '@playwright/test';
import { openWorkspace, register, uniqueEmail } from './helpers';

test.beforeEach(async ({ page }) => {
  await register(page, 'Tia Tabs', uniqueEmail('tabs'));
  await openWorkspace(page);
  const sidebar = page.locator('aside');
  await sidebar.getByText('Getting Started', { exact: true }).click();
  await sidebar.getByRole('button', { name: 'Folder Posts' }).click();
});

test('tabs can be closed together: to the right, others, saved, all', async ({ page }) => {
  const sidebar = page.locator('aside');
  for (const name of ['GET List posts', 'GET Get a post', 'POST Create a post', 'GET List users']) {
    await sidebar.getByRole('button', { name, exact: true }).click();
  }
  const tabs = page.locator('[data-tab-key]');
  await expect(tabs).toHaveCount(4);

  // Right-click the 2nd tab → close the ones to its right
  await tabs.nth(1).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Close tabs to the right' }).click();
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(1)).toContainText('Get a post');

  // Close others
  await tabs.nth(1).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Close others' }).click();
  await expect(tabs).toHaveCount(1);
  await expect(tabs.first()).toContainText('Get a post');

  // An unsaved tab is never closed silently: "Close saved tabs" keeps it, "Close all" asks first
  await page.getByLabel('Request URL').fill('{{baseUrl}}/posts/2');
  await sidebar.getByRole('button', { name: 'GET List users', exact: true }).click();
  await expect(tabs).toHaveCount(2);
  await page.getByRole('button', { name: 'Tab actions' }).click();
  await page.getByRole('menuitem', { name: 'Close saved tabs' }).click();
  await expect(tabs).toHaveCount(1);
  await expect(tabs.first()).toContainText('Get a post');

  await page.getByRole('button', { name: 'Tab actions' }).click();
  await page.getByRole('menuitem', { name: 'Close all tabs' }).click();
  const confirm = page.getByRole('dialog', { name: 'Discard unsaved changes in 1 tab?' });
  await expect(confirm).toContainText('“Get a post” has changes');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(tabs).toHaveCount(1); // nothing closed
  await page.getByRole('button', { name: 'Tab actions' }).click();
  await page.getByRole('menuitem', { name: 'Close all tabs' }).click();
  await page.getByRole('dialog', { name: 'Discard unsaved changes in 1 tab?' }).getByRole('button', { name: 'Close 1 tab' }).click();
  await expect(tabs).toHaveCount(0);
});

test('Tab completes {{variables}} and fills a {{placeholder}}; otherwise Tab moves on', async ({ page }) => {
  await page.locator('aside').getByRole('button', { name: 'GET Get a post', exact: true }).click();

  // Half-typed variable in the URL: the rest shows faintly, Tab accepts it
  const url = page.getByLabel('Request URL');
  await url.fill('');
  await url.pressSequentially('{{bas');
  await expect(page.locator('[data-var-ghost]')).toHaveText('eUrl}}');
  await expect(page.locator('[data-var-tab-hint]')).toBeVisible();
  await url.press('Tab');
  await expect(url).toHaveValue('{{baseUrl}}');
  await expect(url).toBeFocused(); // Tab completed instead of leaving the field
  await url.pressSequentially('/posts');
  await expect(url).toHaveValue('{{baseUrl}}/posts');
  await expect(page.locator('[data-var="baseUrl"][data-var-status="resolved"]')).toBeVisible();
  // Nothing to complete → normal Tab
  await url.press('Tab');
  await expect(url).not.toBeFocused();

  // An empty field whose placeholder is a variable: Tab fills it in
  await page.getByRole('tab', { name: 'Auth' }).click();
  await page.getByRole('combobox', { name: /type/i }).selectOption('bearer');
  const token = page.getByPlaceholder('{{accessToken}}');
  await token.focus();
  await token.press('Tab');
  await expect(token).toHaveValue('{{accessToken}}');
  await expect(token).toBeFocused();
});

test('About page shows the brand and who made it', async ({ page }) => {
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'About MagiDoc' }).click();
  await expect(page).toHaveURL(/\/about$/);
  const poster = page.getByRole('img', { name: /MagiDoc: API design, test, document, collaborate/ });
  await expect(poster).toBeVisible();
  expect(await poster.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(1536);
  await expect(page.getByText('Eesara Megasooriya')).toBeVisible();
  await expect(page.getByRole('link', { name: 'www.eesara.com' })).toHaveAttribute('href', 'https://www.eesara.com');
  await page.getByRole('link', { name: 'Back to MagiDoc' }).click();
  await expect(page).toHaveURL(/\/$/);
});
