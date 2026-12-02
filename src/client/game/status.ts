import type { RunTrace } from '../../shared/engine';

export interface RunSummary {
  solved: boolean;
  lit: number;
  total: number;
  wrongColour: number;
  crossedWires: number;
  /** The status line shown (and announced) when a run ends. */
  text: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The status line for a finished run (AC-43): lamps lit out of the total, then
 * any wrong-colour hits and crossed wires. A solving run reads as success.
 */
export function summarize(trace: RunTrace): RunSummary {
  const total = trace.targets.length;
  const lit = trace.targets.filter((t) => t.lit).length;
  const wrongColour = trace.targets.filter((t) => t.wrongHit).length;
  const crossedWires = trace.shorts.length;
  if (trace.solved) {
    return {
      solved: true,
      lit,
      total,
      wrongColour,
      crossedWires,
      text: `All ${plural(total, 'lamp', 'lamps')} lit · ${plural(trace.partsUsed, 'part', 'parts')}`,
    };
  }
  const bits = [`${lit} of ${plural(total, 'lamp', 'lamps')} lit`];
  if (wrongColour > 0) bits.push(`${wrongColour} wrong colour`);
  if (crossedWires > 0) bits.push(plural(crossedWires, 'crossed wire', 'crossed wires'));
  return { solved: false, lit, total, wrongColour, crossedWires, text: bits.join(' · ') };
}
