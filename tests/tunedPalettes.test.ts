import { describe, expect, it } from 'vitest';
import { builtinPalettes, contrast, paletteTokens } from '../src/palettes';

const token = (tokens: Record<string, string>, role: string) =>
  tokens[`--md-sys-color-${role.replace(/[A-Z]/g, (s) => `-${s.toLowerCase()}`)}`];

describe('hand-tuned product palettes', () => {
  for (const id of ['gemini', 'chatgpt', 'claude']) {
    for (const dark of [false, true]) {
      it(`${id} ${dark ? 'dark' : 'light'}: every pair of colors is readable`, () => {
        const palette = builtinPalettes.find((p) => p.id === id)!;
        const t = paletteTokens(palette, dark);
        const pairs: [string, string, number][] = [
          ['onPrimary', 'primary', 4.5],
          ['onPrimaryContainer', 'primaryContainer', 4.5],
          ['onSecondary', 'secondary', 4.5],
          ['onSecondaryContainer', 'secondaryContainer', 4.5],
          ['onTertiary', 'tertiary', 4.5],
          ['onTertiaryContainer', 'tertiaryContainer', 4.5],
          ...[
            'background',
            'surfaceContainerLow',
            'surfaceContainer',
            'surfaceContainerHigh',
            'surfaceContainerHighest',
          ].flatMap((surface): [string, string, number][] => [
            ['onSurface', surface, 7],
            ['onSurfaceVariant', surface, 4.5],
            ['primary', surface, 3],
            ['outline', surface, 3],
          ]),
        ];
        for (const [fg, bg, min] of pairs)
          expect(contrast(token(t, fg), token(t, bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(
            min,
          );
      });
    }
  }
});
