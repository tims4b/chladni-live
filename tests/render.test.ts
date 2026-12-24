import { describe, expect, it } from 'vitest';
import { brightness, sampleGrid } from '../src/render/brightness';
import { buildLut, normalizeRamp, uniqueChars } from '../src/render/ramp';

describe('brightness', () => {
  it('is 1 at nodes, e^-1 at 0.12 wmax, ~0 far away', () => {
    expect(brightness(0, 1)).toBe(1);
    expect(brightness(0.12, 1)).toBeCloseTo(Math.exp(-1), 10);
    expect(brightness(1, 1)).toBeLessThan(1e-30);
  });
  it('is symmetric in sign and safe for wmax 0', () => {
    expect(brightness(-0.05, 1)).toBe(brightness(0.05, 1));
    expect(brightness(1, 0)).toBe(0);
  });
});

describe('ramp', () => {
  it('sorts by density and normalizes', () => {
    const r = normalizeRamp([
      { ch: '@', ink: 0.4 },
      { ch: ' ', ink: 0 },
      { ch: '.', ink: 0.05 },
    ]);
    expect(r.map((x) => x.ch).join('')).toBe(' .@');
    expect(r[2].density).toBe(1);
  });
  it('LUT picks nearest density, ends at the extremes', () => {
    const lut = buildLut(normalizeRamp([{ ch: ' ', ink: 0 }, { ch: '+', ink: 0.5 }, { ch: '#', ink: 1 }]));
    expect(lut[0]).toBe(' ');
    expect(lut[128]).toBe('+');
    expect(lut[255]).toBe('#');
  });
  it('uniqueChars removes duplicates and newlines', () => {
    expect(uniqueChars('aab\nb c').sort().join('')).toBe(' abc');
  });
});

describe('sampleGrid', () => {
  it('interpolates bilinearly and hits corners', () => {
    const f = [0, 1, 2, 3]; // 2x2
    expect(sampleGrid(f, 2, 2, 0, 0)).toBe(0);
    expect(sampleGrid(f, 2, 2, 1, 1)).toBe(3);
    expect(sampleGrid(f, 2, 2, 0.5, 0.5)).toBe(1.5);
  });
});

describe('custom charset keeps space as level 0', () => {
  it('prepends a space and drops whitespace and inkless characters', async () => {
    const { withSpaceFirst } = await import('../src/render/ramp');
    const r = withSpaceFirst([
      { ch: '.', density: 0.1 },
      { ch: ' ', density: 0 },
      { ch: '#', density: 1 },
    ]);
    expect(r.map((x) => x.ch).join('')).toBe(' .#');
    expect(r[0].density).toBe(0);
    const lut = buildLut(r);
    expect(lut[0]).toBe(' '); // h = 0 bleibt leer
    expect(lut[255]).toBe('#');
  });
  it('a charset without a space still has an empty background', async () => {
    const { withSpaceFirst } = await import('../src/render/ramp');
    const lut = buildLut(withSpaceFirst(normalizeRamp([{ ch: 'a', ink: 0.3 }, { ch: 'b', ink: 0.6 }])));
    expect(lut[0]).toBe(' ');
  });
});
