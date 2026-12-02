import type { Rank } from '../../../shared/engine';
import type { Placement } from '../../../shared/engine';

const RANK_LABEL: Record<Rank, string> = {
  'under-par': 'Under Par',
  par: 'Par',
  solved: 'Solved',
};

const PART_EMOJI: [Placement['part'], string][] = [
  ['bend', '↪️'],
  ['splitter', '🔀'],
  ['bridge', '🌉'],
  ['inverter', '🔄'],
];

/**
 * The three-line share text of AC-82: headline, parts against Par with the
 * streak, then one emoji per part used in tray order. It carries no cell
 * coordinates, orientations or placement order. The live server builds this
 * text itself; this copy only feeds the prototype.
 */
export function buildShareText(args: {
  puzzle: number;
  rank: Rank;
  parts: number;
  par: number;
  streak: number;
  placements: readonly Placement[];
}): string {
  const emoji = PART_EMOJI.flatMap(([part, glyph]) =>
    args.placements.filter((p) => p.part === part).map(() => glyph)
  ).join('');
  return [
    `SignalCraft #${args.puzzle} · ${RANK_LABEL[args.rank]}`,
    `${args.parts} parts (Par ${args.par}) · streak ${args.streak}`,
    emoji,
  ].join('\n');
}
