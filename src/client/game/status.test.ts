import { describe, expect, it } from 'vitest';
import { parseBoard, runPulses } from '../../shared/engine';
import type { Placement } from '../../shared/engine';
import { TUTORIAL, TUTORIAL_SOLUTION } from '../../shared/tutorial';
import { summarize } from './status';

const run = (rows: readonly string[], placements: readonly Placement[]) =>
  runPulses(parseBoard(rows), placements);

describe('status line', () => {
  it('AC-43 states lit lamps out of the total when a run does not solve', () => {
    const summary = summarize(run(TUTORIAL.rows, []));
    expect(summary.solved).toBe(false);
    expect(summary.text).toBe('0 of 1 lamp lit');
  });

  it('AC-45 an empty board runs and reports normally', () => {
    const rows = ['.a....', '......', '......', '......', '......', '..A...'];
    expect(summarize(run(rows, [])).text).toBe('0 of 1 lamp lit');
  });

  it('AC-43 names wrong-colour hits', () => {
    // The Cyan emitter's pulse runs straight into the Amber target.
    const rows = ['.c.', '..A', '...'];
    const placements: Placement[] = [{ row: 1, col: 1, part: 'bend', orientation: 2 }];
    expect(summarize(run(rows, placements)).text).toBe('0 of 1 lamp lit · 1 wrong colour');
  });

  it('AC-43 names crossed wires', () => {
    // Amber runs down column 1 while Cyan runs along row 1: both enter (1,1).
    const rows = ['.a...', 'c...C', '.....', '.....', '..A..'];
    const summary = summarize(run(rows, []));
    expect(summary.crossedWires).toBeGreaterThan(0);
    expect(summary.text).toMatch(/crossed wire/);
  });

  it('reports a solving run as success with the parts used', () => {
    const summary = summarize(run(TUTORIAL.rows, TUTORIAL_SOLUTION));
    expect(summary).toMatchObject({ solved: true, lit: 1, total: 1 });
    expect(summary.text).toBe('All 1 lamp lit · 1 part');
  });
});
