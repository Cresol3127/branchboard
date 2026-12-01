import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { command } from './helpers';

async function setup(page: Page) {
  await page.addInitScript(() => {
    if (localStorage.getItem('branchboard.workspace.v1')) return;
    localStorage.setItem(
      'branchboard.workspace.v1',
      JSON.stringify({
        currentId: 'research',
        boards: ['research', 'planning'].map((id) => ({
          id,
          name: id === 'research' ? 'Research' : 'Planning',
          updatedAt: 1,
          edges: [],
          nodes: [
            {
              id: `${id}-chat`,
              type: 'chat',
              position: { x: 100, y: 100 },
              data: {
                title: 'Saved conversation',
                color: 'lavender',
                note: '',
                messages: [
                  { id: 'question', role: 'user', content: 'Test research question' },
                  { id: 'answer', role: 'assistant', content: 'Test-only stored answer' },
                ],
              },
              style: { width: 380, height: 400 },
            },
          ],
        })),
      }),
    );
  });
  await page.goto('/');
  await expect(page.locator('.messages')).toContainText('Test research question');
}
async function open(page: Page, name: string) {
  await page.locator('.canvas-area').click({ position: { x: 10, y: 10 } });
  await command(page, name);
}
async function workspace(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('branchboard.workspace.v1')!));
}
const row = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const group = (page: Page, name: string) => page.getByRole('region', { name: `Group ${name}` });

