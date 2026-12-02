import type {
  ErrorCode,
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
import type { PlacementIssue } from '../../shared/engine';

/**
 * Why a call failed. `rejected` is a 4xx: the server understood and refused,
 * so retrying will not help. `unavailable` is a network error or 5xx: retry.
 * `issues` accompanies `invalid-placements`; `text` accompanies `comment-failed`
 * so the client can offer the share text in a copy box.
 */
export type ApiFailure =
  | { kind: 'rejected'; code: ErrorCode; issues?: PlacementIssue[]; text?: string }
  | { kind: 'unavailable' };

export function isApiFailure(value: unknown): value is ApiFailure {
  if (typeof value !== 'object' || value === null) return false;
  const kind = (value as { kind?: unknown }).kind;
  return kind === 'unavailable' || kind === 'rejected';
}

/** The client's only way to reach the game server. Methods reject with an `ApiFailure`. */
export interface GameApi {
  splash(): Promise<SplashResponse>;
  game(): Promise<GameResponse>;
  solve(req: SolveRequest): Promise<SolveResponse>;
  tutorialDone(): Promise<void>;
  reveal(req: PuzzleRef): Promise<RevealResponse>;
  share(req: PuzzleRef): Promise<ShareResponse>;
  setFlair(req: FlairRequest): Promise<FlairResponse>;
}
