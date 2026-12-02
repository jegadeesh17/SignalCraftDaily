# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Reddit Devvit Web interactive post: React + Vite + Tailwind client, Node server on Devvit (redis, scheduler, Reddit API). Chosen by the project owner's team; details in docs/ARCHITECTURE.md.

## Users

Primary: casual Reddit users scrolling their feed on a phone, who notice the daily post, give it 2 to 5 minutes, and have never read any rules. Secondary: hackathon judges who open the demo post cold, on desktop or mobile, and decide within a minute whether it is delightful and polished.

## Product Purpose

SignalCraft Daily is a daily pulse-routing puzzle. Each day a new 6x6 board is posted to the subreddit; the player places a small kit of parts (Bend, Splitter, Bridge, Inverter) so that coloured pulses (Amber and Cyan) travel from emitters to matching targets, then tries to match or beat Par (the number of parts in our own solution). Success means players come back tomorrow: the daily ritual and the streak are the outcome the product is built around.

## Positioning

A calm, tactile, non-word daily puzzle where you build a tiny circuit and watch it run, scored by economy of parts rather than speed. No timer, deterministic rules, and every solve is replayed and verified by the server, so streaks and "% hit Par" stats are trustworthy.

## Operating Context

- Lives inside a Reddit post: a small inline card in the feed (the splash) and an expanded view after tapping Play. Both must fit their viewports with no scrolling for the core loop.
- Mostly one-handed phone use in short sessions; desktop with mouse and keyboard is also supported.
- One puzzle per UTC day (05:30 IST), posted automatically. Players return to the same post to see their end card.
- Community loop: a spoiler-free result comment, optional streak flair, and "% of players who hit Par".

## Capabilities and Constraints

- Input: tap to place and rotate, drag from the tray, drag to move, drag off the board to remove, plus keyboard and right-click equivalents.
- No timer; unlimited runs; the rank is Under Par / Par / Solved.
- Logged-out players can play, but nothing is saved.
- 21 hand-made puzzles cover Dec 8 to Dec 28, 2026; no generator.
- Hackathon rules: Devvit Web only; must not be themed on Reddit, Snoo or karma.

## Brand Commitments

Name: SignalCraft Daily. No other assets or brand commitments exist yet.

## Evidence on Hand

None yet: no players, stats, testimonials or screenshots. Never fabricate player counts or quotes in UI mock content beyond clearly fake prototype data.

## Product Principles

1. Learn by touching: the first puzzle teaches itself; no rule text before play.
2. Tomorrow matters most: the end card's hero is the streak and the countdown to the next puzzle.
3. Calm, not twitchy: no timers or punishment; failure shows where the pulse went, never a scolding.
4. Spoiler-free community: sharing celebrates the result without revealing the solution.
5. Honest stats: every number shown comes from verified solves.

## Accessibility & Inclusion

Colour-blind-safe pulses (Amber = circle, Cyan = square; wrong hits also carry a cross glyph), full keyboard play, reduced-motion support for the pulse animation, and touch targets sized for thumbs inside a feed card.
