import { describe, expect, it } from 'vitest';
import { SweepGate, SweepOsc, SWEEP_IN_S, SWEEP_OUT_S, SWEEP_SILENCE_S } from '../src/audio/sweep';
import { defaultExciterMode } from '../src/input/exciter';

const run = (g: SweepGate, secs: number, hasInput: boolean, live: boolean, dt = 0.01) => {
  for (let t = 0; t < secs - 1e-9; t += dt) g.step(dt, hasInput, live);
};

describe('SweepGate', () => {
  it('fades in over 1 s without input', () => {
    const g = new SweepGate();
    run(g, SWEEP_IN_S / 2, false, false);
    expect(g.level).toBeCloseTo(0.5, 1);
    expect(g.rising).toBe(true);
    run(g, SWEEP_IN_S, false, false);
    expect(g.level).toBe(1);
    expect(g.rising).toBe(false);
  });
  it('fades out in 500 ms once an input has signal', () => {
    const g = new SweepGate();
    run(g, 2, false, false);
    run(g, SWEEP_OUT_S / 2, true, true);
    expect(g.level).toBeCloseTo(0.5, 1);
    run(g, SWEEP_OUT_S, true, true);
    expect(g.level).toBe(0);
  });
  it('stays on while an input is connected but has no signal yet', () => {
    const g = new SweepGate();
    run(g, 2, false, false);
    run(g, 3, true, false);
    expect(g.level).toBe(1);
  });
  it('fades back in after more than 5 s of silence, not before', () => {
    const g = new SweepGate();
    run(g, 2, false, false);
    run(g, 1, true, true);
    expect(g.level).toBe(0);
    run(g, SWEEP_SILENCE_S - 0.1, true, false);
    expect(g.level).toBe(0);
    run(g, 0.2 + SWEEP_IN_S / 2, true, false);
    expect(g.level).toBeGreaterThan(0.3);
    expect(g.level).toBeLessThan(0.7);
    run(g, SWEEP_IN_S, true, false);
    expect(g.level).toBe(1);
  });
  it('a short pause resets the silence timer', () => {
    const g = new SweepGate();
    run(g, 2, false, false);
    run(g, 1, true, true);
    run(g, 4, true, false);
    run(g, 0.1, true, true);
    run(g, 4, true, false);
    expect(g.level).toBe(0);
  });
  it('returns to the sweep when the input is removed', () => {
    const g = new SweepGate();
    run(g, 2, false, false);
    run(g, 1, true, true);
    run(g, 1.5, false, false);
    expect(g.level).toBe(1);
  });
});

describe('SweepOsc', () => {
  it('starts at 64 hz, reaches the top and returns within one period', () => {
    const o = new SweepOsc(64, 90);
    expect(o.step(0, 2048)).toBe(64);
    let max = 0;
    let t = 0;
    let f = 64;
    for (; t < 90; t += 0.01) {
      f = o.step(0.01, 2048);
      max = Math.max(max, f);
      expect(f).toBeGreaterThanOrEqual(64);
      expect(f).toBeLessThanOrEqual(2048 + 1e-9);
    }
    expect(max).toBeCloseTo(2048, 6);
    expect(f).toBeLessThan(64 * 1.1); // nach 90 s wieder unten
  });
  it('moves at a constant speed in octaves, independent of the frequency', () => {
    const o = new SweepOsc(64, 90);
    const span = Math.log2(1024 / 64);
    const f1 = o.step(10, 1024);
    const f2 = o.step(10, 1024);
    expect(Math.log2(f1 / 64)).toBeCloseTo((2 * span * 10) / 90, 9);
    expect(Math.log2(f2 / f1)).toBeCloseTo((2 * span * 10) / 90, 9);
  });
  it('period is the time of a full pass for any plate span', () => {
    for (const top of [430, 727, 1077]) {
      const o = new SweepOsc(64, 60);
      o.step(30, top); // halbe Periode: oben
      expect(o.pos).toBeCloseTo(Math.log2(top / 64), 9);
      expect(o.dir).toBe(-1);
    }
  });
});

describe('default exciter mode', () => {
  it('hand with hover, auto without', () => {
    expect(defaultExciterMode(true)).toBe('hand');
    expect(defaultExciterMode(false)).toBe('auto');
  });
});
