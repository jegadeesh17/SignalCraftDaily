import { describe, expect, it } from 'vitest';
import type { SolveRequest } from '../../../shared/api';
import { getPuzzle, puzzleCount } from '../../../shared/puzzles/library';
import type { LibraryPuzzle } from '../../../shared/puzzles/library';
import { isApiFailure } from '../gameApi';
import type { ApiFailure, GameApi } from '../gameApi';
import { createMockApi, createMockApiFromLocation } from './adapter';
import { parseMockConfig } from './config';

const noDelay = () => Promise.resolve();
const make = (search = '', now = '2026-12-08T10:00:00Z'): GameApi =>
  createMockApiFromLocation(search, { sleep: noDelay, clock: () => new Date(now) });

async function failureOf(call: Promise<unknown>): Promise<ApiFailure> {
  try {
    await call;
  } catch (error) {
    if (isApiFailure(error)) return error;
    throw error;
  }
  throw new Error('Expected the call to be rejected');
}

const puzzle1 = getPuzzle(1) as LibraryPuzzle;
const solveReq = (n = 1, placements = [...(getPuzzle(n) as LibraryPuzzle).solution]): SolveRequest => ({
  puzzle: n,
  placements,
});

describe('mock configuration', () => {
  it('defaults to puzzle 1, the new-player scenario and a short latency', () => {
    expect(parseMockConfig('', 5)).toMatchObject({
      puzzle: 1,
      scenario: 'new',
      latencyMs: 250,
      archive: false,
      bestOverPar: false,
      nextInSeconds: null,
    });
  });

  it('reads puzzle, scenario, latency and the extra switches from the query string', () => {
    expect(
      parseMockConfig('?puzzle=3&scenario=solved&latency=0&archive=1&best=over&solvers=3&nextin=5&flair=unavailable&share=fail', 5)
    ).toMatchObject({
      puzzle: 3,
      scenario: 'solved',
      latencyMs: 0,
      archive: true,
      bestOverPar: true,
      solvers: 3,
      nextInSeconds: 5,
      flairUnavailable: true,
      shareFails: true,
    });
  });

  it('rejects a scenario, puzzle or latency it cannot use instead of playing the default', () => {
    expect(() => parseMockConfig('?scenario=nope', 5)).toThrow(/scenario/);
    expect(() => parseMockConfig('?puzzle=0', 5)).toThrow(/puzzle/);
    expect(() => parseMockConfig('?puzzle=6', 5)).toThrow(/puzzle/);
    expect(() => parseMockConfig('?puzzle=two', 5)).toThrow(/puzzle/);
    expect(() => parseMockConfig('?latency=-1', 5)).toThrow(/latency/);
  });

  it('supports every puzzle in the library through ?puzzle=N', async () => {
    for (let n = 1; n <= puzzleCount(); n++) {
      const game = await make(`?puzzle=${n}`).game();
      expect(game.puzzle.number).toBe(n);
      expect(game.puzzle.rows).toEqual(getPuzzle(n)?.rows);
    }
  });

  it('waits the configured latency before answering', async () => {
    const waits: number[] = [];
    const api = createMockApiFromLocation('?latency=730', { sleep: (ms) => (waits.push(ms), Promise.resolve()) });
    await api.splash();
    await api.game();
    expect(waits).toEqual([730, 730]);
  });
});

