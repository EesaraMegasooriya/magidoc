import { expect, test } from '@playwright/test';
import { openWorkspace, register, uniqueEmail } from './helpers';

test.beforeEach(async ({ page }) => {
  await register(page, 'Isla Status', uniqueEmail('status'));
  await openWorkspace(page);
});

test('requests can be marked Not yet / Integrating / Integrated and filtered', async ({ page }) => {
  const sidebar = page.locator('aside');
  await sidebar.getByText('Getting Started', { exact: true }).click();
  await sidebar.getByRole('button', { name: 'Folder Posts' }).click();

  const row = (name: string) => sidebar.getByRole('button', { name, exact: true });
  const statusButton = (name: string) => row(name).getByRole('button', { name: /^Integration status:/ });

  // Unmarked → Integrated from the sidebar icon
  await expect(statusButton('GET Get a post')).toHaveAccessibleName('Integration status: Not marked. Change status');
  await statusButton('GET Get a post').click();
  await page.getByRole('menuitemradio', { name: 'Integrated' }).click();
  await expect(statusButton('GET Get a post')).toHaveAccessibleName('Integration status: Integrated. Change status');

  // Integrating via the request's ⋯ menu
  await row('POST Create a post').getByRole('button', { name: 'Request actions' }).click();
  await page.getByRole('menuitemradio', { name: 'Status: Integrating' }).click();
  await expect(statusButton('POST Create a post')).toHaveAccessibleName('Integration status: Integrating. Change status');

  // The open request shows the same status in its header, and can change it there
  await row('GET List posts').click();
  const headerStatus = page.locator('main').getByRole('button', { name: /^Integration status:/ });
  await expect(headerStatus).toHaveText('Set status');
  await headerStatus.click();
  await expect(page.getByRole('menuitemradio', { name: 'Not yet' })).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('menuitemradio', { name: 'Not yet' }).click();
  await expect(headerStatus).toHaveText('Not yet');
  await expect(statusButton('GET List posts')).toHaveAccessibleName('Integration status: Not yet. Change status');

  // Filter the sidebar by status
  await sidebar.getByRole('button', { name: /Filter by integration status/ }).click();
  await page.getByRole('menuitemradio', { name: 'Integrated' }).click();
  await expect(row('GET Get a post')).toBeVisible();
  await expect(row('POST Create a post')).toBeHidden();
  await expect(row('GET List users')).toBeHidden();
  await sidebar.getByRole('button', { name: /Filter by integration status/ }).click();
  await page.getByRole('menuitemradio', { name: 'Not marked' }).click();
  await expect(row('GET List users')).toBeVisible();
  await expect(row('GET Get a post')).toBeHidden();
  await sidebar.getByRole('button', { name: 'Clear status filter' }).click();
  await expect(row('GET Get a post')).toBeVisible();

  // Saved on the server: survives a reload, and the overview shows progress
  await page.reload();
  await sidebar.getByText('Getting Started', { exact: true }).click();
  await sidebar.getByRole('button', { name: 'Folder Posts' }).click();
  await expect(statusButton('GET Get a post')).toHaveAccessibleName('Integration status: Integrated. Change status');
  await sidebar.getByRole('button', { name: 'Collection actions' }).first().click();
  await page.getByRole('menuitem', { name: 'Overview' }).click();
  const progress = page.getByRole('region', { name: 'Integration progress' });
  await expect(progress).toContainText('1 of 4 integrated');
  await expect(progress).toContainText('25%');

  // Folder-wise progress: in the overview table and on the sidebar folder
  const posts = progress.locator('[data-folder-row="Posts"]');
  await expect(posts.getByRole('cell')).toHaveText(['Posts', '', '1', '1', '1', '0', '33%']);
  await expect(posts.getByRole('img')).toHaveAccessibleName('Posts: 1 of 3 integrated · 1 integrating · 1 not yet · 0 not marked');
  await expect(progress.locator('[data-folder-row="Not in a folder"]').getByRole('cell').last()).toHaveText('0%');
  await expect(row('Folder Posts').locator('[data-folder-progress]')).toHaveText('1/3');

  // Clearing a status
  await statusButton('GET Get a post').click();
  await page.getByRole('menuitem', { name: 'Clear status' }).click();
  await expect(statusButton('GET Get a post')).toHaveAccessibleName('Integration status: Not marked. Change status');
  await expect(progress).toContainText('0 of 4 integrated');
  await expect(row('Folder Posts').locator('[data-folder-progress]')).toHaveText('0/3');
});

