import { describe, expect, it } from 'vitest';
import { puzzleLabel, puzzlePostTitle } from './share';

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
