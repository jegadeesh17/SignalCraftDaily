/** Whole milliseconds until `nextAt`, judged on the server's clock (the player's clock may be wrong). */
export function msUntil(nextAtIso: string, serverNowIso: string, loadedAtClientMs: number, clientNowMs: number): number {
  const elapsed = clientNowMs - loadedAtClientMs;
  return Math.max(0, Date.parse(nextAtIso) - (Date.parse(serverNowIso) + elapsed));
}

const two = (n: number) => String(n).padStart(2, '0');

/** `HH:MM:SS`, rounding up so the display never reads 00:00:00 before the moment arrives. */
export function formatCountdown(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return `${two(h)}:${two(m)}:${two(total % 60)}`;
}
