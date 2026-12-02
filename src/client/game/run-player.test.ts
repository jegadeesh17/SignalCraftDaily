import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseBoard, runPulses } from '../../shared/engine';
import type { RunTrace } from '../../shared/engine';
import { createRunPlayer, STEP_MS } from './run-player';
import type { RunPlayerState } from './run-player';

// A straight run down a 6-row column: 6 frames, then the pulse leaves the board.
const LONG_ROWS = ['.a....', '......', '......', '......', '......', '......'];
const trace = (): RunTrace => runPulses(parseBoard(LONG_ROWS), []);

function setup() {
  const states: RunPlayerState[] = [];
  const finished: RunTrace[] = [];
  const player = createRunPlayer({
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    onChange: (s) => states.push(s),
    onFinish: (t) => finished.push(t),
  });
  return { player, states, finished };
}

describe('run player', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('AC-41 advances one frame per step at a fixed interval of at most 150 ms', () => {
    expect(STEP_MS).toBeLessThanOrEqual(150);
    const { player, finished } = setup();
    const t = trace();
    player.start(t, false);
    expect(player.state).toMatchObject({ phase: 'running', frame: 0 });
    vi.advanceTimersByTime(STEP_MS);
    expect(player.state.frame).toBe(1);
    vi.advanceTimersByTime(STEP_MS * (t.frames.length - 2));
    expect(player.state).toMatchObject({ phase: 'done', frame: t.frames.length - 1 });
    expect(finished).toHaveLength(1);
  });

  it('AC-40 skip jumps a running animation to its final state', () => {
    const { player, finished } = setup();
    const t = trace();
    player.start(t, false);
    player.skip();
    expect(player.state).toMatchObject({ phase: 'done', frame: t.frames.length - 1 });
    vi.advanceTimersByTime(STEP_MS * 20);
    expect(finished).toHaveLength(1);
  });

  it('AC-98 an instant run (reduced motion) shows the final state at once', () => {
    const { player, states } = setup();
    const t = trace();
    player.start(t, true);
    expect(player.state.phase).toBe('done');
    expect(states.filter((s) => s.phase === 'running')).toHaveLength(0);
  });

  it('reset clears the run so its trails leave the board', () => {
    const { player } = setup();
    player.start(trace(), true);
    player.reset();
    expect(player.state.phase).toBe('idle');
  });

  it('starting a new run replaces a running one without finishing the old one twice', () => {
    const { player, finished } = setup();
    player.start(trace(), false);
    vi.advanceTimersByTime(STEP_MS * 2);
    player.start(trace(), false);
    vi.advanceTimersByTime(STEP_MS * 30);
    expect(finished).toHaveLength(1);
  });
});
