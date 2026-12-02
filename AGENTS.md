# BranchBoard: guide for coding agents

How to use this file: read **Golden rules**, **Commands** and **Project map** first. Then read only the section for the area you are changing. Rules use plain words: **must** and **never** are not optional.

## Golden rules

1. **Never add fake AI.** No placeholder answers, no fake controls, no hard-coded keys. Fake AI replies belong only in tests.
2. **Keep secrets on the server.** Never put a secret in the browser or in a `VITE_` variable. Never commit `.env`.
3. **Local mode must never depend on hosted code.** Hosted mode (Vercel + Supabase) is optional.
4. **Server imports end in `.js`.** Any server file reachable from `api/index.ts` must import like `from '../src/foo.js'`. A missing `.js` crashes the Vercel function with `ERR_MODULE_NOT_FOUND`. (`import type` lines are fine without it.)
5. **Do not edit `releases/` or `data/`.** `releases/` holds preserved old editions. `data/` is not app storage. Never silently rewrite old release files.
6. **Graph logic is pure.** Put pure graph functions in `src/graph.ts` and state changes in `src/store.ts`.
7. **Call `checkpoint()` once before a user change** (or at the start of a drag, resize or edit). Never call it for every pointer move, keystroke or streaming token.
8. **Follow MD3E strictly.** Use Material 3 Expressive guidelines and the tokens in `src/design.css`. Never invent a one-off value.
9. **Never overwrite saved user data silently.** Show a warning. Show quota errors.
10. **Test before saying done.** Run `npm run build`, `npm test` and `npm run test:e2e`. For UI work also do the screenshot check in **QA protocol**.
11. **Never claim a live paid-provider check** unless you used a real key and a real request.

## Commands

```sh
npm install
npm run dev          # Vite on port 3000 + API on PORT (3001 by default)
npm run build        # must pass with no TypeScript errors
npm start            # serves dist + API; run npm run build first
npm test             # Vitest
npm run test:e2e     # Playwright; needs Chromium installed
npm run format       # Prettier; skips releases/ and data/
```

- Playwright has two projects: `chromium` (local mode, port 3000) and `hosted` (a second Vite server on port 3100 with fake public Supabase values). `tests/e2e/hosted/fakeSupabase.ts` fakes Auth, PostgREST and `/api` inside the browser, so no real OAuth or network is used.
- Server auth is tested in `tests/hosted.test.ts` with locally signed JWTs.
- E2E AI answers are fixed route fixtures. HTTP tests check the real streaming protocol against a local fake provider.
- Keep `.env`, `node_modules`, `dist` and test output out of git. Respect `.gitignore`.
- After a hosted deploy, `/api/providers` must answer `401` with `{ "code": "signed_out" }`. A `500` means the function crashed (check the `.js` import rule).

## Two modes

|          | Local (default)             | Hosted                                                                                  |
| -------- | --------------------------- | --------------------------------------------------------------------------------------- |
| Start    | `npm run dev`, `npm start`  | `BRANCHBOARD_MODE=hosted` on the server and `VITE_BRANCHBOARD_MODE=hosted` in the build |
| Users    | One person, no accounts     | Google/GitHub sign-in, guests                                                           |
| Keys     | Local server file or `.env` | Encrypted per user in Supabase                                                          |
| Canvases | In the browser              | Synced per user                                                                         |

Deploy guide: `docs/deploy-vercel-supabase.md`.

## Stack

- React 19, strict TypeScript, Vite 7, Node.js 22.12+.
- `@xyflow/react` for canvas coordinates, dragging, selection, edges, resizing, grid and minimap.
- Zustand for workspace state, node actions, streaming state and undo/redo.
- Express 5 with native `fetch` and `AbortController` for streaming provider adapters. `tsx` runs TypeScript in development. esbuild bundles the production server. `concurrently` runs both dev processes.
- `react-markdown` + `remark-gfm` for answers (no raw HTML), Lucide icons, plain CSS, Google Sans Flex Variable (bundled locally) with Roboto Variable as fallback.
- Vitest for pure, store and HTTP tests. Playwright for real Chromium tests.

## Project map

