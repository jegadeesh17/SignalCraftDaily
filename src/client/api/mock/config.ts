export const SCENARIOS = [
  'new',
  'returning',
  'solved',
  'revealed',
  'logged-out',
  'flair-prompt',
  'save-reject',
  'save-flaky',
  'save-down',
] as const;

export type Scenario = (typeof SCENARIOS)[number];

export interface MockConfig {
  /** Puzzle number to play. */
  puzzle: number;
  scenario: Scenario;
  /** Delay added to every call, in milliseconds. */
  latencyMs: number;
  /** Play the puzzle as an older post: labelled archive, streak and flair prompt never change. */
  archive: boolean;
  /** `solved` scenarios start from a best one part over Par, so Improve has room to improve. */
  bestOverPar: boolean;
  /** Solvers already counted for this puzzle before the player. */
  solvers: number;
  /** Seconds until the next puzzle; unset means the next 00:00 UTC. */
  nextInSeconds: number | null;
  /** `setFlair` answers `unavailable`, as when the subreddit has user flair off. */
  flairUnavailable: boolean;
  /** `share` fails to post the comment and returns the text for the copy box. */
  shareFails: boolean;
}

export const DEFAULT_LATENCY_MS = 250;
const MAX_LATENCY_MS = 10_000;

function integer(name: string, raw: string, min: number, max: number): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`?${name}= must be a whole number from ${min} to ${max}, got "${raw}"`);
  }
  return value;
}

/**
 * Reads the prototype's URL parameters: `?puzzle=N`, `?scenario=...`,
 * `?latency=ms`, `?archive=1`, `?best=over`, `?solvers=N`, `?nextin=seconds`,
 * `?flair=unavailable` and `?share=fail`. Throws on a value it cannot use, so
 * a typo shows up instead of silently playing the default.
 */
export function parseMockConfig(search: string, puzzleCount: number): MockConfig {
  const params = new URLSearchParams(search);
  const scenario = params.get('scenario') ?? 'new';
  if (!(SCENARIOS as readonly string[]).includes(scenario)) {
    throw new RangeError(`?scenario= must be one of ${SCENARIOS.join(', ')}, got "${scenario}"`);
  }
  const puzzle = params.get('puzzle');
  const latency = params.get('latency');
  const solvers = params.get('solvers');
  const nextin = params.get('nextin');
  return {
    puzzle: puzzle === null ? 1 : integer('puzzle', puzzle, 1, puzzleCount),
    scenario: scenario as Scenario,
    latencyMs: latency === null ? DEFAULT_LATENCY_MS : integer('latency', latency, 0, MAX_LATENCY_MS),
    archive: params.get('archive') === '1',
    bestOverPar: params.get('best') === 'over',
    solvers: solvers === null ? 37 : integer('solvers', solvers, 0, 100_000),
    nextInSeconds: nextin === null ? null : integer('nextin', nextin, 1, 86_400),
    flairUnavailable: params.get('flair') === 'unavailable',
    shareFails: params.get('share') === 'fail',
  };
}
