import { expect, test, type Page } from '@playwright/test';
import { command } from './helpers';

test.use({ viewport: { width: 1440, height: 900 } });

/** A board whose single note matches "needle" in more lines than the launcher shows at once. */
async function seed(page: Page) {
  await page.addInitScript(() => {
    if (localStorage.getItem('branchboard.workspace.v1')) return;
    const nodes = Array.from({ length: 12 }, (_, i) => ({
      id: `note-${i}`,
      type: 'note',
      position: { x: (i % 4) * 400, y: Math.floor(i / 4) * 320 },
      style: { width: 340, height: 260 },
      data: { title: `Note ${i}`, color: 'sage', messages: [], note: `needle number ${i}` },
    }));
    localStorage.setItem(
      'branchboard.workspace.v1',
      JSON.stringify({
        currentId: 'board',
        boards: [{ id: 'board', name: 'Launcher board', updatedAt: 1, edges: [], nodes }],
      }),
    );
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
}

test('one launcher finds actions, cards and content; ">" narrows to commands', async ({ page }) => {
  await seed(page);
  const opener = page.getByRole('button', { name: 'Search', exact: true });
  await opener.click();
  const launcher = page.getByRole('region', { name: 'Command palette', exact: true });
  const input = launcher.getByRole('combobox', { name: 'Search commands and nodes' });
  await expect(input).toBeFocused();

  // Commands only: no content sections, and the status counts commands.
  await input.fill('>zoom');
  await expect(launcher.getByRole('group', { name: 'Actions' })).toBeVisible();
  await expect(launcher.getByRole('group', { name: 'Messages & notes' })).toHaveCount(0);
  await expect(launcher.getByRole('status')).toHaveText('3 commands');

  // A plain query mixes sections; content is capped with a "Show all" row.
  await input.fill('needle');
  // Untitled notes are labelled by their content, so they also match as cards.
  await expect(launcher.getByRole('group', { name: 'Cards' }).getByRole('option')).toHaveCount(12);
  const content = launcher.getByRole('group', { name: 'Messages & notes' });
  await expect(content.getByRole('option')).toHaveCount(9);
  await expect(launcher.getByRole('status')).toHaveText('12 matches');
  const showAll = content.getByRole('option', { name: /^Show all 12 matches/ });
  await expect(showAll).toBeVisible();

  // Tab and Ctrl+J move the active option; Enter on "Show all" expands the section.
  const active = () => input.getAttribute('aria-activedescendant');
  await expect.poll(active).toBe('launcher-option-0');
  await input.press('Tab');
  await expect.poll(active).toBe('launcher-option-1');
  await input.press('Control+j');
  await expect.poll(active).toBe('launcher-option-2');
  await input.press('Shift+Tab');
  await expect.poll(active).toBe('launcher-option-1');
  // Rows run 0-11 (cards), 12-19 (content) and 20 ("Show all").
  for (let i = 1; i < 20; i++) await input.press('ArrowDown');
  await expect(showAll).toHaveAttribute('aria-selected', 'true');
  await input.press('Enter');
  await expect(content.getByRole('option')).toHaveCount(12);

  // Clearing resets the query and keeps focus in the field.
  await launcher.getByRole('button', { name: 'Clear search' }).click();
  await expect(input).toHaveValue('');
  await expect(input).toBeFocused();

  // Escape closes the launcher and returns focus to its opener.
  await page.keyboard.press('Escape');
  await expect(launcher).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('the launcher opens from the header search bar at its width and closes on an outside press', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const opener = page.getByRole('button', { name: 'Search', exact: true });
  const bar = (await opener.boundingBox())!;
  await opener.click();
  const launcher = page.getByRole('region', { name: 'Command palette', exact: true });
  const field = (await launcher.locator('.launcher-field').boundingBox())!;
  const view = (await launcher.boundingBox())!;
  // The field takes the bar's place; the view keeps the bar's width and drops results below.
  expect(Math.abs(field.y - bar.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(field.height - bar.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(view.x - bar.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(view.width - bar.width)).toBeLessThanOrEqual(1);
  expect(view.height).toBeGreaterThan(bar.height * 3);

  await page.mouse.click(view.x + view.width / 2, view.y + view.height + 40);
  await expect(launcher).toHaveCount(0);
});

test('the empty-canvas greeting chips each perform their action', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await command(page, 'New canvas');
  const greeting = page.getByRole('region', { name: 'Get started' });
  await expect(greeting).toBeVisible();
  await expect(greeting.getByRole('heading')).toHaveText(
    'Ideas should not move in a straight line.',
  );
  await expect(greeting).toContainText(
    'Start with one question. Branch anywhere, merge what works, and keep the context that matters.',
  );

  await greeting.getByRole('button', { name: 'Ask a question' }).click();
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeFocused();

  await greeting.getByRole('button', { name: 'Import conversations' }).click();
  await expect(page.getByRole('region', { name: 'Import conversations' })).toBeVisible();
  await page.keyboard.press('Escape');

  // Creating a card replaces the greeting.
  await greeting.getByRole('button', { name: 'Write a note' }).click();
  await expect(page.locator('.react-flow__node-note')).toHaveCount(1);
  await expect(greeting).toHaveCount(0);
});

test('a sample canvas shows notes, branches, a merge and a far connection', async ({ page }) => {
  await page.goto('/');
  await command(page, 'New canvas');
  const greeting = page.getByRole('region', { name: 'Get started' });
  await greeting.getByRole('button', { name: 'Try a sample canvas' }).click();
  await expect(page.getByRole('textbox', { name: 'Canvas name' })).toHaveValue('Sample canvas');
  await expect(greeting).toHaveCount(0);
  await expect(page.locator('.react-flow__node-chat')).toHaveCount(5);
  await expect(page.locator('.react-flow__node-note')).toHaveCount(4);
  await expect(page.locator('.react-flow__edge')).toHaveCount(8);
  // Sample cards are empty on purpose: no invented answers.
  await expect(page.locator('.message')).toHaveCount(0);
  const merged = page.getByLabel('Merge · A branch + Another angle + A third angle', {
    exact: true,
  });
  await expect(merged).toHaveCount(1);
  // The same canvas is available from search at any time.
  await command(page, 'Create a sample canvas');
  await expect(page.getByRole('textbox', { name: 'Canvas name' })).toHaveValue('Sample canvas');
});

test('a new workspace opens on the start page with an empty canvas', async ({ page }) => {
  await page.goto('/?empty-start');
  const greeting = page.getByRole('region', { name: 'Get started' });
  await expect(greeting.getByRole('heading')).toHaveText(
    'Ideas should not move in a straight line.',
  );
  await expect(page.locator('.react-flow__node')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Canvas name' })).toHaveValue('My first canvas');
  for (const name of [
    'Ask a question',
    'Write a note',
    'Import conversations',
    'Try a sample canvas',
  ])
    await expect(greeting.getByRole('button', { name })).toBeVisible();
});
