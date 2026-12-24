import { describe, expect, it } from 'vitest';
import { DEFAULT_PEAKS, PeakTracker, peakPlateHz, pickPeaks } from '../src/audio/peaks';

const BIN = 44100 / 4096;
/** dB-Spektrum mit Rauschteppich und Sinuslinien (bin, dB). */
function spec(lines: [number, number][], floor = -100): Float32Array {
  const s = new Float32Array(2048).fill(floor);
  for (const [f, db] of lines) {
    const i = Math.round(f / BIN);
    s[i] = db;
    s[i - 1] = Math.max(s[i - 1], db - 8);
    s[i + 1] = Math.max(s[i + 1], db - 8);
  }
  return s;
}

describe('pickPeaks', () => {
  it('finds the lines at their real frequency, strongest first', () => {
    const p = pickPeaks(spec([[220, -20], [880, -30], [3000, -40]]), BIN, DEFAULT_PEAKS);
    expect(p.length).toBe(3);
    expect(Math.abs(p[0].f - 220)).toBeLessThan(BIN);
    expect(Math.abs(p[1].f - 880)).toBeLessThan(BIN);
    expect(Math.abs(p[2].f - 3000)).toBeLessThan(BIN);
  });
  it('limits to K lines', () => {
    const lines: [number, number][] = [100, 200, 400, 800, 1600, 3200, 6400].map((f, i) => [f, -20 - i]);
    expect(pickPeaks(spec(lines), BIN, { ...DEFAULT_PEAKS, k: 4 }).length).toBe(4);
  });
  it('keeps a minimum distance of 1/3 octave between lines', () => {
    const p = pickPeaks(spec([[1000, -20], [1100, -21], [2000, -25]]), BIN, DEFAULT_PEAKS);
    expect(p.length).toBe(2);
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) expect(Math.abs(Math.log2(p[i].f / p[j].f))).toBeGreaterThanOrEqual(1 / 3);
  });
  it('ignores lines under the noise floor and without prominence', () => {
    expect(pickPeaks(spec([[500, -90]]), BIN, DEFAULT_PEAKS).length).toBe(0);
    expect(pickPeaks(new Float32Array(2048).fill(-30), BIN, DEFAULT_PEAKS).length).toBe(0);
  });
});

describe('peakPlateHz', () => {
  it('maps the range ends to the lowest and highest mode and is monotonic', () => {
    const modes = [30, 50, 80, 130, 200];
    expect(peakPlateHz(40, modes)).toBeCloseTo(30, 9);
    expect(peakPlateHz(12000, modes)).toBeCloseTo(200, 9);
    let prev = 0;
    for (let f = 40; f <= 12000; f *= 1.3) {
      const v = peakPlateHz(f, modes);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
});

describe('PeakTracker', () => {
  const peak = (f: number, prom = 1) => ({ f, amp: prom, prom });
  it('fades new lines in with attack 40 ms and vanished lines out with release 100 ms', () => {
    const t = new PeakTracker();
    for (let i = 0; i < 12; i++) t.step([peak(440)], 1 / 60); // 200 ms
    const up = t.amps[0];
    expect(up).toBeGreaterThan(0.9);
    t.step([], 1 / 60);
    for (let i = 0; i < 5; i++) t.step([], 1 / 60); // 6 frames = 100 ms
    expect(t.amps[0]).toBeCloseTo(up * Math.exp(-1), 1);
    for (let i = 0; i < 120; i++) t.step([], 1 / 60);
    expect(t.active).toBe(0);
    expect(t.amps.every((a) => a === 0)).toBe(true);
  });
  it('rises to 63 % within one attack time constant', () => {
    const t = new PeakTracker();
    t.step([peak(440)], 1 / 60);
    t.amps.fill(0);
    const t2 = new PeakTracker();
    let a = 0;
    for (let i = 0; i < 2.4; i++) a = (t2.step([peak(440)], 1 / 60), t2.amps[0]); // 40 ms
    expect(a).toBeGreaterThan(0.3);
    expect(a).toBeLessThan(0.8);
  });
  it('matches a drifting line to the same track instead of spawning new ones', () => {
    const t = new PeakTracker();
    for (let i = 0; i < 60; i++) t.step([peak(440 * Math.pow(2, i * 0.002))], 1 / 60);
    expect(t.active).toBe(1);
  });
});