```text
src/
  main.tsx              React entry and stylesheet imports
  App.tsx               Workspace shell, sidebar, canvas, tools, shortcuts, import/export
  types.ts              Message, NodeData, BoardNode and Board types
  graph.ts              Cycle checks, context traversal, coordinates, layout (pure)
  families.ts           Conversation families and edge colors
  theme.ts              Material color roles from the sage-green seed
  palettes.ts           Built-in and custom UI palettes
  store.ts              Workspace actions, history, generation, autosave, import checks
  composer.ts           Message-bar targets: new, chat, branch, merge-and-ask; drafts
  edgeGeometry.ts       Connection curves clipped to card borders
  search.ts             Local search over titles, messages and notes
  tokenComparison.ts    Token usage and branching-savings analysis
  mergeBasket.ts        Merge-by-marking state
  sampleCanvas.ts       The sample canvas
  releases.ts, releases.json, version.ts  What's new notes (generated from GitHub releases by scripts/fetch-releases.mjs); app version from package.json
  errorMessage.ts       Plain-language model errors
  connection.ts         Online/offline state
  modelGeneration.ts    Which models count as latest chat models
  workspacePanels.ts    Window registry, dock/snap/maximize, saved layout
  windowGeometry.ts     Pure window move/resize/snap math
  motion.ts             Motion tokens
  styles.css, material.css, workspace.css, motion.css, launcher.css, popups.css
  design.css            Design tokens and rules. Loads last.
  components/           Nodes, ChatContent, Settings, ui, Launcher, CenterEdge, MessageBar,
                        TokenComparison, ConnectModal, MergeBasket, CanvasGroups, ErrorNotice,
                        ConnectionNotice, ErrorPages, Tour, ...
  Hosted only:
  auth.ts, api.ts       Supabase session; apiFetch adds the access token
  sync.ts, syncCore.ts  Canvas sync; pure three-way reconcile
  hostedMode.ts         Build-time mode flags (public VITE_ values only)
  supabase.types.ts     Generated DB types (regenerate after migrations)
  components/SignIn.tsx, AccountMenu.tsx, AccountPanel.tsx
server/
  index.ts              Listener for npm run dev / npm start
  config.ts             Mode and options from the environment
  app.ts                createApp: config/chat API, security, auth guard, static files
  providers.ts          Provider adapters
  modelCatalog.ts       Public model catalog
  stream.ts             Shared UTF-8/SSE parser (also used by the browser)
  Hosted only:
  auth.ts               Supabase JWT check (JWKS) and Bearer parsing
  hosted.ts             Per-user key store, stream leases, Vercel hosts
  secrets.ts            AES-256-GCM sealing of provider keys
  egress.ts             Public-HTTPS endpoint guard (SSRF)
  rateLimit.ts          Per-IP and per-account request limits
api/index.ts            Vercel Function entry (same Express app in hosted mode)
supabase/migrations/    Hosted schema, RLS policies, lease function
vercel.json             Vite build, /api rewrite, function limits, region
tests/                  Vitest tests; tests/e2e/ Playwright; tests/e2e/hosted/ hosted project
scripts/                screenshot.mjs, sw.template.js, package-releases.py
docs/                   deploy-vercel-supabase.md, palette-sources.md, gallery.md, images/
```

## Code style

- Use typed React function components, hooks, ES modules and immutable state updates.
- Prettier (`npm run format`): two spaces, single quotes, semicolons, trailing commas, about 100 columns.
- TypeScript is strict and flags unused locals and parameters.
- IDs come from `crypto.randomUUID()`.

## Data model

- A node is `chat`, `note` or `group`. Its data always has title, color, messages and note.
- Group children are found through `parentId`. Group parents come before their children in the node array. Child positions are relative to the parent; use `absolutePosition` for world coordinates.
- Deleting a group deletes its descendants and their edges. Ungrouping keeps world positions.
- Import must remap **all** node, parent and edge IDs, so two copies never share a generation ID.
- Keep legacy data loading: groups, context lists, historical cutoffs, old title metadata, `portPositions` (validate and import them, ignore the geometry).
- Storage keys: workspace `branchboard.workspace.v1` (`{ boards, currentId, organization? }`), snapshots `branchboard.snapshots.v1`, windows `branchboard.windows.v1`, model recents `branchboard.model-preferences.v1`, added models `branchboard.added-models.v1`, appearance `branchboard.appearance.v1`, theme `branchboard.theme`, drafts `branchboard.drafts.v1`, tour `branchboard.tour`.
- Autosave is debounced 350 ms and flushed on `pagehide`.
- Board JSON export is `{ version: 1, board }`. Workspace backups also hold all boards, the organization and snapshots. Validate the whole import before changing state. App release versions are separate from backup versions.
- Number canvases by creation order before filtering. Never guess creation time from `updatedAt`.

## Canvas, cards and selection

