import { describe, expect, it } from 'vitest';
import type { Placement } from './engine';
import { buildShareText, puzzleLabel, puzzlePostTitle } from './share';

describe('puzzleLabel', () => {
  it('AC-68: names the puzzle "SignalCraft #N" in Reddit-facing text', () => {
    expect(puzzleLabel(3)).toBe('SignalCraft #3');
    expect(puzzleLabel(120)).toBe('SignalCraft #120');
  });

  it('rejects a number that is not a positive whole number', () => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => puzzleLabel(bad)).toThrow(RangeError);
    }
  });
});

describe('puzzlePostTitle', () => {
  it('AC-68: formats "SignalCraft #N · daily circuit puzzle · Par P"', () => {
    expect(puzzlePostTitle(3, 5)).toBe('SignalCraft #3 · daily circuit puzzle · Par 5');
    expect(puzzlePostTitle(42, 11)).toBe('SignalCraft #42 · daily circuit puzzle · Par 11');
  });

  it('uses the middle dot (U+00B7) as the separator', () => {
    expect(puzzlePostTitle(1, 3).split('\u00b7')).toHaveLength(3);
  });

  it('rejects a Par that is not a positive whole number', () => {
    for (const bad of [0, -2, 2.5, Number.NaN]) {
      expect(() => puzzlePostTitle(1, bad)).toThrow(RangeError);
    }
  });
});

describe('buildShareText', () => {
  const samplePlacements: Placement[] = [
    { row: 3, col: 4, part: 'inverter', orientation: 2 },
    { row: 1, col: 2, part: 'bend', orientation: 1 },
    { row: 5, col: 0, part: 'bridge', orientation: 0 },
    { row: 2, col: 5, part: 'splitter', orientation: 3 },
    { row: 4, col: 1, part: 'bend', orientation: 0 },
  ];

  it('AC-82: produces the exact three spoiler-free lines in tray order', () => {
    const text = buildShareText({
      puzzle: 7,
      rank: 'under-par',
      parts: 5,
      par: 6,
      streak: 4,
      placements: samplePlacements,
    });
    const lines = text.split('\n');
    expect(lines).toEqual([
      'SignalCraft #7 · Under Par',
      '5 parts (Par 6) · streak 4',
      '↪️↪️🔀🌉🔄',
    ]);
    expect(text).not.toMatch(/\d,\s*\d|\d:\d|orientation|row|col/i);
  });

  it('AC-82: formats all ranks and ignores placement order', () => {
    const parText = buildShareText({
      puzzle: 2,
      rank: 'par',
      parts: 3,
      par: 3,
      streak: 0,
      placements: [...samplePlacements].reverse(),
    });
    const forwardText = buildShareText({
      puzzle: 2,
      rank: 'par',
      parts: 3,
      par: 3,
      streak: 0,
      placements: samplePlacements,
    });
    expect(parText).toBe(forwardText);
    expect(parText.split('\n')[0]).toBe('SignalCraft #2 · Par');
    expect(parText.split('\n')[1]).toBe('3 parts (Par 3) · streak 0');

    const solvedText = buildShareText({
      puzzle: 2,
      rank: 'solved',
      parts: 4,
      par: 3,
      streak: 1,
      placements: [{ row: 0, col: 0, part: 'bend', orientation: 0 }],
    });
    expect(solvedText.split('\n')[0]).toBe('SignalCraft #2 · Solved');
    expect(solvedText.split('\n')[2]).toBe('↪️');
  });

  it('AC-65: omits the streak segment when streak is null (logged-out)', () => {
    const text = buildShareText({
      puzzle: 12,
      rank: 'par',
      parts: 4,
      par: 4,
      streak: null,
      placements: [{ row: 0, col: 1, part: 'splitter', orientation: 1 }],
    });
    const lines = text.split('\n');
    expect(lines).toEqual([
      'SignalCraft #12 · Par',
      '4 parts (Par 4)',
      '🔀',
    ]);
    expect(text).not.toContain('streak');
  });

  it('AC-68: uses puzzleLabel as the shared prefix for post title and share line 1', () => {
    const label = puzzleLabel(15);
    const title = puzzlePostTitle(15, 5);
    const share = buildShareText({
      puzzle: 15,
      rank: 'under-par',
      parts: 4,
      par: 5,
      streak: 2,
      placements: [{ row: 1, col: 1, part: 'bridge', orientation: 0 }],
    });
    expect(title.startsWith(`${label} · `)).toBe(true);
    expect(share.split('\n')[0]?.startsWith(`${label} · `)).toBe(true);
  });

  it('rejects invalid puzzle, par, parts, or streak counts', () => {
    const base = {
      puzzle: 1,
      rank: 'par' as const,
      parts: 2,
      par: 2,
      streak: 1 as number | null,
      placements: [] as Placement[],
    };
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      expect(() => buildShareText({ ...base, puzzle: bad })).toThrow(RangeError);
      expect(() => buildShareText({ ...base, par: bad })).toThrow(RangeError);
    }
    for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => buildShareText({ ...base, parts: bad })).toThrow(RangeError);
      expect(() => buildShareText({ ...base, streak: bad })).toThrow(RangeError);
    }
  });
});
