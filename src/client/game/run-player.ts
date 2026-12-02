import type { RunTrace } from '../../shared/engine';

/** One frame per step, at this interval (AC-41 allows at most 150 ms). */
export const STEP_MS = 120;

export interface RunPlayerState {
  phase: 'idle' | 'running' | 'done';
  /** Index of the frame showing; the last frame once done. */
  frame: number;
  trace: RunTrace | null;
}

export const IDLE_RUN: RunPlayerState = { phase: 'idle', frame: 0, trace: null };

export interface RunPlayerDeps {
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  onChange: (state: RunPlayerState) => void;
  onFinish: (trace: RunTrace) => void;
}

export interface RunPlayer {
  /** Plays a trace; `instant` jumps to the end (reduced motion, AC-98). */
  start(trace: RunTrace, instant: boolean): void;
  /** Jumps a running animation to its final frame (AC-40). */
  skip(): void;
  /** Forgets the run, so its trails leave the board. */
  reset(): void;
  /** Replaces the callback that fires when a run reaches its last frame. */
  setOnFinish(fn: (trace: RunTrace) => void): void;
  readonly state: RunPlayerState;
}

/**
 * Steps a run's frames one at a time. Framework-free so the timing can be
 * tested with fake timers; `useRunPlayer` wraps it for React.
 */
export function createRunPlayer(deps: RunPlayerDeps): RunPlayer {
  let state: RunPlayerState = IDLE_RUN;
  let timer: unknown = null;
  let onFinish = deps.onFinish;

  const set = (next: RunPlayerState) => {
    state = next;
    deps.onChange(next);
  };
  const stop = () => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
  };
  const finish = (trace: RunTrace) => {
    stop();
    set({ phase: 'done', frame: trace.frames.length - 1, trace });
    onFinish(trace);
  };
  const schedule = () => {
    timer = deps.setTimer(() => {
      timer = null;
      const { trace, frame } = state;
      if (state.phase !== 'running' || !trace) return;
      if (frame + 1 >= trace.frames.length - 1) {
        finish(trace);
      } else {
        set({ phase: 'running', frame: frame + 1, trace });
        schedule();
      }
    }, STEP_MS);
  };

  return {
    start(trace, instant) {
      stop();
      if (instant || trace.frames.length <= 1) {
        finish(trace);
        return;
      }
      set({ phase: 'running', frame: 0, trace });
      schedule();
    },
    skip() {
      if (state.phase === 'running' && state.trace) finish(state.trace);
    },
    reset() {
      stop();
      if (state.phase !== 'idle') set(IDLE_RUN);
    },
    setOnFinish(fn) {
      onFinish = fn;
    },
    get state() {
      return state;
    },
  };
}