- Selection: Ctrl/Command-drag draws a selection rectangle. Shift-click toggles one card. Never create containers from a selection. Persistent group creation and context-inspection UI do not exist; do not add them.
- Text in questions and answers (`.markdown`, also note previews) is `nodrag nopan` so a pointer drag selects and copies it. A card moves by the `.card-grip` move handle (bottom-right corner of its action row) or by any blank part of the card, after a 5px threshold. Put `nodrag` on controls and text only, not on the whole bottom-action padding. Resizing has its own round corner button: the bottom-right `.react-flow__resize-control.handle` of chat and note cards (always visible, styled in `src/design.css`; the other edges and corners show only on a selected card). Key `T` still turns on text selection mode, which also stops card dragging. Touch scrolling must keep working.
- New cards default to `CHAT_HEIGHT` (320px).
- Placement: trees grow downward and stay balanced. A branch's first child sits directly below its parent. Siblings then alternate right, left, right (`fanLane` in `store.ts`: lanes 0, +1, -1, +2, -2). A merged child sits below all its parents, centered between them. Never place a new card under an existing card.
- Reveal new cards with `historyTarget.reveal`: it pans the least needed and never changes zoom. Creating a card never refits the canvas, and an empty board is never auto-fitted when its first card appears.
- Canvas overlays use measured bounds. A visible minimap keeps at least 24px from the view controls. Composer, keyboard and sidebar changes never reset the viewport.
- Grid snapping and the minimap are optional toggles in the board tools and the command palette.
- Start page: a new workspace opens on one **empty** canvas "My first canvas". It shows the greeting "Ideas should not move in a straight line." and chips: Ask a question, Write a note, Import conversations, **Try a sample canvas**.
- Sample canvas (`src/sampleCanvas.ts`, `addSampleBoard`, search command "Create a sample canvas"): notes that explain themselves plus **empty** chat cards. It never contains invented AI answers.
- Playwright's dev server sets `VITE_E2E_LEGACY_WELCOME=1` so new workspaces start with an older three-card canvas (`src/legacyWelcome.ts`). Open `/?empty-start` to test the real start page. Never set that flag in builds.

### Chat cards

- One card holds one question. The question is the sticky header (`.card-question`, the `.message.user` element, with edit/delete/branch tools on hover). The answer follows as a document, with no "You"/"Assistant" labels or bubbles.
- The header condenses to two lines (14px) once the answer scrolls (`.messages[data-scrolled]`). Long questions clamp to four lines on unselected cards.
- Cards with several user turns keep the labelled thread layout.
- A streaming answer follows the reader only while they are at the bottom. When it finishes and the reader never scrolled, the card returns to the start of the answer.
- Answer markdown uses the card reading scale in `src/design.css` (`--card-body` 15px at 1.65, `--card-h1` 20px, `--card-h2` 18px, `--card-h3` 16px, `--card-code` 13px for code and tables; the question is 17px). Add new card text sizes there, not as one-off values. Copyable code blocks (`.code-block`, language label, Copy), scrolling tables (`.table-scroll`), a quote style.
- Keep these names stable (tests and export use them): `.message.user`, `.message.assistant`, `.markdown`, `.messages`, and the message-action names. Export hides `.code-copy` and `.node-bottom-actions`.
- Bottom row: model chip, then Copy answer and Regenerate (Retry after an error) in `.card-actions` (shown on hover, focus or selection, always on touch), then Collapse and More.
- Card strip (`.card-strip` in `Nodes.tsx`): "Root", "Depth N" or "Merge of N", a status ("Empty", "Waiting for an answer", "Generating", "Answered", "Failed"; `role="status"`), and the labelled buttons Branch and Merge (group "Card structure"). Branch is disabled while generating. `cardPosition` in `src/graph.ts` computes the label: question steps above the card count, notes do not, "Merge of N" needs two or more chat parents. Notes keep Merge in their footer.
- Chat cards show their conversation-family color as a 4px rail across the top, drawn as the card's own `background-image` so it follows the rounded corners. It comes from `nodeFamilyColors` at render time. Notes are tinted with their saved color.

### One question per card

- Once a chat card has a user turn (`isUsedConversation` in `src/composer.ts`), the composer says "Branching from". Sending creates a child with `branch()` that inherits the card's context. Branch creation and its first turn are one undo step.
- `generate(id, text)` refuses to add a question to a used card. Regenerate, edit and delete still work in place.
- A card whose last turn is an unanswered question blocks branching until it is regenerated, so two user turns are never sent in a row.
- Model choices for the next branch live in session-only `branchModels` (keyed by `draftKey`). They never relabel the parent.

## Connections and merging

