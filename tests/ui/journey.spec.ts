import { test, expect } from '@playwright/test';

const origin = process.env.QADUP_TEST_ORIGIN ?? 'http://127.0.0.1:3137';
const none = { subuh: null, zohor: null, asar: null, maghrib: null, isyak: null };

// Live app + real IndexedDB; only the AI route is mocked.
test('Tanya My Journey: question → 936 estimate → typed routine → Monday fix → apply once → Today', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  let historyCalls = 0;
  await page.route('**/api/tanya/journey', async (route) => {
    const body = route.request().postDataJSON() as { step: string };
    if (body.step === 'history') {
      historyCalls++;
      const history = historyCalls === 1
        ? { periodLabel: 'Forms 1–3', period: { years: 3, months: null, weeks: null }, approximateWeeks: 156, missedPerWeek: none, needsConfirmation: true, questions: ['In a week, roughly how many times did you miss each prayer?'] }
        : { periodLabel: 'Forms 1–3', period: { years: 3, months: null, weeks: null }, approximateWeeks: 156, missedPerWeek: { ...none, subuh: 3, isyak: 3 }, needsConfirmation: true, questions: [] };
      return route.fulfill({ json: { history } });
    }
    return route.fulfill({ json: { routine: { busy: [{ weekday: 1, start: '12:00', end: '14:00' }], unclearCells: ['Friday afternoon cell'] } } });
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${origin}/tanya`);
  await page.getByRole('button', { name: /Create my Qada plan/ }).click();

  const answer = page.getByRole('textbox', { name: 'Your answer' });
  await answer.fill('From Form 1 to 3 I often missed Subuh and Isyak.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('In a week, roughly how many times')).toBeVisible();
  await answer.fill('About three times each.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('table')).toContainText('156 weeks × 3 per week');
  await expect(page.getByRole('table')).toContainText('936');
  await page.getByRole('button', { name: 'Confirm estimate' }).click();

  await page.getByRole('button', { name: 'Describe routine' }).click();
  await page.getByRole('textbox', { name: 'Describe routine' }).fill('Monday class 12:00-14:00');
  await page.getByRole('button', { name: 'Read my times' }).click();
  await page.getByRole('button', { name: /^Mon/ }).click();
  await expect(page.getByText('13:30 overlaps a class 12:00–14:00.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review plan' })).toBeDisabled();   // unclear cell
  await page.getByRole('button', { name: 'Checked' }).click();

  const tuesdayBefore = await page.getByRole('button', { name: /^Tue/ }).innerText();
  await page.getByRole('textbox', { name: 'To' }).fill('13:00');
  await expect(page.getByRole('status').filter({ hasText: 'Mon' })).toContainText('13:30, 20:30');
  expect(await page.getByRole('button', { name: /^Tue/ }).innerText()).toBe(tuesdayBefore);

  await page.getByRole('button', { name: 'Review plan' }).click();
  await page.getByRole('button', { name: 'Apply plan' }).dblclick();
  await expect(page.getByRole('heading', { name: 'Your plan is ready' })).toBeVisible();
  await page.getByRole('button', { name: 'Go to Today' }).click();
  await page.waitForURL(/\/today/);
  await page.reload();
  await expect(page.getByText('0 / 936')).toBeVisible();
  await expect(page.getByText('Next reminder')).toBeVisible();
  await page.goto(`${origin}/qada/history`);
  await expect(page.getByText('Nothing logged yet', { exact: false })).toBeVisible();   // nothing logged by the flow
  expect(errors).toEqual([]);
});

test('Cancel leaves saved data unchanged', async ({ page }) => {
  await page.goto(`${origin}/tanya`);
  await page.getByRole('button', { name: /Create my Qada plan/ }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.goto(`${origin}/today`);
  await expect(page.getByRole('button', { name: /Create a qada plan/ })).toBeVisible();
});
