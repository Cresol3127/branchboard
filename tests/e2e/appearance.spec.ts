import { expect, test } from '@playwright/test';
import { command, emptyCanvasPoint } from './helpers';

test('conventional workspace stays visible and follows light, dark and system themes', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(page.locator('.canvas-area')).toHaveCSS('background-color', 'rgb(241, 244, 249)');
  await expect(page.locator('.react-flow__background')).toHaveCount(0);
  // Cards use the M3 large-increased shape token.
  await expect(page.locator('.board-node').first()).toHaveCSS('border-radius', '20px');
  await expect(page.getByRole('complementary', { name: 'Projects and boards' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Boards' })).toBeVisible();
  await expect(
    page
      .getByRole('toolbar', { name: 'Board tools' })
      .getByRole('button')
      .filter({ visible: true }),
  ).toHaveCount(2);
  await expect(page.locator('.project-pill, .minimal-add')).toHaveCount(0);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Search commands and nodes' })).toBeFocused();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'New board', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Boards' }).locator('.board-link')).toHaveCount(
    2,
  );
  await page.getByRole('navigation', { name: 'Boards' }).locator('.board-link').nth(1).click();
  await expect(
    page.getByRole('navigation', { name: 'Boards' }).locator('.board-link').nth(1),
  ).toHaveAttribute('aria-current', 'page');
  await command(page, 'Theme: light');
  await expect(page.locator('.canvas-area')).toHaveCSS('background-color', 'rgb(241, 244, 249)');
  await command(page, 'Theme: dark');
  await expect(page.locator('.canvas-area')).toHaveCSS('background-color', 'rgb(27, 27, 30)');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await command(page, 'Theme: system');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await command(page, 'Theme: light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('palette keyboard navigation, grid shortcut, expansion and context menus', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.command-palette')).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox', { name: 'Search commands and nodes' })).toBeFocused();
  await page.getByRole('combobox', { name: 'Search commands and nodes' }).fill('New note');
  await page.keyboard.press('Enter');
  await expect(page.locator('.react-flow__node')).toHaveCount(4);
  const note = page.locator('.react-flow__node-note.selected');
  await note.getByRole('textbox', { name: 'Note content' }).fill('A saved thought');
  await page.locator('.react-flow__pane').click({ position: { x: 20, y: 80 } });
  await expect(page.getByRole('textbox', { name: 'Note content' })).toBeHidden();
  await page.keyboard.press('g');
  await expect(page.locator('.react-flow__background')).toBeVisible();
  await page.keyboard.press('g');
  await expect(page.locator('.react-flow__background')).toHaveCount(0);
  await command(page, 'Find node: A saved thought');
  await expect(note.getByRole('textbox', { name: 'Note content' })).toHaveValue('A saved thought');
  await note.locator('.node-bottom-actions').click({ button: 'right' });
  await expect(page.getByRole('menu', { name: 'Node actions' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page
    .locator('.react-flow__pane')
    .click({ button: 'right', position: await emptyCanvasPoint(page) });
  await page.getByRole('menuitem', { name: 'New conversation', exact: true }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(5);
});

test('reduced motion, add button and integrated settings focus return', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Add conversation', exact: true }).click();
  await expect(page.locator('.react-flow__node')).toHaveCount(4);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Settings', exact: true })).toBeVisible();
  await expect(page.locator('.modal')).toHaveCSS('animation-name', 'none');
  await expect(page.getByRole('region', { name: 'Settings', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.docked-panel')).toHaveCount(0);
});

for (const width of [1440, 390]) {
  test(`rounded workspace and floating controls stay bounded at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 960 });
    await page.goto('/');
    const frame = page.locator('.workspace');
    await expect(frame).toHaveCSS('border-radius', '0px');
    await expect(frame).toHaveCSS('overflow', 'hidden');
    await expect(page.locator('.canvas-area')).toHaveCSS(
      'border-top-left-radius',
      width === 390 ? '20px' : '24px',
    );
    await expect(page.locator('.canvas-area')).toHaveCSS(
      'border-top-right-radius',
      width === 390 ? '20px' : '24px',
    );
    await expect(page.locator('.canvas-area')).toHaveCSS('overflow', 'hidden');
    for (const theme of ['light', 'dark']) {
      await command(page, `Theme: ${theme}`);
      // Hit-testing goes to the View Transition overlay until the theme swipe finishes.
      await expect(page.locator('html')).not.toHaveAttribute('data-theme-swipe', 'true');
      const corners = await page.locator('.canvas-area').evaluate((canvas) => {
        const { left, right, top } = canvas.getBoundingClientRect();
        const surround = canvas.parentElement!;
        return {
          canvasColor: getComputedStyle(canvas).backgroundColor,
          surroundColor: getComputedStyle(surround).backgroundColor,
          headerColor: getComputedStyle(surround.querySelector('.workspace-header')!)
            .backgroundColor,
          leftCutout: document.elementFromPoint(left + 2, top + 2) === surround,
          rightCutout: document.elementFromPoint(right - 2, top + 2) === surround,
          insideCanvas:
            document.elementFromPoint(left + 30, top + 4)?.closest('.canvas-area') === canvas,
        };
      });
      // A radius alone is invisible if its cutouts reveal the same canvas-colored backing.
      expect(corners.surroundColor).toBe(corners.headerColor);
      expect(corners.canvasColor).not.toBe(corners.surroundColor);
      expect(corners.leftCutout).toBe(true);
      expect(corners.rightCutout).toBe(true);
      expect(corners.insideCanvas).toBe(true);
    }
    // Both floating toolbars use the M3 full shape token.
    await expect(page.locator('.board-tools')).toHaveCSS('border-radius', '9999px');
    await expect(page.locator('.view-controls')).toHaveCSS('border-radius', '9999px');
    await page.getByRole('button', { name: 'Expand creation tools', exact: true }).click();
    await page.getByRole('button', { name: 'Toggle minimap', exact: true }).click();
    await expect(page.locator('.react-flow__minimap')).toHaveCSS('border-radius', '16px');
    await expect(page.locator('.react-flow__minimap')).toHaveCSS('overflow', 'hidden');
    await page.getByRole('button', { name: 'Toggle minimap', exact: true }).click();
    await command(page, 'New canvas');
    await page.getByRole('button', { name: 'Add conversation', exact: true }).click();
    // The composer uses the M3 extra-large-increased shape on wide screens.
    await expect(page.locator('.message-bar')).toHaveCSS(
      'border-radius',
      width === 390 ? '24px' : '32px',
    );
    // Automatic connections keep their anchors measurable but hidden and noninteractive.
    const card = page.locator('.board-node');
    await expect(card).toHaveCSS('overflow', 'visible');
    const source = card.locator('.source');
    await expect(source).toHaveCSS('opacity', '0');
    await expect(source).toHaveCSS('pointer-events', 'none');
    await command(page, 'Theme: light');
    await expect(card).toHaveCSS('border-radius', '20px');
    await command(page, 'Models');
    await expect(page.getByRole('region', { name: 'Models', exact: true })).toHaveCSS(
      'border-radius',
      '0px',
    );
    await expect(page.getByLabel('API key', { exact: true })).toHaveCSS('border-radius', '12px');
    await page.keyboard.press('Escape');
    expect(
      await page.evaluate(() => {
        const frame = document.querySelector('.workspace')!.getBoundingClientRect();
        return (
          frame.left === 0 &&
          frame.right === innerWidth - frame.left &&
          frame.top === frame.left &&
          frame.bottom === innerHeight - frame.top &&
          document.documentElement.scrollWidth <= innerWidth
        );
      }),
    ).toBe(true);
  });
}