- Connections form a **directed acyclic graph**. Every path that adds a connection, including imports, must reject self-links, duplicates and cycles.
- Context is read parent-first and visits shared ancestors once. Connected notes become explicit user context. A branch gets an edge, not a copy of its ancestor's messages.
- Ways to connect: branching, merging, import, dropping a dragged card within 35px of another card's right-edge center (this makes a fresh chat branch and puts the dragged card back; Shift-drag skips branching), and the card menu's connect dialog (`ConnectModal`, same DAG checks). Never add freehand drag-to-connect, visible ports or connection previews.
- Each non-group card has hidden source and target anchors at its exact center. Edges draw through the `center` edge type (`src/components/CenterEdge.tsx`, render only; stored edges keep their schema).
- Edge shape: a cubic bezier (`curvedEdge` in `src/edgeGeometry.ts`) between the midpoints of the two facing borders, chosen by the dominant direction between the cards. The arrowhead follows the end tangent and lands on the target border. Overlapping cards draw no line.
- Edge strokes: 2px, 2.75px on hover or when related, 3.25px when selected. No glow filter (it is slow while dragging).
- Edge color comes from the conversation family it feeds, including note inputs. Keep the six family colors readable in light and dark palettes.
- **Locked edges:** an edge into a card that already holds an assistant answer is locked (`isEdgeLocked` in `src/graph.ts`). `disconnect`, `edgesChange` and `removeSelected` must all refuse it. Empty cards and cards with an unanswered question can be disconnected. Hovering, focusing or selecting a line shows `.edge-control` at its middle (× disconnects, a lock explains why not). `ConnectModal` lists connections with the same rule. Removing a card still removes its edges.
- Merge by marking (`src/mergeBasket.ts`, `components/MergeBasket.tsx`): every card has a Merge button (`.card-merge`, `aria-pressed`) that marks it, or use "Mark for merge" in the card menu. A small overlay (`region` "Merge cards"; Escape or Cancel clears it) lists marked cards and confirms "Merge N cards" through `mergeCards(ids)`. That creates one new **empty** chat card centered below all of them, with N parent edges, in one undo step (title "Merge · A + B + C + N more").
  - Parents may be empty or unanswered. Groups cannot be merged. Nothing merges while an answer streams. The basket belongs to one canvas and drops deleted cards.
  - `mergeParents()` takes exactly two selected non-group cards (used by merge-and-ask and the selection bar). It wraps `mergeCards` and keeps combined parent-first context, stable model/family inheritance and one undo checkpoint.
- Merge-and-ask: if exactly two selected cards both have content (answered chats that are not awaiting an answer, or non-empty notes) and no stream is active, `composerTarget` returns `merge`. Sending creates the child with `mergeParents()` and sends one request there, in one undo step. Any other multi-selection keeps the rule "Pick one card to reply to."
- The selection bar (`NodeToolbar`, below the selection) offers Merge, Export and Delete.

## Message bar and drafts

- The message bar stays minimal: one routing row (intent icon, destination select, model selector, and a quiet "Sees N cards" / "No earlier context" chip from `contextCardCount` in `src/graph.ts`), the text field, and Send. Send's tooltip carries the Enter / Shift+Enter hint. Nothing may appear or disappear on focus, because the field width must not shift.
- `#composer-status` shows only exceptions (pick a destination, over budget, generating, unanswered question, provider setup). Explanations for new, branching and merging are screen-reader only.
- It reuses `ModelSelector` on desktop and mobile. A model change only affects the current destination, never discards drafts or sends anything, and rejects stale, ambiguous or streaming targets.
- Only configured and keyed providers (plus discovered local Ollama) appear as choices. Keep five recent provider/model pairs separate from workspace, history and backups. Remember the last choice for new conversations without changing existing chats. Per-canvas session overrides stay supported. Creating and sending is one undo step.
- Drafts follow the person (`carryDraft`, `pruneDrafts`, `loadDrafts` in `src/composer.ts`, plus the carry subscription in `src/store.ts`). They stay keyed by `draftKey(board, destination)`.
  - If the destination changes inside a canvas (select, Branch, new card, merge basket, undo) and the new destination has no draft, the text moves there and the old one becomes empty. A destination that already has a draft is never touched.
  - Choosing between several cards is neutral.
  - Sending turns carrying off (`suppressCarry`) so the sent text never follows the new card.
  - Drafts of deleted cards, merged pairs and deleted canvases are pruned.
  - Drafts live only on this device (`branchboard.drafts.v1`, stashed per account in `src/sync.ts` like the workspace). They never enter boards, backups, snapshots, undo or sync.
- Failed model calls never show raw provider text as the message. `friendlyError` (`src/errorMessage.ts`) sorts the stored `data.error` string into: budget, session, network, timeout, interrupted, quota, rate, auth, model, blocked, unknown. Each gets a plain title, a next step and an action. `ErrorNotice` shows it in the card and the message bar with Retry / Open Models, and the raw text behind a collapsed Details with Copy. `data.error` stays the raw string (saved boards and sync need that). Never put raw errors in a `title` tooltip. Keep `role="alert"` and the "Generation failed" dot label.

## Streaming and history

- A stream belongs to its **originating board and node**, even if the user switches canvases.
- Abort on stop or delete. Keep partial content. Report provider and transport errors. Never substitute fake content.
- Regenerate removes the last assistant reply and does not duplicate the user turn.
- Undo/redo is turned off during generation. Selection changes never enter history.
- Deleting an inactive board must keep the active board's history, viewport and streams, and clean only that board's session references. Confirmations pin their exact board, node or edge IDs.
- Canvas actions use a portaled context menu (right-click, Shift+F10 / ContextMenu, or touch long-press). Using an inactive canvas's menu never switches canvases or loses drafts, history or viewport. Favorite and group moves target the exact board ID. Deleting a canvas is immediate and never triggers the dirty-panel guard. Menus stay inside the viewport and restore keyboard focus.

## Canvas groups and favorites

