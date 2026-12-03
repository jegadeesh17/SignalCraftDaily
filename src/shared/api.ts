import type { Placement, PlacementIssue, Rank, Tray } from './engine';

export interface PuzzleRef {
  puzzle: number;
}

/** A puzzle as the client may see it: never a solution. */
export interface PublicPuzzle {
  number: number;
  dateUtc: string;
  difficulty: 1 | 2 | 3;
  par: number;
  rows: string[];
  tray: Tray;
}

export interface Best {
  parts: number;
  rank: Rank;
  placements: Placement[];
}

/** `atParPercent` is null when fewer than 5 players have solved. */
export interface PuzzleStats {
  solvers: number;
  atParPercent: number | null;
}

export type FlairChoice = 'unset' | 'on' | 'off' | 'unavailable';

export interface FlairPrompt {
  currentFlair: string | null;
}

export interface SplashResponse {
  puzzle: Pick<PublicPuzzle, 'number' | 'par' | 'difficulty' | 'rows'>;
  isArchive: boolean;
  solvers: number | null;
  /** Null when logged out (ADR-0009). */
  player: { streak: number } | null;
  me: { rank: Rank; bestParts: number } | null;
}

export interface GameResponse {
  puzzle: PublicPuzzle;
  isArchive: boolean;
  serverNow: string;
  nextPuzzleAt: string;
  /** Null when logged out. */
  player: null | {
    username: string;
    tutorialDone: boolean;
    state: 'new' | 'solved' | 'revealed';
    best: Best | null;
    revealedSolution: Placement[] | null;
    streak: number;
    flair: FlairChoice;
    flairPrompt: FlairPrompt | null;
    sharedParts: number | null;
  };
  /** Null when stats are not available. */
  stats: PuzzleStats | null;
}

export interface SolveRequest {
  puzzle: number;
  placements: Placement[];
}

export interface SolveResponse {
  improved: boolean;
  best: Best;
  streak: number | null;
  stats: PuzzleStats | null;
  flairPrompt: FlairPrompt | null;
}

export interface RevealResponse {
  solution: Placement[];
  streak: number;
}

export interface ShareResponse {
  status: 'posted';
  commentId: string;
  text: string;
}

export interface FlairRequest {
  on: boolean;
}

export interface FlairResponse {
  flair: FlairChoice;
}

export type ErrorCode =
  | 'bad-request'
  | 'logged-out'
  | 'unbound-post'
  | 'wrong-puzzle'
  | 'invalid-placements'
  | 'not-solved'
  | 'revealed'
  | 'already-solved'
  | 'already-shared'
  | 'comment-failed'
  | 'server-error';

export interface ErrorResponse {
  error: ErrorCode;
  message: string;
  issues?: PlacementIssue[];
  /** The share text for the copy box when posting the comment failed. */
  text?: string;
}

/** Largest number of placements a solve request may carry (a full 6x6 board). */
export const MAX_PLACEMENTS = 36;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Shape check for one placement; the engine's `checkPlacements` checks the game rules. */
function isPlacementShape(value: unknown): value is Placement {
  return (
    isRecord(value) &&
    Number.isInteger(value.row) &&
    Number.isInteger(value.col) &&
    typeof value.part === 'string' &&
    Number.isInteger(value.orientation)
  );
}

export function isPuzzleRef(value: unknown): value is PuzzleRef {
  return isRecord(value) && Number.isInteger(value.puzzle) && (value.puzzle as number) >= 1;
}

export function isSolveRequest(value: unknown): value is SolveRequest {
  if (!isPuzzleRef(value)) return false;
  const { placements } = value as unknown as { placements?: unknown };
  return (
    Array.isArray(placements) &&
    placements.length <= MAX_PLACEMENTS &&
    placements.every(isPlacementShape)
  );
}

export function isFlairRequest(value: unknown): value is FlairRequest {
  return isRecord(value) && typeof value.on === 'boolean';
}
