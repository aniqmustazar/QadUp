import { test, expect } from '@playwright/test';

const origin = process.env.QADUP_TEST_ORIGIN ?? 'http://127.0.0.1:3137';

// Live app with real IndexedDB (fresh context = empty plan); no AI calls.
test('qada plan: create by counts and period, edit, log, restart, delete', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${origin}/qada`);

  await page.getByRole('button', { name: 'Create a qada plan' }).click();
  await page.getByRole('button', { name: /Quick counts/ }).click();
  await page.getByRole('combobox', { name: 'Subuh' }).selectOption('10');
  await page.getByRole('combobox', { name: 'Isyak' }).selectOption('other');
  await page.getByRole('spinbutton', { name: 'Isyak: Other…' }).fill('1234');
  await page.getByRole('button', { name: 'Review' }).click();
  await expect(page.getByText('1,244', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Add more' }).click();
  await page.getByRole('button', { name: /Use a time period/ }).click();
  await page.getByRole('button', { name: 'One period' }).click();
  await page.getByRole('textbox', { name: 'From' }).fill('2020-01');
  await page.getByRole('textbox', { name: 'To' }).fill('2020-01');
  for (const p of ['Subuh', 'Zohor', 'Asar', 'Isyak']) await page.getByRole('checkbox', { name: p }).uncheck();
  await page.getByRole('button', { name: 'Review' }).click();
  await expect(page.getByText('2020-01-01 → 2020-01-31', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm plan' }).click();

  await expect(page.getByRole('heading', { name: 'Written guide' })).toBeVisible();
  await expect(page.getByText('Not in plan: Zohor, Asar')).toBeVisible();
  await expect(page.getByText('31 left')).toBeVisible();   // Maghrib from the January period
  await page.getByRole('button', { name: 'Plan actions' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Edit counts' }).click();
  await expect(page.getByRole('spinbutton', { name: 'Isyak: Other…' })).toHaveValue('1234');
  await page.getByRole('combobox', { name: 'Subuh' }).selectOption('20');
  await page.getByRole('button', { name: 'Review' }).click();
  await page.getByRole('button', { name: 'Confirm plan' }).click();
  await expect(page.getByText('20 left')).toBeVisible();

  // Picker offers only planned prayers; batch of 3, undo, then 2.
  await page.getByRole('main').getByRole('button', { name: 'Log a prayer' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('button', { name: /Zohor/ })).toHaveCount(0);
  await sheet.getByRole('button', { name: /Subuh\s*20 left/ }).click();
  await sheet.getByRole('button', { name: 'More' }).click();
  await sheet.getByRole('button', { name: 'More' }).click();
  await sheet.getByRole('button', { name: 'Log 3 Subuh' }).click();
  await expect(sheet.getByText('3 Subuh recorded.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Undo' }).click();
  await expect(sheet.getByText('Entry undone.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Fewer' }).click();
  await sheet.getByRole('button', { name: 'Log 2 Subuh' }).click();
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('18 left')).toBeVisible();

  // Logbook: entry with time and source; deleting it puts the 2 back.
  await page.getByRole('button', { name: 'Prayer history' }).click();
  await expect(page.getByText('Subuh · 2')).toBeVisible();
  await expect(page.getByText(/^\d\d:\d\d · Logged from Log a prayer$/)).toBeVisible();
  await page.getByRole('button', { name: 'Delete entry: 2 Subuh' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Nothing logged yet', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByText('20 left')).toBeVisible();

  await page.getByRole('button', { name: 'Plan actions' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete plan' }).click();
  await expect(page.getByRole('dialog', { name: 'Delete plan? This cannot be undone.' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Create a qada plan' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('plan with only Subuh: guide link follows Next qada, picker is skipped, Zohor cannot be logged', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${origin}/qada`);
  await page.getByRole('button', { name: 'Create a qada plan' }).click();
  await page.getByRole('button', { name: /Quick counts/ }).click();
  await page.getByRole('combobox', { name: 'Subuh' }).selectOption('5');
  await page.getByRole('button', { name: 'Review' }).click();
  await page.getByRole('button', { name: 'Confirm plan' }).click();

  await page.goto(`${origin}/today`);
  await expect(page.getByRole('heading', { name: 'Subuh', level: 2 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Learn how to perform Subuh' })).toHaveAttribute('href', '/qada/guide/subuh');
  await page.getByRole('main').getByRole('button', { name: /Log a prayer/ }).click();
  await expect(page.getByRole('dialog', { name: 'Confirm completion' }).getByRole('button', { name: 'Log 1 Subuh' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.goto(`${origin}/qada/guide/zohor`);
  await page.getByRole('button', { name: 'I have completed this prayer' }).click();
  await expect(page.getByRole('dialog').getByText('This prayer is not in your plan', { exact: false })).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: /^Log / })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('Today: one log entry point, guide link for the prayer of the hour', async ({ page }) => {
  await page.goto(`${origin}/preview/today?scenario=active-partial&lang=en`);
  await expect(page.getByRole('main').getByRole('button', { name: /Log a prayer/ })).toHaveCount(1);
  const guide = page.getByRole('link', { name: /Learn how to perform/ });
  await expect(guide).toHaveAttribute('href', /\/qada\/guide\/(subuh|zohor|asar|maghrib|isyak)$/);
});
