/**
 * The best-only rule (AC-57, AC-58): a new result replaces the stored best only
 * when it uses strictly fewer parts. An equal or worse result, including the
 * same result submitted again (AC-54), keeps the stored best.
 */
export function nextBest<T extends { parts: number }>(
  current: T | null,
  candidate: T,
): { best: T; improved: boolean } {
  if (current === null || candidate.parts < current.parts) {
    return { best: candidate, improved: true };
  }
  return { best: current, improved: false };
}
