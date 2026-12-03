import {
  isFlairRequest,
  isPuzzleRef,
  isSolveRequest,
} from '../../../shared/api';
import type {
  Best,
  FlairChoice,
  FlairPrompt,
  FlairRequest,
  FlairResponse,
  GameResponse,
  PuzzleRef,
  PuzzleStats,
  RevealResponse,
  ShareResponse,
  SolveRequest,
  SolveResponse,
  SplashResponse,
} from '../../../shared/api';
import { LAUNCH_DATE, nextPuzzleAt } from '../../../shared/calendar';
import { judge, PART_KINDS, rankFor } from '../../../shared/engine';
import type { PartKind, Placement, PlayablePuzzle } from '../../../shared/engine';
import { getPuzzle, puzzleCount, toPublic } from '../../../shared/puzzles/library';
import type { LibraryPuzzle } from '../../../shared/puzzles/library';
import { buildShareText } from '../../../shared/share';
import type { ApiFailure, GameApi } from '../gameApi';
import { parseMockConfig } from './config';
import type { MockConfig } from './config';

const USERNAME = 'signal_tinkerer';
const EXISTING_FLAIR = 'Cable wrangler';
/** Automatic save retries the flaky scenario makes the player wait through. */
const FLAKY_FAILURES = 2;

export interface MockDeps {
  clock?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

interface MockState {
  tutorialDone: boolean;
  status: 'new' | 'solved' | 'revealed';
  best: Best | null;
  revealedSolution: Placement[] | null;
  streak: number;
  flair: FlairChoice;
  sharedParts: number | null;
  promptPending: boolean;
  solvers: number;
  atPar: number;
}

const rejected = (code: Extract<ApiFailure, { kind: 'rejected' }>['code']): ApiFailure => ({
  kind: 'rejected',
  code,
});
const unavailable: ApiFailure = { kind: 'unavailable' };

function playable(p: LibraryPuzzle): PlayablePuzzle {
  return { rows: p.rows, tray: p.tray, par: p.par };
}

/**
 * Our solution plus one harmless spare part from the tray on a cell that
 * changes nothing, so a "solved" player can start one part over Par. Falls
 * back to the solution itself when no such cell exists.
 */
function solutionOverPar(p: LibraryPuzzle): Placement[] {
  const solution = [...p.solution];
  const used = new Set(solution.map((s) => `${s.row}:${s.col}`));
  for (const part of PART_KINDS) {
    const spare = (p.tray[part] ?? 0) - solution.filter((s) => s.part === part).length;
    if (spare <= 0) continue;
    for (let row = 0; row < p.rows.length; row++) {
      for (let col = 0; col < p.rows.length; col++) {
        if (used.has(`${row}:${col}`)) continue;
        const candidate = [...solution, { row, col, part: part as PartKind, orientation: 0 as const }];
        const verdict = judge(playable(p), candidate);
        if (verdict.kind === 'solved' && verdict.partsUsed === p.par + 1) return candidate;
      }
    }
  }
  return solution;
}

function bestFor(p: LibraryPuzzle, placements: Placement[]): Best {
  return { parts: placements.length, rank: rankFor(placements.length, p.par), placements };
}

function initialState(cfg: MockConfig, p: LibraryPuzzle): MockState {
  const base: MockState = {
    tutorialDone: true,
    status: 'new',
    best: null,
    revealedSolution: null,
    streak: 0,
    flair: 'unset',
    sharedParts: null,
    promptPending: false,
    solvers: cfg.solvers,
    atPar: Math.round(cfg.solvers * 0.4),
  };
  switch (cfg.scenario) {
    case 'new':
      return { ...base, tutorialDone: false };
    case 'returning':
    case 'save-reject':
    case 'save-flaky':
    case 'save-down':
      return { ...base, streak: 4 };
    case 'solved':
    case 'flair-prompt': {
      const best = bestFor(p, cfg.bestOverPar ? solutionOverPar(p) : [...p.solution]);
      return {
        ...base,
        status: 'solved',
        best,
        streak: cfg.scenario === 'solved' ? 5 : 3,
        flair: cfg.scenario === 'solved' ? 'on' : 'unset',
        promptPending: cfg.scenario === 'flair-prompt' && !cfg.archive,
        solvers: cfg.solvers + 1,
        atPar: base.atPar + (best.parts <= p.par ? 1 : 0),
      };
    }
    case 'revealed':
      return { ...base, status: 'revealed', revealedSolution: [...p.solution] };
    case 'logged-out':
      return base;
  }
}

function statsOf(state: MockState): PuzzleStats {
  return {
    solvers: state.solvers,
    atParPercent: state.solvers >= 5 ? Math.round((state.atPar / state.solvers) * 100) : null,
  };
}

/**
 * An in-memory stand-in for the game server, built on the real engine and the
 * real puzzle library, so solves are verified exactly as the server will
 * verify them. State lives for the page's lifetime. The scenario in `config`
 * chooses who the player is and what goes wrong.
 */
export function createMockApi(config: MockConfig, deps: MockDeps = {}): GameApi {
  const puzzle = getPuzzle(config.puzzle);
  if (!puzzle) throw new RangeError(`The puzzle library has no puzzle #${config.puzzle}`);
  const clock = deps.clock ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const loggedOut = config.scenario === 'logged-out';
  const state = initialState(config, puzzle);
  let flakyFailures = 0;

  const delay = () => sleep(config.latencyMs);
  const requireLogin = () => {
    if (loggedOut) throw rejected('logged-out');
  };
  const flairPrompt = (): FlairPrompt | null =>
    state.promptPending
      ? { currentFlair: config.scenario === 'flair-prompt' ? EXISTING_FLAIR : null }
      : null;
  const copy = <T,>(value: T): T => structuredClone(value);

  return {
    async splash(): Promise<SplashResponse> {
      await delay();
      const pub = toPublic(puzzle, LAUNCH_DATE);
      return copy({
        puzzle: { number: pub.number, par: pub.par, difficulty: pub.difficulty, rows: pub.rows },
        isArchive: config.archive,
        solvers: statsOf(state).solvers,
        player: loggedOut ? null : { streak: state.streak },
        me:
          !loggedOut && state.status === 'solved' && state.best
            ? { rank: state.best.rank, bestParts: state.best.parts }
            : null,
      });
    },

    async game(): Promise<GameResponse> {
      await delay();
      const now = clock();
      const next =
        config.nextInSeconds === null
          ? nextPuzzleAt(now)
          : new Date(now.getTime() + config.nextInSeconds * 1000);
      return copy({
        puzzle: toPublic(puzzle, LAUNCH_DATE),
        isArchive: config.archive,
        serverNow: now.toISOString(),
        nextPuzzleAt: next.toISOString(),
        player: loggedOut
          ? null
          : {
              username: USERNAME,
              tutorialDone: state.tutorialDone,
              state: state.status,
              best: state.best,
              revealedSolution: state.revealedSolution,
              streak: state.streak,
              flair: state.flair,
              flairPrompt: flairPrompt(),
              sharedParts: state.sharedParts,
            },
        stats: statsOf(state),
      });
    },

    async solve(req: SolveRequest): Promise<SolveResponse> {
      await delay();
      requireLogin();
      if (config.scenario === 'save-down') throw unavailable;
      if (config.scenario === 'save-flaky' && flakyFailures < FLAKY_FAILURES) {
        flakyFailures++;
        throw unavailable;
      }
      if (!isSolveRequest(req)) throw rejected('bad-request');
      if (req.puzzle !== puzzle.number) throw rejected('wrong-puzzle');
      if (state.status === 'revealed') throw rejected('revealed');
      if (config.scenario === 'save-reject') throw rejected('not-solved');

      const verdict = judge(playable(puzzle), req.placements);
      if (verdict.kind === 'invalid') {
        throw { kind: 'rejected', code: 'invalid-placements', issues: verdict.issues } satisfies ApiFailure;
      }
      if (verdict.kind === 'unsolved') throw rejected('not-solved');

      const previous = state.best;
      const improved = previous === null || verdict.partsUsed < previous.parts;
      if (improved) state.best = bestFor(puzzle, copy([...req.placements]));
      if (previous === null) {
        state.solvers += 1;
        if (verdict.partsUsed <= puzzle.par) state.atPar += 1;
        if (!config.archive) {
          state.streak += 1;
          state.promptPending = state.flair === 'unset';
        }
      } else if (improved && previous.parts > puzzle.par && verdict.partsUsed <= puzzle.par) {
        state.atPar += 1;
      }
      state.status = 'solved';
      return copy({
        improved,
        best: state.best as Best,
        streak: state.streak,
        stats: statsOf(state),
        flairPrompt: flairPrompt(),
      });
    },

    async tutorialDone(): Promise<void> {
      await delay();
      requireLogin();
      state.tutorialDone = true;
    },

    async reveal(req: PuzzleRef): Promise<RevealResponse> {
      await delay();
      requireLogin();
      if (!isPuzzleRef(req)) throw rejected('bad-request');
      if (req.puzzle !== puzzle.number) throw rejected('wrong-puzzle');
      if (state.status === 'solved') throw rejected('already-solved');
      state.status = 'revealed';
      state.revealedSolution = [...puzzle.solution];
      if (!config.archive) state.streak = 0;
      return copy({ solution: state.revealedSolution, streak: state.streak });
    },

    async share(req: PuzzleRef): Promise<ShareResponse> {
      await delay();
      requireLogin();
      if (!isPuzzleRef(req)) throw rejected('bad-request');
      if (req.puzzle !== puzzle.number) throw rejected('wrong-puzzle');
      if (state.status !== 'solved' || !state.best) throw rejected('not-solved');
      if (state.sharedParts === state.best.parts) throw rejected('already-shared');
      const text = buildShareText({
        puzzle: puzzle.number,
        rank: state.best.rank,
        parts: state.best.parts,
        par: puzzle.par,
        streak: state.streak,
        placements: state.best.placements,
      });
      if (config.shareFails) throw { kind: 'rejected', code: 'comment-failed', text } satisfies ApiFailure;
      state.sharedParts = state.best.parts;
      return { status: 'posted', commentId: 'mock-comment-1', text };
    },

    async setFlair(req: FlairRequest): Promise<FlairResponse> {
      await delay();
      requireLogin();
      if (!isFlairRequest(req)) throw rejected('bad-request');
      state.promptPending = false;
      state.flair = config.flairUnavailable ? 'unavailable' : req.on ? 'on' : 'off';
      return { flair: state.flair };
    },
  };
}

/** The mock API configured from the page's query string. */
export function createMockApiFromLocation(search: string, deps?: MockDeps): GameApi {
  return createMockApi(parseMockConfig(search, puzzleCount()), deps);
}
