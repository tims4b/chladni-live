import { describe, expect, it } from 'vitest';
import { BandProcessor, DEFAULT_PROC } from '../src/audio/processor';
import { TUNING } from '../src/audio/tuning';
import { DEFAULT_PARAMS } from '../src/ui/debug';

/** Zwei stationaere Baender, 20 dB auseinander; Gewichte nach langer Zeit. */
const steady = (whiten: number) => {
  const pr = new BandProcessor(8, { whiten, baseline: 0, gamma: 1 });
  const x = new Float64Array(8).fill(1e-6);
  x[1] = 0.1;
  x[5] = 0.01;
  for (let i = 0; i < 60 * 60; i++) pr.step(x, 1 / 60);
  return pr.amps;
};

describe('tuning', () => {
  it('the tuning is whitening 1, tilt 1, character 0.25', () => {
    expect(TUNING).toEqual({ whiten: 1, tilt: 1 });
    expect(DEFAULT_PROC.whiten).toBe(1);
    expect(DEFAULT_PARAMS.tilt).toBe(1);
    expect(DEFAULT_PARAMS.character).toBe(0.25);
  });
  it('whitening 0 keeps the spectral shape, whitening 1 flattens it', () => {
    const a = steady(0);
    expect(a[5] / a[1]).toBeCloseTo(0.1, 2);
    const b = steady(1);
    expect(b[5] / b[1]).toBeGreaterThan(0.9);
  });
});