test('a group takes the current canvas, is named in place and collapses like a tab group', async ({
  page,
}) => {
  await setup(page);
  await page.getByRole('button', { name: 'New group', exact: true }).click();
  const name = page.getByRole('textbox', { name: 'Group name' });
  await expect(name).toBeFocused();
  await name.fill('Work');
  await name.press('Enter');
  const work = group(page, 'Work');
  await expect(work.getByRole('button', { name: /^Work/ })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(work.getByRole('button', { name: 'Research', exact: true })).toBeVisible();
  await expect(work.getByLabel('1 canvas')).toBeVisible();
  // Planning is not in the group and stays at the top level.
  await expect(row(page, 'Planning')).toBeVisible();
  await expect(work.getByRole('button', { name: 'Planning', exact: true })).toHaveCount(0);

  await work.getByRole('button', { name: /^Work/ }).click();
  await expect(work.getByRole('button', { name: /^Work/ })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(work.getByRole('button', { name: 'Research', exact: true })).toBeHidden();
  await expect
    .poll(async () => (await workspace(page)).organization?.folders?.[0])
    .toMatchObject({ name: 'Work', collapsed: true });
  await page.reload();
  await expect(group(page, 'Work').getByRole('button', { name: /^Work/ })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await group(page, 'Work').getByRole('button', { name: /^Work/ }).click();
  await expect(row(page, 'Research')).toBeVisible();
});

test('canvases move between groups from their menu, by dragging, or into a new group', async ({
  page,
}) => {
  await setup(page);
  await page.getByRole('button', { name: 'New group', exact: true }).click();
  await page.getByRole('textbox', { name: 'Group name' }).fill('Work');
  await page.keyboard.press('Enter');
  const moveMenu = async (name: string) => {
    await page.getByRole('button', { name, exact: true }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Move to group' }).click();
    return page.getByRole('menu', { name: `Move canvas to group: ${name}` });
  };
  let menu = await moveMenu('Planning');
  await expect(menu.getByRole('menuitemradio', { name: 'No group' })).toBeChecked();
  await menu.getByRole('menuitemradio', { name: 'Work' }).click();
  await expect(
    group(page, 'Work').getByRole('button', { name: 'Planning', exact: true }),
  ).toBeVisible();
  await expect(group(page, 'Work').getByLabel('2 canvases')).toBeVisible();
  await page.keyboard.press('Escape');
  menu = await moveMenu('Planning');
  await expect(menu.getByRole('menuitemradio', { name: 'Work' })).toBeChecked();
  await menu.getByRole('menuitemradio', { name: 'No group' }).click();
  await page.keyboard.press('Escape');
  await expect(group(page, 'Work').getByLabel('1 canvas')).toBeVisible();

  // Dragging a canvas row onto a group header moves it.
  await row(page, 'Planning').dragTo(group(page, 'Work').getByRole('button', { name: /^Work/ }));
  await expect(
    group(page, 'Work').getByRole('button', { name: 'Planning', exact: true }),
  ).toBeVisible();

  // "New group…" from a canvas menu creates a second group holding it.
  await group(page, 'Work').getByRole('button', { name: 'Planning', exact: true }).click({
    button: 'right',
  });
  await page.getByRole('menuitem', { name: 'Move to group' }).click();
  await page.getByRole('menuitem', { name: 'New group…' }).click();
  await page.getByRole('textbox', { name: 'Group name' }).fill('Ideas');
  await page.keyboard.press('Enter');
  await expect(
    group(page, 'Ideas').getByRole('button', { name: 'Planning', exact: true }),
  ).toBeVisible();
  await expect
    .poll(async () =>
      (await workspace(page)).organization?.folders?.map((f: { name: string }) => f.name),
    )
    .toEqual(['Work', 'Ideas']);
  const o = (await workspace(page)).organization;
  expect(o.folders[0].color).not.toBe(o.folders[1].color);
});

test('groups can be recoloured and ungrouped without deleting canvases', async ({ page }) => {
  await setup(page);
  await open(page, 'New canvas group');
  await page.getByRole('textbox', { name: 'Group name' }).fill('Work');
  await page.keyboard.press('Enter');
  await group(page, 'Work').getByRole('button', { name: 'Group actions: Work' }).click();
  await page.getByRole('button', { name: 'Color rose' }).click();
  await expect.poll(async () => (await workspace(page)).organization.folders[0].color).toBe('rose');
  await expect(group(page, 'Work')).toHaveAttribute('data-color', 'rose');
  await group(page, 'Work').getByRole('button', { name: 'Group actions: Work' }).click();
  await expect(page.getByRole('button', { name: 'Color rose' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page
    .getByRole('menu', { name: 'Group actions: Work' })
    .getByRole('menuitem', { name: 'Rename group' })
    .click();
  await page.getByRole('textbox', { name: 'Group name' }).fill('Deep work');
  await page.keyboard.press('Enter');
  await expect(group(page, 'Deep work')).toBeVisible();
  await group(page, 'Deep work').getByRole('button', { name: 'Group actions: Deep work' }).click();
  await page.getByRole('menuitem', { name: /Ungroup/ }).click();
  await expect(page.getByRole('region', { name: /^Group / })).toHaveCount(0);
  await expect(row(page, 'Research')).toBeVisible();
  await expect(row(page, 'Planning')).toBeVisible();
  expect((await workspace(page)).boards).toHaveLength(2);
});

test('favorites show a star, sort first and survive reload; commands work on the mobile rail', async ({
  page,
}) => {
  await setup(page);
  await row(page, 'Planning').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Favorite', exact: true }).click();
  await expect(row(page, 'Planning').getByLabel('Favorite')).toBeVisible();
  // Favorites sort first among canvases at the same level.
  await expect(page.locator('.board-link:not(.new-board)').first()).toHaveAccessibleName(
    'Planning',
  );
  await expect
    .poll(async () => (await workspace(page)).organization.favoriteBoardIds)
    .toEqual(['planning']);
  await page.reload();
  await expect(row(page, 'Planning').getByLabel('Favorite')).toBeVisible();
  await row(page, 'Planning').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'Unfavorite current canvas');
  await expect.poll(async () => (await workspace(page)).organization.favoriteBoardIds).toEqual([]);
  await open(page, 'Favorite current canvas');
  await expect
    .poll(async () => (await workspace(page)).organization.favoriteBoardIds)
    .toEqual(['planning']);
});

test('workspace backup round trip remaps groups (colour and collapsed state) and favorites', async ({
  page,
}) => {
  await setup(page);
  await page.getByRole('button', { name: 'New group', exact: true }).click();
  await page.getByRole('textbox', { name: 'Group name' }).fill('Work');
  await page.keyboard.press('Enter');
  await group(page, 'Work').getByRole('button', { name: /^Work/ }).click();
  await group(page, 'Work').getByRole('button', { name: 'Group actions: Work' }).click();
  await page.getByRole('button', { name: 'Color violet' }).click();
  await page.keyboard.press('Escape');
  await row(page, 'Planning').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Favorite', exact: true }).click();
  await open(page, 'Backups & snapshots');
  const backups = page.getByRole('region', { name: 'Backups & snapshots', exact: true });
  const downloadPromise = page.waitForEvent('download');
  await backups.getByRole('button', { name: 'Export workspace backup', exact: true }).click();
  const download = await downloadPromise;
  const buffer = await readFile((await download.path())!);
  const saved = JSON.parse(buffer.toString());
  expect(saved.organization.folders).toEqual([
    expect.objectContaining({ name: 'Work', color: 'violet', collapsed: true }),
  ]);
  await page.keyboard.press('Escape');
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: 'workspace.json', mimeType: 'application/json', buffer });
  await expect.poll(async () => (await workspace(page)).boards.length).toBe(4);
  const o = (await workspace(page)).organization;
  expect(o.folders).toHaveLength(2);
  expect(o.folders[0].id).not.toBe(o.folders[1].id);
  expect(o.folders[1]).toMatchObject({ name: 'Work', color: 'violet', collapsed: true });
});
