import { expect, test, type Page } from '@playwright/test';
import { openNavigation } from './helpers';

const provider = (id: string, name: string, model: string, configured: boolean) => ({
  id,
  name,
  configured,
  hasKey: configured,
  baseURL: `https://${id}.example/v1`,
  models: [model],
  extraModels: [],
  defaultModel: model,
});

/** A server where nothing is connected until Google's key is saved (all mocked, no real key). */
async function mockServer(page: Page) {
  let googleConnected = false;
  const config = () => ({
    configured: googleConnected,
    model: 'gpt-4o-mini',
    providers: [
      provider('openai', 'OpenAI', 'gpt-4o-mini', false),
      provider('google', 'Google', 'gemini-2.5-flash', googleConnected),
    ],
  });
  await page.route('**/api/config', async (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      if (body.provider === 'google' && body.apiKey) googleConnected = true;
    }
    await route.fulfill({ json: config() });
  });
  await page.route('**/api/models/catalog*', (route) =>
    route.fulfill({ json: { version: 2, providers: {} } }),
  );
  await page.route('**/api/providers/*/models', (route) =>
    route.fulfill({ json: { models: ['gemini-2.5-flash'] } }),
  );
}

test('saving a key switches new questions and empty cards to that provider', async ({ page }) => {
  await mockServer(page);
  await page.goto('/');
  const card = page.locator('.react-flow__node-chat').first();
  await expect(card.getByRole('button', { name: /Select model: OpenAI/ })).toBeVisible();
  await openNavigation(page);
  await page.getByRole('button', { name: 'Models', exact: true }).click();
  const models = page.getByRole('region', { name: 'Models', exact: true });
  await expect(models.getByText('No provider is connected yet')).toBeVisible();
  await models.getByLabel('Provider', { exact: true }).selectOption('google');
  await models.getByLabel('API key', { exact: true }).fill('fixture-google-key');
  await models.getByRole('button', { name: 'Save settings', exact: true }).click();
  await expect(
    page.getByText('Google is connected. New questions now use gemini-2.5-flash.'),
  ).toBeVisible();
  await expect(
    card.getByRole('button', { name: /Select model: Google \/ gemini-2\.5-flash/ }),
  ).toBeVisible();
  const connected = models.getByRole('region', { name: 'Connected' });
  await expect(connected.getByRole('listitem')).toHaveCount(1);
  await expect(connected).toContainText('Key saved, default gemini-2.5-flash');
  await expect(connected).not.toContainText('fixture-google-key');
  await expect(connected.getByRole('button', { name: 'Manage Google' })).toHaveAttribute(
    'aria-current',
    'true',
  );
});
