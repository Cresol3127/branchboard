import { expect, test, type Page } from '@playwright/test';
import { GUEST, SUPABASE, USER, fakeSupabase } from './fakeSupabase';

const signInPage = (page: Page) => page.getByRole('heading', { name: 'Sign in to BranchBoard' });

test.describe('guests', () => {
  test('continue without an account: local canvases, nothing synced', async ({ page }) => {
    const state = await fakeSupabase(page, { signedIn: false });
    await page.goto('/');
    await page.getByRole('button', { name: 'Continue without an account' }).click();
    await expect(page.locator('.react-flow')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in to sync' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Account: guest' })).toBeVisible();
    await page.waitForTimeout(2500);
    expect(state.boards).toEqual([]);
    expect(state.meta).toBeNull();
    const owner = await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem('branchboard.sync.v1') ?? '{}') as {
          owner?: string;
          guest?: boolean;
        },
    );
    expect(owner).toMatchObject({ owner: GUEST.id, guest: true });
  });

  test('a guest creating an account links the provider instead of starting over', async ({
    page,
  }) => {
    const state = await fakeSupabase(page, { signedIn: 'guest' });
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign in to sync' }).click();
    await expect(page.getByRole('heading', { name: 'Keep your work' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Back to canvas' })).toBeVisible();
    await page.getByRole('button', { name: 'Continue with GitHub' }).click();
    await expect.poll(() => state.authorizeUrl).toContain('link=1');
    expect(state.auth.some((c) => c.path === '/user/identities/authorize')).toBe(true);
  });

  test('a guest who signs in to an existing account chooses whether to add canvases', async ({
    page,
  }) => {
    const state = await fakeSupabase(page, {
      boards: [
        {
          id: 'server-board',
          position: 0,
          revision: 2,
          data: { id: 'server-board', name: 'From my laptop', nodes: [], edges: [], updatedAt: 1 },
        },
      ],
    });
    await page.addInitScript((guestId) => {
      if (sessionStorage.getItem('bb-seeded')) return;
      sessionStorage.setItem('bb-seeded', '1');
      localStorage.setItem(
        'branchboard.sync.v1',
        JSON.stringify({ owner: guestId, boards: {}, guest: true }),
      );
      localStorage.setItem(
        'branchboard.workspace.v1',
        JSON.stringify({
          boards: [
            { id: 'guest-board', name: 'Made as a guest', nodes: [], edges: [], updatedAt: 1 },
          ],
          currentId: 'guest-board',
        }),
      );
    }, GUEST.id);
    await page.goto('/');
    await expect(page.getByText(/Add the canvas from this device to it\?/)).toBeVisible();
    await page.getByRole('button', { name: 'Add to my account' }).click();
    await expect(page.locator('.react-flow')).toBeVisible();
    await expect
      .poll(() => state.boards.map((b) => b.id).sort())
      .toEqual(['guest-board', 'server-board']);
  });
});

test.describe('account panel', () => {
  test('shows the profile and sign-in methods, and links another provider', async ({ page }) => {
    const state = await fakeSupabase(page);
    await page.goto('/');
    await page.getByRole('button', { name: `Account: ${USER.email}` }).click();
    await page.getByRole('menuitem', { name: 'Account' }).click();
    const panel = page.getByRole('region', { name: 'Account', exact: true });
    await expect(panel.getByRole('heading', { name: USER.email })).toBeVisible();
    await expect(panel.getByText('Member since')).toBeVisible();
    await expect(panel.getByText('GitHub', { exact: true })).toBeVisible();
    await expect(panel.getByText('Not linked')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Set password' })).toHaveCount(0);
    await panel.getByRole('button', { name: 'Link' }).click();
    await expect.poll(() => state.authorizeUrl).toContain('provider=google');
  });

  test('exports data without keys, signs out everywhere', async ({ page }) => {
    const state = await fakeSupabase(page);
    await page.goto('/');
    await expect.poll(() => state.boards.length).toBe(1);
    await page.getByRole('button', { name: `Account: ${USER.email}` }).click();
    await page.getByRole('menuitem', { name: 'Account' }).click();
    const panel = page.getByRole('region', { name: 'Account', exact: true });
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      panel.getByRole('button', { name: 'Export' }).click(),
    ]);
    const text = await (
      await file.createReadStream()
    )
      .toArray()
      .then((c) => Buffer.concat(c).toString());
    expect(JSON.parse(text).boards.length).toBe(1);
    expect(text).not.toMatch(/apiKey|test-access-token/);
    await page.evaluate(() => sessionStorage.setItem('bb-test-signed-out', '1'));
    await panel.getByRole('button', { name: 'Sign out all' }).click();
    await expect(signInPage(page)).toBeVisible();
    expect(state.logoutScope).toBe('global');
  });

  test('deleting the account needs the typed email, then clears the device', async ({ page }) => {
    const state = await fakeSupabase(page);
    await page.goto('/');
    await page.getByRole('button', { name: `Account: ${USER.email}` }).click();
    await page.getByRole('menuitem', { name: 'Account' }).click();
    const panel = page.getByRole('region', { name: 'Account', exact: true });
    await panel.getByRole('button', { name: 'Delete account' }).click();
    const confirm = panel.getByRole('button', { name: 'Delete permanently' });
    await expect(confirm).toBeDisabled();
    await panel.getByLabel(/Type .* to confirm/).fill('wrong@example.com');
    await expect(confirm).toBeDisabled();
    await panel.getByLabel(/Type .* to confirm/).fill(USER.email);
    await page.evaluate(() => sessionStorage.setItem('bb-test-signed-out', '1'));
    await confirm.click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Your account and its data were deleted.' }),
    ).toBeVisible();
    expect(state.deleted).toBe(true);
    const sync = await page.evaluate(() => localStorage.getItem('branchboard.sync.v1'));
    expect(sync).toBeNull();
  });
});

test.describe('fallback pages', () => {
  test('unknown paths show a 404 page with a way home', async ({ page }) => {
    await fakeSupabase(page);
    await page.goto('/no/such/page');
    await expect(page.getByRole('heading', { name: "This page doesn't exist" })).toBeVisible();
    await page.getByRole('link', { name: 'Go to your canvases' }).click();
    await expect(page.locator('.react-flow')).toBeVisible();
  });

  test('a render crash shows a recovery page instead of a blank screen', async ({ page }) => {
    await fakeSupabase(page);
    await page.goto('/?crash-test');
    await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download my canvases' })).toBeVisible();
  });

  test('the platform error page is static and self-contained', async ({ request }) => {
    const response = await request.get('/500.html');
    const html = await response.text();
    expect(html).toContain('BranchBoard is briefly unavailable');
    expect(html).not.toMatch(/<(script|img|link)\b/);
    expect(SUPABASE).toBeTruthy();
  });
});
