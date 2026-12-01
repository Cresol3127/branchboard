import { expect, test, type Page } from '@playwright/test';
import { command } from './helpers';

// Every other spec starts past the tour (see playwright.config.ts); these start fresh.
test.use({ storageState: { cookies: [], origins: [] } });

const card = (page: Page) => page.locator('.tour-card');
const next = (page: Page) => card(page).getByRole('button', { name: /^(Start tour|Next|Done)$/ });

async function spotlightMatches(page: Page, selector: string) {
  await expect
    .poll(async () => {
      const spot = await page.locator('.tour-spotlight').boundingBox();
      const target = await page.locator(selector).first().boundingBox();
      if (!spot || !target) return Infinity;
      // The spotlight pads the target by 8px but stays on screen.
      const viewport = page.viewportSize()!;
      const left = Math.max(2, target.x - 8);
      const right = Math.min(viewport.width - 2, target.x + target.width + 8);
      return Math.max(Math.abs(spot.x - left), Math.abs(spot.x + spot.width - right));
    })
    .toBeLessThan(10);
}

/** Fake config; a POST that saves an API key connects OpenAI, like the real server. */
async function mockConfig(page: Page, initiallyConfigured: boolean) {
  let configured = initiallyConfigured;
  await page.route('**/api/models/catalog*', (route) => route.fulfill({ json: { providers: {} } }));
  await page.route('**/api/config', (route) => {
    if (route.request().method() === 'POST' && route.request().postDataJSON().apiKey)
      configured = true;
    return route.fulfill({
      json: {
        configured,
        model: 'gpt-4o-mini',
        providers: [
          {
            id: 'openai',
            name: 'OpenAI',
            configured,
            hasKey: configured,
            baseURL: 'https://api.openai.com/v1',
            models: ['gpt-4o-mini'],
            extraModels: [],
            defaultModel: 'gpt-4o-mini',
          },
        ],
      },
    });
  });
}

test('first launch walks the whole tour once and remembers it', async ({ page }) => {
  await mockConfig(page, true);
  await page.goto('/');
  await expect(card(page).getByRole('heading', { name: 'Welcome to BranchBoard' })).toBeVisible();
  await expect(page.locator('.tour-card button.primary')).toBeFocused();
  await next(page).click();
  await expect(card(page).getByRole('img', { name: 'Step 1 of 9' })).toBeVisible();
  await expect(card(page).getByRole('heading', { name: 'Your canvases' })).toBeVisible();
  await spotlightMatches(page, '.workspace-sidebar');
  const titles = [
    'Search everything',
    'The canvas',
    'Board tools',
    'Ask here',
    'View controls',
    'Make it yours',
    'Models',
    'Tips & shortcuts',
  ];
  for (const title of titles) {
    await next(page).click();
    await expect(card(page).getByRole('heading', { name: title, exact: true })).toBeVisible();
  }
  await spotlightMatches(page, '.sidebar-bottom button[aria-label="Tips & shortcuts"]');
  await expect(next(page)).toHaveText('Done');
  await next(page).click();
  await expect(page.locator('.tour')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
  await expect(page.locator('.tour')).toHaveCount(0);
});

test('keys move through the tour, stay inside it, and Escape skips for good', async ({ page }) => {
  await page.goto('/');
  await expect(card(page)).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(card(page).getByRole('heading', { name: 'Search everything' })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(card(page).getByRole('heading', { name: 'Your canvases' })).toBeVisible();
  // App shortcuts are quiet while the tour is open.
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('region', { name: 'Command palette' })).toHaveCount(0);
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('.tour-card'))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('.tour')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('branchboard.tour'))).toBe('done');
});

test('the tour can be replayed from search and from Tips & shortcuts', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('branchboard.tour', 'done'));
  await page.goto('/');
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
  await command(page, 'Take the tour');
  await expect(card(page).getByRole('heading', { name: 'Welcome to BranchBoard' })).toBeVisible();
  await card(page).getByRole('button', { name: 'Skip' }).click();
  await expect(page.locator('.tour')).toHaveCount(0);
  await page.getByRole('button', { name: 'Tips & shortcuts' }).click();
  await page.getByRole('button', { name: 'Take the tour' }).click();
  await expect(card(page).getByRole('heading', { name: 'Welcome to BranchBoard' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Help' })).toHaveCount(0);
});

test('connecting a model from the tour waits for the key, then resumes', async ({ page }) => {
  await mockConfig(page, false);
  await page.goto('/');
  for (let i = 0; i < 8; i++) await next(page).click();
  await expect(card(page).getByRole('heading', { name: 'Models' })).toBeVisible();
  await expect(card(page)).toContainText('No model is connected yet');
  await card(page).getByRole('button', { name: 'Connect a model' }).click();

  // Setup mode: the page is usable, the tour waits in a small card.
  const models = page.getByRole('region', { name: 'Models', exact: true });
  await expect(models).toBeVisible();
  await expect(page.locator('.tour[data-setup]')).toBeVisible();
  await expect(page.locator('.tour-spotlight')).toHaveCount(0);
  await expect(card(page)).toContainText('Waiting for a connected model');
  await models.getByLabel('Provider', { exact: true }).selectOption('openai');
  await models.getByLabel('API key', { exact: true }).fill('fixture-key');
  await models.getByRole('button', { name: 'Save settings', exact: true }).click();

  // The connection resumes the tour on the next step.
  await expect(card(page).getByRole('heading', { name: 'Tips & shortcuts' })).toBeVisible();
  await expect(card(page)).toContainText('Model connected');
  await expect(page.locator('.tour[data-setup]')).toHaveCount(0);
  await expect(next(page)).toBeFocused();
});

test('setup can return to the tour without connecting', async ({ page }) => {
  await mockConfig(page, false);
  await page.goto('/');
  for (let i = 0; i < 8; i++) await next(page).click();
  await card(page).getByRole('button', { name: 'Connect a model' }).click();
  await expect(page.locator('.tour[data-setup]')).toBeVisible();
  await card(page).getByRole('button', { name: 'Back to tour' }).click();
  await expect(card(page).getByRole('heading', { name: 'Models' })).toBeVisible();
  await expect(page.locator('.tour-spotlight')).toBeVisible();
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('sidebar steps open the navigation drawer and others close it', async ({ page }) => {
    await page.goto('/');
    await next(page).click();
    await expect(page.locator('.sidebar-shell')).toHaveAttribute('data-drawer', 'open');
    await spotlightMatches(page, '.workspace-sidebar');
    const box = await card(page).boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(15);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    await next(page).click();
    await expect(page.locator('.sidebar-shell')).toHaveAttribute('data-drawer', 'closed');
    await expect(card(page)).toContainText('Tap search');
    await page.keyboard.press('Escape');
    await expect(page.locator('.sidebar-shell')).toHaveAttribute('data-drawer', 'closed');
  });
});