- Groups work like browser tab groups (`components/CanvasGroups.tsx`). The sidebar lists ungrouped canvases first, then one section per group: a colored collapsible header (name chip, canvas count, chevron, actions button) with its canvases under an indented color edge.
- A group is a `WorkspaceFolder` with optional `color` (one of `FOLDER_COLORS`, least-used first) and `collapsed`. Validate both and carry them through backups, import remapping and hosted `workspace_meta`. Older data without them must load. Nested folders (`parentId`) still load and show flat with their path. There is no separate projects/folders panel.
- Create: the header "New group" button, the search command "New canvas group", or "New group…" in a canvas menu. It makes a group holding that canvas and starts an in-place rename (Enter saves, Escape cancels).
- Move canvases by dragging a row onto a group header (desktop) or the canvas menu "Move to group" (radio list with "No group"; the phone drawer uses the menu).
- The group menu renames, recolors and "Ungroup (keeps canvases)". Deleting a group never deletes canvases.
- Favorites are a star and sort first within their level.
- In the collapsed desktop rail only canvas numbers show, with the group color as an edge.

## Token island

- `components/TokenComparison.tsx` compares a linear chat with a branched one. It renders only when the canvas has a conversation tree that really branches (`branchingRoots` in `src/tokenComparison.ts`: a card with two or more follow-ups, or a card merging two or more conversations; linear chains and note-only links do not count).
- It analyzes the tree of the selected card, else the biggest tree (`analyzeTreeFromHead`). Selecting cards to merge or delete never shows it. It always starts as the small collapsed pill and hides while cards are marked for merge.
- Keep `.token-island`, `data-collapsed` and its region name.

## Selection export and import

- `selectionBoard(board, ids)` in `src/graph.ts` builds a normal board backup from chosen cards and only the edges between them. Orphaned group children get absolute positions, context include/exclude lists are filtered, annotations are dropped.
- Used by the selection bar's Export button and the search command "Export selection (JSON)". The card menu's "Select whole tree" (`treeNodeIds`: the undirected connected component) selects a whole tree.
- Choosing a board backup while a canvas is open shows `ImportBoardChoice`: "Add to this canvas" (`importIntoBoard`: fresh IDs via `copyBoard`, placed clear of existing cards with `freeSlot`, imported cards selected, one undo step) or "As a new canvas" (`importBoard`). Imports never merge by ID. Workspace backups still import all canvases directly.

## Models and providers

- Default cloud model updates use keyless public catalogs (`GET /api/models/catalog`). Fetch only fixed public URLs, with no credentials and no workspace data. Public IDs do not prove account access.
- A saved cloud key is also used only to **list** the models it can access (`GET /api/providers/:id/models`; a free call that sends no workspace data). It runs after a key is saved and every 15 minutes while the tab is visible (`useModelDiscovery`).
- The result (`modelDiscovery[id].accessible`, never saved) narrows the picker: the public latest list is intersected with it, the key's other chat models show under "Also available to your key", a selected model the key cannot use is labelled "Not available to your key", and if the check fails the public list shows with a note.
- `isChatModel` (`src/modelGeneration.ts`) removes embedding, speech, image and moderation IDs from provider lists on the server.
- Catalog cache version 2 (`branchboard.model-catalog.v2`) holds only latest chat generations chosen by the reviewed policy in `src/modelGeneration.ts`. Never trust or migrate the old ID-only cache. OpenRouter's native list must not bring back older or unreviewed IDs. Keep verified lists when a fetch fails. Keep selected, custom and default IDs separate. Local Ollama discovery stays installed-models-only.
- Listing models never proves quota. Only an explicit model test does.
- Model testing is explicit, model-ID-only and server-key-only. Reuse the production adapters with provider output caps, deadlines, character limits, disconnect cancellation, at most one test and the shared five-request limit. Never send board content, never auto-test public catalogs, never silently retry without a cap. Empty, interrupted or error output is not a pass. Tests use local HTTP upstreams, not paid keys.
- Saving a provider key calls `adoptConnectedProvider` in `src/store.ts`. If the message bar's choice has no key (pinned board choice, else latest recent, else OpenAI), new questions and still-empty chat cards switch to the new provider's default model, and a toast says so. Cards with messages and usable choices never change. Models lists connected providers (`ConnectedProviders` in `Settings.tsx`: status and default model; Manage opens that provider; keys are never shown).
- `ModelDropdown` is shared by cards, composer and provider settings. Use flat options with local `ProviderIcon` assets and fallbacks and accessible provider+ID labels (no provider headings, no remote SVGs). Manual IDs persist at `branchboard.added-models.v1`, separate from the five recents. Provider settings may pick unconfigured providers for setup, but generation selectors must still require connected, keyed or installed providers. Adding or selecting an ID never sends or tests anything. Keep normal Tab exit, combobox keys, first-Escape dismissal and mobile viewport bounds.

## Panels, windows, launcher and header

