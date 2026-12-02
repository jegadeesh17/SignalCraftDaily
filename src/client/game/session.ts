import type { Best, FlairPrompt, GameResponse, PuzzleStats } from '../../shared/api';
import type { FlairChoice } from '../../shared/api';
import type { Placement, Rank } from '../../shared/engine';

/** What the player's own state for this puzzle looks like right now, updated as saves and reveals come back. */
export interface Session {
  status: 'new' | 'solved' | 'revealed';
  best: Best | null;
  revealedSolution: Placement[] | null;
  streak: number;
  /** False while the newest solve is not yet confirmed by the server, so the streak shown may be stale. */
  streakKnown: boolean;
  stats: PuzzleStats | null;
  flair: FlairChoice;
  flairPrompt: FlairPrompt | null;
  sharedParts: number | null;
  /** The last solve in this visit did not beat the best, so the end card says it stays. */
  keptBest: boolean;
}

export function initialSession(game: GameResponse): Session {
  const player = game.player;
  return {
    status: player?.state ?? 'new',
    best: player?.best ?? null,
    revealedSolution: player?.revealedSolution ?? null,
    streak: player?.streak ?? 0,
    streakKnown: true,
    stats: game.stats,
    flair: player?.flair ?? 'unset',
    flairPrompt: player?.flairPrompt ?? null,
    sharedParts: player?.sharedParts ?? null,
    keptBest: false,
  };
}

export const RANK_LABEL: Record<Rank, string> = {
  'under-par': 'Under Par',
  par: 'Par',
  solved: 'Solved',
};

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "40% of 37 solvers hit Par", or the early-solver line while fewer than five have solved (AC-87). */
export function statsLine(stats: PuzzleStats | null): string | null {
  if (!stats) return null;
  if (stats.atParPercent === null) return `Early solver · ${stats.solvers} solved`;
  return `${stats.atParPercent}% of ${stats.solvers} solvers hit Par`;
}
