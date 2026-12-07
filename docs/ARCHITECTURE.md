# SignalCraft Daily: architecture

Status: FROZEN (2026-12-02)

How SignalCraft Daily is built: stack, modules, seams, data, interfaces and test commands. What it does lives in the [spec](SPEC.md); why each choice was made lives in the [decisions](DECISIONS.md).

The project owner accepted the clickable prototype on 2026-12-02 and this document was frozen the same day. From here on it changes only through a change request with a new ADR that supersedes the affected decision.

## Overview

SignalCraft Daily is a Devvit Web app: a React client that runs inside a Reddit interactive post (an inline splash card plus an expanded game view) and a small Node server (Hono) hosted by the Devvit platform. The client fetches the post's puzzle from the server, lets the player place parts and runs the pulse simulation locally with the shared engine. When a logged-in player solves, the client sends only the placements; the server replays them with the same engine, works out the part count and rank itself and stores the result in the platform's Redis. The server talks only to Reddit platform APIs: Redis, the scheduler (a daily cron that creates the day's post), post creation, comments posted as the player, and user flair. There are no external network calls and no paid services. Decisions are recorded in [DECISIONS.md](DECISIONS.md).

## Technology stack

| Layer | Choice |
|---|---|
| Platform | Devvit Web 0.15.6 (`@devvit/web`, `@devvit/start`, `devvit` CLI), from the official Devvit Web React template ([ADR-0001](DECISIONS.md#adr-0001-build-on-the-devvit-web-react-template)) |
| Language | TypeScript 6, strict, ES modules, Node 24 |
| Client | React 19, Tailwind CSS 4, built by Vite 8 into `dist/client` (entrypoints `splash.html`, inline, and `game.html`, expanded) |
| Server | Hono 4 on `@hono/node-server`, built by Vite into `dist/server/index.cjs` |
| Storage | Devvit Redis, scoped to the app installation (one subreddit) |
| Tests | Vitest (node environment for engine and server, jsdom plus `@testing-library/react` for client units) ([ADR-0002](DECISIONS.md#adr-0002-use-vitest-as-the-test-runner)) |
| Lint and types | ESLint 10 with `typescript-eslint`, `tsc --build` over the template's project references |

The Devvit app name is a single value: `name` in `devvit.json`. The app is registered as `signalcraftdaily`; the name is fixed now that it is registered. No code, title or test reads the app name: titles and UI copy use the brand "SignalCraft".

## Test commands

- **Full:** `npm run lint && npm run typecheck && npm test`
- **Fast:** `npm run lint && npm run typecheck && npm run test:fast`
- **One file:** `npx vitest run src/shared/engine/run.test.ts`

The npm scripts are Windows-safe (every glob in double quotes, no single quotes, no shell-specific syntax): `lint` = `eslint "src/**/*.{ts,tsx}"`; `typecheck` = `tsc --build`; `test` = `vitest run` (every project, including `slow`); `test:fast` = `vitest run --project unit --project ui`; `build` = `vite build`; `dev` = `devvit playtest`; `proto` = `vite --config vite.proto.config.ts --mode mock`; `login` = `devvit login`; `deploy` = `npm run typecheck && npm run lint && devvit upload`.

`vitest.config.ts` defines three projects, which is how the `slow` marker is registered (Vitest has no tag markers): `unit` (node; `src/shared/**/*.test.ts`, `src/server/**/*.test.ts`), `ui` (jsdom; `src/client/**/*.test.{ts,tsx}`, `src/dev/**/*.test.{ts,tsx}`) and `slow` (node; `src/**/*.slow.test.ts`). `unit` and `ui` exclude `**/*.slow.test.*`. A test that builds the app, drives a browser, starts a server or takes over a second is named `*.slow.test.ts`. The fast suite must stay under about 15 seconds. The `slow` project passes with no tests until the build test exists (`passWithNoTests`).

**Windows shell:** run the tests from PowerShell, or from a shell whose working directory has an uppercase drive letter (`C:/...`). Under Git Bash with a lowercase `c:/` working directory, Vitest loads two instances of the same module and every test file fails.

## Components

```mermaid
flowchart LR
  Author[Dev-only puzzle author] --> Library[Puzzle library] & Engine[Puzzle engine]
  Splash[Splash view] --> ApiSeam{{GameApi}}
  Game[Game view] --> Input[Input: tap + drag] --> BoardState[Board state] --> Engine
  Game --> SaveQueue[Save queue] --> ApiSeam
  Game --> PlatSeam{{ClientPlatform}}
  ApiSeam --> Http[HTTP adapter] --> Routes[HTTP routes]
  ApiSeam -.prototype.-> Mock[Mock adapter] --> Library
  Routes --> GameSvc[Game service] --> Engine & Library
  GameSvc --> StoreSeam{{ResultStore}} --> Redis[(Devvit Redis)]
  GameSvc --> RedditSeam{{RedditActions}} --> Reddit[(Reddit API)]
  Routes --> Poster[Daily poster] --> JobsSeam{{JobScheduler}} --> Sched[(Devvit scheduler)]
  Poster --> RedditSeam & StoreSeam
```

- **Puzzle engine** (`src/shared/engine`): spec section 2 as pure code; board plus placements in, run trace plus verdict out.
- **Puzzle library** (`src/shared/puzzles`): hand-made puzzles as JSON with solution and Par, the puzzle checker, and the solution-stripping projection.
- **Calendar** and **share text** (`src/shared/calendar.ts`, `share.ts`): number and date maths; the AC-82 share text for comments and the copy fallback, and the puzzle label used in post titles. The server share and the mock adapter both import this one builder.
- **HTTP routes** (`src/server/routes`): validate requests, read the request context, call one service method, map results to status codes. No game logic.
- **Game service** (`src/server/game`): game state, verify and save a solve, reveal, share, flair. Owns the on-day rule and the flair prompt.
- **Results store** (`src/server/store`): bests, streaks, stats, preferences and post bindings.
- **Daily poster** (`src/server/daily`): one post per puzzle number, exactly one daily job.
- **Reddit actions** (`src/server/platform`): post creation, comment as the player, flair.
- **Input, board state, save queue** (`src/client/game`): two input front-ends over one command set, the pure board reducer, and save retries.
- **GameApi and ClientPlatform** (`src/client/api`, `src/client/platform`): the client's two seams, each with a live adapter and a mock.
- **Puzzle author** (`src/dev/author`): a dev-only page for making puzzles; never part of the app build.

## Puzzle engine

A deep module: a few functions hide the whole rule set. It has no I/O, no time and no randomness, and is imported unchanged by the client (animation, status line), the server (replay) and the authoring page. Board size comes from the board, so the same code runs the 3x3 tutorial and the 6x6 puzzles.

```ts
// src/shared/engine/index.ts
export function parseBoard(rows: readonly string[]): Board;            // throws BoardFormatError
export function checkPlacements(board: Board, tray: Tray,
  placements: readonly Placement[]): PlacementIssue[];                  // [] means valid (AC-14)
export function runPulses(board: Board, placements: readonly Placement[]): RunTrace;
export function judge(puzzle: PlayablePuzzle, placements: readonly Placement[]): Verdict;
export function rankFor(parts: number, par: number): Rank;                // ADR-0011: rank is derived, never stored
export function nextOrientation(part: PartKind, o: Orientation): Orientation; // tap-to-rotate
```

`judge` is what the server calls: parse, check placements, run, rank. `runPulses` is what the client animates ([ADR-0003](DECISIONS.md#adr-0003-share-one-deterministic-engine-and-replay-solves-on-the-server)).

### Engine types

```ts
type Colour = 'amber' | 'cyan';
type Heading = 'N' | 'E' | 'S' | 'W';
type PartKind = 'bend' | 'splitter' | 'bridge' | 'inverter';
type Orientation = 0 | 1 | 2 | 3;
type Tray = Partial<Record<PartKind, number>>;
type Rank = 'under-par' | 'par' | 'solved';
interface Placement { row: number; col: number; part: PartKind; orientation: Orientation }
type Cell = { kind: 'empty' } | { kind: 'blocked' }
  | { kind: 'emitter'; colour: Colour; fires: Heading } | { kind: 'target'; colour: Colour };
interface Board { size: number; cells: readonly (readonly Cell[])[] }
interface PlayablePuzzle { rows: readonly string[]; tray: Tray; par: number }
interface Pulse { row: number; col: number; heading: Heading; colour: Colour }
type EndReason = 'leak-edge' | 'leak-blocked' | 'leak-emitter' | 'leak-part' | 'absorbed' | 'loop';
interface PulseEnd extends Pulse { step: number; reason: EndReason } // leak-edge: last on-board cell
interface TargetResult { row: number; col: number; colour: Colour; lit: boolean; wrongHit: boolean }
interface ShortAt { row: number; col: number; channel: 'single' | 'horizontal' | 'vertical'; cause: 'colours' | 'axes' }
interface RunTrace { frames: Pulse[][];   // frames[0] = step 0 at the emitters
  ends: PulseEnd[]; targets: TargetResult[]; shorts: ShortAt[]; solved: boolean; partsUsed: number }
type PlacementIssue = { index: number; code: 'out-of-bounds' | 'not-empty-cell'
  | 'duplicate-cell' | 'over-tray' | 'bad-orientation' | 'unknown-part' };
type Verdict = { kind: 'invalid'; issues: PlacementIssue[] } | { kind: 'unsolved'; trace: RunTrace }
  | { kind: 'solved'; trace: RunTrace; partsUsed: number; rank: Rank };
```

### Engine rules as implemented

- **Parts kit:** Bend, Splitter, Bridge, Inverter. There is no straight-wire part.
- **Orientation encoding:** Bend 0..3 = W-S, N-W, E-N, S-E. Splitter 0..3 = input W, N, E, S. Bridge and Inverter are always 0. A new placement is 0. `nextOrientation` adds 1 modulo 4 for Bend and Splitter and returns 0 for the others.
- **Part behaviour** is one lookup table in `parts.ts`: (part, orientation, entry heading) to exit headings, or "rejects".
- **Stepping** follows spec 2.4: move every live pulse, apply the entered cell, merge pulses with equal (cell, heading, colour), then end any pulse whose state was already seen (`loop`). Run length is bounded by size x size x 4 x 2 states (288 for 6x6). The stepping loop is `propagate(initial, advance, stateLimit)` in `run.ts`; `runPulses` feeds it the emitters and the cell rules.
- **Loop guard (AC-12):** kept as a defensive guard, but no legal board can trigger it with the current parts kit. Every cell sends each pulse it accepts to a fixed exit (or, for a Splitter, two distinct exits), and nothing can enter an emitter, so every pulse state has at most one possible previous state. A cycle of states therefore cannot be entered from an emitter: a closed ring of Bends can be placed, but no pulse can get into it. For the same reason merging never fires on today's kit. We keep both because they cost nothing and keep the run bounded if a future part (for example one that joins two inputs into one output) breaks this property. Tests: `run.test.ts` drives `propagate` with an injected `advance` that forms a four-state ring and checks the pulse ends as `loop` within the bound, and an exhaustive test checks that every run over a 4x4 board with up to two parts ends within 288 steps.
- **Deterministic order:** each frame is sorted by row, column, heading, colour, so traces are identical across runs and builds (AC-13).
- **Shorts:** only Empty and part cells have channels, and only entries the cell accepts are recorded. See [Spec ambiguities resolved here](#spec-ambiguities-resolved-here).
- **Solved:** every target lit cleanly and no short. Leaks are reported but never fail a run.

## Puzzle library

Hand-made puzzles only: no generator, no solver, no minimum check ([ADR-0004](DECISIONS.md#adr-0004-hand-made-puzzles-with-par-from-our-own-solution)). 5 puzzles for M1 and 21 for M2 (#1 to #21, 2026-12-08 to 2026-12-28). One JSON file per puzzle in `src/shared/puzzles/data/NNN.json` (for example `001.json`), imported explicitly by `src/shared/puzzles/library.ts`.

### Puzzle JSON schema

```json
{
  "number": 1,
  "difficulty": 1,
  "rows": ["..a...", "......", "#.....", "....#.", "......", "...A.."],
  "tray": { "bend": 3, "splitter": 1 },
  "par": 2,
  "solution": [
    { "row": 1, "col": 2, "part": "bend", "orientation": 3 },
    { "row": 1, "col": 3, "part": "bend", "orientation": 0 }
  ]
}
```

| Field | Type | Rule |
|---|---|---|
| `number` | integer >= 1 | equals the file number; no gaps from 1 |
| `difficulty` | 1, 2 or 3 | matches the weekday rule for the puzzle's date (AC-17) |
| `rows` | 6 strings of 6 chars | `.` empty, `#` blocked, `a`/`c` Amber/Cyan emitter, `A`/`C` Amber/Cyan target. An emitter sits on a non-corner edge cell and fires inward from that edge, so its direction is not stored. 1-3 emitters, 1-4 targets, 0-8 blocked. |
| `tray` | part to count | missing parts count 0; total is Par + 1 to Par + 4; each count >= the solution's use |
| `par` | integer >= 1 | equals `solution.length` |
| `solution` | `Placement[]` | passes `checkPlacements`, and `judge` says solved |

The puzzle date is never stored: puzzle #N belongs to `LAUNCH_DATE + (N - 1)` days ([Calendar](#calendar)).

### Library interface

```ts
export function getPuzzle(n: number): LibraryPuzzle | undefined;
export function puzzleCount(): number;
export function checkPuzzle(p: unknown, launch: string): PuzzleProblem[]; // [] means publishable
export function toPublic(p: LibraryPuzzle, launch: string): PublicPuzzle;  // picks fields; never spreads
export const TUTORIAL: PlayablePuzzle; // 3x3, one emitter, one target, tray { bend: 1 }; src/shared/tutorial.ts
```

`checkPuzzle` is the single definition of "a valid puzzle", used by the content test and the authoring page. `toPublic` names each field it copies, so a new field never leaks by default (AC-18).

### Content check

`src/shared/puzzles/library.test.ts` runs in the fast suite and calls `checkPuzzle` on every file, then checks the library as a whole: numbering without gaps, at least 5 puzzles (AC-16), and for M2 #1 to #21 present with no two sharing `rows` (AC-17). `checkPuzzle` covers the schema rules, `judge(solution)` solved, `par === solution.length`, tray fit, the empty board not solving and the weekday difficulty. A golden snapshot of `runPulses` over each solution pins the trace format (AC-13).

### Keeping solutions out of the client

The library is in shared code so the mock adapter and the authoring page can use real puzzles. Three guards keep solutions out of the production client: a lint rule forbids importing `src/shared/puzzles` from `src/client` except `src/client/api/mock`; the mock adapter is loaded only through `import()` behind `import.meta.env.MODE === 'mock'`, which Vite removes from production builds; and `src/build.slow.test.ts` builds the app and fails if `dist/client` contains the library sentinel `sc-puzzle-library` or the authoring sentinel `sc-puzzle-author` (it also checks the AC-101 bundle budgets).

## Puzzle authoring (dev only)

A page for making the 21 puzzles quickly, served only by the prototype dev server.

- **Where:** `src/dev/author/` with `author.html`, its own `tools/tsconfig.dev.json` reference, opened at `http://localhost:5173/dev/author/author.html` while `npm run proto` runs. `vite.config.ts` (the Devvit build) never lists it, and `devvit.json` has no entrypoint for it.
- **Flow:** open a puzzle by number (or start blank), edit cells by tapping through `. # a c A C`, set difficulty and tray, place the solution with the same board and input components as the game, and press Run to see the trace. Par is computed as the number of placed parts once `judge` says solved. The panel lists `checkPuzzle` problems live, plus the puzzle's date and expected weekday difficulty.
- **Save:** a dev-server middleware in `vite.proto.config.ts` (`apply: 'serve'`) accepts `POST /__author/save` and writes `src/shared/puzzles/data/NNN.json`, refusing any puzzle with problems. Copy-as-JSON is the fallback. The designer then adds the import line in `library.ts` and runs the fast suite.
- **Fence:** lint forbids importing `src/dev` from `src/client`, `src/server` or `src/shared`; the slow build test checks for its sentinel.

## Calendar

`src/shared/calendar.ts` exports `LAUNCH_DATE = '2026-12-08'` (the single launch-date setting), `puzzleNumberOn(utcDate)` (AC-67), `dateOfPuzzle(n)` (YYYY-MM-DD), `utcDateOf(at: Date)`, `expectedDifficulty(utcDate)` and `nextPuzzleAt(now: Date)` (next 00:00 UTC). Every function takes time as an argument; callers pass the clock value.

## Results store

The seam for everything stored about players and puzzles ([ADR-0005](DECISIONS.md#adr-0005-store-results-in-devvit-redis-with-per-user-hashes-and-a-per-puzzle-sorted-set)). It hides the Redis keys, the best-only rule, the streak arithmetic and the stats query.

```ts
interface ResultStore {
  playerView(userId: string, puzzle: number, today: number): Promise<PlayerView>;
  recordSolve(userId: string, solve: VerifiedSolve): Promise<SolveOutcome>;
  recordReveal(userId: string, puzzle: number, onDay: boolean): Promise<void>;
  markShared(userId: string, puzzle: number, parts: number): Promise<void>;
  stats(puzzle: number, par: number): Promise<PuzzleStats>;
  setPref(userId: string, pref: PrefUpdate): Promise<void>;
  deleteUser(userId: string): Promise<void>;
  bindPost(postId: string, puzzle: number): Promise<void>;     // write-once: set nx, no expiry; a second bind keeps the first number
  puzzleForPost(postId: string): Promise<number | null>;       // null when the post has no binding (not a puzzle post)
}
interface VerifiedSolve { puzzle: number; par: number; partsUsed: number;
  placements: Placement[]; onDay: boolean; at: Date }   // built only by the game service after judge()
interface StoredBest { parts: number; placements: Placement[] }   // rank-free; the game service adds rank
interface SolveOutcome { improved: boolean; best: StoredBest; streak: number; streakChanged: boolean; firstOnDay: boolean }
interface PlayerView { state: 'new' | 'solved' | 'revealed'; best: StoredBest | null; revealedSolution: Placement[] | null;
  sharedParts: number | null; streak: number;          // shown streak: 0 after a missed day (AC-76)
  tutorialDone: boolean; flair: FlairChoice }
```

- **Adapter:** `createResultStore(redis: RedisLike)` in `store/results.ts`. `RedisLike` is the narrow subset of the Devvit Redis client we use (`get`, `set` with `nx` and `expiration`, `del`, `hGet`, `hSet`, `hGetAll`, `hDel`, `zAdd`, `zScore`, `zCard`, `zRange` by score, `zRem`). `src/server/index.ts` passes the real Devvit client, so the type check confirms these names.
- **In-memory fake:** `createMemoryRedis()` in `store/memory-redis.ts`. Tests use `createResultStore(createMemoryRedis())`, so the key logic is tested once instead of duplicated in a second store.
- **Pure rules:** `store/progress.ts` holds `nextBest`, `nextStreak` and `shownStreak`; the store calls them.
- **Idempotency (AC-54):** writes are best-only, the stats set holds one member per user and the streak rule ignores a second solve of the same puzzle, so a resubmitted save changes nothing. Overlapping saves from one player for one puzzle (two tabs or devices, or a retried save overlapping a new one) are serialised by the save lock below, so the better result always wins (AC-57, AC-58), whatever order the saves arrive in.
- **Save lock ([ADR-0012](DECISIONS.md#adr-0012-saves-take-a-short-per-player-lock-so-the-better-result-always-wins)):** every read-compare-write of one player's puzzle field runs while holding `lock:{userId}:{n}`. That is `recordSolve`, `recordReveal` and `markShared`, because they rewrite the same `u:{userId}:puzzles` field and would otherwise put back an older best.
  - **Take:** `set(lock, token, { nx: true, expiration: now + 5 s })` with a fresh random token (`crypto.randomUUID()`), then `get(lock)`. The lock is ours only if the value read back is our token, because what a failed `set nx` returns is not documented (the same read-back as the daily claim).
  - **Retry:** while another save holds it, wait and try again: at most 5 attempts, waiting 50, 100, 200 and 400 ms between them, each plus up to 25 ms random jitter so two waiting saves do not retry in step (under 1 s in total).
  - **Release:** in a `finally`, `get(lock)`, then `del(lock)` only if it still holds our token. Read-then-delete is not atomic: if a save ran past the 5-second expiry and another save took the lock between our read and our delete, we would delete that save's lock and a third save could overlap it. That needs a save stalled for over 5 s at exactly that moment; we accept it, and the stats guard below still keeps the stats score from getting worse.
  - **Cannot lock:** after the last attempt the store throws `SaveBusyError` (exported from `store/results.ts`) and writes nothing. The game service turns it into `ApiError('server-error', 503)`, so `POST /api/solve` answers 503 with `{ error: 'server-error' }`. The client's HTTP adapter maps every 5xx to `unavailable` and the save queue retries it later; a 4xx such as 409 would become `rejected` and the save would be dropped. No `ErrorCode` is added.
  - **Crashed holder:** a save that dies while holding the lock blocks that player's saves for that puzzle for at most the 5-second expiry; they fail with 503 and the client retries them. Other players and other puzzles are unaffected.
  - **Test hooks:** `createResultStore(redis, options?)` takes optional `{ now, sleep, newToken }` (defaults: the system clock, a `setTimeout` wait, `crypto.randomUUID`), so tests can hold the lock, skip real waits and expire it through the same clock passed to `createMemoryRedis(now)`.
- **Stats score never gets worse:** under the lock, the store writes the `p:{n}:best` score only when `zScore` is missing or higher than the best it keeps. A save that does not improve but finds the score missing or higher than the stored best (for example after a save that wrote the hash and failed before the sorted set) resets it to the stored best.
- **Post bindings ([ADR-0010](DECISIONS.md#adr-0010-post-bindings-live-in-the-results-store)):** `bindPost` writes `post:{postId}` once, with `set nx` and no expiry, so a post's puzzle number never changes (AC-68); a repeated call for the same post is a no-op. The daily poster calls it after creating the post and before it overwrites its `daily:{n}` claim with the post id. That claim (`pending:{token}` with a 5-minute expiry, then the post id) stays with the daily poster; only the binding goes through the store. The game service reads the binding with `puzzleForPost`.
- **No rank in the store ([ADR-0011](DECISIONS.md#adr-0011-rank-is-derived-from-par-not-stored)):** the store returns `StoredBest` (part count and placements) from both `playerView` and `recordSolve`. It never computes, returns or stores a rank, even though `VerifiedSolve` carries `par`.

### Redis keys

Keys live in the installation's own Redis (one subreddit), so they carry no subreddit prefix. JSON values carry `"v": 1`.

| Key | Type | Value | Written by |
|---|---|---|---|
| `post:{postId}` | string | puzzle number | daily poster, at post creation (permanent binding, AC-68) |
| `daily:{n}` | string | post id, or `pending:{token}` (NX, expires after 5 minutes; the poster reads the key back to see whose claim won, because a failed `set nx` has no documented return value) | daily poster claim, then post id |
| `u:{userId}:puzzles` | hash | field `{n}` -> `{ v, state: 'solved'\|'revealed', bestParts, bestPlacements, firstSolvedAt, sharedParts }` | solve, reveal, share |
| `u:{userId}:streak` | string | `{ v, count, lastOnDay }` (number of the last on-day solve or reveal) | on-day solve, on-day reveal |
| `u:{userId}:prefs` | hash | `tutorialDone: '1'`; `flair: 'unset'\|'on'\|'off'\|'unavailable'` (missing = `unset`); `prevFlair`: the player's flair text before we replaced it | tutorial, flair choice |
| `p:{n}:best` | sorted set | member user id, score best part count (solvers only, never revealers); the score only ever moves to a better (lower) count | solve |
| `lock:{userId}:{n}` | string | random token of the save holding the lock (NX, expires after 5 seconds, deleted on release only if the token still matches; `deleteUser` leaves it to expire) | every write to field `{n}` of `u:{userId}:puzzles`: solve, reveal, share |

- **Rank is never stored:** no key holds a rank; `u:{userId}:puzzles` keeps only the best part count and placements, and rank is derived from the puzzle's Par when a response is built ([ADR-0011](DECISIONS.md#adr-0011-rank-is-derived-from-par-not-stored)).
- **Stats (AC-87, AC-88):** N = `zCard(p:{n}:best)`; at-or-under-Par = members with score <= Par. Percentage is `null` when N < 5. Improving from above Par to Par moves the score, so N is unchanged.
- **Streak (AC-74 to AC-78):** first on-day solve of #N: `count + 1` if `lastOnDay = N - 1`, unchanged if `lastOnDay = N`, else 1. On-day reveal: `count = 0`, `lastOnDay = N`. Shown streak is 0 when `lastOnDay` < today - 1 (AC-76).
- **User deletion:** `u:{userId}:puzzles` lists every puzzle the user touched, so `deleteUser` removes the user from each `p:{n}:best` and deletes the three `u:` keys without a key scan. It is not connected to any event yet: Devvit Web 0.15.6 offers no account-deletion trigger in `devvit.json`, so we record the gap and connect `deleteUser` once the platform delivers one.

## Game service

```ts
interface GameService {
  game(ctx: RequestCtx): Promise<GameResponse>;
  splash(ctx: RequestCtx): Promise<SplashResponse>;
  solve(ctx: RequestCtx, req: SolveRequest): Promise<SolveResponse>;   // throws ApiError
  tutorialDone(ctx: RequestCtx): Promise<void>;
  reveal(ctx: RequestCtx, req: PuzzleRef): Promise<RevealResponse>;     // M2
  share(ctx: RequestCtx, req: PuzzleRef): Promise<ShareResponse>;       // M2
  setFlair(ctx: RequestCtx, req: FlairRequest): Promise<FlairResponse>; // M2
}
function createGameService(deps: { store: ResultStore; reddit: RedditActions;
  clock: () => Date; launch: string }): GameService;
```

`splash` resolves the post's puzzle from `post:{postId}` and reads the solver count from `stats`. When the request carries a user id it calls `playerView(userId, n, today)`, with `today = puzzleNumberOn(utcDateOf(clock()))`, and returns `player: { streak }` from the view's shown streak plus `me` when the view's state is `solved` (AC-21, AC-113). The streak is the player's current streak, so an archive post shows the same number as today's post. With no user id (a logged-out viewer) it returns `player: null` and `me: null` and reads no player keys (AC-114). This reuses the streak record and the `shownStreak` rule that the game view uses, so the card and the game never disagree, and it adds no Redis key ([ADR-0009](DECISIONS.md#adr-0009-the-splash-response-carries-the-viewers-login-state-and-streak)).

`solve` resolves the post's puzzle from `post:{postId}`, rejects a mismatched number (AC-55), calls `judge` with the library puzzle, decides on-day from the clock at receipt (AC-79), calls `recordSolve` (a `SaveBusyError` becomes `ApiError('server-error', 503)`; see the save lock in [Results store](#results-store)), then follows up on flair. `share` builds the text on the server from the stored best and streak, so the app never posts client-supplied text.

Rank is attached here, not in the store: whenever the service builds a contract `Best` (in `GameResponse.player.best` and `SolveResponse.best`) or `SplashResponse.me` from a `StoredBest`, it sets `rank = rankFor(parts, par)` with the engine's `rankFor` and the library puzzle's Par ([ADR-0011](DECISIONS.md#adr-0011-rank-is-derived-from-par-not-stored)).

### Flair prompt

Flair is offered, not hidden (owner decision, 2026-12-02, replacing the toggle-only default of AC-80):

- After the player's first on-day solve, while their `flair` pref is `unset`, `SolveResponse` and `GameResponse` carry `flairPrompt: { currentFlair: string | null }`. The game service reads the current flair only then, with the verified call shape `reddit.getUserByUsername(username)` then `user.getUserFlairBySubreddit(subredditName)`.
- The end card shows one-tap "Show my streak as flair". If `currentFlair` is set and is not our own streak text, the prompt notes that it will replace it, in the neutral informational style rather than the error style (AC-117).
- Accepting sends `POST /api/flair { on: true }`: the service stores `prevFlair`, sets "SignalCraft streak S" and stores `on`. "Not now" sends `{ on: false }` and stores `off`, so the prompt never returns. The end card keeps a small toggle to change the choice.
- Turning flair off restores `prevFlair` text if there was one (text only, not its styling), otherwise clears it. Later streak changes reset flair only when the pref is `on`.
- Any flair failure stores `unavailable`, is logged and shows "Flair unavailable here" (AC-81); it never blocks the end card.

## Daily poster

([ADR-0006](DECISIONS.md#adr-0006-daily-post-by-config-cron-with-a-claim-key-and-job-reconciliation))

```ts
interface DailyPoster {
  ensurePost(n: number): Promise<{ status: 'created' | 'exists' | 'in-progress' | 'no-puzzle'; postId?: string }>;
  runDaily(now: Date): Promise<void>;          // cron handler body; never throws
  reconcileJobs(): Promise<string[]>;          // returns cancelled job ids
}
interface JobScheduler { list(): Promise<JobInfo[]>; cancel(id: string): Promise<void> }
interface JobInfo { id: string; name: string; cron?: string }
```

- **Cron:** `devvit.json` declares one task, `daily-post`, endpoint `/internal/scheduler/daily-post`, cron `0 0 * * *` (UTC).
- **Which puzzle:** `runDaily` uses the UTC date of `now` rounded to the nearest minute, so a job that fires a moment before midnight still posts the new day's puzzle.
- **Never two posts for one number (AC-69):** `ensurePost` returns `exists` if `daily:{n}` holds a post id; otherwise it claims `daily:{n}` with `set nx` and a 5-minute expiry, creates the post, writes `post:{postId}`, then overwrites `daily:{n}` with the post id (no expiry). If creation fails it deletes the claim. If binding fails after the post exists, the claim is left to expire rather than released, so a retry cannot create a second post. The moderator menu uses the same `ensurePost`.
- **Post title and puzzle label (AC-68, AC-82):** the post title and the first line of the share text both take the puzzle label from one function, `puzzleLabel(n)` in `src/shared/share.ts`, "SignalCraft #N" while the game UI says "No. N" (decided in spec open question 16). A later change touches only that function and its tests: posts are bound by `post:{postId}`, never by title, and `ShareResponse.text` is a plain string. Reddit post titles cannot be edited, so posts created before a change keep the old label.
- **No puzzle (AC-70):** logs an error and returns `no-puzzle`; the handler responds 200.
- **Stale jobs (AC-71):** an upgrade re-registers config jobs with new ids, and removing a task from config does not unregister it. `reconcileJobs` lists jobs, keeps one job named `daily-post` with cron `0 0 * * *` and cancels every other job. It runs in the install trigger, the upgrade trigger and at the start of every daily run. The handler also cancels jobs of any task name it does not recognise and returns without posting.

## Reddit actions

([ADR-0008](DECISIONS.md#adr-0008-reddit-actions-behind-a-seam-comments-as-the-player-flair-as-the-app))

```ts
interface RedditActions {
  createPuzzlePost(title: string): Promise<{ postId: string }>;
  commentAsPlayer(postId: string, text: string): Promise<{ commentId: string }>;
  currentFlair(username: string): Promise<string | null>;
  setFlairText(username: string, text: string | null): Promise<'ok' | 'unavailable'>; // null clears
}
interface RequestCtx { userId?: string; username?: string; postId?: string; subredditName: string }
```

- **Live adapter** (`src/server/platform/reddit.ts`) uses call shapes we verified on a test subreddit: `reddit.submitCustomPost({ title })`; `reddit.submitComment({ id: postId, text, runAs: 'USER' })`, which needs `"permissions": { "reddit": { "asUser": ["SUBMIT_COMMENT"] } }` in `devvit.json`; `reddit.setUserFlair({ subredditName, username, text })`, which runs as the app account; and the flair read-back above. The flair-clearing call is still to be confirmed.
- **Fake** (`platform/fake-reddit.ts`) records calls, holds a flair per user and can be told to fail.
- `RequestCtx` is read from the Devvit `context` in `platform/context.ts` and passed into services.

## Client API layer

([ADR-0007](DECISIONS.md#adr-0007-client-api-seam-with-a-mock-adapter-for-the-prototype))

```ts
interface GameApi {
  splash(): Promise<SplashResponse>;          game(): Promise<GameResponse>;
  solve(req: SolveRequest): Promise<SolveResponse>;   // rejects with ApiFailure
  tutorialDone(): Promise<void>;              reveal(req: PuzzleRef): Promise<RevealResponse>;
  share(req: PuzzleRef): Promise<ShareResponse>;      setFlair(req: FlairRequest): Promise<FlairResponse>;
}
type ApiFailure = { kind: 'rejected'; code: ErrorCode } | { kind: 'unavailable' }; // 4xx vs network/5xx
interface ClientPlatform { expand(e: Event): void; canCommentAsPlayer(e: Event): Promise<boolean>;
  showLogin(): void; copy(text: string): Promise<void> }
```

- **HTTP adapter** (`api/http.ts`): same-origin `fetch`; 4xx becomes `rejected`, network errors and 5xx become `unavailable`. The save queue retries only `unavailable`.
- **Mock adapter** (`api/mock/`): an in-memory server stand-in built on the real engine and library, so the prototype plays real puzzles and verifies solves as the server does. URL parameters pick the scenario: `?puzzle=N`, `?scenario=new|returning|solved|revealed|logged-out|flair-prompt|save-reject|save-flaky|save-down`, `?latency=ms`, `?archive=1`, `?best=over` (a best result over Par), `?solvers=N` (stats sample size), `?nextin=seconds` (countdown to the next puzzle), `?flair=unavailable` and `?share=fail` (error states). Its `splash()` returns `player: null` in the `logged-out` scenario and `player: { streak }` from its in-memory streak otherwise (AC-113, AC-114).
- **ClientPlatform** has a live adapter over `@devvit/web/client` (`requestExpandedMode`, `canRunAsUser`, `showLoginPrompt`) and a browser adapter for the prototype (expand navigates to `game.html`).
- **Adapter selection:** `src/client/boot.ts` dynamically imports the mock pair when `import.meta.env.MODE === 'mock'` and the live pair otherwise.

## HTTP endpoints

Contract types live in `src/shared/api.ts`; request bodies are checked by hand-written guards there (no schema library). The server takes the user and post from the platform context, never from the body.

| Method and path | Milestone | Body | 200 response | Errors |
|---|---|---|---|---|
| `GET /api/splash` | M1 | - | `SplashResponse` | 404 `unbound-post` |
| `GET /api/game` | M1 | - | `GameResponse` | 404 `unbound-post` |
| `POST /api/solve` | M1 | `SolveRequest` | `SolveResponse` | 400 `bad-request`, `wrong-puzzle`; 401 `logged-out`; 409 `revealed`; 422 `invalid-placements` (with `issues`), `not-solved`; 503 `server-error` (save lock busy; the client retries) |
| `POST /api/tutorial-done` | M1 | `{}` | `{ ok: true }` | 401 `logged-out` |
| `POST /api/reveal` | M2 | `PuzzleRef` | `RevealResponse` | 400, 401, 409 `already-solved` |
| `POST /api/share` | M2 | `PuzzleRef` | `ShareResponse` | 401; 409 `not-solved`, `already-shared`; 502 `comment-failed` (with `text` for the copy box) |
| `POST /api/flair` | M2 | `FlairRequest` | `FlairResponse` | 401 |

Every error body is `ErrorResponse`. Internal endpoints, called by the platform: `POST /internal/menu/create-post` (form with the puzzle number, default today's clamped to the library), `POST /internal/form/create-post` (calls `ensurePost`, navigates to the post), `POST /internal/triggers/on-app-install` and `/on-app-upgrade` (reconcile jobs, ensure today's post if its puzzle exists) and `POST /internal/scheduler/daily-post` (always `{}` with 200).

### Contract types

```ts
interface PuzzleRef { puzzle: number }
interface PublicPuzzle { number: number; dateUtc: string; difficulty: 1 | 2 | 3;
  par: number; rows: string[]; tray: Tray }                      // never a solution
interface Best { parts: number; rank: Rank; placements: Placement[] }
interface PuzzleStats { solvers: number; atParPercent: number | null } // null when solvers < 5
type FlairChoice = 'unset' | 'on' | 'off' | 'unavailable';
interface FlairPrompt { currentFlair: string | null }
interface SplashResponse { puzzle: Pick<PublicPuzzle, 'number' | 'par' | 'difficulty' | 'rows'>;
  isArchive: boolean; solvers: number | null;
  player: { streak: number } | null;               // null = logged-out viewer (AC-113, AC-114)
  me: { rank: Rank; bestParts: number } | null }   // this puzzle's best; non-null only if player is non-null and solved it
interface GameResponse {
  puzzle: PublicPuzzle; isArchive: boolean; serverNow: string; nextPuzzleAt: string;
  player: null | {                                   // null when logged out
    username: string; tutorialDone: boolean; state: 'new' | 'solved' | 'revealed';
    best: Best | null; revealedSolution: Placement[] | null; streak: number;
    flair: FlairChoice; flairPrompt: FlairPrompt | null; sharedParts: number | null };
  stats: PuzzleStats | null;                        // null in M1
}
interface SolveRequest { puzzle: number; placements: Placement[] }   // at most 36 placements
interface SolveResponse { improved: boolean; best: Best; streak: number | null;
  stats: PuzzleStats | null; flairPrompt: FlairPrompt | null }
interface RevealResponse { solution: Placement[]; streak: number }
interface ShareResponse { status: 'posted'; commentId: string; text: string }
interface FlairRequest { on: boolean }
interface FlairResponse { flair: FlairChoice }
type ErrorCode = 'bad-request' | 'logged-out' | 'unbound-post' | 'wrong-puzzle' | 'invalid-placements'
  | 'not-solved' | 'revealed' | 'already-solved' | 'already-shared' | 'comment-failed' | 'server-error';
interface ErrorResponse { error: ErrorCode; message: string; issues?: PlacementIssue[]; text?: string }
```

The client reads the viewer's login state on the card only from `SplashResponse.player`, never from `me`, because a logged-in player who has not solved also has `me: null`. The tutorial hand-off (AC-24, AC-115, AC-116) and the share confirmation (AC-83, AC-118) need no contract change; see [Other client modules](#other-client-modules).

## Client modules

### Input: tap and drag over one command set

Placement input is in M1 (owner decision, 2026-12-02). Two front-ends produce the same commands, so the rules live in one place:

```ts
type BoardCommand =
  | { type: 'place'; row: number; col: number; part: PartKind }
  | { type: 'rotate'; row: number; col: number }
  | { type: 'move'; from: Cell2; to: Cell2 }          // keeps part and orientation
  | { type: 'remove'; row: number; col: number }
  | { type: 'select'; part: PartKind } | { type: 'clear' };
```

- **Tap front-end** (`game/input/tap.ts`): tap an Empty cell places the selected part; tap a part rotates it; hold 450 ms or right-click removes; keys as AC-38.
- **Drag front-end** (`game/input/drag.ts`, Pointer Events with pointer capture): drag from a tray item and drop on an Empty cell is `place`; drag a placed part to an Empty cell is `move`; drop it off the board is `remove`; a drop anywhere invalid snaps back with a shake. A press on a placed part becomes a drag once the pointer travels 8 px; before that, release is a tap and 450 ms still is a hold, so tap, hold and drag never conflict.
- **Board state** (`game/board-state.ts`): pure `reduce(state, command)`. It owns tray counts and all legality (count 0, non-Empty cells, occupied destinations), so a command is legal or a no-op whichever front-end sent it. Unit-tested once, front-ends tested only for the command they emit.

### Other client modules

- **Run player** (`game/use-run-player.ts`): steps `RunTrace.frames` at 120 ms, skips to the end on input (AC-40) or under reduced motion (AC-98). **Status line** (`game/status.ts`): `summarize(trace)`.
- **Save queue** (`game/save-queue.ts`): injected timer and storage; retries `unavailable` at 2, 4 and 8 seconds, then offers Retry and keeps the pending save in local storage, resent when the same puzzle opens (AC-52, AC-53).
- **Local storage** (`storage/local.ts`): `signalcraft:v1:board:{n}` (draft), `signalcraft:v1:pending:{n}`, `signalcraft:v1:tutorial`, `signalcraft:v1:muted`, `signalcraft:v1:hint-remove`.
- **Splash** (`splash.tsx`, `components/SplashApp.tsx`): draws the preview from `rows` without the engine, to stay inside the 100 KB budget. It picks the logged-in or logged-out card from `player` (AC-113, AC-114); the streak is shown even when it is 0 (spec open question 17), and the logged-out look and message come from the design.
- **Tutorial hand-off** (`game/GameView.tsx`, `game/PlayScreen.tsx`; AC-24, AC-115, AC-116): client-only. At the tutorial solve the client marks the tutorial done in local storage and, when logged in, calls `tutorialDone()` without waiting, before the "You did it" strip appears; the daily puzzle opens only from that strip's button. Uses the existing endpoint; no contract change.
- **Share confirmation** (`components/SharePanel.tsx`; AC-83, AC-118): after a posted share, the panel quotes `ShareResponse.text` under "Comment posted on this puzzle". The text is held in component state with the part count it was posted for, so it disappears when the best improves and is not shown on a later visit (`GameResponse.player.sharedParts` only keeps Share disabled). No contract change.

## Enforced conventions

ESLint rules in `eslint.config.js`:

- `src/shared/**`: `no-restricted-syntax` bans `Date.now()`, `new Date()` with no argument, `Math.random`, `performance`, `fetch` and `localStorage` (determinism, AC-13).
- `src/client/**` except `src/client/api/mock/**`: `no-restricted-imports` bans `**/shared/puzzles/**` (AC-18).
- `src/client/**`, `src/server/**`, `src/shared/**`: `no-restricted-imports` bans `**/dev/**`.
- `src/server/**` except `index.ts` and `platform/**`: `no-restricted-imports` bans `@devvit/web/server`.
- The TypeScript project references already stop the client from importing `src/server`.

## Directory layout

```
devvit.json             app name, entrypoints, permissions, scheduler task, menu, form, triggers
vite.config.ts          Devvit build (template)
vite.proto.config.ts    prototype and authoring dev server: root src, react + tailwind, mode mock, save middleware
vitest.config.ts        test projects unit, ui, slow
eslint.config.js
tools/tsconfig.*.json   project references (template, plus tsconfig.dev.json)
src/shared/             engine/, puzzles/ (data/NNN.json, library.ts), calendar.ts, share.ts, tutorial.ts, api.ts
src/server/             index.ts (live wiring), app.ts (createApp(deps)), routes/, game/, store/, daily/, platform/
src/client/             splash.html, splash.tsx, game.html, game.tsx, boot.ts, api/, platform/, game/, storage/, sound/, components/
src/dev/author/         author.html and the authoring page (dev server only)
```

Tests sit next to the code as `*.test.ts(x)`; slow tests are `*.slow.test.ts`. `createApp(deps)` returns the Hono app, so route tests call `app.request()` with fakes and no network.

## Test strategy

| Layer | What | How |
|---|---|---|
| Engine | AC-1 to AC-15, determinism | unit tests per rule on tiny boards written as `rows`; golden trace snapshots |
| Library | AC-16, AC-17 | content test over every file through `checkPuzzle` |
| Store | best, streak, stats, idempotency, prefs, deletion | contract tests on `createResultStore(createMemoryRedis())` |
| Daily poster | AC-67 to AC-71 | `ensurePost` twice, concurrent claim, no puzzle, reconcile over a fake `JobScheduler` with duplicates and stale names |
| Routes and service | AC-50 to AC-55, AC-18, AC-63, AC-113, AC-114, flair prompt | `app.request()` with the store fake, fake Reddit and a fixed clock |
| Client units | board state, both input front-ends, save queue, status, share text | Vitest; `@testing-library/react` where an AC names visible output |
| Slow | build, bundle budgets, no library or authoring sentinel in `dist/client` | `src/build.slow.test.ts` |

There is no browser end-to-end suite (Prototype posture); layout ACs (AC-95 to AC-97) are checked by screenshot.

## Prototype

The project owner accepted the prototype on 2026-12-02; its screens are the real game screens and its mock adapter stays as the design and test harness.

- **Preview command:** `npm run proto`, then open `http://localhost:5173/client/game.html` (expanded view) and `http://localhost:5173/client/splash.html` (feed card), with `?scenario=` and `?puzzle=` as in [Client API layer](#client-api-layer). The authoring page is `http://localhost:5173/dev/author/author.html`.
- **Screenshot command:** `npx playwright screenshot --viewport-size "320,568" --wait-for-timeout 1000 "http://localhost:5173/client/game.html?scenario=new" "screenshots/game-320x568.png"` (`screenshots/` is git-ignored).
- In playtest, the same client runs with the live adapters: `npm run dev`.

## Configuration

There are no environment variables and no `.env` file; `.env.example` is not needed. Devvit CLI credentials are stored by `devvit login` outside the repo. Settings:

| Setting | Where | Value |
|---|---|---|
| App name | `devvit.json` `name` | `signalcraftdaily` |
| Playtest subreddit | `devvit.json` `dev.subreddit` | the owner's private test subreddit |
| Launch date | `src/shared/calendar.ts` `LAUNCH_DATE` | `2026-12-08` |
| Daily cron | `devvit.json` task `daily-post` and `DAILY_CRON` in `src/server/daily` (must match) | `0 0 * * *` |

## Setup requirements

### Tools

| Tool | Minimum version | Check |
|---|---|---|
| Node.js | 24.0 | `node --version` |
| npm | 10 | `npm --version` |
| Git | 2.40 | `git --version` |
| Devvit CLI (project dependency, run through npx) | 0.15.6 | `npx devvit --version` |
| Devvit login | - | `npx devvit whoami` (log in with `npm run login`) |
| Playwright with Chromium (screenshots only) | 1.50 | `npx playwright --version`; then `npx playwright install chromium` |
| Impeccable (optional design critique) | - | optional; not needed to build, test or run |

### Accounts and credentials

| Service | Environment variable | First needed | Where to get it | Cost | Tests without it |
|---|---|---|---|---|---|
| Reddit account with Devvit developer access | none (`devvit login`) | M1 (playtest) | developers.reddit.com | free | yes: tests use fakes and the mock adapter |
| Private test subreddit the owner moderates | none | M1 | reddit.com, create a community | free | yes |
| Public subreddit with user flair enabled (logged-out check, flair, demo) | none | M2 | reddit.com; Mod Tools > Flair > enable user flair | free | yes |

No paid services.

### Local services

None. Redis and the scheduler are provided by the Devvit platform during playtest; tests use in-memory fakes.

## Spec ambiguities resolved here

- **Which cells can short:** only Empty and part cells have channels, and only accepted entries count. Two leaks into one Blocked cell, or a pulse stopping at the back of a Bend, are not shorts. The literal reading would change only the short tracker in `run.ts`; the content test re-checks every puzzle.
- **Menu post for an existing number (AC-69 vs AC-72):** one post per puzzle number; the menu opens the existing post.
- **Reveal after a run (AC-89):** the server cannot know about runs, so this gate is client-only.
- **Edge leak position:** the last on-board cell with its heading.
- **AC-13 "client build and server build":** tested as the same source module run twice plus golden snapshots.
- **AC-12 loop guard:** no legal placements can make a pulse loop with the current parts kit (see [Engine rules as implemented](#engine-rules-as-implemented)), so AC-12 is tested on the stepping loop directly with an injected ring of states, not through placements. The guard stays in the engine as a safety bound.
- **Splash streak on an archive post (AC-113):** the card shows the player's current streak, the same on every post, not a streak as of that puzzle's day.

### Owner decisions and working assumptions

- **Owner decisions (2026-12-02):** drag input in M1 alongside tap, keyboard and right-click ([Input](#input-tap-and-drag-over-one-command-set)); 5 puzzles for M1 and 21 for M2 with a dev-only authoring page; the flair prompt after the first on-day solve ([Flair prompt](#flair-prompt)); parts kit unchanged, no straight wire. The spec's drag non-goal, open question 6 and AC-80 default are superseded by these.
- **Owner decisions at prototype acceptance (2026-12-02):** the splash shows the player's streak and has a distinct logged-out look ([ADR-0009](DECISIONS.md#adr-0009-the-splash-response-carries-the-viewers-login-state-and-streak)). The game UI says "No. N" and "lamps"; this is display copy only, and code, the puzzle format and the contract keep `number` and `target`.
- **Spec recommendations we adopt:** all other answers in spec section 7. If overridden: a straight wire is a new `PartKind`, one row in the part table and a share emoji, but every puzzle's Par must be re-authored; leaks failing, three colours, timed shorts or rotating Bridge and Inverter change engine rules and need every puzzle re-checked (three colours also changes the `rows` alphabet); day boundary and on-day timing touch `calendar.ts` and the game service only; launch date, puzzle count and the out-of-puzzles rule touch `LAUNCH_DATE`, the library and `runDaily`; the reveal gate, sound and stats threshold are one client rule or constant each.

### Platform facts still to confirm

Logged-out rendering on a public subreddit, and that the splash's `/api/splash` request carries the viewer's user id when logged in and none when logged out (AC-113, AC-114); whether a consent dialog appears before the first comment; the flair-clearing call; the exact `RedisLike` method names and the `set nx` return value; and that config cron runs in UTC. Checked: there is no account-deletion trigger for `deleteUser` in Devvit Web 0.15.6, and the gap is recorded under [Results store](#results-store).

## Expensive to change

These are the choices that cost real work, or break players' saved progress, if we change them after launch. Everything else in this document can change within a normal update.

- **Puzzle rules and part rotations** (the engine, its orientation numbers): every saved best board, every unsent save on a player's phone and every puzzle's Par are checked against these rules. Changing a rule after launch can turn a board players already solved into an unsolved one and make posted Par values wrong.
- **Puzzle numbering and launch date:** each puzzle's date is worked out as launch date plus its number, and each Reddit post is tied to its number for good. Renumbering puzzles or moving the launch date after the first post would put old posts on the wrong dates and break streaks.
- **Stored data layout** (the Redis keys and what each holds): players' results, streaks and preferences live in each subreddit's own storage, and there is no tool to reshape it. Renaming or restructuring a record means writing server code that reads the old form and rewrites the new one for every player.
- **Messages between the game and the server** (the HTTP contract, including the splash's streak and login fields): the game and the server ship together, so this is the cheapest item here. The catch is that unsent saves kept on players' phones are replayed later in the old shape, so the solve request must stay readable across versions.
- **App name:** fixed at the first upload. Every install and every post belongs to that name, so changing it means a new app and starting over.
- **Daily scheduled task name and time** (`daily-post`, 00:00 UTC): the platform keeps old scheduled jobs after an update. Renaming the task needs the clean-up code to know the old name, or a stale job keeps firing every day (the claim key still stops it posting twice).
- **Permissions** (posting comments as the player): moderators approve these when they install the app. Asking for more later may need every subreddit to approve again.
- **Flair replacement:** when a player turns on streak flair we keep only the text of their old flair. Any colours or template styling it had are lost and cannot be brought back later.
- **Post titles:** Reddit does not let anyone edit a post title. Whatever wording the daily post uses on launch day ("SignalCraft #N" today, see spec open question 16) stays on those posts permanently, even if we change it for later posts.
- **Hosting on Devvit:** storage, the daily scheduler and player identity are all Reddit platform services. Moving off Devvit would mean replacing every one of those connections and moving all stored data.
