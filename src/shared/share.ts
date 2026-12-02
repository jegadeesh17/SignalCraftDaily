function requireCount(what: string, value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${what} must be a positive whole number: ${value}`);
  }
}

/**
 * How Reddit-facing text names puzzle #N (post titles, AC-68). The game UI
 * says "No. N"; this is the one place to change if the Reddit wording does.
 */
export function puzzleLabel(n: number): string {
  requireCount('Puzzle number', n);
  return `SignalCraft #${n}`;
}

/** AC-68: the title of the daily post. Reddit cannot edit a title afterwards, so the format is fixed. */
export function puzzlePostTitle(n: number, par: number): string {
  requireCount('Par', par);
  return `${puzzleLabel(n)} \u00b7 daily circuit puzzle \u00b7 Par ${par}`;
}
