export type Release = { version: string; items: string[] };

/**
 * Release notes shown in Help → What's new, newest first. When you ship a new version, bump
 * `version` in package.json and add its entry here (a test checks that they match).
 */
export const releases: Release[] = [
  {
    version: '1.18.0',
    items: [
      'The version shows next to the logo in the sidebar.',
      "What's new in Help lists the notes for every release.",
    ],
  },
  {
    version: '1.17.1',
    items: [
      'Fix the hosted API crashing because of a missing `.js` import.',
      'Add a screenshot gallery and a Contributing section to the README; simpler AGENTS.md.',
    ],
  },
  {
    version: '1.17.0',
    items: [
      'Turnstile captcha for guest sign-in.',
      'Drafts follow you between cards and survive reloads.',
      'Plain-language error notices, and a model picker limited to models your key can use.',
      'Offline support, plus export of a selection and import into the open canvas.',
    ],
  },
  {
    version: '1.16.0',
    items: [
      'Start page, sample canvas, card strip and a quieter message bar.',
      'Canvas groups in the sidebar.',
      'Token island for branching conversations and a screen to pick a version on sync conflicts.',
    ],
  },
  {
    version: '1.15.0',
    items: [
      'Easier custom palettes, automatic provider switching and redesigned chat cards.',
      'Curved connectors, balanced branch fan, merge by marking cards and clearer disconnecting.',
    ],
  },
  {
    version: '1.14.0',
    items: [
      'Hosted mode on Vercel with Supabase accounts.',
      'Sign in with Google or GitHub, or continue as a guest, with an account panel.',
    ],
  },
  {
    version: '1.13.0',
    items: [
      'Material 3 Expressive redesign with a unified launcher and Living branches.',
      'Unified popups, theme swipe and smoother dragging.',
      'First-run spotlight tour with in-tour model setup.',
    ],
  },
  {
    version: '1.12.0',
    items: [
      'Block DNS rebinding and keep saved keys on their own endpoint.',
      'Material 3 design pass, one question per card, and merge-and-ask with a selection bar.',
      'Add the MIT license and an AI usage disclosure.',
    ],
  },
  {
    version: '1.11.0',
    items: [
      'Token usage island with provider-reported metrics and cost estimates.',
      'Connect dialog for explicit, cycle-checked card connections.',
      'More Gemini models and clearer local-server connection errors.',
      'README with screenshots, contributors and MIT license.',
    ],
  },
  {
    version: '1.10.1',
    items: [
      'Connections are automatic and start from the center of each card.',
      'Merge two selected cards into one new child that inherits both histories.',
      "Dropping a card near another card's right edge branches without hiding the new card.",
    ],
  },
  {
    version: '1.10.0',
    items: [
      'Models and Settings are independent windows: the first docks, others float, and one can snap to any half.',
      'Move, resize, pop out, dock and maximize windows with the keyboard or mouse; layout is saved per panel.',
      'Connections take the color of their conversation family.',
    ],
  },
  {
    version: '1.9.0',
    items: [
      'Material 3 Expressive motion for panels, menus, dropdowns, tools and the sidebar, with reduced-motion support.',
      '12 complete UI palettes and custom palette tuning.',
      'Latest-model recommendations with persistent custom model IDs and local provider logos.',
      'Window-centered search and icon-based canvas context menus.',
    ],
  },
  {
    version: '1.8.0',
    items: [
      'Workspace tools open in one docked panel beside the sidebar.',
      'Titleless cards with quiet, contextual actions.',
      'Explicit, cancellable model testing through server-held keys; no canvas content is sent.',
      'Canvas numbers and target-pinned delete confirmations.',
      'Ctrl/Command-drag selects a rectangle; Shift-click toggles.',
    ],
  },
  {
    version: '1.7.0',
    items: [
      'Model picker shows only configured providers and connected local Ollama, with five recent choices.',
      'Choose a model straight from the message bar.',
      'Public cloud model catalogs update without keys.',
      'Simpler Settings, plus a short Help guide with searchable keyboard shortcuts.',
      'Overlays coordinate with the minimap, composer and sidebar without resetting your view.',
    ],
  },
  {
    version: '1.6.0',
    items: [
      'Material workspace: neutral surfaces, local Roboto font, softer sage accents, prominent search, clearer canvas navigation and quieter cards.',
      'Fresh installs follow the system theme, and mobile opens a readable conversation.',
      'Add a focus action for the conversation view.',
      'Production starts the built Node server directly, with no `tsx` needed.',
      'Fix branches losing their source provider and model, and port reset values breaking exports and snapshots.',
      'Fix auto-layout re-walking merged ancestor paths, and make unknown API routes return a JSON 404.',
      'Installs work without native build tools.',
    ],
  },
];
