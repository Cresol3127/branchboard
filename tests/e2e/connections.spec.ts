import { expect, test } from '@playwright/test';
import { clickEdge } from './helpers';

test.use({ viewport: { width: 1440, height: 960 } });

test('automatic connections run centre to centre between card borders with family colors', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const edge = page.locator('.react-flow__edge');
  await expect(edge).toHaveCount(1);
  await expect(edge).toHaveClass(/family-(sage|blue|amber|rose|violet|teal)/);

  const family = (await edge.getAttribute('class'))!.match(/family-(\w+)/)![1];
  const appearance = await edge.evaluate((element, family) => {
    const path = element.querySelector<SVGPathElement>('.react-flow__edge-path')!;
    const colorProbe = document.createElement('span');
    colorProbe.style.color = getComputedStyle(document.documentElement)
      .getPropertyValue(`--branch-${family}`)
      .trim();
    document.body.append(colorProbe);
    const expectedColor = getComputedStyle(colorProbe).color;
    colorProbe.remove();
    const pathStyle = getComputedStyle(path);
    return {
      stroke: pathStyle.stroke,
      width: pathStyle.strokeWidth,
      opacity: pathStyle.opacity,
      expectedColor,
    };
  }, family);

  expect(appearance.stroke).toBe(appearance.expectedColor);
  expect(appearance.width).toBe('2px');
  expect(appearance.opacity).toBe('0.92');

  const handles = page.locator('.react-flow__handle');
  await expect(handles).toHaveCount(6);
  await expect(handles.first()).toHaveCSS('opacity', '0');
  await expect(handles.first()).toHaveCSS('pointer-events', 'none');
  await expect(page.locator('.react-flow__node').first()).not.toHaveClass(/connectable/);

  const geometry = await page.locator('.react-flow__node').evaluateAll((nodes) =>
    nodes.map((node) => {
      const card = node.getBoundingClientRect();
      return [...node.querySelectorAll<HTMLElement>('.react-flow__handle')].map((handle) => {
        const box = handle.getBoundingClientRect();
        return {
          type: handle.classList.contains('source') ? 'source' : 'target',
          x: box.x + box.width / 2,
          y: box.y + box.height / 2,
          card: { x: card.x, y: card.y, width: card.width, height: card.height },
        };
      });
    }),
  );
  for (const anchors of geometry) {
    const center = {
      x: anchors[0].card.x + anchors[0].card.width / 2,
      y: anchors[0].card.y + anchors[0].card.height / 2,
    };
    expect(anchors).toHaveLength(2);
    // Both hidden anchors sit at the card's exact centre.
    for (const anchor of anchors) {
      expect(anchor.x).toBeCloseTo(center.x, 0);
      expect(anchor.y).toBeCloseTo(center.y, 0);
    }
  }

  // The drawn curve starts and ends on the facing borders.
  const cards = await page.locator('.react-flow__node').evaluateAll((nodes) =>
    nodes.map((node) => {
      const r = node.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }),
  );
  const ends = await edge.locator('.react-flow__edge-path').evaluate((path) => {
    const p = path as SVGPathElement;
    const matrix = p.getScreenCTM()!;
    const at = (length: number) => {
      const point = p.getPointAtLength(length).matrixTransform(matrix);
      return { x: point.x, y: point.y };
    };
    return [at(0), at(p.getTotalLength())];
  });
  const onBorder = (point: { x: number; y: number }) =>
    cards.some(
      (c) =>
        point.x >= c.x - 2 &&
        point.x <= c.x + c.width + 2 &&
        point.y >= c.y - 2 &&
        point.y <= c.y + c.height + 2 &&
        Math.min(
          Math.abs(point.x - c.x),
          Math.abs(point.x - c.x - c.width),
          Math.abs(point.y - c.y),
          Math.abs(point.y - c.y - c.height),
        ) <= 2,
    );
  expect(onBorder(ends[0])).toBe(true);
  expect(onBorder(ends[1])).toBe(true);

  await clickEdge(page, edge);
  // A selected connection shows its control: × to disconnect (this card has no answer yet).
  await expect(page.getByRole('button', { name: 'Disconnect cards' })).toBeVisible();
  await expect
    .poll(() =>
      edge.locator('.react-flow__edge-path').evaluate((path) => getComputedStyle(path).strokeWidth),
    )
    .toBe('3.25px');
});
