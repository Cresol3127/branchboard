import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { command } from './helpers';

test('export only a selection, then add it to the open canvas as one undo step', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1500 });
  await page.goto('/');
  await command(page, 'Create a sample canvas');
  await expect(page.getByRole('textbox', { name: 'Canvas name' })).toHaveValue('Sample canvas');
  const cards = page.locator('.react-flow__node-chat');
  const total = await cards.count();
  expect(total).toBeGreaterThanOrEqual(3);
  // Select the whole tree from one card's menu.
  await cards.first().click({ button: 'right', position: { x: 12, y: 12 } });
  await page.getByRole('menuitem', { name: 'Select whole tree' }).click();
  const bar = page.getByRole('toolbar', { name: 'Selection actions' });
  await expect(bar.getByRole('button', { name: 'Export', exact: true })).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    bar.getByRole('button', { name: 'Export', exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\(selection\)\.json$/);
  const path = await download.path();
  const saved = JSON.parse(readFileSync(path!, 'utf8'));
  expect(saved.board.nodes.length).toBeGreaterThan(1);
  expect(saved.board.edges.length).toBeGreaterThan(0);
  expect(saved.board.nodes.length).toBeLessThanOrEqual(9);

  // Import it back into this canvas.
  await page.locator('input[type="file"][accept*="json"]').first().setInputFiles(path!);
  const dialog = page.getByRole('region', { name: 'Import board backup' });
  await dialog.getByRole('button', { name: 'Add to this canvas' }).click();
  await expect(cards).toHaveCount(
    total + saved.board.nodes.filter((n: { type: string }) => n.type === 'chat').length,
  );
  await expect(page.locator('.toast')).toContainText('to this canvas');
  await page.keyboard.press('Control+z');
  await expect(cards).toHaveCount(total);
});
