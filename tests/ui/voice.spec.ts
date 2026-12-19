import { test, expect } from '@playwright/test';

const origin = process.env.QADUP_TEST_ORIGIN ?? 'http://127.0.0.1:3137';

test('voice: no SpeechRecognition → microphone hidden, typing still works', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.SpeechRecognition;
    delete w.webkitSpeechRecognition;
  });
  await page.goto(`${origin}/tanya`);
  await expect(page.getByRole('textbox', { name: 'Your question' })).toBeEditable();
  await expect(page.getByRole('button', { name: 'Speak your question' })).toHaveCount(0);
});

test('voice: consent → interim text → stop → transcript editable before sending', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    type Handler = ((e: unknown) => void) | null;
    class FakeRecognition {
      lang = ''; onresult: Handler = null; onend: Handler = null; onerror: Handler = null;
      say(text: string) { this.onresult?.({ results: [[{ transcript: text }]] }); }
      start() { (window as unknown as { heardLang: string }).heardLang = this.lang; setTimeout(() => this.say('How do I'), 50); }
      stop() { this.say('How do I make up Subuh'); this.onend?.(null); }
      abort() { this.onend?.(null); }
    }
    Object.assign(window, { SpeechRecognition: FakeRecognition, webkitSpeechRecognition: FakeRecognition });
  });
  await page.goto(`${origin}/tanya`);
  await page.getByRole('button', { name: 'Speak your question' }).click();

  const consent = page.getByRole('dialog');
  await expect(consent).toContainText("QadUp's server never receives the audio");
  await consent.getByRole('button', { name: 'Start speaking' }).click();

  await expect(page.getByRole('textbox', { name: 'Your question' })).toHaveValue('How do I');   // interim result
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  const transcript = page.getByRole('textbox', { name: 'Editable transcript' });
  await expect(transcript).toHaveValue('How do I make up Subuh');
  await transcript.fill('How do I make up Subuh prayers?');
  await expect(transcript).toHaveValue('How do I make up Subuh prayers?');
  expect(await page.evaluate(() => (window as unknown as { heardLang: string }).heardLang)).toBe('en-US');
  expect(errors).toEqual([]);
});