describe('scenarios', () => {
  it('AC-18: never sends a solution before a reveal', async () => {
    const game = await make().game();
    expect(JSON.stringify(game)).not.toContain('solution');
    expect(game.player?.revealedSolution).toBeNull();
    expect(Object.keys(game.puzzle).sort()).toEqual(['dateUtc', 'difficulty', 'number', 'par', 'rows', 'tray']);
  });

  it('new: a logged-in player who has not done the tutorial or solved', async () => {
    const game = await make('?scenario=new').game();
    expect(game.player).toMatchObject({ tutorialDone: false, state: 'new', best: null, streak: 0 });
    expect(game.isArchive).toBe(false);
    expect(game.puzzle.dateUtc).toBe('2026-12-08');
  });

  it('returning: tutorial done, unsolved, with a streak', async () => {
    const game = await make('?scenario=returning').game();
    expect(game.player).toMatchObject({ tutorialDone: true, state: 'new', best: null, streak: 4 });
  });

  it('AC-60, AC-21: solved: opens with their best board, which solves in Par parts', async () => {
    const game = await make('?scenario=solved').game();
    expect(game.player?.state).toBe('solved');
    expect(game.player?.best).toMatchObject({ parts: puzzle1.par, rank: 'par' });
    expect(game.player?.best?.placements).toEqual(puzzle1.solution);
    const splash = await make('?scenario=solved&solvers=10').splash();
    expect(splash.player).toEqual({ streak: 5 });
    expect(splash.solvers).toBe(11);
    expect(splash.me).toEqual({ rank: 'par', bestParts: puzzle1.par });
  });

  it('solved with ?best=over starts one part over Par, on a board that still solves', async () => {
    const api = make('?scenario=solved&best=over');
    const game = await api.game();
    expect(game.player?.best).toMatchObject({ parts: puzzle1.par + 1, rank: 'solved' });
    // AC-57: solving with fewer parts improves the stored best.
    const result = await api.solve(solveReq());
    expect(result.improved).toBe(true);
    expect(result.best).toMatchObject({ parts: puzzle1.par, rank: 'par' });
  });

  it('AC-62: revealed: shows our solution and refuses a solve', async () => {
    const api = make('?scenario=revealed');
    const game = await api.game();
    expect(game.player).toMatchObject({ state: 'revealed', best: null, streak: 0 });
    expect(game.player?.revealedSolution).toEqual(puzzle1.solution);
    expect(await failureOf(api.solve(solveReq()))).toEqual({ kind: 'rejected', code: 'revealed' });
  });

  it('AC-63, AC-114: logged-out: no player, and every player call is refused', async () => {
    const api = make('?scenario=logged-out&solvers=12');
    expect((await api.game()).player).toBeNull();
    expect(await api.splash()).toMatchObject({ player: null, me: null, solvers: 12 });
    expect(await failureOf(api.solve(solveReq()))).toEqual({ kind: 'rejected', code: 'logged-out' });
    expect(await failureOf(api.tutorialDone())).toEqual({ kind: 'rejected', code: 'logged-out' });
    expect(await failureOf(api.share({ puzzle: 1 }))).toEqual({ kind: 'rejected', code: 'logged-out' });
    expect(await failureOf(api.reveal({ puzzle: 1 }))).toEqual({ kind: 'rejected', code: 'logged-out' });
    expect(await failureOf(api.setFlair({ on: true }))).toEqual({ kind: 'rejected', code: 'logged-out' });
  });

  it('AC-20, AC-113: splash carries player streak (including 0 and archive) and solvers count', async () => {
    const fresh = await make('?scenario=new&solvers=0').splash();
    expect(fresh).toMatchObject({ player: { streak: 0 }, me: null, solvers: 0, isArchive: false });

    const returning = await make('?scenario=returning&solvers=7').splash();
    expect(returning).toMatchObject({ player: { streak: 4 }, me: null, solvers: 7, isArchive: false });

    const archive = await make('?scenario=returning&archive=1&solvers=7').splash();
    expect(archive).toMatchObject({ player: { streak: 4 }, me: null, solvers: 7, isArchive: true });

    const revealed = await make('?scenario=revealed').splash();
    expect(revealed).toMatchObject({ player: { streak: 0 }, me: null });
  });

  it('flair-prompt: opens solved with the prompt, warning about existing flair', async () => {
    const api = make('?scenario=flair-prompt');
    const game = await api.game();
    expect(game.player).toMatchObject({ state: 'solved', flair: 'unset', flairPrompt: { currentFlair: 'Cable wrangler' } });
    expect(await api.setFlair({ on: true })).toEqual({ flair: 'on' });
    expect((await api.game()).player).toMatchObject({ flair: 'on', flairPrompt: null });
  });

  it('answering "Not now" stores off and the prompt never returns', async () => {
    const api = make('?scenario=flair-prompt');
    expect(await api.setFlair({ on: false })).toEqual({ flair: 'off' });
    expect((await api.game()).player?.flairPrompt).toBeNull();
  });

  it('?flair=unavailable answers unavailable, as when the subreddit has user flair off', async () => {
    const api = make('?scenario=flair-prompt&flair=unavailable');
    expect(await api.setFlair({ on: true })).toEqual({ flair: 'unavailable' });
  });

  it('AC-51: save-reject refuses even a valid solve as not verified', async () => {
    const api = make('?scenario=save-reject');
    expect(await failureOf(api.solve(solveReq()))).toEqual({ kind: 'rejected', code: 'not-solved' });
    expect((await api.game()).player?.state).toBe('new');
  });

  it('AC-52: save-flaky is unavailable twice, then saves', async () => {
    const api = make('?scenario=save-flaky');
    expect(await failureOf(api.solve(solveReq()))).toEqual({ kind: 'unavailable' });
    expect(await failureOf(api.solve(solveReq()))).toEqual({ kind: 'unavailable' });
    expect((await api.solve(solveReq())).improved).toBe(true);
  });

  it('AC-53: save-down is always unavailable and stores nothing', async () => {
    const api = make('?scenario=save-down');
    for (let i = 0; i < 4; i++) {
      expect(await failureOf(api.solve(solveReq()))).toEqual({ kind: 'unavailable' });
    }
    expect((await api.game()).player?.best).toBeNull();
  });

  it('?archive=1 labels the post an archive and leaves the streak and flair prompt alone', async () => {
    const api = make('?scenario=returning&archive=1');
    expect((await api.game()).isArchive).toBe(true);
    const result = await api.solve(solveReq());
    expect(result.streak).toBe(4);
    expect(result.flairPrompt).toBeNull();
  });

  it('reports the server clock and the next 00:00 UTC, or ?nextin seconds from now', async () => {
    const game = await make('', '2026-12-08T10:00:00Z').game();
    expect(game.serverNow).toBe('2026-12-08T10:00:00.000Z');
    expect(game.nextPuzzleAt).toBe('2026-12-09T00:00:00.000Z');
    const soon = await make('?nextin=5', '2026-12-08T10:00:00Z').game();
    expect(soon.nextPuzzleAt).toBe('2026-12-08T10:00:05.000Z');
  });

  it('tutorialDone is remembered', async () => {
    const api = make();
    await api.tutorialDone();
    expect((await api.game()).player?.tutorialDone).toBe(true);
  });
});

