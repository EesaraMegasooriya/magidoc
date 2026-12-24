import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { openWorkspace, register, uniqueEmail } from './helpers';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const AREA = 'textarea[aria-label="Document text"]';

/** Select the first occurrence of `text` (or put the caret at the end when text is omitted). */
async function select(page: Page, text?: string) {
  await page.evaluate(
    ([sel, t]) => {
      const el = document.querySelector<HTMLTextAreaElement>(sel)!;
      el.focus();
      const i = t === null ? el.value.length : el.value.indexOf(t);
      if (i < 0) throw new Error(`not found: ${t}`);
      el.setSelectionRange(i, t === null ? i : i + t.length);
    },
    [AREA, text ?? null] as const,
  );
}

async function newDocument(page: Page) {
  await register(page, 'Eddie Editor', uniqueEmail('editor'));
  await openWorkspace(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Import' });
  await dialog.locator('input[type=file][multiple]').setInputFiles(path.join(fixtures, 'bulk.magidoc.json'));
  await dialog.getByRole('button', { name: 'Import collection' }).click();
  const sidebar = page.locator('aside');
  await sidebar.getByText('Bulk API', { exact: true }).click();
  await sidebar.getByRole('button', { name: 'Folder Auth', exact: true }).getByRole('button', { name: 'Folder actions' }).click();
  await page.getByRole('menuitem', { name: 'Add document' }).click();
  await page.getByRole('dialog', { name: 'New document' }).getByRole('textbox').fill('Conference Creating Testing');
  await page.keyboard.press('Enter');
  await expect(page.locator(AREA)).toBeVisible();
}

test('formatting toolbar, shortcuts, lists, colours, callouts, links and undo', async ({ page }) => {
  await newDocument(page);
  const area = page.locator(AREA);
  const bar = page.getByRole('toolbar', { name: 'Formatting' });

  // The exact case from the screenshot: "#Title" without a space becomes a real heading
  await area.fill('#Conference Create Form');
  await select(page);
  await bar.getByRole('button', { name: 'Text style' }).click();
  await page.getByRole('menuitem', { name: 'Heading 1' }).click();
  await expect(area).toHaveValue('# Conference Create Form');

  // Bold with the keyboard, then undo it
  await select(page);
  await page.keyboard.type('\n\nFill the important fields');
  await select(page, 'important');
  await page.keyboard.press('ControlOrMeta+b');
  await expect(area).toHaveValue(/Fill the \*\*important\*\* fields/);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(area).toHaveValue(/Fill the important fields/);
  await page.keyboard.press('ControlOrMeta+b');

  // Text colour and highlight
  await select(page, 'fields');
  await bar.getByRole('button', { name: 'Text colour' }).click();
  await page.getByRole('menuitem', { name: 'Red' }).click();
  await expect(area).toHaveValue(/\{color:red\}fields\{\/color\}/);
  await bar.getByRole('button', { name: 'Text colour' }).click();
  await page.getByRole('menuitem', { name: 'Blue' }).click(); // recolour
  await expect(area).toHaveValue(/\{color:blue\}fields\{\/color\}/);
  await select(page, 'Fill');
  await bar.getByRole('button', { name: 'Highlight' }).click();
  await page.getByRole('menuitem', { name: 'Yellow' }).click();
  await expect(area).toHaveValue(/\{bg:yellow\}Fill\{\/bg\}/);

  // Lists continue on Enter and end on an empty item
  await select(page);
  await page.keyboard.type('\n\nName');
  await bar.getByRole('button', { name: 'Bulleted list' }).click();
  await page.keyboard.type('\nDates\n\nDone');
  await expect(area).toHaveValue(/- Name\n- Dates\n\nDone$/);
  await select(page, 'Done');
  await bar.getByRole('button', { name: 'Checklist' }).click();
  await expect(area).toHaveValue(/- \[ \] Done$/);

  // Callout, link by pasting a URL over selected text
  await select(page);
  await bar.getByRole('button', { name: 'Callout' }).click();
  await page.getByRole('menuitem', { name: 'Warning' }).click();
  await page.keyboard.type('Dates must be in the future');
  await expect(area).toHaveValue(/> \[!WARNING\]\n> Dates must be in the future/);
  await select(page, 'Dates must');
  await page.evaluate((sel) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'https://example.com/rules');
    document.querySelector(sel)!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, AREA);
  await expect(area).toHaveValue(/> \[Dates must\]\(https:\/\/example\.com\/rules\) be in the future/);

  // Split view renders everything live
  await page.getByRole('tab', { name: 'Split' }).click();
  const preview = page.locator('[data-doc-preview]');
  await expect(preview.getByRole('heading', { name: 'Conference Create Form', level: 1 })).toBeVisible();
  await expect(preview.locator('.md-color-blue')).toHaveText('fields');
  await expect(preview.locator('.md-bg-yellow')).toHaveText('Fill');
  await expect(preview.locator('strong')).toHaveText('important');
  await expect(preview.locator('.callout-warning .callout-title')).toHaveText('Warning');
  await expect(preview.getByRole('link', { name: 'Dates must' })).toHaveAttribute('href', 'https://example.com/rules');
  await expect(preview.getByRole('checkbox')).toHaveCount(1);
  await expect(page.locator('[data-doc-stats]')).toContainText('min read');

  // Save and it stays
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByText('Unsaved changes')).toBeHidden();
  await page.reload();
  await expect(page.locator('[data-doc-preview] .callout-warning')).toBeVisible();
});

