import { argbFromHex, hexFromArgb, themeFromSourceColor } from '@material/material-color-utilities';

/**
 * Neutral surface tones, tinted with the seed hue. Elevation always reads
 * page < canvas < cards < floating bars < popups: each step is lighter in dark mode;
 * in light mode cards are white and floating surfaces rely on elevation shadows.
 */
const surfaceTones = {
  dark: { lowest: 4, surface: 6, low: 9, container: 12, high: 15.5, highest: 19 },
  light: { lowest: 100, surface: 98, low: 96, container: 100, high: 93, highest: 91 },
} as const;

export function colorTokens(seed: string, dark: boolean): Record<string, string> {
  const theme = themeFromSourceColor(argbFromHex(seed));
  const scheme = (dark ? theme.schemes.dark : theme.schemes.light).toJSON();
  // Use the softer secondary palette for large accent surfaces, not neon fills.
  scheme.primaryContainer = scheme.secondaryContainer;
  scheme.onPrimaryContainer = scheme.onSecondaryContainer;
  const tokens: Record<string, string> = {};
  for (const [key, value] of Object.entries(scheme)) {
    tokens[`--md-sys-color-${key.replace(/[A-Z]/g, (s) => `-${s.toLowerCase()}`)}`] =
      hexFromArgb(value);
  }
  const tones = dark ? surfaceTones.dark : surfaceTones.light;
  const neutral = (tone: number) => hexFromArgb(theme.palettes.neutral.tone(tone));
  Object.assign(tokens, {
    '--md-sys-color-surface': neutral(tones.surface),
    '--md-sys-color-background': neutral(tones.surface),
    '--md-sys-color-surface-container-lowest': neutral(tones.lowest),
    '--md-sys-color-surface-container-low': neutral(tones.low),
    '--md-sys-color-surface-container': neutral(tones.container),
    '--md-sys-color-surface-container-high': neutral(tones.high),
    '--md-sys-color-surface-container-highest': neutral(tones.highest),
  });
  for (const [key, palette] of Object.entries(theme.palettes)) {
    for (const tone of [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 99, 100])
      tokens[`--md-ref-palette-${key}-${tone}`] = hexFromArgb(palette.tone(tone));
  }
  return tokens;
}

/** The original sage appearance: the seed scheme with the reference surface and primary tones. */
export const SAGE_SEED = '#8DB89A';
export function sageTokens(dark: boolean): Record<string, string> {
  return {
    ...colorTokens(SAGE_SEED, dark),
    ...(dark
      ? {
          '--md-sys-color-primary': '#7fd3a0',
          // Near-neutral, slightly cool greys: sage shows only in accents and selected rows.
          '--md-sys-color-surface': '#0e0f10',
          '--md-sys-color-background': '#0e0f10',
          '--md-sys-color-surface-container-lowest': '#0a0b0c',
          '--md-sys-color-surface-container-low': '#121415',
          '--md-sys-color-surface-container': '#171a1b',
          '--md-sys-color-surface-container-high': '#1d1f20',
          '--md-sys-color-surface-container-highest': '#242728',
          '--md-sys-color-primary-container': '#2c3c31',
          '--md-sys-color-secondary-container': '#2c3c31',
        }
      : {
          '--md-sys-color-primary': '#3d684b',
          '--md-sys-color-surface': '#f7fbf4',
          '--md-sys-color-background': '#f7fbf4',
          '--md-sys-color-surface-container-lowest': '#ffffff',
          '--md-sys-color-surface-container-low': '#f1f5ee',
          '--md-sys-color-surface-container': '#ffffff',
          '--md-sys-color-surface-container-high': '#ebefe8',
          '--md-sys-color-surface-container-highest': '#e6eae3',
        }),
  };
}
