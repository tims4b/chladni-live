import { describe, expect, it } from 'vitest';
import { FrameLimiter, FrameStats, parseSwitches, verdict } from '../src/debug/meter';
import { changedCells } from '../src/render/dirty';

describe('switches', () => {
  const q = new URLSearchParams('dpr=1.5&fps=30&dirty=1&plain=1&physhz=20&modes=12.7');
  it('work only with debug', () => {
    expect(parseSwitches(q, true)).toEqual({ dpr: 1.5, fps: 30, dirty: true, plain: true, physhz: 20, modes: 12 });
    expect(parseSwitches(q, false)).toEqual({ dpr: null, fps: null, dirty: false, plain: false, physhz: null, modes: null });
    expect(parseSwitches(new URLSearchParams('dpr=x&fps=-5'), true)).toMatchObject({ dpr: null, fps: null });
  });
});

describe('frame limiter', () => {
  const drawn = (fps: number, screenHz: number, seconds = 10) => {
    const l = new FrameLimiter(fps);
    let n = 0;
    for (let i = 0; i < screenHz * seconds; i++) if (l.ready((i * 1000) / screenHz)) n++;
    return n / seconds;
  };
  it('keeps the asked rate on average', () => {
    expect(drawn(20, 60)).toBeCloseTo(20, 0);
    expect(drawn(30, 60)).toBeCloseTo(30, 0);
    expect(drawn(60, 60)).toBeCloseTo(60, 0);
    expect(drawn(45, 60)).toBeCloseTo(45, 0);
    expect(drawn(30, 120)).toBeCloseTo(30, 0);
  });
  it('never exceeds the screen and does not burst after a pause', () => {
    expect(drawn(100, 60)).toBeCloseTo(60, 0);
    const l = new FrameLimiter(20);
    l.ready(0);
    expect(l.ready(5000)).toBe(true);
    expect(l.ready(5016)).toBe(false);
  });
});

const none = { audio: 0, drive: 0, weights: 0, sum: 0, phase: 0, peak: 0, cells: 0 };

describe('frame figures', () => {
  it('averages over two seconds and counts slow frames', () => {
    const s = new FrameStats();
    expect(s.summary()).toBeNull();
    let t = 0;
    for (let i = 0; i < 200; i++) s.push({ t: (t += 20), compute: 2, draw: 3, other: 1, stages: { ...none, sum: 4 }, runs: 1 });
    s.push({ t: (t += 100), compute: 2, draw: 3, other: 1, stages: { ...none, sum: 4 }, runs: 1 });
    const r = s.summary()!;
    expect(r.gapMs).toBeGreaterThan(20);
    expect(r.gapMs).toBeLessThan(22);
    expect(r.worstFps).toBeCloseTo(10);
    expect(r.slow).toBe(1);
    expect(r.draw).toBeCloseTo(3);
    expect(r.stages.sum).toBeCloseTo(4);
    expect(r.runs).toBeCloseTo(1);
  });
  it('names the bottleneck', () => {
    expect(verdict(5, 16.7, null)).toBe('smooth');
    expect(verdict(50, 60, null)).toBe('script');
    expect(verdict(8, 60, null)).toBe('gpu');
    expect(verdict(8, 50, 20)).toBe('smooth'); // keeps the limit
    expect(verdict(8, 120, 20)).toBe('gpu');
  });
});

describe('dirty cells', () => {
  it('lists only changed places and reuses the list', () => {
    const out: number[] = [];
    expect(changedCells(['a', ' ', 'b'], ['a', '#', ' '], out)).toBe(out);
    expect(out).toEqual([1, 2]);
    expect(changedCells(['a'], ['a'], out)).toEqual([]);
  });
});