test('visual table editor: insert, align, paste from a spreadsheet, edit and delete', async ({ page }) => {
  await newDocument(page);
  const area = page.locator(AREA);
  await area.fill('Intro');
  await select(page);
  await page.getByRole('toolbar', { name: 'Formatting' }).getByRole('button', { name: 'Table' }).click();

  const dlg = page.getByRole('dialog', { name: 'Insert table' });
  await dlg.getByLabel('Header 1').fill('Field');
  await dlg.getByLabel('Header 2').fill('Required');
  await dlg.getByLabel('Header 3').fill('Notes');
  await dlg.getByRole('button', { name: 'Align column 2 center' }).click();
  await dlg.getByLabel('Row 1, column 1').fill('Title');
  await dlg.getByLabel('Row 1, column 2').fill('Yes');
  // Enter goes down a row (adding one at the end)
  await dlg.getByLabel('Row 2, column 1').fill('Venue');
  await dlg.getByLabel('Row 2, column 1').press('Enter');
  await expect(dlg.getByLabel('Row 3, column 1')).toBeFocused();
  // Paste a block from Excel / Google Sheets into row 3
  await dlg.getByLabel('Row 3, column 1').evaluate((el) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'Start date\tYes\tISO 8601\nEnd date\tYes\tAfter start\n');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(dlg.getByLabel('Row 4, column 3')).toHaveValue('After start');
  // Move a row, add and delete a column
  await dlg.getByRole('button', { name: 'Move row 2 up' }).click();
  await expect(dlg.getByLabel('Row 1, column 1')).toHaveValue('Venue');
  await dlg.getByRole('button', { name: 'Add column' }).click();
  await dlg.getByRole('button', { name: 'Delete column 4' }).click();
  await expect(dlg.locator('input[aria-label^="Header"]')).toHaveCount(3);
  await expect(dlg.locator('[data-table-preview]').getByRole('cell', { name: 'Start date' })).toBeVisible(); // live preview
  await dlg.getByRole('button', { name: 'Insert table' }).click();

  await expect(area).toHaveValue(/^Intro\n\n\| Field +\| Required \| Notes +\|\n\| -+ \| :-+: \| -+ \|\n\| Venue/);
  await expect(area).toHaveValue(/\| End date +\| +Yes +\| After start \|\n$/);

  // Caret inside the table → the button edits that table
  await select(page, 'Venue');
  await page.getByRole('toolbar', { name: 'Formatting' }).getByRole('button', { name: 'Table' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit table' });
  await expect(edit.getByLabel('Row 1, column 1')).toHaveValue('Venue');
  await edit.getByLabel('Row 1, column 3').fill('Online | in person');
  await edit.getByRole('button', { name: 'Update table' }).click();
  await expect(area).toHaveValue(/Online \\\| in person/);

  await page.getByRole('tab', { name: 'Preview' }).click();
  const preview = page.locator('[data-doc-preview]');
  await expect(preview.getByRole('cell', { name: 'Online | in person' })).toBeVisible();
  await expect(preview.getByRole('columnheader', { name: 'Required' })).toHaveCSS('text-align', 'center');

  // Delete the table again
  await page.getByRole('tab', { name: 'Write' }).click();
  await select(page, 'Venue');
  await page.getByRole('toolbar', { name: 'Formatting' }).getByRole('button', { name: 'Table' }).click();
  await page.getByRole('dialog', { name: 'Edit table' }).getByRole('button', { name: 'Delete table' }).click();
  await expect(area).toHaveValue('Intro\n\n');
});
