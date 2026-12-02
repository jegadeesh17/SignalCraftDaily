import { describe, expect, it } from 'vitest';
import { formatCountdown, msUntil } from './countdown';

describe('countdown', () => {
  it('AC-48 formats the time to the next puzzle as HH:MM:SS', () => {
    expect(formatCountdown(5 * 3600_000 + 12 * 60_000 + 33_000)).toBe('05:12:33');
    expect(formatCountdown(59_001)).toBe('00:01:00');
  });

  it('AC-49 reaches zero and never goes negative', () => {
    expect(formatCountdown(0)).toBe('00:00:00');
    expect(formatCountdown(-5000)).toBe('00:00:00');
    expect(msUntil('2026-12-09T00:00:00Z', '2026-12-08T23:59:58Z', 1000, 4000)).toBe(0);
  });

  it('counts down on the server clock, whatever the player clock says', () => {
    // The page loaded at client time 10_000 ms; 3 s later 57 s remain of a 60 s wait.
    expect(msUntil('2026-12-09T00:00:00Z', '2026-12-08T23:59:00Z', 10_000, 13_000)).toBe(57_000);
  });
});
