# Changelog

Notable changes, newest first. See the [release catalog](releases/README.md) for
artifacts, provenance and verification. Early entries were reconstructed from preserved
sources; original v1.1–v1.5 release dates are unknown.

## Unreleased

- You can export just the cards you selected (Export in the selection bar, or "Export selection
  (JSON)" in search). "Select whole tree" on a card menu selects everything connected to it. When
  you import a board backup into an open canvas you now choose "Add to this canvas" (placed clear
  of existing cards, one undo step) or "As a new canvas".
- BranchBoard now tells you when you are offline (and when you are back) and still opens from your
  device after a reload. Signed-in accounts open their local canvases offline and sync when the
  connection returns.
- The model picker now offers only models your saved API key can use (embedding, speech and image
  models are filtered out). Models the key can use but that are not the latest appear under "Also
  available to your key"; if the check fails the public list is shown with a note.
- Failed model calls show a plain sentence and a next step (Retry, Open Models) in the card and the
  message bar. The provider's own text moved behind a collapsed Details with a Copy button.
- A half-written message now follows you: when Branch or picking another card changes where it will
  go, the text moves along unless that card already has its own draft. Drafts also survive a reload
  on this device.
- Sync conflicts now open a screen after sign-in listing each canvas changed on two devices, with
  Use this device, Use other device and Keep both. Empty canvases no longer create conflict copies.
- Phone layout: a small token pill beside the board tools that opens as a sheet, a one-row message
  bar routing line, and canvas rows that stay inside the sidebar.
- The Token usage island is back to its purpose, comparing linear and branched chats: it only
  appears on canvases with a conversation that branches or merges, and shows that conversation's
  savings.
- Projects and folders are now colour-coded groups in the sidebar, like browser tab groups.
  Make one with the new-group button (it takes the open canvas), name it in place, click its
  header to collapse it, and drag canvases onto it or use "Move to group". Your existing
  folders appear as groups.
- The message bar is quieter: a single context line shows where your message goes, which model
  answers, and how many cards it will see ("Sees 3 cards"). Explanations appear only when
  something needs your attention.
- Cards open with a strip taken from the first BranchBoard: where the card sits ("Root",
  "Depth 2" or "Merge of 3"), what state it is in, and clearly labelled Branch and Merge buttons.
  The thin coloured line on each card's side is now a rail along its top that follows the
  rounded corners.
- A new start page, taken from the first BranchBoard: "Ideas should not move in a straight line."
  New workspaces open on an empty canvas, and a new "Try a sample canvas" button (also in search)
  makes a canvas of notes and empty cards that shows notes as context, branching, merging three
  cards into one, and a far-away connection.
- Disconnecting cards is clearer: hover a connection and press × to remove it. Once the card a
  connection feeds has an answer, the connection is locked (the answer was already built from it),
  and the lock says so.
- Merging is simpler: every card has a Merge button. Mark any number of cards, check them in a
  small overlay, and confirm to get one new empty card that sees all of them.
- Branches fan out evenly: the first follow-up sits under its card, and the next ones alternate to
  the right and left, so trees stay centered instead of drifting to one side.
- Connections between cards are smooth curves again (like the first BranchBoard) and thinner:
  they leave the facing sides of two cards as gentle S-curves, with the arrowhead landing on the
  border.
- Chat cards are easier to work with. The question is now the card's header and stays in view
  as the answer scrolls (it condenses to two lines, like a collapsing app bar), so you can tell
  what every card is about at a glance. The answer reads like a document: no "You" and
  "Assistant" labels, headings that fit the card, a light table that scrolls sideways, and code
  blocks with a language label and a Copy button. Copy answer, Regenerate and Branch are icon
  buttons beside the model, and a finished answer opens at its beginning.
- Saving an API key now switches new questions and empty cards to that provider when the
  current one has no key, and Models shows a "Connected" list of the providers that can answer.
  Keys are never shown.
- Custom color palettes are easy to find: a "Create your own palette" button in Settings, a
  "Create a color palette" search command, a Tips & shortcuts entry and a tour step.
- A complete sign-in page: Google or GitHub, with plain-language errors.
- Use BranchBoard without an account: "Continue without an account" starts a guest session.
  Guests keep canvases on their device and can save keys; "Sign in to sync" upgrades the same
  guest to a full account (keys kept, canvases uploaded). Idle guests are removed after 30 days.
- Account panel (avatar → Account): profile, linked sign-in methods (link Google or GitHub), export your data, sign out everywhere, and delete your account.
- Fallback pages: a 404 page for unknown links, a recovery page instead of a blank screen if the
  app crashes (with a download of this device's canvases), and a static server-error page.
- Hosted mode: BranchBoard can run on Vercel with Supabase accounts. Sign in with Google or
  GitHub (more OAuth providers are one line in `src/auth.ts`); signed-out visitors see only
  the sign-in screen. The header shows an account menu with your email, sync status and
  Sign out. Loading, sign-in error and session-expired states are covered.
- Hosted provider keys are per user, stored in Supabase as AES-256-GCM ciphertext bound to
  the user and provider; the encryption key exists only in the server environment, and keys
  are never returned to the browser. Every `/api/*` route verifies the Supabase session
  (JWT against the project's JWKS) and answers 401 when signed out. Concurrent-stream limits
  are per user and hold across serverless instances.
- Hosted canvases sync to your account with a revision check: an edit made on two devices at
  once keeps both versions (the local one as a "conflict copy"). Snapshots stay per device.
- Hosted safety: Ollama (localhost) is unavailable, built-in providers always use their
  official endpoints, custom endpoints must be public HTTPS (private, loopback and link-local
  addresses are blocked, redirects refused), and the host allowlist adds only this
  deployment's Vercel URLs.
- Local mode (`npm run dev`, `npm start`) is unchanged and remains the default; hosted mode
  is opt-in with `BRANCHBOARD_MODE=hosted`. Deploy runbook: `docs/deploy-vercel-supabase.md`.
- First-run tour. The first launch dims the screen and walks through the sidebar, search,
  canvas, board tools, message bar, view controls, Models and Tips & shortcuts, one
  highlighted area at a time. With no model connected, the Models step offers "Connect a
  model": the dimming lifts, the Models panel opens, and the tour resumes on its own once a
  key is saved. Replay it from Tips & shortcuts or with "Take the tour" in search.
- "Living branches" design pass. Surfaces are tinted with the sage seed instead of neutral
  grey-blue, and elevation always reads page < canvas < cards < floating bars < popups. Every
  built-in palette derives the same five steps from its own colours; custom palettes saved
  earlier keep their original surface mapping until "Layered surfaces" is turned on in the
  palette editor, so no saved choice is recoloured silently.
- One shape scale (8 chips, 12 fields and menu rows, 20 cards and popups, full for buttons and
  bars) and one type scale (12 / 14 / 16 / 22 / 32). Selects are filled, rounded fields,
  focus shows one ring, and key hints use the UI font instead of monospace.
- The tree is the hero: thicker branch lines, and each conversation card shows its family
  colour as a thin left edge. Card footers lose their divider and paired chevrons: the model
  is one small chip beside a single collapse toggle. You and Assistant share one label style,
  and message actions are 32px targets.
- Notes are tinted with their saved colour, and note formatting is one row of icon buttons.
- The token island has one name, "Token usage". Floating bars share one tone and shape.
- Sidebar: Projects & folders is a normal row, with All / Unfiled / Favorites filter chips
  (the folder select appears once folders exist). On phones the 64px rail is replaced by a
  modal navigation drawer, so the canvas title has room.
- Panels share one 64px header aligned with the app bar; window controls are a close button
  and one "Window options" menu (maximize, dock / pop out, snap). Panel copy is shorter, and
  Models shows Save before Test.
- Every menu has icons. In the model picker the keyboard-active row is a light tint and the
  current model is marked with a check, so they no longer look the same.
- Dialogs: destructive actions are filled error buttons with no band behind them; the
  Connect dialog uses plain rows and sentence-case labels, and long titles truncate.
- Storage problems show as an error banner above the canvas instead of over the composer.
- Launcher results show plain text instead of Markdown syntax.
- Fixes: the Export panel's Format label no longer overlaps its select; the connection
  popup shows card names and sits above the composer instead of over cards; Escape closes the
  drawing toolbar once nothing is in progress; the palette preview banner follows the palette;
  the composer asks "Pick one card to reply to." when
  several are selected.
- Redesign in Material 3 Expressive with a Gemini-like feel: Google Sans Flex (bundled),
  M3 shape, elevation, state and type tokens, a pill composer with the text field first and a
  strong send button, prompt bubbles and an assistant marker in cards, M3 floating toolbars,
  a primary-colour ring on streaming cards and an empty-canvas greeting with assist chips. The
  logo keeps its sage identity on every palette; sage remains the default palette.
- One launcher replaces the command palette and the saved-content search window: actions,
  canvases, cards and messages/notes in one list. It expands out of the header search bar as
  an M3 docked search view no wider than the bar (the field keeps the bar's place, results
  drop below, a press outside or Ctrl / ⌘ K closes it); `>` narrows to commands.
- Menus, the model picker, the launcher and dialogs share one popup style. Pressing the
  control that opened a menu or sidebar panel again closes it.
- Theme changes swipe across the screen. Dark-mode cards
  and the launcher use the same tone as the search bar instead of a lighter one.
- Resizing uses wide edge grips with a hover pill and rounded corner brackets instead of
  small corner squares.
- Smoother dragging: cards, the message bar and the token island no longer re-render on
  every drag frame.
- Tips & shortcuts has a fuller Getting started guide and a section on reporting bugs and
  contributing on GitHub.
- New branches and merged cards take the next free slot in their row instead of being pushed
  behind another card.

- Merge-and-ask: with two answered cards (or a note and a card) selected, the message bar
  shows **Merging 2 cards** and one send creates the shared card below them and asks there.
- Labelled selection bar (Merge, Delete) under multi-card selections; the token island now
  always starts as a compact pill.
- No more view jumps: new cards pan into view only when needed and never change the zoom.
- Trees grow downward: follow-ups sit below their card, siblings fan out to the right and
  merged cards sit below both parents.

- One question per card: with an answered card selected, the message bar shows
  **Branching from** and sending creates a linked child card instead of appending a turn.
  Unanswered cards must be regenerated before branching.
- Connections are now aimed centre to centre, drawn only between the two card borders.
- Motion coverage: board crossfade, connection fade-in, message entrance, streaming outline
  and placeholder pulse, card hover lift, toast, composer and token-island transitions.
- Material 3 design pass, DNS-rebinding protection and the MIT `LICENSE.md` (see git log).

## 1.11.0 — 2026-10-30

- Added comprehensive Product Requirements Document (`PRD.md`) with algorithmic flowcharts.
- Added token comparison stats island and node interconnection modal.
- Updated AI provider configurations, error diagnostics for local server availability, and model choices.
- Added dual light/dark desktop workspace preview screenshot to documentation.

## 1.10.1 — 2026-10-26

- Replaced visible connection ports and freehand link drawing with one hidden source
  origin at each card's exact center. Edges now emerge from that shared origin and are
  created only by branching, imports, merging or dropping a card near another card's
  right edge. Legacy `portPositions` imports remain readable but no longer affect layout.
- Added **Merge selected parents**: select exactly two non-group cards to create a blank
  shared chat child beside them with two parent edges. The child inherits both parent
  histories as context, deduplicates shared ancestors, inherits a stable model and
  family color, and restores in one undo step. Available in the command palette, node
  menu and conditional board toolbar; blocked for groups, invalid selections and busy
  generations.
- Kept family-colored 3px paths, arrowheads and selected-edge weight/glow. Automatic
  drag-drop branches now avoid overlapping existing cards so the new branch remains
  visible and selectable.

## 1.10.0 — 2026-10-26

- Added independent Models and Settings windows with one docked panel, multiple floating
  panels, at most one snapped panel, dock swapping, maximize/restore and focus/z-order.
- Added Windows-style edge snapping to all four halves. The canvas now always moves to
  the opposite half, including vertical top/bottom splits and snapping from a docked
  panel. Snap previews sit above the dragged window and dragging directly to an edge works.
- Added direct move, corner/edge resize and keyboard window control: Arrow moves,
  Shift+Arrow resizes, Alt+Arrow snaps and Enter maximizes or restores. Minimum window
  and canvas sizes remain bounded to the measured workspace.
- Persisted only each panel's mode and last floating bounds at
  `branchboard.windows.v1`; open panels, drafts, keys and maximized state are not saved.
  Added **Reset window layout** to Settings.
- Made every dockable surface movable, including Models, Settings, Help, Library,
  Backups, import/export, history, message editing and annotation layers. Command
  palettes and confirmations remain transient overlays.
- Added narrow full-stage sheets with an inert canvas below 820px usable workspace width,
  focus restoration, dirty-form guards and preserved drafts.
- Improved node connections: edges and ports now inherit conversation-family colors,
  use heavier rounded paths and family-colored arrowheads. Selected edges stay in their
  family color with a distinct weight and glow instead of switching to a generic accent.
- Fixed canvas placement under snapped panels, missing vertical snapping, resize-handle
  hit testing, stale keyboard window geometry, transient focus races and panel/header
  surface mismatches.

## 1.9.0 — 2026-10-26

- Adopted Material 3 Expressive motion: published spatial curves at 350/500/650 ms for
  geometry and effects curves at 150/200/300 ms for opacity and color, applied to
  panels, menus, dropdowns, toolbar reveals, the sidebar and node feedback.
- Kept closing UI inert, preserved focus and drafts, prevented discarded-form revival,
  and cancelled explicit model tests before their panel's visual exit finishes.
- Replaced sidebar Favorite/Delete buttons with an icon-based canvas context menu for
  favorites, project moves and confirmed deletion; supports keyboard and touch.
- Kept collapsed canvas numbers centered without horizontal scrolling or overlapping controls.
- Centered workspace search on the window, adapting to sidebar motion, open panels and
  narrow layouts; restored opener focus after closing full-view panels.
- Added 12 complete UI palettes and named custom palettes with live preview, light/dark
  tuning, contrast warnings, reset controls and safe local persistence.
- Limited automatic model suggestions to the latest known generation per supported
  family; retained saved selections and persistent exact-ID additions separately.
- Unified model dropdowns across settings, cards and the message bar; replaced provider
  headings with local accent-tinted logos and fallback icons.
- Improved appearance-label spacing, keyboard/mobile selection and unsaved-preview handling.
- Unified Settings header and action backgrounds with the panel instead of separate gray blocks.

## 1.8.0 — 2026-10-24

- Added docked workspace panels, draft-safe navigation and integrated confirmations.
- Simplified cards, creation tools and canvas navigation; removed Inspector and
  persistent group-creation controls while preserving legacy data.
- Added explicit, bounded and cancellable model testing without canvas content.
- Made Ctrl/Command-drag rectangle-only; preserved active work when deleting other canvases.
- Fixed annotation completion, exported Markdown tables, selection and mobile spacing.

## Historical cleanup editions — 2026-10-24

**1.1.2, 1.2.2, 1.3.2, 1.4.2, 1.5.2, 1.6.1, 1.7.1**

- Removed Inspector and group-creation entry points; standardized rectangle selection.
- Preserved each edition's feature set, legacy groups and inherited context without
  backporting the docked redesign. Original artifacts and tags remain unchanged.

## 1.7.0 — 2026-10-23

- Added keyless public model catalogs, offline caching and five persistent recent choices.
- Shared the model picker with the message bar; simplified Settings and Help.
- Improved responsive overlays, minimap clearance, sidebar targets and canvas corners.
- Fixed development-proxy key saves and wrapped composer drafts; hardened release verification.

## 1.6.0 — 2026-10-22

- Introduced Material surfaces, local Roboto, system theme defaults and readable mobile views.
- Added Focus conversation and standalone production-server builds.
- Fixed port serialization, branch routing, auto-layout, API 404s and install/build blockers.
- Added verified source/runtime packages, inventories and preserved release provenance.

## Historical Material refreshes — 2026-10-22

**1.1.1, 1.2.1, 1.3.1, 1.4.1, 1.5.1**

- Refreshed the corresponding v1.1–v1.5 snapshots with Material styling, clearer
  navigation, mobile fitting and standalone production servers.
- Simplified early prototypes to two starter cards; retained later feature sets.
- Fixed port resets, shared-ancestor layout and unknown API responses without rewriting originals.

## v1.5 — Forest workspace

- Added a unified, zoom-independent message bar with separate session drafts.
- Introduced charcoal/sage styling, an icon rail, quick creation and cross-canvas copy/paste.
- Added automatic provider discovery, exact model IDs and refresh/error controls.
- Improved card dragging, native text selection, edge actions and saved viewports;
  fixed cancellation accidentally submitting drafts.

## v1.4 — Canvas tools and recovery

- Added historical-turn branching, workspace backups and named manual snapshots.
- Added rich Markdown editing, interactive checklists, automatic sizing and collision handling.
- Added drawings, shapes, annotation layers and PNG/PDF canvas export.
- Added conversation imports, projects/folders, reusable templates and favorites.
- Added Ollama Cloud and provider setup guides; improved validation and mobile dialogs.

## v1.3 — History and search

- Added saved-message editing/deletion with confirmation, persistence and undo.
- Added cross-canvas content search with keyboard navigation and matching-turn focus.
- Guarded history changes during generation and rejected duplicate imported message IDs.

## v1.2 — Context controls

- Added source inclusion/exclusion, ordered context previews and estimated input budgets.
- Added heuristic token estimates, animated sidebar transitions and consistent rounded surfaces.

## v1.1 — First recoverable implementation

- Introduced connected chat/note/group cards, branching, merged context and streaming AI.
- Added multi-provider routing, server-held credentials, model discovery and cancellation.
- Added multiple canvases, autosave, undo/redo, JSON backups and Markdown export.
- Included canvas navigation, movable ports, themes, responsive controls and automated QA.

## v1.0 — Unavailable

The preserved snapshot is empty; its implementation and original release date cannot
be established. No features or verification results are attributed to it.
