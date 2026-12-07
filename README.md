# SignalCraftDaily

A tactile, non-word daily circuit puzzle game built for Reddit Interactive Posts (Devvit Web), where players route coloured pulses across a 6x6 grid from emitters to targets within Par.

## How to play

1. **Open today's post.** A new puzzle (No. N) is posted at 00:00 UTC every day. Tap **Play** on the feed card. On your first visit, a 3x3 tutorial teaches the loop: place, turn, run.
2. **Light every lamp.** Emitters on the board's edge fire Amber (circle) or Cyan (square) pulses. Each lamp must be reached by its own colour and by no other.
3. **Build the circuit.** Pick a part from the tray and tap an empty cell to place it. Tap a placed part to rotate it. Drag parts to move them; drag them off the board, long-press, or right-click to remove them. Keyboard controls work too. The tray limits how many of each part you can use.
   - **Bend:** turns a pulse 90 degrees.
   - **Splitter:** splits one pulse into two going opposite ways.
   - **Bridge:** lets a horizontal and a vertical pulse cross without touching.
   - **Inverter:** swaps a pulse's colour (Amber to Cyan, Cyan to Amber).
4. **Run the pulse.** Pull the RUN lever to watch the pulses travel step by step. Two colours meeting in one wire, or two directions crossing outside a Bridge, cause a short. Pulses that fall off the board or hit a block simply leak. The status line tells you what went wrong; edit and run again as often as you like. There is no timer and no penalty.
5. **Beat Par.** Par is the number of parts in our own solution. Solve with fewer parts for **Under Par**, the same number for **Par**, or more for **Solved**. Tap **Improve** to try for a better score; only your best counts.
6. **Join the community loop.** Solving on the puzzle's own day grows your streak (a missed day resets it). You can share a spoiler-free result as a comment on the post, show your streak as subreddit flair, and see how many solvers hit Par. Stuck? **Reveal solution** shows the answer, but it costs your streak. Older posts stay playable as Archive puzzles. You can play logged out too; log in to keep a streak.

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

BSD-3-Clause. See [LICENSE](LICENSE).
