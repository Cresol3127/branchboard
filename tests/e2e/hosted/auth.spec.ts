import { expect, test } from '@playwright/test';
import { SUPABASE, USER, fakeSupabase } from './fakeSupabase';

test('signed-out visitors see only the sign-in screen', async ({ page }) => {
  await fakeSupabase(page, { signedIn: false });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in to BranchBoard' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with GitHub' })).toBeVisible();
  await expect(page.locator('.react-flow')).toHaveCount(0);
  // No remote images on the sign-in screen.
  expect(await page.locator('img').count()).toBe(0);
});

for (const provider of ['google', 'github'] as const) {
  test(`${provider} sign-in starts a PKCE redirect back to this app`, async ({ page }) => {
    const state = await fakeSupabase(page, { signedIn: false });
    await page.goto('/');
    await page
      .getByRole('button', {
        name: provider === 'google' ? 'Continue with Google' : 'Continue with GitHub',
      })
      .click();
    await expect.poll(() => state.authorizeUrl).toContain(`${SUPABASE}/auth/v1/authorize`);
    const url = new URL(state.authorizeUrl);
    expect(url.searchParams.get('provider')).toBe(provider);
    expect(url.searchParams.get('redirect_to')).toBe('http://localhost:3100/');
    expect(url.searchParams.get('code_challenge')).toBeTruthy();
    expect(url.searchParams.get('code_challenge_method')?.toLowerCase()).toBe('s256');
  });
}

test('an OAuth error returned to the app is shown with a way to retry', async ({ page }) => {
  await fakeSupabase(page, { signedIn: false });
  await page.goto('/?error=access_denied&error_description=The+user+denied+access');
  await expect(page.getByRole('alert')).toHaveText('The user denied access');
  await expect(page.getByRole('button', { name: 'Continue with GitHub' })).toBeEnabled();
  expect(new URL(page.url()).search).toBe('');
});

test('a signed-in user gets the workspace, the account menu and synced boards', async ({
  page,
}) => {
  const state = await fakeSupabase(page);
  await page.goto('/');
  await expect(page.locator('.react-flow')).toBeVisible();
  const account = page.getByRole('button', { name: `Account: ${USER.email}` });
  await expect(account).toBeVisible();
  // The welcome canvas of a new account is uploaded to the server.
  await expect.poll(() => state.boards.length).toBe(1);
  await expect.poll(() => state.meta?.current_id).toBe(state.boards[0].id);
  await account.click();
  const menu = page.getByRole('menu', { name: 'Account' });
  await expect(menu).toContainText(USER.email);
  await expect(menu.getByRole('status')).toHaveText('All changes synced');
  // Ollama needs this computer, so the hosted Models panel does not offer it.
  await page.keyboard.press('Escape');
  await page.locator('.sidebar-bottom button[aria-label="Models"]').click();
  const select = page.locator('#settings-provider');
  await expect(select.locator('option')).toHaveText(['OpenAI']);
});

test('an existing account opens its server canvases on a new device', async ({ page }) => {
  await fakeSupabase(page, {
    boards: [
      {
        id: 'server-board',
        position: 0,
        revision: 3,
        data: { id: 'server-board', name: 'Research plan', nodes: [], edges: [], updatedAt: 1 },
      },
    ],
  });
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Canvas name' })).toHaveValue('Research plan');
});

test('sign-out syncs, clears this device and returns to the sign-in screen', async ({ page }) => {
  const state = await fakeSupabase(page);
  await page.goto('/');
  await expect(page.locator('.react-flow')).toBeVisible();
  await expect.poll(() => state.boards.length).toBe(1);
  const before = state.boards[0].id;
  await page.evaluate(() => sessionStorage.setItem('bb-test-signed-out', '1'));
  await page.getByRole('button', { name: `Account: ${USER.email}` }).click();
  await Promise.all([
    page.waitForEvent('load'),
    page.getByRole('menuitem', { name: 'Sign out' }).click(),
  ]);
  await expect(page.getByRole('heading', { name: 'Sign in to BranchBoard' })).toBeVisible();
  expect(state.loggedOut).toBe(true);
  const stored = await page.evaluate(() => ({
    sync: localStorage.getItem('branchboard.sync.v1'),
    session: localStorage.getItem('sb-bbtest-auth-token'),
    workspace: localStorage.getItem('branchboard.workspace.v1') ?? '',
  }));
  // The reloaded page may write a fresh welcome canvas, but never the account's canvases.
  expect(stored.sync).toBeNull();
  expect(stored.session).toBeNull();
  expect(stored.workspace).not.toContain(before);
});

test('a rejected session shows the session-expired screen', async ({ page }) => {
  await fakeSupabase(page, {
    api: (route) =>
      route.fulfill({
        status: 401,
        json: { error: 'Your session expired. Sign in again.', code: 'expired' },
      }),
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your session expired' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
});

test('a provider 401 is an ordinary error, not a sign-out', async ({ page }) => {
  await fakeSupabase(page, {
    api: async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/providers/openai/models')
        return route.fulfill({ status: 401, json: { error: 'Add API key in settings' } });
      return route.fulfill({ status: 404, json: { error: 'API endpoint not found.' } });
    },
  });
  await page.goto('/');
  await expect(page.locator('.react-flow')).toBeVisible();
  await page.evaluate(() => fetch('/api/providers/openai/models'));
  await expect(page.locator('.react-flow')).toBeVisible();
});

test('the first-run tour still starts after sign-in', async ({ page }) => {
  await fakeSupabase(page);
  await page.addInitScript(() => localStorage.removeItem('branchboard.tour'));
  await page.goto('/');
  await expect(page.getByRole('dialog', { name: /Welcome to BranchBoard/ })).toBeVisible();
});

test('another account’s device data is set aside, never shown, and restored for its owner', async ({
  page,
}) => {
  await fakeSupabase(page);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('bb-seeded')) return;
    sessionStorage.setItem('bb-seeded', '1');
    localStorage.setItem(
      'branchboard.sync.v1',
      JSON.stringify({ owner: 'someone-else', boards: {} }),
    );
    localStorage.setItem(
      'branchboard.snapshots.v1',
      JSON.stringify([{ id: 's', name: 'Private plan' }]),
    );
    localStorage.setItem('branchboard.workspace.v1', '{"boards":[],"currentId":"x"}');
    localStorage.setItem('branchboard.snapshots.v1:6f1c2e8a-1111-4222-8333-944455556666', '[]');
  });
  await page.goto('/');
  await expect(page.locator('.react-flow')).toBeVisible();
  const stored = await page.evaluate(() => ({
    mine: localStorage.getItem('branchboard.snapshots.v1'),
    theirs: localStorage.getItem('branchboard.snapshots.v1:someone-else'),
    theirWorkspace: localStorage.getItem('branchboard.workspace.v1:someone-else'),
    owner: JSON.parse(localStorage.getItem('branchboard.sync.v1') ?? '{}').owner,
  }));
  expect(stored.mine).toBe('[]');
  expect(stored.theirs).toContain('Private plan');
  expect(stored.theirWorkspace).toContain('"currentId":"x"');
  expect(stored.owner).toBe('6f1c2e8a-1111-4222-8333-944455556666');
});