- Persistent panels mount in `WorkspacePanelHost` beside the sidebar. Models and Settings are independent: one docked panel, many floating panels, at most one snapped panel.
  - First open docks. Another open panel floats. Opening an open panel raises it. Docking swaps the previous docked panel to floating. Snapping releases the dock. Maximize fills the desk and releases the dock.
  - Snap left/right/top/bottom moves the canvas to the opposite half, never under the window.
  - Use the window registry, dirty-form navigation, target board/node/message IDs and stale-async guards.
  - The desktop canvas stays usable. Below 820px usable width, open panels become full-stage sheets and the workspace is inert, not unmounted. Opening or restoring panels never resets the viewport.
  - Keep focus and z-order, drag/resize bounds, 320x280 minimums and 44px controls.
  - Save only mode and last floating bounds per panel (`branchboard.windows.v1`). Never save open state, maximized state, drafts or keys.
  - Menus, model pickers, command palettes and confirmations are transient and sit above windows. Escape closes menus before their panel and restores focus. Use `IconButton` with accessible labels. Canvas shortcuts ignore panel controls.
  - Panel window controls: "Back to canvas" plus one "Window options" menu (maximize/restore, dock/pop out, snap halves).
- The launcher (`src/components/Launcher.tsx`; Ctrl/Command K or the header Search) is the one search entry for actions, canvases, cards and saved messages/notes. There is no separate history-search window.
  - It opens as an M3 docked search view anchored to the header search bar (`.header-search`, `placement="anchor"` on the transient Modal). The field covers the bar, the view is never wider than the bar (unless the bar is an icon), results drop below, a press outside closes it. A leading `>` shows only commands. "Search saved content" scopes it to messages and notes.
  - Keep the region name "Command palette", the combobox name "Search commands and nodes", and option names equal to the command labels. Content options never exactly match a command label. Search is memoized and reads only `boards` from the store.
- Header search centers on the full window using measured header/control bounds, including while the sidebar resizes. Shrink it symmetrically or use the compact control when space runs out. Never overlap controls or reset the canvas. Keep the "Search" accessible name. Capture the panel opener's focus before the host makes the workspace inert, and restore it afterward without stealing focus from a new panel or command target.
- Settings and Help: readable hierarchy, progressive details, keyboard-accessible disclosures and tabs; keep real actions and focus restoration.
- Palettes (`src/palettes.ts`): apply all semantic surface, text and accent roles, not just a seed. Built-ins are `layered` (`layeredSurfaces` derives the five elevation steps). Custom palettes keep the original surface mapping unless `layered` is set (new copies set it; the editor has a "Layered surfaces" toggle). Gemini, ChatGPT and Claude carry hand-tuned `roles` (real tonal containers, per-product surface steps, brand secondary/tertiary colors) that replace the derived ones in `paletteTokens`; `tests/tunedPalettes.test.ts` checks every pair for contrast, so keep it passing when you change a color. Built-ins are read-only. Edits stay in memory until Save, with dirty-navigation and discard restoration. Validate color-only data, keep unreadable storage, show quota errors and contrast warnings, never recolor saved card data. Attribution is in `docs/palette-sources.md`.
- Custom palettes are discoverable in four places: Settings → Appearance ("Create your own palette" plus a one-line invitation), the search command "Create a color palette" (`requestPaletteEditor` in `PaletteSettings.tsx`), Tips & shortcuts section 08, and the tour's "Make it yours" step before Models.

## Design

Follow the **Material 3 Expressive (MD3E) guidelines strictly** for every visual, layout and motion decision. When unsure, check the official guidelines instead of guessing. Take colors, shapes, type and motion from the tokens in `src/design.css` and `src/motion.ts`, never one-off values. Honor reduced motion.

## Versions and releases

- The app version is `version` in `package.json` (`src/version.ts` reads it). The sidebar shows it next to the logo (`.version-link`); clicking it opens Help on the "What's new" tab.
- Versions are `Major.minor.bugfix`, three whole numbers (1.10.0 is newer than 1.9.0). Releases on GitHub use the tag as the plain title (`v1.18.0`), with short bullet notes only (each at most two sentences, no mention of removed features).
- "What's new" is **generated**, never hand-written: `scripts/fetch-releases.mjs` reads the public GitHub releases and writes `src/releases.json` before every build (`npm run build` and the Vercel `buildCommand`). If GitHub is unreachable it keeps the saved copy. Never edit `src/releases.json` by hand. Run `npm run releases` to refresh it locally.
- To ship a release, in this order: bump `package.json`, commit and push, create the GitHub release (`gh release create vX.Y.Z --title vX.Y.Z --notes "- ..."`), then deploy (`npx vercel deploy --prod --yes`). The deploy must come after the release or the new notes will not show.
- Direct pushes to `main`, no pull requests. No Claude attribution lines in commits or releases.

## First-run tour, offline and error pages

