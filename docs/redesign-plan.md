# Branchboard design pass — "Living branches"

Status: **implemented, uncommitted** (2026-12-01). All four phases are in the working tree.
Diff: `~/Documents/branchboard-audit/redesign-2026-11-30/final.patch`; after screenshots:
`.../final/` (before: `audit1/`, `audit2/`). Not yet committed or pushed.

Audit screenshots (≈45 states: every menu, model picker, launcher, panels, dialogs,
drawing tools, token island, empty/error states, light/dark/phone):
`~/Documents/branchboard-audit/redesign-2026-11-30/audit1/` and `.../audit2/`.

## Starting state

- `main` at `4924b5e`. Two small fixes are **uncommitted** and should be folded in:
  - `src/workspace.css`: removed the docked panel's 1px right border (the "big line").
  - `src/components/ui.tsx` + `src/App.tsx`: `Menu` gained `above` (opens upward,
    measured); Workspace tools menu uses it so it no longer overlaps its button.
- Push directly to `main`, no PRs, only when the owner asks. Never print/commit
  `branchboard.providers.json` (holds a saved key; back up + checksum around e2e runs).
- Full gate: `npx tsc --noEmit -p .`, `npx prettier --check src tests`, `npm run build`,
  `npx vitest run` (269), `npx playwright test` (129, ~6 min). Stop dev servers first.

## Diagnosis — why it "feels off"

1. **Two palettes stitched together.** Primary is sage and text roles are already
   sage-tinted (`#C0C9C0`), but every surface is Gemini grey/blue
   (`src/theme.ts`: dark `#131314/#1b1b1e/#202124/#2b2c2f`, light `#f8fafd/#f1f4f9/#edf2f8`).
   M3 tints neutrals with the seed hue; here green accent clashes with grey-blue surfaces.
2. **Elevation order is broken.** Page → canvas → cards = menus = search bar (all
   `#202124`); the floating message bar and drawing toolbar are the darkest
   (`surface-container-lowest #0e0e0f`), so they read as holes, not raised surfaces.
3. **No hero.** The branch/edge structure — the product's identity — is thin and quiet
   while card chrome, toolbars and labels all compete at the same volume.
4. **Token soup.** 10 distinct radii on one screen (8/12/16/18/20/24/28/32/full/50%);
   sidebar text jumps 15/14/13/12px; 8px-radius outlined selects beside pill controls.

## Direction

Subject: a thinking canvas where AI conversations grow like a tree. Spend boldness on
**the branches**; keep everything else calm.

### Palette (sage-tinted neutrals, keep sage brand)

| Role (M3)                                | Dark      | Light     |
| ---------------------------------------- | --------- | --------- |
| Page `surface`                           | `#111411` | `#F7FBF4` |
| Canvas `surface-container-low`           | `#171A17` | `#F1F5EE` |
| Cards `surface-container`                | `#1D211D` | `#FFFFFF` |
| Floating bars `surface-container-high`   | `#242824` | `#EBEFE8` |
| Menus/popups `surface-container-highest` | `#2B302B` | `#E6EAE3` |
| Primary                                  | `#7FD3A0` | `#3D684B` |

Rule: page < canvas < cards < floating bars < popups (each step visibly lighter in dark,
with elevation shadow in light). Every built-in palette in `src/palettes.ts` needs tinted
neutrals from its own seed hue; keep contrast warnings working. Decide how saved custom
palettes adopt the new neutrals without silently recoloring saved choices.

Branches: keep the six family colors, thicker stroke; each card shows its family color as
a thin left edge so the tree reads at any zoom.

### Type

Google Sans Flex only. Five sizes: 12 / 14 / 16 / 22 / 32. Use variable width/weight for
hierarchy; one display moment (canvas title + empty-state greeting, heavier/condensed).
Replace monospace `kbd` everywhere with same-family key chips.

### Shape

Four radii: 8 chips · 12 fields and menu rows · 20 cards and popups · full for
buttons/bars. All selects become filled, rounded fields (folder filter, composer
destination, panel selects).

### Remove (templated tells)

ALL-CAPS tracked labels (Connect dialog); single accented word ("**Hello.**" in greeting);
" · " meta strings ("Original · Sage", "Live preview · unsaved", "… · 0 / 100",
"New conversation · no inherited context"); "Connect →" arrows; every connect target as
its own bordered mini-card.

## Phases

### Phase 1 — Foundation (~1–1.5 h) — do first, show before/after screenshots

- Sage-tinted neutral roles in `src/theme.ts` + `src/palettes.ts`; correct elevation order
  (message bar, board tools, view controls, token island, annotation toolbar →
  `surface-container-high`; popups via `src/popups.css` → `highest`).
- Collapse radii to the four tokens; collapse font sizes to the five-step scale.
- Filled rounded field style for all `select`/`input`; single focus treatment (no double
  ring).

### Phase 2 — Canvas (~1.5–2 h)

- Cards (`src/components/Nodes.tsx`): drop footer divider and the paired ⌄⌃ chevrons; model
  as one small chip; single collapse toggle; same label style for You/Assistant; message
  actions ≥32px (now 26px); family-color left edge.
- Notes: tint with their saved color (amber/sage/… currently invisible). Note format
  toolbar: one icon row shown on focus (now two cramped rows of 9px text).
- Floating bars share one height/shape/tone. Token island: one name, "Token usage"
  (currently "Linear Chat Token Growth" / "Token & Branch Analysis" / "Token Comparison").
- Careful: e2e tests click `.node-bottom-actions` at `{x:5,y:12}`; resize grips are 8px edges
  / 16px corners with `pointer-events:none` decorations — keep them clear of controls.

### Phase 3 — Chrome (~1.5–2 h)

- Sidebar: Projects and Favorites as normal nav rows; folder filter → chip row
  (All · Unfiled · ★); fix 25px-tall "Projects & folders" target.
- Phone: replace the 64px rail with a modal navigation drawer (title truncates to "Onboa…").
- Panel headers: one layout (today Settings/Help share the control row; Backups, Export,
  Import, Projects drop to a second row). Window chrome → close + one "⋯" menu. Align panel
  title with the app bar. Shorten paragraphs to one line. Models: Save before Test.
- Menus: icons in every menu (canvas right-click has none). Model picker: keyboard-active
  row = light tint, current selection = check mark (they currently look identical).
- Dialogs: Delete = filled error button, remove dark band behind actions; Connect dialog
  title truncates under its close button.
- Storage warning banner: proper M3 error banner above the canvas (now black bar with
  orange outline covering the composer).
- Launcher: strip Markdown from result snippets ("## Why branching he…"); "2 matches".

### Phase 4 — Copy, bugs, final pass (~1 h)

Bugs:

- Export panel: "Format" label overlaps its select.
- Edge "Connection context" popup shows "→ / Live upstream context" with empty card names
  and covers the card.
- Drawing toolbar does not close on Escape.
- Palette editor banner ("Live preview · unsaved" / "Revert preview") is an off-palette
  white pill with a black chip.
- Backups copy still mentions templates (removed feature).
- Composer copy "Multiple nodes selected — choose one destination. No broadcast." →
  plain language, e.g. "Pick one card to reply to."

Then: screenshot every surface (light/dark/phone), fix, re-screenshot; full test gate;
update `CHANGELOG.md`, `AGENTS.md` (palette/elevation/radius rules), commit when asked.

## Estimate

~5–7 hours of agent time total; risks are e2e tests tied to layout and custom-palette
migration.