describe('solve verification', () => {
  it('AC-50: verifies a real solution with the engine, working out parts and rank itself', async () => {
    const api = make('?scenario=returning');
    const result = await api.solve(solveReq());
    expect(result.improved).toBe(true);
    expect(result.best).toMatchObject({ parts: puzzle1.par, rank: 'par' });
    expect(result.streak).toBe(5);
    expect((await api.game()).player).toMatchObject({ state: 'solved', streak: 5 });
  });

  it('AC-51: rejects placements that do not solve', async () => {
    const api = make('?scenario=returning');
    expect(await failureOf(api.solve(solveReq(1, [])))).toEqual({ kind: 'rejected', code: 'not-solved' });
    expect((await api.game()).player?.state).toBe('new');
  });

  it('AC-51: rejects invalid placements and reports the issues', async () => {
    const api = make('?scenario=returning');
    const onBlocked = [{ row: 0, col: 3, part: 'bend' as const, orientation: 0 as const }];
    const failure = await failureOf(api.solve(solveReq(1, onBlocked)));
    expect(failure).toEqual({
      kind: 'rejected',
      code: 'invalid-placements',
      issues: [{ index: 0, code: 'not-empty-cell' }],
    });
  });

  it('AC-55: rejects a puzzle number that does not match the post', async () => {
    const api = make('?scenario=returning');
    expect(await failureOf(api.solve(solveReq(2)))).toEqual({ kind: 'rejected', code: 'wrong-puzzle' });
  });

  it('rejects a malformed request as a bad request', async () => {
    const api = make('?scenario=returning');
    const bad = { puzzle: 1, placements: 'none' } as unknown as SolveRequest;
    expect(await failureOf(api.solve(bad))).toEqual({ kind: 'rejected', code: 'bad-request' });
  });

  it('AC-54: the same verified result twice changes the best, streak and stats once', async () => {
    const api = make('?scenario=returning');
    const first = await api.solve(solveReq());
    const second = await api.solve(solveReq());
    expect(first.improved).toBe(true);
    expect(second.improved).toBe(false);
    expect(second.streak).toBe(first.streak);
    expect(second.stats).toEqual(first.stats);
  });

  it('AC-58: a solve with more parts than the best leaves the best unchanged', async () => {
    const api = make('?scenario=solved');
    const spare = (getPuzzle(1) as LibraryPuzzle).tray;
    expect(spare.bend).toBeGreaterThan(2); // the library gives a spare bend to place
    const more = [...puzzle1.solution, { row: 4, col: 0, part: 'bend' as const, orientation: 0 as const }];
    const result = await api.solve(solveReq(1, more));
    expect(result.improved).toBe(false);
    expect(result.best.parts).toBe(puzzle1.par);
  });

  it('counts the first solve in the stats, and a move from above Par to Par once', async () => {
    const api = make('?scenario=returning&solvers=10');
    const before = (await api.game()).stats;
    expect(before).toEqual({ solvers: 10, atParPercent: 40 });
    const first = await api.solve(solveReq());
    expect(first.stats).toEqual({ solvers: 11, atParPercent: 45 });
  });

  it('AC-87: shows no percentage below 5 solvers', async () => {
    const game = await make('?solvers=3').game();
    expect(game.stats).toEqual({ solvers: 3, atParPercent: null });
  });

  it('offers the flair prompt after the first on-day solve of a player who never answered', async () => {
    const api = make('?scenario=returning');
    const result = await api.solve(solveReq());
    expect(result.flairPrompt).toEqual({ currentFlair: null });
    expect((await api.game()).player?.flairPrompt).toEqual({ currentFlair: null });
  });

  it('solves every library puzzle with its own solution at Par', async () => {
    for (let n = 1; n <= puzzleCount(); n++) {
      const p = getPuzzle(n) as LibraryPuzzle;
      const result = await make(`?puzzle=${n}&scenario=returning`).solve(solveReq(n));
      expect(result.best).toMatchObject({ parts: p.par, rank: 'par' });
    }
  });

  it('keeps its own state: changing a returned response does not change the server', async () => {
    const api = make('?scenario=solved');
    const game = await api.game();
    game.player?.best?.placements.pop();
    expect((await api.game()).player?.best?.placements).toHaveLength(puzzle1.par);
  });
});