- Tour (`src/tour.ts` steps and placement, `src/components/Tour.tsx`, `src/tour.css`): it spotlights live UI by selector. Keep those selectors stable or update the steps. A step whose target is missing is skipped.
  - It is modal (traps Tab, silences app shortcuts) except in setup mode, where "Connect a model" lifts the dimming, opens Models and waits for a configured provider before resuming.
  - Finishing or skipping stores `branchboard.tour = done` (unreadable storage counts as seen).
  - Playwright's default `storageState` pre-marks it as seen. Only `tests/e2e/tour.spec.ts` starts fresh. Custom contexts and scripts must set the key themselves.
- Offline: `src/connection.ts` (`useConnection`, from `navigator.onLine` and online/offline events) drives `components/ConnectionNotice.tsx`, a slim `role="status"` banner across the top of `.canvas-area` ("You're offline. Your canvases are saved on this device." and, for 3.5 s, "Back online. Syncing your changes…"). While it shows, `body[data-offline]` moves the board tools, token pill and annotation panel down by its height.
  - A failed chat request while offline counts as a network problem in `friendlyError`. Background model checks pause offline.
  - The production build writes `dist/sw.js` (template `scripts/sw.template.js`, filled with the hashed asset list by the `offlineShell` plugin in `vite.config.ts`, registered in `src/main.tsx` in production only). It caches the app shell, serves navigations network-first with the cached `index.html` as the offline fallback, and handles only same-origin GETs. So `/api` and other origins (Supabase, providers) always use the network, and no account data or answers are cached. `vercel.json` serves `/sw.js` with `Cache-Control: no-cache`.
  - Hosted `startSync` opens the device's own copy when the first sync fails offline, and syncs on the `online` event.
- Error pages: the server sends every path to the SPA. `App.tsx` answers `/` and shows `NotFound` for anything else. `AppErrorBoundary` (`components/ErrorPages.tsx`, wrapped in `main.tsx`) replaces a render crash with a recovery page that can download the raw saved workspace. `public/500.html` is Vercel's static platform-error page (no scripts, no remote assets). `?crash-test` throws only when the build sets `VITE_E2E_CRASH_HOOK=1` (Playwright's hosted server).

## Local server and security

- Credentials stay on the server.
  - `GET /api/config` returns public provider config, status and model IDs, never keys.
  - `POST /api/config` takes a validated provider patch (and legacy `{ apiKey }`), saved atomically with owner-only permissions.
  - `POST /api/chat` takes `{ provider, model, messages }`. Endpoint URLs come only from validated server config. The response is SSE JSON events: `{ token }`, `{ done: true }` or `{ error }`.
  - Unknown API routes return JSON 404, not the SPA.
- Never enable permissive CORS. Keep same-origin checks, body and message limits, concurrent-stream limits, timeouts and disconnect cancellation. The server is local-only by default.
- The dev API proxy must keep the browser's Host (`changeOrigin: false`) so settings and chat POSTs pass the same-origin check. Test the real Vite proxy, not only direct API calls.

## Hosted mode

Hosted mode is `createApp({ hosted })`, wired from the environment in `server/config.ts`, with the Vercel entry `api/index.ts`.

- **Auth:** every `/api/*` route needs `Authorization: Bearer <Supabase access token>`, checked locally against the project JWKS (`server/auth.ts`: issuer `<SUPABASE_URL>/auth/v1`, audience `authenticated`, ES256/RS256, no anonymous users).
  - Missing token → 401 `{ code: 'signed_out' }`. Invalid or expired → 401 `{ code: 'expired' }`.
  - Other 401s (provider not configured) have no `code`. The browser (`apiFetch` in `src/api.ts`) signs out only on a coded 401. Every browser call to `/api` goes through `apiFetch`.
