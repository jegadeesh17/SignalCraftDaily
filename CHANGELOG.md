# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Redis-backed results store (with in-memory fake) supporting best-only solve tracking, per-player save locking, tutorial completion preference, and post-to-puzzle bindings (`ADR-0012`).
- Reddit actions interface, request context extraction, and fake adapter for tests.
- Game service endpoints and server-side solve re-verification for puzzles, feed splash state, solve submission, and tutorial completion.
- Hono HTTP server wiring `/api` routes and live Devvit server entrypoints.
- Idempotent post creation (`ensurePost`), puzzle numbering label helper, and moderator `Create SignalCraft post` menu action.
- Live HTTP client adapter connecting the splash card and game UI to the server.
- Dev-only puzzle authoring data model, dev-server save middleware, and interactive authoring UI.
- Production build guard verifying no leaked puzzle solutions, bundle size budgets, and no disallowed external URLs.
- End-to-end playable daily puzzle flow on live adapters: feed card, 3x3 interactive tutorial, 6x6 board with tap/drag/keyboard/right-click input, pulse run, end card, improve flow, and logged-out play.
- Daily puzzle library expanded to 21 verified puzzles covering 2026-12-08 through 2026-12-28.
- Shared spoiler-free share-text builder formatting the 3-line summary and tray-ordered part emojis.
- On-day streak tracking, distinct-solver and Par-hit statistics, solution reveal (`Revealed` state with streak reset), share state tracking, flair preferences, and user deletion support in the results store and game service.
- Player-attributed comment sharing (`runAs: USER`) with copy-text fallback and per-best posted confirmation on the end card.
- One-tap subreddit user flair opt-in prompt, end-card toggle, automatic streak flair updates, and previous flair restoration.
- Automated daily puzzle posting cron job (`0 0 * * *` UTC) and install/upgrade scheduler job reconciliation.
- Feed splash card viewer context (`ADR-0009`) displaying current streak for signed-in players and a distinct logged-out state.
- End-card Reddit loop controls (share panel, flair prompt and toggle, reveal confirmation dialog, logged-out login prompt) and `Archive · No. N` labelling for past puzzles.
- Synthesized Web Audio sound cues for placement, rotation, removal, pulse run, and solve, with a persistent mute toggle.

### Changed
- Polished mobile layout spacing, splash fit, and `44x44` CSS px plate tool touch targets across narrow viewports.

### Fixed
- Enforced atomic solve/reveal state locking in `ResultStore.recordReveal` so concurrent solve and reveal requests cannot regress a verified solve or misreport streak changes (`ADR-0012`).
