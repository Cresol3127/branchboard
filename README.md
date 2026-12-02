# BranchBoard

A local-first canvas for AI conversations. Lay chats out on a canvas, branch or merge their
context, and work with several AI providers from one workspace.

**Try it live: [branchboard-five.vercel.app](https://branchboard-five.vercel.app)**

<a href="docs/gallery.md">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/sample-canvas-dark.png">
    <img src="docs/images/sample-canvas-light.png" alt="BranchBoard sample canvas">
  </picture>
</a>

More screenshots in the [gallery](docs/gallery.md).

## Features

- Branch conversations, or merge selected cards into one shared child.
- Compare token usage between linear and branched chats.
- Organize chats and notes on an infinite canvas with grouped canvases, search and undo/redo.
- Choose a model per card; the picker lists only models your API key can use.
- Export boards as JSON, Markdown, PNG or PDF, export a selection, and import backups.
- Drafts follow you between cards, and the app keeps working offline.
- Light and dark themes with custom palettes.

## Getting started

1. Open **Models → Manage providers** and add a key (OpenAI, Anthropic, Gemini, OpenRouter,
   Groq, Ollama or any OpenAI-compatible endpoint). Keys stay on the server and are never in
   backups.
2. Ask a question on a card. Select an answered card to **Branch** from it.
3. Select two or more cards and press **Merge** to give a new card both histories as context.
4. Press **Ctrl/⌘ K** to search canvases, cards and commands. Use **Export** in the selection
   bar to save just the cards you picked.

## Run locally

Requires Node.js 22.12 or later.

```sh
npm ci
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). For a production build, run
`npm run build && npm start` and open [http://127.0.0.1:3001](http://127.0.0.1:3001).

```sh
npm test            # unit and HTTP tests
npm run test:e2e    # browser tests (run npx playwright install chromium once)
```

See the [releases](https://github.com/Cresol3127/branchboard/releases) for what changed.

## Data and security

Boards and keys stay on your machine; only the selected conversation is sent to the provider you configure.

## Contributing

Contributions are welcome through issues and pull requests.

- **Issues:** report a bug or suggest a feature in [Issues](https://github.com/Cresol3127/branchboard/issues).
  Search first, then describe what you expected, what happened, the steps to reproduce it,
  and your browser and OS. Screenshots help.
- **Pull requests:** fork the repo, create a branch, make your change and run `npm test`.
  Open a PR against `main` that explains what changed and why, and link the issue it
  addresses. Keep PRs small and focused.

## Made by

- [Cresol3127](https://github.com/Cresol3127) (me)
- [clwr2007](https://github.com/clwr2007)
- [ullash-naik](https://github.com/ullash-naik)
- [Atharva1232](https://github.com/Atharva1232)

Thanks for building this together.

## License

MIT. See [`LICENSE`](LICENSE.md).

**AI usage disclosure:** AI assisted with the coding. The project idea and its direction are the team's own work.
