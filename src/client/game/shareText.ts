import type { PartKind, Placement, Rank } from '../../shared/engine';

const RANK_LABEL: Record<Rank, string> = {
  'under-par': 'Under Par',
  par: 'Par',
  solved: 'Solved',
};

const PART_EMOJI: [PartKind, string][] = [
  ['bend', '↪️'],
  ['splitter', '🔀'],
  ['bridge', '🌉'],
  ['inverter', '🔄'],
];

/**
 * The spoiler-free share text (AC-82): headline, parts against Par (with the
 * streak when there is one), then one emoji per part in tray order. It never
 * carries cells, orientations or placement order. The server builds the
 * comment it posts; this copy feeds the copy box when the player is logged
 * out or has not allowed commenting.
 */
export function buildShareText(args: {
  puzzle: number;
  rank: Rank;
  parts: number;
  par: number;
  streak: number | null;
  placements: readonly Placement[];
}): string {
  const emoji = PART_EMOJI.flatMap(([part, glyph]) =>
    args.placements.filter((p) => p.part === part).map(() => glyph)
  ).join('');
  const streak = args.streak === null ? '' : ` · streak ${args.streak}`;
  return [
    `SignalCraft #${args.puzzle} · ${RANK_LABEL[args.rank]}`,
    `${args.parts} parts (Par ${args.par})${streak}`,
    emoji,
  ].join('\n');
}
