# Architecture Decision Records

Why SignalCraft Daily is built the way it is: each significant technical choice, the options we rejected and what we accepted in return. The design itself is in [ARCHITECTURE.md](ARCHITECTURE.md).

| ID | Title | Status | Date |
|---|---|---|---|
| [ADR-0001](#adr-0001-build-on-the-devvit-web-react-template) | Build on the Devvit Web React template | Accepted | 2026-12-02 |
| [ADR-0002](#adr-0002-use-vitest-as-the-test-runner) | Use Vitest as the test runner | Accepted | 2026-12-02 |
| [ADR-0003](#adr-0003-share-one-deterministic-engine-and-replay-solves-on-the-server) | Share one deterministic engine and replay solves on the server | Accepted | 2026-12-02 |
| [ADR-0004](#adr-0004-hand-made-puzzles-with-par-from-our-own-solution) | Hand-made puzzles with Par from our own solution | Accepted | 2026-12-02 |
| [ADR-0005](#adr-0005-store-results-in-devvit-redis-with-per-user-hashes-and-a-per-puzzle-sorted-set) | Store results in Devvit Redis with per-user hashes and a per-puzzle sorted set | Accepted | 2026-12-02 |
| [ADR-0006](#adr-0006-daily-post-by-config-cron-with-a-claim-key-and-job-reconciliation) | Daily post by config cron with a claim key and job reconciliation | Accepted | 2026-12-02 |
| [ADR-0007](#adr-0007-client-api-seam-with-a-mock-adapter-for-the-prototype) | Client API seam with a mock adapter for the prototype | Accepted | 2026-12-02 |
| [ADR-0008](#adr-0008-reddit-actions-behind-a-seam-comments-as-the-player-flair-as-the-app) | Reddit actions behind a seam: comments as the player, flair as the app | Accepted | 2026-12-02 |
| [ADR-0009](#adr-0009-the-splash-response-carries-the-viewers-login-state-and-streak) | The splash response carries the viewer's login state and streak | Accepted | 2026-12-02 |
| [ADR-0010](#adr-0010-post-bindings-live-in-the-results-store) | Post bindings live in the results store | Accepted | 2026-12-02 |
| [ADR-0011](#adr-0011-rank-is-derived-from-par-not-stored) | Rank is derived from Par, not stored | Accepted | 2026-12-02 |
| [ADR-0012](#adr-0012-saves-take-a-short-per-player-lock-so-the-better-result-always-wins) | Saves take a short per-player lock so the better result always wins | Accepted | 2026-12-02 |

## ADR-0001: Build on the Devvit Web React template

Date: 2026-12-02
Status: Accepted

### Context

The game must run inside a Reddit post, with a small card in the feed and a larger game view. Reddit's developer platform, Devvit, offers official starter templates. The hackathon deadline is days away, so the stack must be one we have already seen working on Reddit, and judges reward polish, accessibility and fast loading.

### Decision

We start from the official Devvit Web React template (Devvit Web 0.15.6): React 19 and Tailwind CSS 4 for the game screens, Vite 8 for building, a small Hono server, and TypeScript throughout. Before writing the spec we checked the platform calls the game depends on in a throwaway app on a private test subreddit: posting a comment as the player, setting flair, scheduled posts, listing and cancelling jobs, and Redis storage. All worked with this template and these versions. The app name is one setting in `devvit.json` (`signalcraft`, fallback `signalcraft-game`).

### Alternatives considered

- **Devvit Blocks (Reddit's older UI kit):** limited layout and animation; the pulse animation, drag input and keyboard play would be hard to make feel good.
- **A canvas game engine such as Phaser:** good for sprites, but it adds bundle weight against our 100 KB splash budget, and screen-reader labels and keyboard focus per cell are much harder on a canvas than with normal page elements.
- **Plain TypeScript without a UI framework:** smallest bundle, but more hand-written screen code for the many end-card and tutorial states the spec defines.

### Consequences

- We follow the template's layout (`src/client`, `src/server`, `src/shared`) and its build, so platform updates and examples apply directly.
- We fix the template's lint script, which uses single quotes around a file pattern and fails on Windows.
- We are tied to Devvit's hosting, Redis and scheduler; see "Expensive to change" in the architecture.

## ADR-0002: Use Vitest as the test runner

Date: 2026-12-02
Status: Accepted

### Context

The template ships a bare test script based on Node's built-in test runner. We need fast unit tests for the rules engine and puzzles, server route tests with fake platform services, client tests that render React components, saved "golden" outputs to catch accidental rule changes, and a way to keep slow tests out of the quick check that runs after every change.

### Decision

We use Vitest. It reuses the Vite build setup the template already has, so TypeScript and React code need no extra configuration. It can render components in a simulated browser (jsdom with `@testing-library/react`) and supports snapshots. Slow tests are kept separate by a naming rule (`*.slow.test.ts`) and a separate test group, because Vitest has no tag markers. New development dependencies: `vitest`, `jsdom`, `@testing-library/react`, at versions compatible with Vite 8.

### Alternatives considered

- **Node's built-in test runner (the template default):** no extra install, but it cannot render React components without additional loaders, and slow-test grouping would be hand-rolled.
- **Jest:** widely known, but it needs its own TypeScript and module setup separate from Vite, which is duplicate configuration for no gain here.

### Consequences

- Three test groups: `unit`, `ui` and `slow`. The quick check runs the first two.
- Adds three development-only packages; nothing ships to players.

## ADR-0003: Share one deterministic engine and replay solves on the server

Date: 2026-12-02
Status: Accepted

### Context

Players must see pulses move instantly when they press Run, with no wait for the server, and logged-out players must be able to play fully. But saved results feed streaks and "% hit Par" stats, so the server cannot trust a client that simply says "I solved it in 3 parts".

### Decision

The puzzle rules live in one module of plain functions in shared code: given a board and the player's placements, it returns the step-by-step pulse trace and a verdict. It reads no clock, uses no randomness and does no network or storage access, which lint rules enforce. The client imports it to animate runs. When a logged-in player solves, the client sends only the puzzle number and the placements; the server runs the same module, counts the parts itself, works out the rank and only then stores anything.

### Alternatives considered

- **Trust the client's result:** simplest, but anyone could post a fake best score and distort the stats.
- **Run the rules only on the server:** a network round trip on every Run press makes the game feel slow, and logged-out play would need the server too.
- **Separate client and server implementations:** two copies of the rules would drift apart, and a player could see "solved" that the server then rejects.

### Consequences

- The client and the server always agree on what solves a puzzle.
- The engine is the most expensive thing to change after launch: stored best boards and every puzzle's Par depend on its rules.
- The same module powers the puzzle content checks and the authoring page.

## ADR-0004: Hand-made puzzles with Par from our own solution

Date: 2026-12-02
Status: Accepted

### Context

The game needs one good puzzle per day: 5 for the first playable version and 21 for the judging window (2026-12-08 to 2026-12-28). Puzzle quality decides the "daily content" score. Proving the true minimum number of parts for a puzzle is a hard search problem, and a generator tends to produce dull boards.

### Decision

Every puzzle is made by hand and stored as one small JSON file in the repository, holding the board, the parts tray, the difficulty and our own solution. Par is the number of parts in our solution, which players may beat. An automated content check runs every puzzle's solution through the engine and fails the build if it does not solve, if Par does not equal its part count, if the tray rules are broken, if numbering has gaps or if the difficulty does not match the weekday. To make 21 puzzles quickly, a dev-only authoring page lets the designer edit a board, place a solution with the real game controls, see the run, and save the JSON with Par computed by the engine. That page is served only by the local development server and is never part of the app players load. The puzzle files sit in shared code so the prototype and the authoring page can use them; lint rules, a production-only loading switch and a build check keep solutions out of the player's download.

### Alternatives considered

- **Puzzle generator plus solver:** could produce endless content and exact Par, but is days of work with uncertain quality, and an exact solver is a hard search problem.
- **Puzzles stored in Redis and edited by moderators:** content could change without a new upload, but a broken puzzle could go live without the content check.
- **Puzzle files only in server code:** stronger isolation of solutions, but the prototype and authoring page could not use the real puzzles, so they would be play-tested late.

### Consequences

- Par is "our best", not a proven minimum; some players will beat it, which the rank "Under Par" celebrates.
- Adding a puzzle means a new file and a new upload of the app.
- Once a puzzle is posted, its number, board and Par must not change.

## ADR-0005: Store results in Devvit Redis with per-user hashes and a per-puzzle sorted set

Date: 2026-12-02
Status: Accepted

### Context

We must store each player's best result per puzzle, their streak, a few preferences (tutorial done, flair choice) and which post shows which puzzle, and work out per-puzzle stats: how many players solved, and what share hit Par. Devvit provides a Redis database per installed subreddit and no other storage. The same result may arrive twice (automatic retries), and the platform requires that a deleted account's data can be removed.

### Decision

We use Devvit Redis behind a small store interface. Each player has three records: a hash of their per-puzzle results (`u:{userId}:puzzles`), a streak record and a preferences hash. Each puzzle has a sorted set (`p:{n}:best`) mapping player to best part count, from which the solver count and the at-or-under-Par count are read. Posts are bound to puzzles with `post:{postId}`, and `daily:{n}` guards the one-post-per-day rule. Updates are "best only" and the streak counts a puzzle once, so a repeated save changes nothing. Tests use the real store code over a small in-memory imitation of Redis.

### Alternatives considered

- **Counter fields updated on every save, guarded by a lock:** faster stats reads at scale, but a lost update or retry could miscount, and a lock adds failure cases.
- **One record per user per day (keyed by date):** simple, but archive posts and Improve work by puzzle number, not date, and deleting a user's data would need a scan the platform does not offer.
- **A second, hand-written in-memory store for tests:** would duplicate the storage rules, and the two could drift.

### Consequences

- Deleting a user is a short, known list of keys.
- Reading "% hit Par" lists the members at or under Par; that is fine at hackathon scale and can become a counter later.
- Two different better results from one player at the same instant could race, and the last write wins; we accept that for the prototype. (Amended by ADR-0012: saves now take a short per-player lock, so the better result always wins.)
- Key names and value shapes are expensive to change once players have data.

## ADR-0006: Daily post by config cron with a claim key and job reconciliation

Date: 2026-12-02
Status: Accepted

### Context

At 00:00 UTC each day the app must post that day's puzzle on its own, and never post twice for the same day. On a test subreddit we confirmed three platform facts: a scheduled task declared in `devvit.json` fires and can create posts; an app upgrade registers scheduled jobs again with new ids; and removing a task from `devvit.json` does not stop an already registered job, which must be cancelled by id.

### Decision

- **Schedule:** one task, `daily-post`, declared in `devvit.json` with cron `0 0 * * *`.
- **Never two posts:** before creating a post, the app claims `daily:{n}` in Redis with a "set only if missing" write that expires after 5 minutes, then replaces the claim with the new post's id. A second run, a duplicate job or the moderator menu sees the claim and creates nothing. If posting fails, the claim is released so a retry can post.
- **Clean up jobs:** on install, on upgrade and at the start of every daily run, the app lists the scheduled jobs, keeps exactly one `daily-post` job with the current cron and cancels the rest. A run started by an unknown task name cancels that job and does nothing else.
- **Midnight edge:** the daily run picks the puzzle from the current time rounded to the nearest minute, so a job firing a moment early still posts the new day's puzzle.

### Alternatives considered

- **Register the daily job from code at install, with no cron in config:** full control over the job, but this call shape was not verified on the platform, and config tasks would still need cleaning up.
- **Chain one-off jobs, each scheduling the next day:** one failed run would silently stop all future posts.
- **Rely on job clean-up alone, without the claim key:** a duplicate job firing before clean-up would create a second post.

### Consequences

- Duplicate jobs, re-runs and the menu are all safe; at worst a duplicate job does nothing for a day until the next clean-up.
- The task name `daily-post` is effectively permanent: a rename needs the clean-up to know the old name.
- That the platform evaluates cron in UTC is still to be confirmed in playtest.

## ADR-0007: Client API seam with a mock adapter for the prototype

Date: 2026-12-02
Status: Accepted

### Context

Puzzle quality and feel must be judged early, in a clickable prototype, before the server work is done. Running everything inside Reddit's playtest is slow for design iteration, and platform client calls (opening the expanded view, asking for comment permission) do not exist in a normal browser.

### Decision

The client talks to the server only through one interface, `GameApi`, and to Reddit's client features only through `ClientPlatform`. Each has a live version and a mock version. The mock `GameApi` keeps state in memory and uses the real engine and real puzzles, so solves are checked exactly as the server will check them; URL parameters choose scenarios such as a returning player, logged out, the flair prompt or a failing save. A separate local preview (`npm run proto`) loads the mock versions; the Reddit build loads the live ones. The choice is made at build time, so the mock never ships to players. The prototype screens become the real game screens.

### Alternatives considered

- **Build the prototype directly in Reddit playtest:** no mock to maintain, but every change waits for an upload, and error states are hard to trigger on demand.
- **Intercept network requests with a mocking library:** imitates HTTP rather than the game, adds a dependency, and still needs the Reddit client calls faked.
- **A throwaway prototype in separate code:** fast to sketch, but the work is thrown away and the real screens would be built twice.

### Consequences

- The mock must keep up with every change to the API types; both use the same shared types, so the type checker reports drift.
- Any screen state can be screenshotted at a fixed phone size for review.

## ADR-0008: Reddit actions behind a seam: comments as the player, flair as the app

Date: 2026-12-02
Status: Accepted

### Context

Sharing posts a spoiler-free comment from the player's own account, and players can show their streak as subreddit flair. Both are calls to Reddit, an external service, and both touch a player's public identity, so they must happen only after a clear player action. We confirmed on a test subreddit that commenting as the player requires the `SUBMIT_COMMENT` user permission in `devvit.json`, and that flair is set by the app account and can be read back. The project owner decided that flair is offered with a one-tap prompt after the first on-day solve, with a warning when it would replace the player's current flair.

### Decision

All Reddit calls go through one server interface, `RedditActions` (create post, comment as player, read current flair, set or clear flair), with a live adapter and a fake for tests. The server builds the share text itself from the stored result, so the app never posts text supplied by the client. The client checks the player's comment permission first and falls back to a copy box if it is declined or the comment fails. Before replacing a player's flair, the server stores its text and restores it when the player turns streak flair off. Flair failures are logged and shown as "Flair unavailable here"; they never block the game.

### Alternatives considered

- **Share through Reddit's share sheet with a link:** verified to open, but the spec excludes link sharing, and a comment keeps the conversation on the puzzle post.
- **Flair as a hidden opt-in toggle only:** safer but rarely discovered; the owner chose a visible prompt.
- **Set flair automatically for every solver:** would overwrite players' chosen flair without consent.

### Consequences

- Moderators approve the comment permission at install; adding more permissions later may need approval again.
- Restoring flair brings back the text only, not any styling from a flair template.
- How to clear flair and whether a consent dialog appears before the first comment are still to be confirmed on the public subreddit.

## ADR-0009: The splash response carries the viewer's login state and streak

Date: 2026-12-02
Status: Accepted

### Context

When the project owner accepted the prototype, they asked for the feed card (the splash) to show the player's current streak, and to look clearly different for someone who is not logged in (AC-113, AC-114). Until now the card only received the puzzle, the solver count and, for a player who had solved, their best result. A logged-in player who had not solved yet looked exactly like a logged-out viewer, and the card had no streak to show. The streak is already stored per player and already shown in the game view.

### Decision

We add one field to the splash response: `player`, which is `{ streak: number }` for a logged-in viewer and `null` for a logged-out one. The server fills it from the same player record and the same "shown streak" rule the game view uses (0 after a missed day, AC-76), so no new stored data is needed. The streak shown is the player's current streak, whichever puzzle post the card belongs to. The existing `me` field (best result on this puzzle) is unchanged and is only ever set when `player` is set. A logged-out viewer gets `player: null` and `me: null`, and the server reads no player data for them. The client decides which card to draw from `player` alone.

### Alternatives considered

- **Two separate fields, `loggedIn` and `streak`:** easy to read, but allows contradictory answers such as "logged out, streak 5"; one field that is either present or absent cannot contradict itself.
- **Fold the existing `me` result into the new `player` field:** tidier, but renames a field the accepted prototype already uses, for no player-visible gain.
- **Let the card ask Reddit's client library whether the viewer is logged in:** avoids a server change for the login signal, but the streak still has to come from the server, and two sources could disagree about who is viewing.
- **Have the card load the full game response:** already has both values, but it is much larger, can trigger a flair lookup, and would push the card past its download budget.

### Consequences

- The card and the game view always show the same streak, because they use the same stored record and rule.
- No new storage key, so nothing extra to delete when a player's data is removed.
- The prototype's mock server must return the new field; the shared types make the type checker report it if it does not.
- That the platform passes the viewer's identity on the card's request, and none for a logged-out viewer, is still to be confirmed on a public subreddit.

## ADR-0010: Post bindings live in the results store

Date: 2026-12-02
Status: Accepted

### Context

Every daily post is tied to one puzzle number, and that tie must never change once the post exists (AC-68). The architecture already gave the results store ownership of this tie and listed its storage key (`post:{postId}`): the daily poster writes it when it creates a post, and the game service reads it whenever a player opens or solves a post. But the results store's list of operations had no operation for writing or reading it, so the code that creates posts and the code that serves them would each have had to reach into storage directly, bypassing the one place meant to hide storage details.

### Decision

The project owner chose to close the gap inside the results store. It gains two operations: `bindPost(postId, puzzle)`, which records the post's puzzle number once and never overwrites it (a repeated call changes nothing), and `puzzleForPost(postId)`, which returns the number, or nothing if the post was never bound. The daily poster calls the first right after it creates a post; the game service calls the second. The daily poster's own "claim" record, which stops two posts being created for the same day, is not affected and stays with the daily poster. This adds to the frozen design; it replaces no earlier decision.

### Alternatives considered

- **A separate post-binding module:** keeps posts and player results apart, but it would be one more boundary to define, fake and test over the same storage, for just two operations. It would also split the store's knowledge of its own storage keys across two places.

### Consequences

- Both callers go through one tested interface, so the "write once, never change" rule is enforced in one place instead of being repeated in each caller.
- The in-memory test version of the store supports post bindings automatically, so tests of the daily poster and the game service need no extra fake.
- The results store's interface grows by two operations that have nothing to do with player results; if post handling grows much further, splitting it out is worth reconsidering.

## ADR-0011: Rank is derived from Par, not stored

Date: 2026-12-02
Status: Accepted

### Context

A player's rank on a puzzle (under Par, at Par, or solved above Par) depends on only two numbers: how many parts the player's best solution used, and the puzzle's Par. Players see their rank on the game screen, after a solve and on the post's card. The design did not say which part of the system works out the rank, and the results store's description returned a best that included the rank. That left open whether the rank would be saved alongside each player's best result or worked out each time it is shown.

### Decision

The project owner chose that rank is never saved. The results store keeps only the part count and the placements of a player's best solution, and hands back exactly that, with no rank. The game service, which already has the puzzle library and therefore each puzzle's Par, works out the rank with the engine's ranking rule whenever it builds a response. Players still receive the rank in every response that showed it before; nothing changes for the app's screens. This adds to the frozen design; it replaces no earlier decision.

### Alternatives considered

- **Save the rank with each player's best result:** saves one small calculation per response, but the saved rank is a copy of information that can be worked out from the part count and Par. If we ever corrected a puzzle's Par, every saved rank for that puzzle would silently become wrong. It would also change the layout of stored player data, which this architecture lists as expensive to change.

### Consequences

- Correcting a puzzle's Par later updates every player's displayed rank for that puzzle automatically, with no data migration.
- The stored player data stays as already designed; no new field is added.
- The rank rule lives in one place (the shared engine) and is applied in one place (the game service), so the server, the prototype and the game screen cannot disagree about it.
- The game service must remember to add the rank everywhere it returns a best result, so the tests of its responses must cover each one.

## ADR-0012: Saves take a short per-player lock so the better result always wins

Date: 2026-12-02
Status: Accepted

### Context

When a player solves a puzzle, the server reads their best result so far, compares the new result with it, and writes the better one back, both to the player's own record and to the puzzle's statistics. These are separate steps with nothing stopping two saves from interleaving. If the same player saves twice for the same puzzle at nearly the same moment (two browser tabs, two devices, or an automatic retry overlapping a new save), both saves can read the old best, and whichever writes last wins, even when it is the worse result. A test that sends a solve using Par (3 parts) and a solve using 4 parts at the same time ended with 4 stored. [ADR-0005](#adr-0005-store-results-in-devvit-redis-with-per-user-hashes-and-a-per-puzzle-sorted-set) accepted this race for the prototype. The project owner has overruled that: the better result must always be kept (AC-57, AC-58).

### Decision

The project owner chose a short lock per player and puzzle. Before a save reads the player's best for a puzzle, it claims a lock record named after that player and puzzle, which disappears by itself after 5 seconds. Only one save can hold it at a time; a second save waits briefly and tries again, up to 5 attempts within about a second. When the save finishes, it removes the lock, but only if the lock is still its own. If a save cannot get the lock after its attempts, it changes nothing and the server answers "temporarily unavailable" (HTTP 503), which the app already treats as "try again later", so the save is retried rather than lost. The same lock covers every operation that rewrites a player's record for a puzzle (solving, and revealing and sharing once they are built). Separately, the puzzle's statistics are only ever updated to a better score, never a worse one, and a save that finds them out of step with the player's best puts them right.

This amends [ADR-0005](#adr-0005-store-results-in-devvit-redis-with-per-user-hashes-and-a-per-puzzle-sorted-set): it replaces that record's accepted race ("the last write wins") and leaves its decision unchanged. It uses only the storage commands the project already relies on.

### Alternatives considered

- **Keep "last write wins":** no extra work per save, but a player who improves their result can see it silently replaced by an older, worse one, which breaks the promise that the best result is kept.
- **Optimistic transactions (watch a record, then commit only if it did not change):** no lock record and no waiting, but it needs storage commands outside the small set we rely on, and the in-memory test version of storage would have to imitate them faithfully.
- **Return "conflict" (HTTP 409) when the lock is busy:** the app treats every 4xx answer as a final refusal, so the save would be dropped instead of retried.

### Consequences

- Each save does a little more work: two extra writes (taking and releasing the lock) and two extra reads (checking it is ours).
- A server that crashes while holding the lock blocks that player's saves for that puzzle for at most 5 seconds; those saves are answered with 503 and retried by the app. Other players and other puzzles are not affected.
- Removing the lock checks and deletes in two steps. If a save ever took longer than 5 seconds and another save claimed the lock in between, the first could remove the second's lock and let a third overlap. This needs a long stall at exactly the wrong moment; we accept it, and the statistics still never move to a worse score.
- Overlapping saves wait for each other, so a player saving from two places at once may see one save take up to about a second longer.
