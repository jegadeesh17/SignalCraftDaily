import type { TargetResult } from '../../shared/engine';
import type { LampState } from '../components/art';

/** Lamp states for the targets once a run has ended; before that every lamp is dark. */
export function lampStates(targets: readonly TargetResult[] | null): Map<string, LampState> {
  const lamps = new Map<string, LampState>();
  for (const t of targets ?? []) {
    lamps.set(`${t.row}:${t.col}`, t.lit ? 'lit' : t.wrongHit ? 'wrong' : 'dark');
  }
  return lamps;
}
