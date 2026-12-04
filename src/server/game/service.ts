import type {
  Best,
  FlairRequest,
  FlairResponse,
  GameResponse,
  PuzzleRef,
  RevealResponse,
  ShareResponse,
  SolveRequest,
  SolveResponse,
  SplashResponse,
} from '../../shared/api';
import { nextPuzzleAt, puzzleNumberOn, utcDateOf } from '../../shared/calendar';
import { judge, rankFor } from '../../shared/engine';
import { getPuzzle, toPublic } from '../../shared/puzzles/library';
import type { LibraryPuzzle } from '../../shared/puzzles/library';
import { buildShareText } from '../../shared/share';
import type { RequestCtx } from '../platform/context';
import type { RedditActions } from '../platform/reddit';
import {
  AlreadySolvedError,
  RevealedError,
  SaveBusyError,
  type ResultStore,
  type RevealOutcome,
  type SolveOutcome,
  type StoredBest,
} from '../store/results';
import { ApiError } from './errors';
import { afterReveal, afterSolve, promptOnGame, toggleFlair } from './flair';

export interface GameService {
  game(ctx: RequestCtx): Promise<GameResponse>;
  splash(ctx: RequestCtx): Promise<SplashResponse>;
  /** Throws `ApiError`. */
  solve(ctx: RequestCtx, req: SolveRequest): Promise<SolveResponse>;
  tutorialDone(ctx: RequestCtx): Promise<void>;
  /** Throws `ApiError`. */
  reveal(ctx: RequestCtx, req: PuzzleRef): Promise<RevealResponse>;
  /** Throws `ApiError`. */
  share(ctx: RequestCtx, req: PuzzleRef): Promise<ShareResponse>;
  /** Throws `ApiError`. */
  setFlair(ctx: RequestCtx, req: FlairRequest): Promise<FlairResponse>;
}

export interface GameServiceDeps {
  store: ResultStore;
  reddit: RedditActions;
  clock: () => Date;
  /** The launch date, `YYYY-MM-DD`. */
  launch: string;
}