test('the sidebar can be dragged wider, is remembered, and works with the keyboard', async ({ page }) => {
  const aside = page.locator('aside');
  const handle = page.getByRole('separator', { name: 'Resize sidebar' });
  const width = async () => Math.round((await aside.boundingBox())!.width);

  expect(await width()).toBe(280);
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + 200, { steps: 5 });
  await page.mouse.up();
  expect(await width()).toBe(400);
  await expect(handle).toHaveAttribute('aria-valuenow', '400');

  await page.reload();
  expect(await width()).toBe(400);

  await handle.focus();
  await page.keyboard.press('Home');
  expect(await width()).toBe(220);
  await page.keyboard.press('ArrowRight');
  expect(await width()).toBe(236);

  await handle.dblclick();
  expect(await width()).toBe(280);
});

test('the integration report summarises progress and exports CSV', async ({ page, context }) => {
  const sidebar = page.locator('aside');
  await sidebar.getByText('Getting Started', { exact: true }).click();
  await sidebar.getByRole('button', { name: 'Folder Posts' }).click();
  const mark = async (row: string, status: string) => {
    await sidebar.getByRole('button', { name: row, exact: true }).getByRole('button', { name: /^Integration status:/ }).click();
    await page.getByRole('menuitemradio', { name: status }).click();
  };
  await mark('GET Get a post', 'Integrated');
  await mark('POST Create a post', 'Integrating');

  // Opens in its own tab from the collection menu
  const [report] = await Promise.all([
    context.waitForEvent('page'),
    (async () => {
      await sidebar.getByRole('button', { name: 'Collection actions' }).first().click();
      await page.getByRole('menuitem', { name: 'Integration report' }).click();
    })(),
  ]);
  await expect(report.getByRole('heading', { level: 1 })).toHaveText('Getting Started');
  await expect(report).toHaveTitle('Integration report · Getting Started');
  await expect(report.locator('[data-kpi="Progress"]')).toContainText('25%');
  await expect(report.locator('[data-kpi="Progress"]')).toContainText('1 of 4 integrated');
  await expect(report.locator('[data-kpi="Integrating"]')).toContainText('1');
  await expect(report.locator('[data-report-folder="Posts"]')).toContainText('1/3');
  await expect(report.locator('[data-report-folder="Posts"]')).toContainText('33%');
  await expect(report.locator('[data-report-request]')).toHaveCount(4);

  // Filter the list, and the CSV follows the filter
  await report.getByRole('button', { name: 'Integrated', exact: true }).click();
  await expect(report.locator('[data-report-request]')).toHaveCount(1);
  await expect(report.locator('[data-report-request="Get a post"]')).toBeVisible();
  const [download] = await Promise.all([report.waitForEvent('download'), report.getByRole('button', { name: 'Download CSV' }).click()]);
  expect(download.suggestedFilename()).toBe('getting-started-integration-report-integrated.csv');
  const csv = await (await import('node:fs/promises')).readFile((await download.path())!, 'utf8');
  expect(csv).toBe('﻿Folder,Request,Method,URL,Status\r\nPosts,Get a post,GET,{{baseUrl}}/posts/1,Integrated\r\n');

  // The toolbar and filters are not printed
  await report.emulateMedia({ media: 'print' });
  await expect(report.getByRole('button', { name: 'Print / Save as PDF' })).toBeHidden();
  await expect(report.getByRole('group', { name: 'Show requests' })).toBeHidden();
  await expect(report.getByRole('heading', { name: 'Progress by folder' })).toBeVisible();
});
