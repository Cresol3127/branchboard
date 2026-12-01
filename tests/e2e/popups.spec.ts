import { expect, test } from '@playwright/test';
import { command } from './helpers';

test('pressing a menu or panel trigger again closes it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const tools = page.getByRole('button', { name: 'Workspace utilities', exact: true });
  const menu = page.getByRole('menu', { name: 'Workspace utilities', exact: true });
  await tools.click();
  await expect(menu).toBeVisible();
  await tools.click();
  await expect(menu).toHaveCount(0);
  // A later, separate press opens it again.
  await tools.click();
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');

  const help = page.getByRole('button', { name: 'Tips & shortcuts', exact: true });
  await help.click();
  await expect(page.getByRole('region', { name: 'Help', exact: true })).toBeVisible();
  await help.click();
  await expect(page.getByRole('region', { name: 'Help', exact: true })).toHaveCount(0);

  // Ctrl / Cmd K toggles the launcher.
  await page.keyboard.press('Control+k');
  const launcher = page.getByRole('region', { name: 'Command palette', exact: true });
  await expect(launcher).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(launcher).toHaveCount(0);
});

test('menus and the launcher share one popup surface', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Workspace utilities', exact: true }).click();
  const menu = page.getByRole('menu', { name: 'Workspace utilities', exact: true });
  const surface = (locator: typeof menu) =>
    locator.evaluate((el) => {
      const style = getComputedStyle(el);
      return [style.backgroundColor, style.borderRadius, style.boxShadow, style.borderTopWidth];
    });
  const menuSurface = await surface(menu);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const launcher = page.getByRole('region', { name: 'Command palette', exact: true });
  expect(await surface(launcher)).toEqual(menuSurface);
  // Popups sit on the highest surface tone, one step above the floating bars.
  const tones = await page.evaluate(() => {
    const probe = document.createElement('div');
    document.body.append(probe);
    const tone = (role: string) => {
      probe.style.backgroundColor = `var(--md-sys-color-${role})`;
      return getComputedStyle(probe).backgroundColor;
    };
    const result = {
      highest: tone('surface-container-highest'),
      high: tone('surface-container-high'),
    };
    probe.remove();
    return result;
  });
  expect(menuSurface[0]).toBe(tones.highest);
  expect(
    await page.locator('.header-search').evaluate((el) => getComputedStyle(el).backgroundColor),
  ).toBe(tones.high);
});

test('theme changes swipe in with a view transition and finish cleanly', async ({ page }) => {
  await page.goto('/');
  const before = await page.locator('html').getAttribute('data-theme');
  const toggle = page.getByRole('button', { name: /Switch to (light|dark) mode/ });
  await toggle.click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', before!);
  await expect(page.locator('html')).not.toHaveAttribute('data-theme-swipe', 'true');
});

test('deleting a canvas is immediate', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await command(page, 'New canvas');
  await expect(page.locator('.canvas-number')).toHaveCount(2);
  await command(page, 'Delete current canvas');
  await expect(page.locator('.canvas-number')).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Delete canvas' })).toHaveCount(0);
});
