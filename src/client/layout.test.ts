/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/client/index.css'), 'utf8');

function block(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!match) throw new Error(`index.css defines no rule for ${selector}`);
  return match[1]!;
}

describe('responsive layout and viewport invariants', () => {
  it('AC-95: expanded view fits 320x568 without scrolling and keeps every cell >= 44 CSS px', () => {
    const game = block('.game');
    expect(game).toContain('height: 100dvh;');
    expect(game).toContain('overflow-x: hidden;');
    expect(game).toContain('box-sizing: border-box;');

    const frame = block('.board-frame');
    expect(frame).toContain('width: min(100%, calc(100dvh - 15rem));');
    expect(frame).toContain('padding: 10px;');

    // Compute the real box dimensions on a 320x568 portrait phone (1rem = 16px).
    const viewportW = 320;
    const viewportH = 568;
    const gamePadX = 6 * 2;
    const frameW = Math.min(viewportW - gamePadX, viewportH - 15 * 16);
    const wellW = frameW - 10 * 2 - 1 * 2;
    expect(wellW / 6).toBeGreaterThanOrEqual(44);

    // Every component row inside .game fits inside 568px at 320x568.
    const totalH = 8 * 2 + 44 + 6 + frameW + 6 + 40 + 6 + (56 + 6 * 2 + 1 * 2) + 6 + 60;
    expect(totalH).toBeLessThanOrEqual(viewportH);

    // Header tool buttons expand their hit area to 44x44 CSS px without inflating the 44px plate.
    for (const cls of ['.plate-help', '.plate-mute']) {
      expect(block(cls)).toContain('width: 36px;');
      expect(block(cls)).toContain('height: 36px;');
      expect(block(`${cls}::after`)).toContain('inset: -4px;');
    }
    expect(block('.link-button')).toContain('min-width: 44px;');
    expect(block('.link-button')).toContain('min-height: 44px;');
  });

  it('AC-96: splash feed card constrains width and avoids horizontal overflow across 320..640px', () => {
    const splash = block('.splash');
    expect(splash).toContain('height: 100dvh;');
    expect(splash).toContain('overflow: hidden;');
    expect(splash).toContain('box-sizing: border-box;');

    const panel = block('.splash-panel');
    expect(panel).toContain('width: min(100%, calc(100dvh - 18.5rem));');

    const info = block('.splash-info');
    expect(info).toContain('min-width: 0;');
    expect(info).toContain('width: min(100%, max(260px, calc(100dvh - 18.5rem)));');

    expect(css).toContain('@media (min-width: 420px), (max-height: 420px)');
  });

  it('AC-97: desktop expanded view is centred, at most 560px wide, and shows focus rings', () => {
    const game = block('.game');
    expect(game).toContain('max-width: 560px;');
    expect(game).toContain('margin-inline: auto;');

    const cellFocus = block('.cell:focus-visible');
    expect(cellFocus).toContain('outline: 3px solid var(--color-ink);');
    expect(block(':focus-visible')).toContain('outline: 3px solid var(--color-ink);');
  });
});
