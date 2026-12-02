# BranchBoard

A local-first canvas for AI conversations. Lay chats out on a canvas, branch or merge their
context, and work with several AI providers from one workspace. Your boards live in your own
browser; an optional hosted setup adds sign-in and sync across devices.

![BranchBoard workspace in light and dark themes](docs/images/workspace-light-dark.png)

## Features

- Branch conversations, or merge selected cards into one shared child.
- Compare token usage between linear and branched chats.
- Organize chats and notes on an infinite canvas with grouped canvases, search and undo/redo.
- Choose a model per card; the picker lists only models your API key can use.
- Export boards as JSON, Markdown, PNG or PDF, export a selection, and import backups.
- Drafts follow you between cards, and the app keeps working offline.
- Light and dark themes with custom palettes.

## Quick start

Requires Node.js 22.12 or later.

```sh
npm ci
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). To run a production build, use
`npm run build && npm start` and open [http://127.0.0.1:3001](http://127.0.0.1:3001).

## Providers

Open **Models → Manage providers** and add OpenAI, Anthropic, Google Gemini, OpenRouter,
Groq, Ollama, Ollama Cloud or any OpenAI-compatible endpoint. Keys are stored on the local
server (see [`.env.example`](.env.example)) and are never part of workspace backups.

## Hosted mode (optional)

BranchBoard can run on Vercel with Supabase for sign-in (Google, GitHub or guest) and sync
across devices. See the [deployment guide](docs/deploy-vercel-supabase.md).

## Development

```sh
npm test            # unit and HTTP tests
npm run test:e2e    # browser tests (run npx playwright install chromium once)
```

More: [Changelog](CHANGELOG.md) · [Contributor guide](AGENTS.md)

## Made by

[Cresol3127](https://github.com/Cresol3127), [clwr2007](https://github.com/clwr2007),
[ullash-naik](https://github.com/ullash-naik) and [Atharva1232](https://github.com/Atharva1232).

## License

MIT. See [`LICENSE`](LICENSE.md).

**AI usage disclosure:** AI assisted with the coding. The project idea and its direction are the team's own work.
