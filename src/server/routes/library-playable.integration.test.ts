import { describe, expect, it } from 'vitest';
import type { Hono } from 'hono';
import type { ErrorResponse, GameResponse, SolveResponse, SplashResponse } from '../../shared/api';
import { dateOfPuzzle } from '../../shared/calendar';
import { getPuzzle, puzzleCount } from '../../shared/puzzles/library';
import type { LibraryPuzzle } from '../../shared/puzzles/library';
import { createApp } from '../app';
import { createGameService } from '../game/service';
import type { RequestCtx } from '../platform/context';
import { createFakeReddit } from '../platform/fake-reddit';
import { createMemoryRedis } from '../store/memory-redis';
import { createResultStore } from '../store/results';

const LAUNCH = '2026-12-08';

const LIBRARY_NUMBERS = Array.from({ length: puzzleCount() }, (_, i) => i + 1);

function puzzle(n: number): LibraryPuzzle {
  const found = getPuzzle(n);
  if (found === undefined) throw new Error(`puzzle ${n} is missing from the library`);
  return found;
}

/** Binds one post per library puzzle and serves them from one app, on the puzzle's own date. */
async function setupFor(n: number) {
  const day = new Date(`${dateOfPuzzle(n, LAUNCH)}T12:00:00Z`);
  const clock = () => day;
  const store = createResultStore(createMemoryRedis(clock), { now: clock });
  for (const m of LIBRARY_NUMBERS) await store.bindPost(`t3_p${m}`, m);
  const service = createGameService({ store, reddit: createFakeReddit(), clock, launch: LAUNCH });
  const ctx: RequestCtx = { userId: 't2_ada', username: 'ada', postId: `t3_p${n}`, subredditName: 'test_sub' };
  const app = createApp({ service, readCtx: () => ctx });
  return { app, store };
}

async function solve(app: Hono, n: number, placements: LibraryPuzzle['solution']): Promise<Response> {
  return app.request('/api/solve', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ puzzle: n, placements }),
  });
}

describe('every library puzzle is playable through the app', () => {
  it('the library numbers run from 1 with no gaps', () => {
    expect(LIBRARY_NUMBERS.every((n) => getPuzzle(n) !== undefined)).toBe(true);
    expect(getPuzzle(puzzleCount() + 1)).toBeUndefined();
  });

  it.each(LIBRARY_NUMBERS)('puzzle %i: the views carry no solution, the empty board fails and the solution solves at Par (AC-16, AC-18)', async (n) => {
    const p = puzzle(n);
    const { app } = await setupFor(n);

    const splashRes = await app.request('/api/splash');
    const splashText = await splashRes.text();
    expect(splashRes.status).toBe(200);
    expect(splashText).not.toContain('"orientation"');
    expect(splashText).not.toContain('"solution"');
    const splash = JSON.parse(splashText) as SplashResponse;
    expect(splash.puzzle).toEqual({ number: n, par: p.par, difficulty: p.difficulty, rows: [...p.rows] });

    const gameRes = await app.request('/api/game');
    const gameText = await gameRes.text();
    expect(gameText).not.toContain('"orientation"');
    const game = JSON.parse(gameText) as GameResponse;
    expect(game.puzzle.number).toBe(n);
    expect(game.puzzle.tray).toEqual(p.tray);
    expect(game.puzzle.dateUtc).toBe(dateOfPuzzle(n, LAUNCH));
    expect(game.isArchive).toBe(false);

    const empty = await solve(app, n, []);
    expect(empty.status).toBe(422);
    expect(((await empty.json()) as ErrorResponse).error).toBe('not-solved');

    const solved = await solve(app, n, [...p.solution]);
    expect(solved.status).toBe(200);
    const body = (await solved.json()) as SolveResponse;
    expect(body.improved).toBe(true);
    expect(body.best).toMatchObject({ parts: p.par, rank: 'par' });
    expect(p.solution).toHaveLength(p.par);

    const again = (await (await solve(app, n, [...p.solution])).json()) as SolveResponse;
    expect(again.improved).toBe(false);
  });
});
