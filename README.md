# BranchBoard

**A local-first canvas for AI conversations, shared context, notes, and research.**

BranchBoard lets you lay conversations out on a canvas, branch or merge their context, and
work with several AI providers from one workspace. By default your boards live in your own
browser; an optional hosted setup adds sign-in and sync across devices.

## Features

- Branch conversations or merge two selected parents into a shared child.
- Compare selected conversations with provider-reported or estimated token counts.
- Organize chats and notes on an infinite canvas with automatic family-colored connections.
- Dock, resize, float, snap, and maximize workspace panels.
- Use Markdown notes, annotations, projects, search, and undo/redo.
- Import conversations and export boards as JSON, Markdown, PNG, or PDF. Export just the
  cards you selected (or a whole connected tree) and import a backup into the canvas you
  have open.
- Choose a model per conversation. The picker lists only the models your saved API key
  can actually use.
- Keep a half-written message while you switch cards or branch: the draft follows you.
- Keep working offline. BranchBoard tells you when the connection drops and reopens from
  your device.
- Customize light and dark UI palettes.

## Screenshots

Desktop views from v1.10.1.

**Light & dark themes** — the same connected workspace, shown with a diagonal split.

![BranchBoard desktop workspace with light mode on the left and dark mode on the right, divided diagonally](docs/images/workspace-light-dark.png)

## Quick start

**Requirements:** Node.js 22.12 or later and npm.

```sh
npm ci
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). The development API runs on port 3001.

## Configure a provider

Open **Models → Manage providers** and configure OpenAI, Anthropic, Google Gemini,
OpenRouter, Groq, Ollama, Ollama Cloud, or a custom OpenAI-compatible endpoint. Local
Ollama requires an installed model and does not require an API key.

Credentials remain on the local server in the git-ignored, unencrypted
`branchboard.providers.json` file or in [`.env`](.env.example). They are not included in
workspace backups. Generating responses and explicitly testing a model may incur provider
charges; model tests do not send board content.

## Working with conversations

- Select two or more conversations with **Ctrl/⌘-drag** (or Shift-click) to show the token
  comparison pill; click it to expand. It compares the latest reply for each conversation. Historical replies use estimates;
  provider-reported usage is shown when available. Add your own per-model USD rates to see
  cost estimates. These are not billing records.
- Select two answered cards (or a written note and a card) and the message bar switches to
  **Merging 2 cards**: your message creates one shared child below them and asks there.
  It inherits both histories as context; creation, both connections and the question undo
  together. The **Merge** button in the bar under the selection, or **Merge selected
  parents**, creates the shared card without asking yet.
- New cards appear without refitting the canvas: the view pans only when a card would be
  off-screen, and never changes your zoom. Follow-ups are placed below their card and
  sibling branches fan out to the right.
- Each card holds one question and its answer. With an answered card selected, the
  message bar shows **Branching from** and your next message opens a new linked card that
  inherits the conversation so far.
- Connections are automatic. Branch a conversation or drop a card near another card's
  right edge; each line is aimed from one card's centre to the other's.
- The first Models or Settings panel docks. Drag its divider or focus it and use the arrow
  keys to resize. Additional panels float; use the snap menu or drag a panel to a screen
  edge to arrange it beside the canvas.

Press **Ctrl/⌘ K** (or click **Search**) to open the launcher: one list for actions, canvases,
cards and saved messages and notes. Start with `>` to show only commands; use ↑ ↓, Tab or
Ctrl+J/K to move and Enter to run.

Right-click a canvas in the sidebar to favorite, move, or delete it. Keyboard users can press
**Shift+F10**; touch users can long-press. Deleting a canvas is immediate, so keep a backup
or snapshot of anything you would miss.

### Drafts, errors and exports

- A message you have started stays put. When you pick another card or branch, the text moves
  to the new destination unless that card already has a draft of its own. Drafts are kept on
  this device only and never end up in backups or sync.
- If a model call fails, the card shows one plain sentence and a next step (for example Retry
  or Open Models). The provider's original message is behind **Details**.
- With cards selected, **Export** in the selection bar saves only those cards and the
  connections between them. **Select whole tree** on a card's menu selects everything linked
  to it. Importing a board backup into an open canvas lets you choose **Add to this canvas**
  (one undo step) or **As a new canvas**.

## Production

```sh
npm run build
npm start
```

Open [http://127.0.0.1:3001](http://127.0.0.1:3001). Browser storage is tied to the exact
origin, so export a workspace backup before changing ports or hostnames.

## Hosted mode (optional)

BranchBoard can also run on Vercel with Supabase for sign-in (Google, GitHub or guest) and
sync between devices. If the same canvas changed on two devices, a screen after sign-in lists
each conflict and lets you keep either version; nothing is overwritten silently. See
[the deployment guide](docs/deploy-vercel-supabase.md). The offline shell is only built into
production builds.

## Data and security

In local mode, boards and preferences are stored in this browser and are not synced.
Clearing site data can remove local work, so export JSON backups for anything important.
During generation, BranchBoard sends the selected conversation and its upstream context to
the provider you configured.

The local server has no sign-in. It is meant for one person on a trusted machine, so do not
expose it publicly. Hosted mode uses Supabase authentication and keeps provider keys on the
server, never in the browser.

## Development

```sh
npm test                         # Unit and HTTP tests
npx playwright install chromium
npm run test:e2e                 # Browser interaction tests
npm run screenshot              # Capture UI states (development server must be running)
```

## Documentation

[Changelog](CHANGELOG.md) · [Releases and previews](releases/README.md) ·
[Contributor guide](AGENTS.md) · [Visual QA](docs/visual-qa.md)

## Made by

- [Cresol3127](https://github.com/Cresol3127) (me)
- [clwr2007](https://github.com/clwr2007)
- [ullash-naik](https://github.com/ullash-naik)
- [Atharva1232](https://github.com/Atharva1232)

Thanks for building this together.

## LICENSE

This project has been licensed under MIT. For more details, see [`LICENSE`](LICENSE.md).

**AI usage disclosure:** AI assisted with the coding. The project idea and its direction are the team's own work.
