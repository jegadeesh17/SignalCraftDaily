import { useEffect, useState } from 'react';
import type { RunTrace } from '../../shared/engine';
import { createRunPlayer, IDLE_RUN } from './run-player';
import type { RunPlayer, RunPlayerState } from './run-player';

export interface UseRunPlayer {
  state: RunPlayerState;
  start: (trace: RunTrace, instant: boolean) => void;
  skip: () => void;
  reset: () => void;
}

/** React wrapper over the run player. `onFinish` fires once when a run reaches its last frame. */
export function useRunPlayer(onFinish: (trace: RunTrace) => void): UseRunPlayer {
  const [state, setState] = useState<RunPlayerState>(IDLE_RUN);
  const [player] = useState<RunPlayer>(() =>
    createRunPlayer({
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      onChange: setState,
      onFinish,
    })
  );
  useEffect(() => {
    player.setOnFinish(onFinish);
  });
  useEffect(() => () => player.reset(), [player]);
  return {
    state,
    start: (trace, instant) => player.start(trace, instant),
    skip: () => player.skip(),
    reset: () => player.reset(),
  };
}
