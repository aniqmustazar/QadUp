import { test, expect } from '@playwright/test';

const origin = process.env.QADUP_TEST_ORIGIN ?? 'http://127.0.0.1:3137';

test('Today keeps partial progress and a failed prayer log can be retried and undone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${origin}/preview/today?scenario=active-partial`);
  await expect(page.getByText('Confirmed portion', { exact: true })).toBeVisible();
  await expect(page.getByText('8 / 14')).toBeVisible();
  await page.goto(`${origin}/preview/today?scenario=log-write-fails`);
  await page.getByRole('navigation').getByRole('button', { name: 'Log a prayer' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Subuh' }).click();
  await page.getByRole('button', { name: 'I have completed this prayer' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Couldn’t save');
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('Prayer recorded.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('dialog').getByText('Entry undone.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Log a prayer' })).toBeFocused();
});

test('Qada shows the fixture estimate and blocks overlapping periods', async ({ page }) => {
  await page.goto(`${origin}/preview/qada?scenario=five-years-minus-ten`);
  await expect(page.getByText('9,075', { exact: true })).toBeVisible();
  await page.goto(`${origin}/preview/qada?scenario=overlap-subuh`);
  await expect(page.getByRole('button', { name: 'Confirm plan' })).toBeDisabled();
  await expect(page.getByText('These periods overlap', { exact: false })).toBeVisible();
});

test('Tanya requires a save choice and a source sheet returns keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${origin}/preview/tanya?scenario=choice-unmade`);
  await page.getByRole('textbox', { name: 'Your question' }).fill('How do I get started?');
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Save on this device' }).click();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.getByRole('button', { name: 'Sources 1' }).click();
  await expect(page.getByRole('dialog').getByText('Fictional source card')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Sources 1' })).toBeFocused();
  await page.getByRole('button', { name: 'Chat history' }).click();
  await page.getByRole('button', { name: 'How do I get started?' }).click();
  await expect(page.getByRole('button', { name: 'Sources 1' })).toBeVisible();
});

test('Sunnah keyboard actions create a checklist and keep it separate from qada', async ({ page }) => {
  await page.goto(`${origin}/preview/sunnah`);
  await page.getByRole('button', { name: 'Add', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Start my checklist' }).click();
  await page.getByRole('button', { name: 'Mark done' }).click();
  await expect(page.getByRole('heading', { name: '1 / 1 done' })).toBeVisible();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(page.getByText('1 / 1 done')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Start with what you remember' })).toBeVisible();
});

test('Sunnah cards follow a drag, add right, skip left and support undo', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${origin}/preview/sunnah?lang=en`);
  const card = page.getByRole('article');
  const title = card.getByRole('heading');
  const first = await title.innerText();
  async function startDrag(distance: number) {
    const box = (await card.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + 75;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + distance, y, { steps: 8 });
  }
  await startDrag(35);
  await expect(card).toHaveAttribute('data-direction', 'add');
  await page.mouse.up();
  await expect(card).not.toHaveAttribute('data-direction', /./);
  await expect(title).toHaveText(first);
  await expect(page.getByRole('status')).toContainText('0 selected');

  await startDrag(105);
  await expect(card.getByText('Add', { exact: true })).toBeVisible();
  await page.mouse.up();
  await expect(page.getByRole('status')).toContainText('1 selected');
  await expect(title).not.toHaveText(first);

  const second = await title.innerText();
  await startDrag(-105);
  await expect(card.getByText('Skip', { exact: true })).toBeVisible();
  await page.mouse.up();
  await expect(title).not.toHaveText(second);
  await expect(page.getByRole('status')).toContainText('1 selected');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(title).toHaveText(second);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await card.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('status')).toContainText('2 selected');
  await expect(card).toBeFocused();
});

test('Sunnah swipe works with mobile touch input', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    await page.goto(`${origin}/preview/sunnah?lang=en`);
    const card = page.getByRole('article');
    await expect(card).toBeVisible();
    const session = await context.newCDPSession(page);
    const box = (await card.boundingBox())!;
    const x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + 75);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (const distance of [25, 50, 80, 110]) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + distance, y }] });
    }
    await expect(card).toHaveAttribute('data-direction', 'add');
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.getByRole('status')).toContainText('1 selected');
  } finally {
    await context.close();
  }
});

test('reminder fallback and reset report independent outcomes', async ({ page }) => {
  await page.goto(`${origin}/preview/reminders?scenario=expired`);
  await expect(page.getByText('Coverage expired')).toBeVisible();
  await expect(page.getByText('Prayer-time reminders are suspended.', { exact: false })).toBeVisible();
  await page.goto(`${origin}/preview/settings?scenario=clear-push-pending`);
  await page.getByRole('button', { name: 'Clear my local data' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Clear my local data' }).click();
  await expect(page.getByText('Local data cleared.')).toBeVisible();
  await expect(page.getByText('Push cancellation is pending.')).toBeVisible();
  await page.getByRole('button', { name: 'Switch to Bahasa Melayu' }).click();
  await expect(page.getByRole('heading', { name: 'Tetapan' })).toBeVisible();
});

test('all Daybreak entry screens fit phone and desktop widths', async ({ page }) => {
  const screens = [
    ['today?scenario=active-partial', 'Today'], ['qada?scenario=five-years-all', 'Qada'],
    ['qada-guide?scenario=subuh', 'Subuh'], ['qada-history?scenario=list', 'Prayer history'],
    ['reminders?scenario=expired', 'Reminders'], ['tanya?scenario=answered-with-sources', 'Tanya'],
    ['sunnah?scenario=checklist-progress', 'Daily Sunnah'], ['settings', 'Settings'],
  ];
  for (const viewport of [{ width: 375, height: 812 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport);
    for (const [entry, heading] of screens) {
      const params = entry.includes('?') ? '&lang=en' : '?lang=en';
      await page.goto(`${origin}/preview/${entry}${params}`);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await expect(page.getByText('FIXTURE PREVIEW', { exact: false })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    }
  }
});
