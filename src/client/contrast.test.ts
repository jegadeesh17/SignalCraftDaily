/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The palette tokens, read as text from the one file that defines them. Vitest runs from the project root. */
const css = readFileSync(resolve(process.cwd(), 'src/client/index.css'), 'utf8');

function token(name: string): string {
  const match = new RegExp(`--color-${name}:\\s*oklch\\(([^)]+)\\)`).exec(css);
  if (!match) throw new Error(`index.css defines no oklch token --color-${name}`);
  return match[1]!;
}

/** Linear-light sRGB from an `oklch(L C h)` body (no alpha), by way of OKLab (Ottosson's matrices). */
function linearRgb(oklch: string): [number, number, number] {
  const [l, c, h] = oklch.trim().split(/\s+/).map(Number) as [number, number, number];
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return [
    clamp(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_),
    clamp(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_),
    clamp(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_),
  ];
}

/** WCAG relative luminance of a token. */
function luminance(name: string): number {
  const [r, g, b] = linearRgb(token(name));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('palette contrast', () => {
  it('computes known ratios correctly (guards the converter)', () => {
    // A token against itself is 1:1, and the darkest ink on the lightest engraving is far above AA.
    expect(contrast('engrave', 'engrave')).toBeCloseTo(1, 5);
    expect(contrast('ink', 'engrave')).toBeGreaterThan(14);
  });

  it('rejects a token the stylesheet does not define', () => {
    expect(() => contrast('no-such-colour', 'ink')).toThrow(/no oklch token/);
  });

  // AC-100: text meets WCAG AA (4.5:1) on every surface it is set on.
  const darkTextOnLight = ['ink', 'ink-soft', 'ink-mute', 'fault-text'];
  const lightSurfaces = ['enamel', 'enamel-hi', 'enamel-deep', 'paper'];
  for (const text of darkTextOnLight) {
    for (const surface of lightSurfaces) {
      it(`AC-100 ${text} text on ${surface} is at least 4.5:1`, () => {
        expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  for (const surface of ['bakelite', 'bakelite-hi']) {
    it(`AC-100 engraved text on ${surface} is at least 4.5:1`, () => {
      expect(contrast('engrave', surface)).toBeGreaterThanOrEqual(4.5);
    });
  }

  // AC-100: Amber and Cyan shapes keep 3:1 against the board. Every lamp, bead and pulse
  // is drawn inside an ink outline, so the shape's edge is that outline against the board
  // frame, and the lens colour must in turn stand off the ink it is painted on.
  for (const lamp of ['amber', 'cyan']) {
    it(`AC-100 the ${lamp} shape stands off the ink outline it is drawn on by at least 3:1`, () => {
      expect(contrast(lamp, 'ink')).toBeGreaterThanOrEqual(3);
    });
  }

  for (const board of ['enamel-hi', 'enamel-deep']) {
    it(`AC-100 the ink outline around a lamp shape stands off the ${board} board by at least 3:1`, () => {
      expect(contrast('ink', board)).toBeGreaterThanOrEqual(3);
    });
  }
});
