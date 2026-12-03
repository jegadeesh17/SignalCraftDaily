import type {
  Best,
  GameResponse,
  SolveRequest,
  SolveResponse,
  SplashResponse,
} from '../../shared/api';
import { nextPuzzleAt, puzzleNumberOn, utcDateOf } from '../../shared/calendar';
import { judge, rankFor } from '../../shared/engine';
import { getPuzzle, toPublic } from '../../shared/puzzles/library';
import type { LibraryPuzzle } from '../../shared/puzzles/library';
import type { RequestCtx } from '../platform/context';
import type { RedditActions } from '../platform/reddit';
import { SaveBusyError, type ResultStore, type SolveOutcome, type StoredBest } from '../store/results';
import { ApiError } from './errors';

export interface GameService {
  game(ctx: RequestCtx): Promise<GameResponse>;
  splash(ctx: RequestCtx): Promise<SplashResponse>;
  /** Throws `ApiError`. */
  solve(ctx: RequestCtx, req: SolveRequest): Promise<SolveResponse>;
  tutorialDone(ctx: RequestCtx): Promise<void>;
}

export interface GameServiceDeps {
  store: ResultStore;
  reddit: RedditActions;
  clock: () => Date;
  /** The launch date, `YYYY-MM-DD`. */
  launch: string;
}

export function createGameService(deps: GameServiceDeps): GameService {
  const { store, clock, launch } = deps;

  /** The puzzle the request's post is bound to; unbound posts and unpublished puzzles are 404. */
  async function boundPuzzle(ctx: RequestCtx): Promise<LibraryPuzzle> {
    if (ctx.postId === undefined) throw new ApiError('unbound-post', 404);
    const number = await store.puzzleForPost(ctx.postId);
    const puzzle = number === null ? undefined : getPuzzle(number);
    if (puzzle === undefined) throw new ApiError('unbound-post', 404);
    return puzzle;
  }

  /** Today's puzzle number, from the clock at the time of the call. */
  function todayNumber(): number {
    return puzzleNumberOn(utcDateOf(clock()), launch);
  }

  /** Rank is derived from Par here, never stored (ADR-0011). */
  function withRank(best: StoredBest, par: number): Best {
    return { parts: best.parts, rank: rankFor(best.parts, par), placements: best.placements };
  }

  return {
    async game(ctx) {
      const puzzle = await boundPuzzle(ctx);
      const now = clock();
      const today = todayNumber();
      let player: GameResponse['player'] = null;
      if (ctx.userId !== undefined) {
        const view = await store.playerView(ctx.userId, puzzle.number, today);
        player = {
          username: ctx.username ?? '',
          tutorialDone: view.tutorialDone,
          state: view.state,
          best: view.best === null ? null : withRank(view.best, puzzle.par),
          revealedSolution: view.revealedSolution,
          streak: view.streak,
          flair: view.flair,
          flairPrompt: null,
          sharedParts: view.sharedParts,
        };
      }
      return {
        puzzle: toPublic(puzzle, launch),
        isArchive: puzzle.number < today,
        serverNow: now.toISOString(),
        nextPuzzleAt: nextPuzzleAt(now).toISOString(),
        player,
        stats: null,
      };
    },

    async splash(ctx) {
      const puzzle = await boundPuzzle(ctx);
      const today = todayNumber();
      const userId = ctx.userId !== undefined && ctx.userId !== null && ctx.userId !== '' ? ctx.userId : null;
      const [stats, view] = await Promise.all([
        store.stats(puzzle.number, puzzle.par),
        userId === null ? Promise.resolve(null) : store.playerView(userId, puzzle.number, today),
      ]);
      const best = view?.state === 'solved' ? view.best : null;
      return {
        puzzle: {
          number: puzzle.number,
          par: puzzle.par,
          difficulty: puzzle.difficulty,
          rows: [...puzzle.rows],
        },
        isArchive: puzzle.number < today,
        solvers: stats.solvers,
        player: view === null ? null : { streak: view.streak },
        me: best === null ? null : { rank: rankFor(best.parts, puzzle.par), bestParts: best.parts },
      };
    },

    async solve(ctx, req) {
      if (ctx.userId === undefined) throw new ApiError('logged-out', 401);
      const puzzle = await boundPuzzle(ctx);
      if (req.puzzle !== puzzle.number) throw new ApiError('wrong-puzzle', 400);

      const verdict = judge(puzzle, req.placements);
      if (verdict.kind === 'invalid') throw new ApiError('invalid-placements', 422, verdict.issues);
      if (verdict.kind === 'unsolved') throw new ApiError('not-solved', 422);

      const at = clock();
      let outcome: SolveOutcome;
      try {
        outcome = await store.recordSolve(ctx.userId, {
          puzzle: puzzle.number,
          par: puzzle.par,
          partsUsed: verdict.partsUsed,
          placements: [...req.placements],
          onDay: puzzle.number === puzzleNumberOn(utcDateOf(at), launch),
          at,
        });
      } catch (error) {
        // The save lock stayed busy: nothing was written, and 503 tells the client to retry (ADR-0012).
        if (error instanceof SaveBusyError) throw new ApiError('server-error', 503);
        throw error;
      }
      return {
        improved: outcome.improved,
        best: withRank(outcome.best, puzzle.par),
        streak: null,
        stats: null,
        flairPrompt: null,
      };
    },

    async tutorialDone(ctx) {
      if (ctx.userId === undefined) throw new ApiError('logged-out', 401);
      await store.setPref(ctx.userId, { tutorialDone: true });
    },
  };
}