- **Keys:** provider settings load per request from the user's `provider_credentials` rows through a Supabase client carrying **the user's token**, so row-level security is the isolation. No service-role key is used for this. Keys are sealed with AES-256-GCM (`server/secrets.ts`, `BRANCHBOARD_ENCRYPTION_KEY`, AAD `<user_id>:<provider>`) and never leave the server. Preview and production share one database, so they must share one encryption key.
- **SSRF:** Ollama and `/api/providers/ollama/test` are unavailable (404; the provider is `localOnly` and hidden in the UI). Built-in providers are pinned to official endpoints. `custom` and `ollama_cloud` endpoints must be public HTTPS (`server/egress.ts`), checked on save and before every request. Hosted fetches refuse redirects.
- **Hosts:** the allowlist is loopback + `BRANCHBOARD_ALLOWED_HOSTS` + this deployment's `VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_BRANCH_URL` and `VERCEL_URL`. Never allow a `*.vercel.app` suffix.
- **Stream limits:** `acquire_stream_lease` allows 5 running requests per user and at most one model test, across serverless instances. Release each lease from `waitUntil` (`@vercel/functions`) when the response closes or finishes, because work after a response is lost on Vercel. Leases also expire after timeout + 30 s. Chat timeout is 180 s (fits Vercel Hobby's 300 s `maxDuration`). `supportsCancellation` lets a browser disconnect abort the upstream request.
- **Database:** the schema lives in `supabase/migrations/` (apply in order; regenerate `src/supabase.types.ts` after each). Every table has RLS with `to authenticated` policies like `(select auth.uid()) = user_id`, and nothing is granted to `anon`. Functions pin `search_path = ''`. Run the Supabase security and performance advisors after every migration.
- **Canvas sync** (`src/sync.ts`, pure logic in `src/syncCore.ts`):
  - The browser keeps its local copy and syncs boards per row with a revision check. When both sides changed, the server version keeps its place and the local one becomes a "conflict copy". The screen after sign-in lets the person pick a version.
  - Organization and current canvas are last-writer-wins in `workspace_meta`. Selection and drag state are not synced. Snapshots stay per device.
  - `branchboard.sync.v1` records which account owns the local copy. When another account signs in on the same browser, the previous owner's workspace, sync record and snapshots move to `<key>:<user id>` and the page reloads. They come back when that owner signs in again and are never uploaded to or shown in another account.
  - Sign-out syncs, warns about unsynced changes, stops autosave, sets the account's snapshots aside the same way and clears the workspace copy.
- **Sign-in UI:** `components/SignIn.tsx` is the full sign-in page: Google/GitHub, plain error messages (`authMessage` in `src/auth.ts`), Cloudflare Turnstile for guests, and "Continue without an account". `components/AccountMenu.tsx` (header avatar, far right of `.header-right`) opens `components/AccountPanel.tsx` (`Modal kind="account"`): profile, linked sign-in methods (link/unlink via manual linking), export (the normal workspace backup, never keys), sign out everywhere, delete account (typed confirmation → `DELETE /api/account`). OAuth providers are listed once in `src/auth.ts` (`oauthProviders`). The tour starts after sign-in.
- **Guests** are Supabase anonymous users (`is_anonymous` claim). They may save encrypted keys and stream, but restrictive RLS refuses their `boards` and `workspace_meta` writes, so guest canvases stay on the device (`startGuest` in `src/sync.ts` marks the local copy `guest`). Upgrading (link a provider, or add an email) keeps the same user ID, so the next sync uploads the device's canvases. A guest who signs in to a different existing account is asked before their canvases are added. `public.delete_idle_guests()` (security definer, callable only by pg_cron) deletes guests idle for 30 days, nightly. The header shows "Sign in to sync" for guests.
- **Abuse limits:** two layers, and the database layer is the one that counts because the Supabase REST endpoint accepts direct writes that never touch Express.
  - Database (`supabase/migrations/*_abuse_limits.sql`, triggers raise SQLSTATE `54000`): at most 100 boards and 25 MB (`pg_column_size`) of board data per user (`board_limit`, `storage_limit`), 6000 writes per user per hour across boards, workspace and credentials (`write_limit`, counted in `private.write_counters`, a schema the REST API cannot reach), and 20 lease rows per user, none longer than 16 minutes. `src/sync.ts` turns these into plain messages and keeps refused boards on the device. If you change a number, change the migration, `MAX_SYNCED_BOARDS`/`MAX_SYNCED_MB` in `src/sync.ts`, and this line.
  - API (`server/rateLimit.ts`, wired in `server/app.ts`): per-IP flood guard before tokens are verified, per-account limit for every `/api` call, and tighter per-account limits for chat, model tests, config saves, model discovery and account deletion. Answers 429 `{ code: 'rate_limited' }` with `Retry-After`. In-memory, so per serverless instance and best effort. Local mode has none. New expensive routes must get a `throttle(...)`.
  - Sign-up flooding is stopped by Supabase Auth, not by this code: keep Turnstile captcha, anonymous sign-in and sign-up rate limits on in the Supabase dashboard (see the deploy guide).
- **Delete account:** `DELETE /api/account` deletes only the verified caller through the Supabase admin API with `SUPABASE_SECRET_KEY` (`sb_secret_…`, server env only, its only use). Without it the route answers 503. Deleting cascades to every row of that user. The browser then removes the account's local copies (`forgetAccountOnDevice`).

## QA protocol

After implementing any feature:

1. Run the screenshot script: `scripts/screenshot.mjs` (the dev server must be running).
2. Look at the output images.
3. Fix visual problems and controls that do nothing.
4. Take screenshots again to check.

Do **not** call a feature done until the screenshots look right.

## Before you say you are done

- [ ] Shipping a release: bump `version` in `package.json`, commit, create the GitHub release (title = tag, short "- " bullets), then deploy. Help → What's new is generated from the GitHub releases at build time (`scripts/fetch-releases.mjs`); never hand-edit `src/releases.json`.
- [ ] `npm run build` passes with no TypeScript errors.
- [ ] `npm test` passes.
- [ ] `npm run test:e2e` passes (graph, saving, streaming or interaction changes always need it).
- [ ] New server imports end in `.js`.
- [ ] No secrets, `.env` files or test output are staged.
- [ ] For UI changes: you looked at fresh screenshots.
