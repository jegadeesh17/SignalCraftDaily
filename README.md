# SignalCraftDaily

A tactile, non-word daily circuit puzzle game built for Reddit Interactive Posts (Devvit Web), where players route coloured pulses across a 6x6 grid from emitters to targets within Par.

## Features

- **Feed splash card**: Inline post card showing the puzzle number, Par, player progress, current streak, and a distinct logged-out view.
- **Interactive 3x3 tutorial**: Short hands-on onboarding on first visit before entering the daily 6x6 board.
- **Tactile circuit building**: Place, rotate, move, and remove Bend, Splitter, Bridge, and Inverter parts via tap, drag-and-drop, right-click/long-press, or keyboard.
- **Deterministic pulse engine**: Step-by-step pulse propagation with Amber and Cyan colours, short detection, live status feedback, and `prefers-reduced-motion` support.
- **Solve verification and improvement**: Server-side replay verification, best-only score tracking, rank badges (`Under Par`, `Par`, `Solved`), and unlimited Improve attempts.
- **Daily cycle and archive**: Automated `0 0 * * *` UTC posting for 21 verified puzzles (`2026-12-08` to `2026-12-28`), moderator post creation menu, and `Archive` labelling on past posts.
- **Reddit community loop**: On-day streak tracking, distinct-solver and Par-hit stats, 3-line spoiler-free comment sharing with copy fallback, one-tap subreddit streak flair opt-in and toggle, solution reveal with streak reset confirmation, and full logged-out play.
- **Synthesized audio**: Web Audio cues for board interactions, pulse runs, and solves with a persistent mute toggle.

## Quick start

Prerequisites (see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for details):

- Node.js 24.0+ (`node --version`)
- npm 10+ (`npm --version`)
- Git 2.40+ (`git --version`)
- Devvit CLI 0.15.6 (`npx devvit --version`, included in project dependencies)
- A Reddit account with Devvit developer access (for live playtesting)

Install dependencies:

```bash
npm install
```

Authenticate the Devvit CLI (stores credentials outside the repository; no `.env` file is needed):

```bash
npm run login
```

Start the local browser preview (mock adapter, no Reddit auth required) or the live Devvit playtest:

```bash
npm run proto
```

```bash
npm run dev
```

## Usage

- **Local preview (`npm run proto`)**: Starts Vite at `http://localhost:5173` in mock mode.
  - Expanded game view: `http://localhost:5173/client/game.html`
  - Feed splash card: `http://localhost:5173/client/splash.html`
  - Dev-only puzzle authoring tool: `http://localhost:5173/dev/author/author.html`
- **Live Reddit playtest (`npm run dev`)**: Runs `devvit playtest` against the subreddit configured in `devvit.json`, hosting the inline splash post, `/api` Hono endpoints, Redis persistence, and Reddit comment/flair actions.
- **Upload to Reddit (`npm run deploy`)**: Runs `npm run typecheck`, `npm run lint`, and `devvit upload`.

## Running tests

Run the full verification suite (lint, TypeScript project references, and all Vitest projects including production bundle checks):

```bash
npm run lint && npm run typecheck && npm test
```

Run the fast suite (skips slow build tests):

```bash
npm run lint && npm run typecheck && npm run test:fast
```

Run a single test file:

```bash
npx vitest run src/shared/engine/run.test.ts
```

Note on Windows: run tests from PowerShell or a shell whose working directory uses an uppercase drive letter (`C:/...`).

## Configuration

There are no environment variables and no `.env` file; `.env.example` is not needed. Devvit credentials are managed externally by `npm run login`. Application settings live in code and `devvit.json`:

| Setting | Where | Value |
|---|---|---|
| App name | `devvit.json` (`name`) | `signalcraftdaily` |
| Playtest subreddit | `devvit.json` (`dev.subreddit`) | `sigspike_jd_dev` |
| Launch date | `src/shared/calendar.ts` (`LAUNCH_DATE`) | `2026-12-08` |
| Daily cron | `devvit.json` (`scheduler.tasks.daily-post.cron`) and `src/server/daily` (`DAILY_CRON`) | `0 0 * * *` |

## Project structure

```text
devvit.json             Devvit app manifest, entrypoints, permissions, scheduler, menu, triggers
vite.config.ts          Production Devvit build configuration
vite.proto.config.ts    Mock preview and authoring dev server configuration
vitest.config.ts        Vitest projects (unit, ui, slow)
eslint.config.js        ESLint rules and import boundary checks
tools/tsconfig.*.json   TypeScript project reference configurations
src/shared/             Deterministic pulse engine, puzzle library (data/001.json..021.json), calendar, share formatter, tutorial, API types
src/server/             Hono app, /api and /internal routes, game service, Redis results store, daily poster, Reddit platform adapters
src/client/             Splash and game HTML/TSX entrypoints, API clients, board/input/run/sound state, UI components
src/dev/author/         Dev-only puzzle authoring UI and helpers
```

## Documentation

- [docs/README.md](docs/README.md) — Documentation index
- [docs/DECISIONS.md](docs/DECISIONS.md) — Architecture decision records
- [CHANGELOG.md](CHANGELOG.md) — Unreleased change log

## How this was built

Designed and built by jegadeesh17 with [SEA (Software Engineering Agents)](https://github.com/jegadeesh17/SoftwareEngineeringAgents), a multi-agent workflow for Claude Code.

## License

Not yet licensed. Choose one at https://choosealicense.com
