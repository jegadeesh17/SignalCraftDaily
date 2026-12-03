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