export function createGameService(deps: GameServiceDeps): GameService {
  const { store, reddit, clock, launch } = deps;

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

  function activeUserId(ctx: RequestCtx): string | null {
    return ctx.userId !== undefined && ctx.userId !== null && ctx.userId !== '' ? ctx.userId : null;
  }

  /** Rank is derived from Par here, never stored (ADR-0011). */
  function withRank(best: StoredBest, par: number): Best {
    return { parts: best.parts, rank: rankFor(best.parts, par), placements: best.placements };
  }

  return {
    async game(ctx) {
      const puzzle = await boundPuzzle(ctx);
      const now = clock();
      const today = puzzleNumberOn(utcDateOf(now), launch);
      const userId = activeUserId(ctx);
      const [stats, view] = await Promise.all([
        store.stats(puzzle.number, puzzle.par),
        userId === null ? Promise.resolve(null) : store.playerView(userId, puzzle.number, today),
      ]);
      const flairInfo =
        view === null || userId === null
          ? null
          : await promptOnGame(
              { store, reddit },
              {
                userId,
                username: ctx.username,
                isToday: puzzle.number === today,
                state: view.state,
                flair: view.flair,
              },
            );
      const player: GameResponse['player'] =
        view === null || flairInfo === null
          ? null
          : {
              username: ctx.username ?? '',
              tutorialDone: view.tutorialDone,
              state: view.state,
              best: view.best === null ? null : withRank(view.best, puzzle.par),
              revealedSolution: view.state === 'revealed' ? [...puzzle.solution] : null,
              streak: view.streak,
              flair: flairInfo.flair,
              flairPrompt: flairInfo.flairPrompt,
              sharedParts: view.sharedParts,
            };
      return {
        puzzle: toPublic(puzzle, launch),
        isArchive: puzzle.number < today,
        serverNow: now.toISOString(),
        nextPuzzleAt: nextPuzzleAt(now).toISOString(),
        player,
        stats,
      };
    },

    async splash(ctx) {
      const puzzle = await boundPuzzle(ctx);
      const today = todayNumber();
      const userId = activeUserId(ctx);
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
      const userId = activeUserId(ctx);
      if (userId === null) throw new ApiError('logged-out', 401);
      const puzzle = await boundPuzzle(ctx);
      if (req.puzzle !== puzzle.number) throw new ApiError('wrong-puzzle', 400);

      const verdict = judge(puzzle, req.placements);
      if (verdict.kind === 'invalid') throw new ApiError('invalid-placements', 422, verdict.issues);
      if (verdict.kind === 'unsolved') throw new ApiError('not-solved', 422);

      const at = clock();
      const today = puzzleNumberOn(utcDateOf(at), launch);
      const onDay = puzzle.number === today;
      let outcome: SolveOutcome;
      try {
        outcome = await store.recordSolve(userId, {
          puzzle: puzzle.number,
          par: puzzle.par,
          partsUsed: verdict.partsUsed,
          placements: [...req.placements],
          onDay,
          at,
        });
      } catch (error) {
        // The save lock stayed busy: nothing was written, and 503 tells the client to retry (ADR-0012).
        if (error instanceof SaveBusyError) throw new ApiError('server-error', 503);
        if (error instanceof RevealedError) throw new ApiError('revealed', 409);
        throw error;
      }
      const [stats, view] = await Promise.all([
        store.stats(puzzle.number, puzzle.par),
        store.playerView(userId, puzzle.number, today),
      ]);
      const flairPrompt = await afterSolve(
        { store, reddit },
        {
          userId,
          username: ctx.username,
          flair: view.flair,
          firstOnDay: outcome.firstOnDay,
          streakChanged: outcome.streakChanged,
          streak: outcome.streak,
        },
      );
      return {
        improved: outcome.improved,
        best: withRank(outcome.best, puzzle.par),
        streak: view.streak,
        stats,
        flairPrompt,
      };
    },

    async tutorialDone(ctx) {
      const userId = activeUserId(ctx);
      if (userId === null) throw new ApiError('logged-out', 401);
      await store.setPref(userId, { tutorialDone: true });
    },

    async reveal(ctx, req) {
      const userId = activeUserId(ctx);
      if (userId === null) throw new ApiError('logged-out', 401);
      const puzzle = await boundPuzzle(ctx);
      if (req.puzzle !== puzzle.number) throw new ApiError('wrong-puzzle', 400);

      const at = clock();
      const today = puzzleNumberOn(utcDateOf(at), launch);
      const onDay = puzzle.number === today;
      let outcome: RevealOutcome;
      try {
        outcome = await store.recordReveal(userId, puzzle.number, onDay);
      } catch (error) {
        if (error instanceof SaveBusyError) throw new ApiError('server-error', 503);
        if (error instanceof AlreadySolvedError) throw new ApiError('already-solved', 409);
        throw error;
      }
      const view = await store.playerView(userId, puzzle.number, today);
      await afterReveal(
        { store, reddit },
        {
          userId,
          username: ctx.username,
          flair: view.flair,
          streakChanged: outcome.streakChanged,
          streak: outcome.streak,
        },
      );
      return {
        solution: [...puzzle.solution],
        streak: onDay ? outcome.streak : view.streak,
      };
    },

    async share(ctx, req) {
      const userId = activeUserId(ctx);
      if (userId === null) throw new ApiError('logged-out', 401);
      const postId = ctx.postId;
      if (postId === undefined) throw new ApiError('unbound-post', 404);
      const puzzle = await boundPuzzle(ctx);
      if (req.puzzle !== puzzle.number) throw new ApiError('wrong-puzzle', 400);

      const view = await store.playerView(userId, puzzle.number, todayNumber());
      if (view.state !== 'solved' || view.best === null) throw new ApiError('not-solved', 409);
      if (view.sharedParts === view.best.parts) throw new ApiError('already-shared', 409);

      const text = buildShareText({
        puzzle: puzzle.number,
        rank: rankFor(view.best.parts, puzzle.par),
        parts: view.best.parts,
        par: puzzle.par,
        streak: view.streak,
        placements: view.best.placements,
      });

      let commentId: string;
      try {
        ({ commentId } = await reddit.commentAsPlayer(postId, text));
      } catch (error) {
        console.error('commentAsPlayer failed', error);
        throw new ApiError('comment-failed', 502, { text });
      }

      try {
        await store.markShared(userId, puzzle.number, view.best.parts);
      } catch (error) {
        if (error instanceof SaveBusyError) throw new ApiError('server-error', 503);
        throw error;
      }

      return { status: 'posted', commentId, text };
    },

    async setFlair(ctx, req) {
      const userId = activeUserId(ctx);
      if (userId === null) throw new ApiError('logged-out', 401);
      const flair = await toggleFlair(
        { store, reddit },
        {
          userId,
          username: ctx.username,
          on: req.on,
          today: todayNumber(),
        },
      );
      return { flair };
    },
  };
}
