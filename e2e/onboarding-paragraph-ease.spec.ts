import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

test.use({ storageState: { cookies: [], origins: [] }, serviceWorkers: 'block' });
test.skip(process.env.QC_PARAGRAPH_EASE_PROOF !== 'true', 'Requires the isolated full-stack config and ease switches');

test('paste an interview, label a sentence, move its code, and export the same sentence', async ({
  page,
  context,
  baseURL,
}, info) => {
  const origin = new URL(baseURL ?? '');
  const database = new URL(process.env.QC_FS_DATABASE_URL ?? '');
  if (
    origin.hostname !== '127.0.0.1' ||
    database.hostname !== '127.0.0.1' ||
    !database.pathname.startsWith('/qualcanvas_fullstack')
  )
    throw new Error('Disposable local test stack required');
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort('blockedbyclient'),
  );

  const width = page.viewportSize()!.width;
  const proofFolder = process.env.QC_PARAGRAPH_EASE_SCREENSHOTS;
  const screenshot = async (label: string) => {
    if (proofFolder)
      await page.screenshot({ path: path.join(proofFolder, `${label}-${width}.png`), animations: 'disabled' });
  };
  await page.goto('/');
  const reject = page.getByRole('button', { name: /^Reject/ });
  if (await reject.isVisible()) await reject.click();
  await page.getByRole('button', { name: 'Start free' }).first().click();
  await page.locator('#register-name').fill('Fictional interview reviewer', { timeout: 90_000 });
  await page.locator('#register-email').fill(`ease-${randomBytes(8).toString('hex')}@example.com`);
  await page.locator('#register-password').fill(randomBytes(24).toString('base64'));
  const start = Date.now();
  await page.getByRole('button', { name: /Create Free Account/i }).click();
  const onboarding = page.getByRole('heading', { name: 'Start with an interview or file' });
  await expect(onboarding).toBeVisible();
  const sentence = 'Having the rota on my phone helped.';
  await page
    .getByLabel('Paste your interview')
    .fill(`It was hard to check my hours at first. ${sentence}\n\nWe now swap shifts earlier in the week.`);
  await screenshot('01-start-with-interview');
  await page.getByRole('button', { name: 'Open interview and add a code' }).click();
  await page.waitForURL(/\/canvas\/[a-zA-Z0-9_-]+/);
  const codeByParagraph = page.getByRole('button', { name: 'Code by paragraph', exact: true });
  await codeByParagraph.click();
  await page.getByRole('button', { name: 'Code this paragraph (1)', exact: true }).click();
  await page.getByLabel('Pick a sentence').selectOption({ label: sentence });
  await screenshot('02-pick-a-sentence');
  await page.getByRole('button', { name: 'Choose a code', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Choose a code' });
  await expect(chooser).toContainText(sentence);
  await chooser.getByRole('textbox', { name: 'Search or name a code' }).fill('Checking hours');
  await screenshot('03-name-the-code');
  const created = page.waitForResponse(
    (response) => /\/api\/canvas\/[^/]+\/codings$/.test(response.url()) && response.request().method() === 'POST',
  );
  await chooser.getByRole('button', { name: 'Create "Checking hours" and code' }).click();
  const saved = await created;
  expect(saved.status()).toBe(201);
  const coding = (await saved.json()).data;
  expect(coding.codedText).toBe(sentence);
  await expect(chooser).toBeHidden();
  const firstValue = `${width}px: ${Date.now() - start} ms from registration submit to saved code`;
  info.annotations.push({ type: 'first-value', description: firstValue });
  console.log(firstValue);
  await page.getByRole('dialog', { name: 'Code by paragraph' }).getByRole('button', { name: 'Close' }).click();

  const canvasPath = new URL(page.url()).pathname;
  const parent = await page.request.post(`/api${canvasPath}/questions`, {
    headers: { Origin: origin.origin },
    data: { text: 'Work schedule', color: '#3B82F6' },
  });
  expect(parent.status()).toBe(201);
  const parentId = (await parent.json()).data.id;
  await page.reload();
  await page.getByRole('button', { name: 'Tools menu', exact: true }).click();
  await page.getByRole('button', { name: 'Hierarchy', exact: true }).click();
  const hierarchy = page.getByRole('dialog', { name: 'Group related codes' });
  const move = hierarchy.getByRole('button', { name: 'Move Checking hours' });
  await move.focus();
  await page.keyboard.press('Enter');
  const destination = hierarchy.getByRole('combobox', { name: 'Move Checking hours under' });
  await expect(destination).toBeFocused();
  await destination.selectOption({ label: 'Work schedule' });
  expect((await move.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await screenshot('04-move-a-code');
  await hierarchy.getByRole('button', { name: 'Move code', exact: true }).click();
  await expect(destination).toBeHidden();
  const detail = await page.request.get(`/api${canvasPath}`);
  const questions = (await detail.json()).data.questions;
  expect(questions.find((question: { id: string }) => question.id === coding.questionId).parentQuestionId).toBe(
    parentId,
  );
  await hierarchy.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: /Get started/ }).click();
  await page.getByRole('button', { name: 'Export your codings to CSV', exact: true }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Codebook & coded data export' });
  await expect(exportDialog).toBeVisible();
  await screenshot('05-export-csv');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 20_000 }),
    exportDialog.getByRole('button', { name: /Download CSV/ }).click(),
  ]);
  const csv = await readFile((await download.path())!, 'utf8');
  expect(csv).toContain(sentence);
  expect(csv).toContain('Checking hours');
  expect(csv).toContain('Work schedule');
});
