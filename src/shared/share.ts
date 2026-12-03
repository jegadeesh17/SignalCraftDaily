import type { PartKind, Placement, Rank } from './engine';

function requireCount(what: string, value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${what} must be a positive whole number: ${value}`);
  }
}

function requireWhole(what: string, value: number): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${what} must be a non-negative whole number: ${value}`);
  }
}

const RANK_LABEL: Record<Rank, string> = {
  'under-par': 'Under Par',
  par: 'Par',
  solved: 'Solved',
};

const PART_EMOJI: readonly [PartKind, string][] = [
  ['bend', '↪️'],
  ['splitter', '🔀'],
  ['bridge', '🌉'],
  ['inverter', '🔄'],
];

/**
 * How Reddit-facing text names puzzle #N (post titles, AC-68, AC-82). The game UI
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

/**
 * The spoiler-free share text (AC-82, AC-65): headline via `puzzleLabel`, parts
 * against Par (with the streak when present), then one emoji per part in tray
 * order. It never carries cells, orientations or placement order.
 */
export function buildShareText(args: {
  puzzle: number;
  rank: Rank;
  parts: number;
  par: number;
  streak: number | null;
  placements: readonly Placement[];
}): string {
  requireWhole('Parts', args.parts);
  requireCount('Par', args.par);
  if (args.streak !== null) requireWhole('Streak', args.streak);

  const emoji = PART_EMOJI.flatMap(([part, glyph]) =>
    args.placements.filter((p) => p.part === part).map(() => glyph)
  ).join('');
  const streak = args.streak === null ? '' : ` · streak ${args.streak}`;
  return [
    `${puzzleLabel(args.puzzle)} · ${RANK_LABEL[args.rank]}`,
    `${args.parts} parts (Par ${args.par})${streak}`,
    emoji,
  ].join('\n');
}