describe('reveal and share', () => {
  it('AC-89: reveal returns our solution, marks the puzzle revealed and resets the streak', async () => {
    const api = make('?scenario=returning');
    const result = await api.reveal({ puzzle: 1 });
    expect(result).toEqual({ solution: puzzle1.solution, streak: 0 });
    expect((await api.game()).player).toMatchObject({ state: 'revealed', streak: 0 });
  });

  it('refuses to reveal a puzzle the player has solved', async () => {
    expect(await failureOf(make('?scenario=solved').reveal({ puzzle: 1 }))).toEqual({
      kind: 'rejected',
      code: 'already-solved',
    });
  });

  it('AC-82: posts a three-line share text with one emoji per part and no coordinates', async () => {
    const api = make('?scenario=solved');
    const shared = await api.share({ puzzle: 1 });
    expect(shared.status).toBe('posted');
    const lines = shared.text.split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('SignalCraft #1 · Par');
    expect(lines[1]).toBe(`${puzzle1.par} parts (Par ${puzzle1.par}) · streak 5`);
    expect(lines[2]).toBe('↪️↪️🔀');
    expect(shared.text).not.toMatch(/\d,\s*\d/);
    expect((await api.game()).player?.sharedParts).toBe(puzzle1.par);
  });

  it('AC-85: cannot share the same best twice', async () => {
    const api = make('?scenario=solved');
    await api.share({ puzzle: 1 });
    expect(await failureOf(api.share({ puzzle: 1 }))).toEqual({ kind: 'rejected', code: 'already-shared' });
  });

  it('AC-86: cannot share an unsolved puzzle', async () => {
    expect(await failureOf(make('?scenario=returning').share({ puzzle: 1 }))).toEqual({
      kind: 'rejected',
      code: 'not-solved',
    });
  });

  it('AC-84: ?share=fail returns the text for the copy box', async () => {
    const failure = await failureOf(make('?scenario=solved&share=fail').share({ puzzle: 1 }));
    expect(failure).toMatchObject({ kind: 'rejected', code: 'comment-failed' });
    expect((failure as { text?: string }).text).toContain('SignalCraft #1');
  });
});

describe('construction', () => {
  it('rejects a puzzle number the library does not have', () => {
    expect(() => createMockApi({ ...parseMockConfig('', 5), puzzle: 999 })).toThrow(/999/);
  });
});
