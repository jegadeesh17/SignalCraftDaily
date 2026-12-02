import type { SolveRequest, SolveResponse } from '../../shared/api';
import { isApiFailure } from '../api/gameApi';
import type { ApiFailure } from '../api/gameApi';
import type { LocalStore } from '../storage/local';

export type SaveStatus =
  | { kind: 'idle' }
  /** A request is in flight. */
  | { kind: 'saving' }
  /** The last attempt failed on the network or server; the next automatic retry is queued. */
  | { kind: 'retrying'; retryInMs: number }
  /** Every automatic retry failed: show "Retry". The pending save stays in local storage. */
  | { kind: 'failed' }
  /** The server refused the placements; resending the same ones cannot help. */
  | { kind: 'rejected'; failure: Extract<ApiFailure, { kind: 'rejected' }> }
  | { kind: 'saved'; response: SolveResponse };

/** How the first attempt of a save ended. Retries report through `onChange`. */
export type SaveOutcome =
  | { kind: 'saved'; response: SolveResponse }
  | { kind: 'rejected'; failure: Extract<ApiFailure, { kind: 'rejected' }> }
  | { kind: 'unavailable' };

export interface SaveQueueDeps {
  send: (request: SolveRequest) => Promise<SolveResponse>;
  store: Pick<LocalStore, 'savePending' | 'clearPending' | 'loadPending'>;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  onChange: (status: SaveStatus) => void;
  /** Waits before each automatic retry, in milliseconds. Defaults to 2, 4 and 8 seconds (AC-52). */
  retryDelaysMs?: readonly number[];
}

export interface SaveQueue {
  /** Saves a solving run; resolves when the first attempt ends. */
  submit(request: SolveRequest): Promise<SaveOutcome>;
  /** One manual attempt at the pending save (the "Retry" button). */
  retry(): Promise<SaveOutcome>;
  /** Resends a save left in local storage by an earlier visit; null when there is none. */
  resume(puzzle: number): Promise<SaveOutcome> | null;
  /** Stops any queued retry. */
  dispose(): void;
}

export const RETRY_DELAYS_MS: readonly number[] = [2000, 4000, 8000];

/**
 * Sends solve requests and keeps trying. Only `unavailable` failures are
 * retried (AC-52); a `rejected` one is final. The pending request is written to
 * local storage before the first attempt and removed once the server answers,
 * so a closed tab does not lose a solved board (AC-53).
 */
export function createSaveQueue(deps: SaveQueueDeps): SaveQueue {
  const delays = deps.retryDelaysMs ?? RETRY_DELAYS_MS;
  let pending: SolveRequest | null = null;
  let timer: unknown = null;
  let generation = 0;

  const stopTimer = () => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
  };

  /** One send. `retriesUsed` is how many automatic retries are already used, or null for a manual attempt. */
  async function attempt(request: SolveRequest, mine: number, retriesUsed: number | null): Promise<SaveOutcome> {
    deps.onChange({ kind: 'saving' });
    let outcome: SaveOutcome;
    try {
      outcome = { kind: 'saved', response: await deps.send(request) };
    } catch (error) {
      if (isApiFailure(error) && error.kind === 'rejected') {
        outcome = { kind: 'rejected', failure: error };
      } else {
        if (!isApiFailure(error)) console.error('Save failed unexpectedly', error);
        outcome = { kind: 'unavailable' };
      }
    }
    if (mine !== generation) return outcome; // a newer save replaced this one
    switch (outcome.kind) {
      case 'saved':
        deps.store.clearPending(request.puzzle);
        pending = null;
        deps.onChange({ kind: 'saved', response: outcome.response });
        break;
      case 'rejected':
        deps.store.clearPending(request.puzzle);
        pending = null;
        deps.onChange({ kind: 'rejected', failure: outcome.failure });
        break;
      case 'unavailable': {
        const wait = retriesUsed === null ? undefined : delays[retriesUsed];
        if (wait === undefined) {
          deps.onChange({ kind: 'failed' });
        } else {
          deps.onChange({ kind: 'retrying', retryInMs: wait });
          timer = deps.setTimer(() => {
            timer = null;
            if (mine === generation) void attempt(request, mine, retriesUsed! + 1);
          }, wait);
        }
        break;
      }
    }
    return outcome;
  }

  function start(request: SolveRequest): Promise<SaveOutcome> {
    stopTimer();
    generation += 1;
    pending = request;
    deps.store.savePending(request);
    return attempt(request, generation, 0);
  }

  return {
    submit: start,
    retry() {
      if (!pending) return Promise.resolve({ kind: 'unavailable' });
      stopTimer();
      generation += 1;
      return attempt(pending, generation, null);
    },
    resume(puzzle) {
      const saved = deps.store.loadPending(puzzle);
      return saved ? start(saved) : null;
    },
    dispose() {
      stopTimer();
      generation += 1;
    },
  };
}
