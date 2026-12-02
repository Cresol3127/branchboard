import { expect, test, type Page } from '@playwright/test';

const answer = [
  'Short answer: **use a write-ahead log** and replay it on startup.',
  '',
  '## Why it works',
  '',
  '1. Every change is appended before it is applied.',
  '2. Replay is idempotent when each entry carries a sequence number.',
  '3. Compaction keeps startup fast.',
  '',
  'A minimal append in TypeScript:',
  '',
  '```ts',
  'async function append(log: FileHandle, entry: Entry) {',
  '  await log.appendFile(JSON.stringify(entry));',
  '  await log.sync();',
  '}',
  '```',
  '',
  '| Option | Durability | Speed |',
  '| --- | --- | --- |',
  '| fsync each write | Strong | Slow |',
  '| Group commit | Strong | Fast |',
  '',
  'Last line of the answer.',
].join('\n');
const question = 'How do I make my key-value store survive crashes without slowing every write?';

async function ask(page: Page) {
  await page.route('**/api/config', (route) =>
    route.fulfill({
      json: {
        configured: true,
        model: 'gpt-4o-mini',
        providers: [
          {
            id: 'openai',
            name: 'OpenAI',
            configured: true,
            hasKey: true,
            baseURL: 'https://api.openai.com/v1',
            models: ['gpt-4o-mini'],
            extraModels: [],
            defaultModel: 'gpt-4o-mini',
          },
        ],
      },
    }),
  );
  await page.route('**/api/models/catalog*', (route) =>
    route.fulfill({ json: { version: 2, providers: {} } }),
  );
  await page.route('**/api/chat', (route) =>
    route.fulfill({
      contentType: 'text/event-stream',
      body: `data: ${JSON.stringify({ token: answer })}\n\ndata: {"done":true}\n\n`,
    }),
  );
  await page.goto('/');
  const card = page.locator('.react-flow__node-chat').first();
  await card.click({ position: { x: 150, y: 120 } });
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill(question);
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(card.locator('.message.assistant')).toContainText('Last line of the answer.');
  return card;
}

test('the question is the card header and the answer starts at the top', async ({ page }) => {
  const card = await ask(page);
  const messages = card.locator('.messages');
  await expect(card.locator('.card-question')).toContainText(question);
  await expect(card.getByText('Assistant', { exact: true })).toHaveCount(0);
  await expect(card.getByText('You', { exact: true })).toHaveCount(0);
  // A finished answer reads from its beginning, not from its last line.
  await expect.poll(() => messages.evaluate((el) => el.scrollTop)).toBe(0);
});

test('the question stays in view and condenses while the answer scrolls', async ({ page }) => {
  const card = await ask(page);
  const messages = card.locator('.messages');
  const text = card.locator('.question-text');
  await expect.poll(() => messages.evaluate((el) => el.scrollTop)).toBe(0);
  await expect(messages).toHaveAttribute('data-scrolled', 'false');
  const full = await text.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  await messages.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect(messages).toHaveAttribute('data-scrolled', 'true');
  const region = await messages.boundingBox();
  const header = await card.locator('.card-question').boundingBox();
  expect(header!.y - region!.y).toBeLessThan(4);
  await expect
    .poll(() => text.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)))
    .toBeLessThan(full);
});

test('answers are easy to take away: copy the answer, copy code, scroll wide tables', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const card = await ask(page);
  await card.getByRole('button', { name: 'Copy answer' }).click();
  await expect(card.getByRole('button', { name: 'Answer copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    'Last line of the answer.',
  );
  const code = card.locator('.code-block');
  await expect(code.locator('.code-head')).toContainText('ts');
  await code.getByRole('button', { name: 'Copy code' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    'async function append(log: FileHandle, entry: Entry) {\n  await log.appendFile(JSON.stringify(entry));\n  await log.sync();\n}\n',
  );
  await expect(code.getByRole('button', { name: 'Code copied' })).toBeVisible();
  await expect(card.locator('.table-scroll table')).toBeVisible();
  // Headings sit between the 15px body and the 20px h1, and stay larger than the body text.
  const heading = card.locator('.markdown h2');
  const headingSize = await heading.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(headingSize).toBeLessThanOrEqual(20);
  expect(headingSize).toBeGreaterThan(
    await card
      .locator('.markdown p')
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  );
});

test('card actions appear for the card in use and keep their names', async ({ page }) => {
  const card = await ask(page);
  const actions = card.getByRole('group', { name: 'Answer actions' });
  await expect(actions).toHaveCSS('opacity', '1');
  for (const name of ['Copy answer', 'Regenerate'])
    await expect(actions.getByRole('button', { name })).toBeVisible();
  // Structure actions are labelled buttons in the card's strip, always visible.
  const structure = card.getByRole('group', { name: 'Card structure' });
  await expect(structure.getByRole('button', { name: 'Branch' })).toBeVisible();
  await expect(structure.getByRole('button', { name: 'Merge' })).toBeVisible();
  await expect(card.locator('.card-depth')).toHaveText('Root');
  await expect(card.locator('.card-status')).toHaveText('Answered');
  await page.locator('.react-flow__pane').click({ position: { x: 30, y: 600 } });
  await page.mouse.move(5, 5);
  await expect(actions).toHaveCSS('opacity', '0');
  await card.hover();
  await expect(actions).toHaveCSS('opacity', '1');
});
