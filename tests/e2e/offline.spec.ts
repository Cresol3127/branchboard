import { expect, test } from '@playwright/test';

test('going offline shows a banner that never covers the board tools, and says when it is back', async ({
  page,
  context,
}) => {
  await page.goto('/');
  const notice = page.locator('.connection-notice');
  await expect(notice).toHaveCount(0);
  await context.setOffline(true);
  await expect(notice).toContainText("You're offline. Your canvases are saved on this device.");
  const tools = page.getByRole('toolbar', { name: 'Board tools' });
  const banner = (await notice.boundingBox())!;
  const toolsBox = (await tools.boundingBox())!;
  expect(toolsBox.y).toBeGreaterThanOrEqual(banner.y + banner.height);
  // The canvas keeps working offline.
  await page.getByRole('button', { name: 'Add conversation', exact: true }).click();
  await context.setOffline(false);
  await expect(notice).toContainText('Back online');
  await expect(notice).toHaveCount(0, { timeout: 8000 });
});

test('a failed request while offline reads as a connection problem, not a provider error', async ({
  page,
  context,
}) => {
  await page.route('**/api/config', (route) =>
    route.fulfill({
      json: {
        configured: true,
        model: 'gpt-4o-mini',
        providers: [
          {
            id: 'openai',
            name: 'OpenAI',
            baseURL: 'https://api.openai.com/v1',
            configured: true,
            hasKey: true,
            models: ['gpt-4o-mini'],
            extraModels: [],
            defaultModel: 'gpt-4o-mini',
          },
        ],
      },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Add conversation', exact: true }).click();
  await context.setOffline(true);
  const input = page.getByRole('textbox', { name: 'Message', exact: true });
  await input.fill('Hello while offline');
  await input.press('Enter');
  const notice = page.getByRole('alert').filter({ hasText: "Can't reach the server" });
  await expect(notice.first()).toBeVisible();
  await expect(notice.first()).toContainText('Check your connection, then retry.');
  await context.setOffline(false);
});
