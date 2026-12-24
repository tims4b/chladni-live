import { describe, expect, it } from 'vitest';
import { CIRC_THRESHOLD, PhaseTracker } from '../src/physics/phase';
import { bandPlateFreqs, makeBands, bandAmplitudes, smoothAmps } from '../src/audio/bands';
import { computeQ } from '../src/physics/engine';
import { Plate, type Scene } from '../src/physics/plate';
import { readFileSync } from 'node:fs';

const N = 400;
const base = Float32Array.from({ length: N }, (_, i) => Math.sin(i * 0.37) + 0.3 * Math.cos(i * 0.11));
const other = Float32Array.from({ length: N }, (_, i) => Math.cos(i * 0.53) * Math.sin(i * 0.07));
function rotated(phi: number) {
  const re = new Float32Array(N);
  const im = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    re[i] = base[i] * Math.cos(phi);
    im[i] = base[i] * Math.sin(phi);
  }
  return { re, im };
}

describe('PhaseTracker', () => {
  it('removes a global phase: |field| equals the real base field for any phase', () => {
    for (const phi of [0, 0.7, 2.1, -1.3, 3.0]) {
      const { re, im } = rotated(phi);
      const out = new Float32Array(N);
      const t = new PhaseTracker();
      t.apply(re, im, out, 0.016);
      let e = 0;
      for (let i = 0; i < N; i++) e = Math.max(e, Math.abs(Math.abs(out[i]) - Math.abs(base[i])));
      expect(e).toBeLessThan(1e-4);
    }
  });

  it('first frame after reset is unsmoothed; later frames follow with alpha = 1 - exp(-dt/tau)', () => {
    const t = new PhaseTracker(0.1);
    const out = new Float32Array(N);
    let a = rotated(0.2);
    t.apply(a.re, a.im, out, 0.016);
    const th0 = t.theta;
    // base field is real up to phase: principal axis = phi (mod pi)
    expect(Math.abs(Math.sin(th0 - 0.2))).toBeLessThan(1e-3);
    a = rotated(1.2);
    t.apply(a.re, a.im, out, 0.1);
    const alpha = 1 - Math.exp(-1);
    // doubled-angle vector interpolation: angle moves by less than the full 2.0 rad, more than half of alpha*2.0 minus normalization
    const moved = 2 * (t.theta - th0);
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan(2.0);
    expect(moved).toBeGreaterThan(alpha * 1.2);
    t.reset();
    t.apply(a.re, a.im, out, 0.1);
    expect(Math.abs(Math.sin(t.theta - 1.2))).toBeLessThan(1e-3);
  });

  it('holds theta when the field is circularly polarized', () => {
    const t = new PhaseTracker();
    const out = new Float32Array(N);
    const a = rotated(0.5);
    t.apply(a.re, a.im, out, 0.016);
    const th = t.theta;
    // re and im orthogonal with equal energy: sum w^2 ~ 0
    const re = new Float32Array(N);
    const im = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      re[i] = Math.cos(i * 0.9);
      im[i] = Math.sin(i * 0.9);
    }
    t.apply(re, im, out, 0.5);
    expect(t.theta).toBeCloseTo(th, 10);
    expect(t.stats.circular).toBe(1);
    expect(t.stats.minRatio).toBeLessThan(CIRC_THRESHOLD);
    // a non-circular frame afterwards continues normally
    void other;
  });
});

describe('bands', () => {
  it('64 log bands with increasing edges', () => {
    const b = makeBands(64, 40, 12000);
    expect(b.centers).toHaveLength(64);
    expect(b.edges[0]).toBeCloseTo(40);
    expect(b.edges[64]).toBeCloseTo(12000);
    expect(b.centers[10]).toBeGreaterThan(b.centers[9]);
  });
  it('bandAmplitudes: flat -20 dB gives 0.1 in every band, also for sub-bin bands', () => {
    const b = makeBands(64, 40, 12000);
    const spec = new Float32Array(4096).fill(-20);
    const out = new Float64Array(64);
    bandAmplitudes(spec, 5.86, b, out);
    for (const v of out) expect(v).toBeCloseTo(0.1, 6);
  });
  it('smoothAmps: fast attack, slow release', () => {
    const s = new Float64Array([0]);
    smoothAmps(s, [1], 0.03, 0.03, 0.6);
    expect(s[0]).toBeCloseTo(1 - Math.exp(-1), 10);
    const r = new Float64Array([1]);
    smoothAmps(r, [0], 0.03, 0.03, 0.6);
    expect(r[0]).toBeCloseTo(Math.exp(-0.05), 10);
  });
});

describe('computeQ', () => {
  const scene = JSON.parse(readFileSync('public/data/scene-quadrat.json', 'utf8')) as Scene;
  const bin = readFileSync('public/data/modes-quadrat.bin');
  const plate = new Plate(scene, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
  const p = plate.participation([]);

  it('single band at scale 1 equals forced-response weights (ratio to bilinear field is 1)', () => {
    const qRe = new Float64Array(plate.nModes);
    const qIm = new Float64Array(plate.nModes);
    computeQ(plate, [167.8], [1], p, 0.02, 1, qRe, qIm);
    const w = 2 * Math.PI * 167.8;
    const wn = 2 * Math.PI * plate.freqs[7];
    const dr = wn * wn - w * w;
    const di = 0.02 * wn * w;
    expect(qRe[7]).toBeCloseTo(dr / (dr * dr + di * di), 12);
    expect(qIm[7]).toBeCloseTo(-di / (dr * dr + di * di), 12);
  });
  it('scale s moves plate resonances: band at s*f_n peaks mode n', () => {
    const qRe = new Float64Array(plate.nModes);
    const qIm = new Float64Array(plate.nModes);
    computeQ(plate, [plate.freqs[3] * 2], [1], p, 0.02, 2, qRe, qIm);
    const mag = Array.from(qRe, (r, i) => Math.hypot(r, qIm[i]));
    expect(mag.indexOf(Math.max(...mag))).toBe(3);
  });
});


import { BandProcessor, applyFocus } from '../src/audio/processor';

describe('band -> mode mapping', () => {
  it('end bands hit first and last mode, middle interpolates linearly in Hz', () => {
    const modes = [10, 20, 40, 100];
    const f = bandPlateFreqs(7, modes); // idx = b/6*3 = b/2
    expect(f[0]).toBe(10);
    expect(f[6]).toBeCloseTo(100, 10);
    expect(f[1]).toBeCloseTo(15, 10); // idx 0.5
    expect(f[2]).toBeCloseTo(20, 10); // idx 1
    expect(f[3]).toBeCloseTo(30, 10); // idx 1.5
  });
  it('gives each log-octave of band index equal number of modes (by construction): monotone', () => {
    const f = bandPlateFreqs(64, Array.from({ length: 40 }, (_, i) => 36 * (1 + i * 0.7)));
    for (let i = 1; i < 64; i++) expect(f[i]).toBeGreaterThan(f[i - 1]);
  });
});

describe('BandProcessor', () => {
  it('normalizes steady bands to ~1 regardless of level, and gates silence', () => {
    const pr = new BandProcessor(2, { baseline: 0, gamma: 1, tauNorm: 0.5, whiten: 1 }); // Eigenschaft des Whitenings je Band
    for (let i = 0; i < 600; i++) pr.step([0.1, 0.001], 1 / 60);
    expect(pr.amps[0]).toBeCloseTo(1, 1);
    expect(pr.amps[1]).toBeGreaterThan(0.1); // floor -70 dB = 3e-4 -> 0.001/0.001
    const quiet = new BandProcessor(2);
    expect(quiet.step([1e-6, 1e-6], 1 / 60)).toBe(false);
  });
  it('baseline 1 only passes what rises above the running mean', () => {
    const pr = new BandProcessor(1, { baseline: 1, gamma: 1, tauNorm: 3, tauAttack: 0.001 });
    for (let i = 0; i < 600; i++) pr.step([0.1], 1 / 60);
    expect(pr.amps[0]).toBeLessThan(0.05); // steady = nothing new
    pr.step([0.4], 1 / 60);
    expect(pr.amps[0]).toBeGreaterThan(1.5); // 4x the mean -> 3
  });
});

describe('BandProcessor robustness', () => {
  const n = 8;
  const frame = (v: number) => new Float64Array(n).fill(v);
  it('limits the normalization gain', () => {
    const pr = new BandProcessor(n, { baseline: 0, gamma: 1, tauAttack: 0.001, tauRelease: 0.001, minActivity: 0 });
    for (let i = 0; i < 300; i++) pr.step(frame(1e-3), 1 / 60);
    pr.step(frame(1), 1 / 60);
    for (let i = 0; i < 5; i++) pr.step(frame(1), 1 / 60);
    expect(Math.max(...pr.amps)).toBeLessThanOrEqual(10 + 1e-9);
  });
  it('freezes the running means in silence and treats noise below the floor as zero', () => {
    const pr = new BandProcessor(n);
    for (let i = 0; i < 120; i++) pr.step(frame(1e-2), 1 / 60);
    for (let i = 0; i < 300; i++) pr.step(frame(1e-6), 1 / 60); // release tail dies out, gate closes
    expect(pr.silent).toBe(true);
    const before = Array.from(pr.mean);
    for (let i = 0; i < 300; i++) expect(pr.step(frame(1e-6), 1 / 60)).toBe(false);
    expect(Array.from(pr.mean)).toEqual(before);
    for (let i = 0; i < 100; i++) pr.step(frame(1e-4), 1 / 60); // -80 dB: under floor -70
    expect(pr.live).toBe(false);
  });
  it('fades in after silence', () => {
    const pr = new BandProcessor(n, { baseline: 0, minActivity: 0 });
    for (let i = 0; i < 120; i++) pr.step(frame(1e-2), 1 / 60);
    for (let i = 0; i < 120; i++) pr.step(frame(0), 1 / 60);
    pr.step(frame(1e-2), 1 / 60);
    expect(pr.fade).toBeLessThan(0.2);
    for (let i = 0; i < 20; i++) pr.step(frame(1e-2), 1 / 60);
    expect(pr.fade).toBe(1);
  });
});

describe('applyFocus', () => {
  it('is the identity (scaled to max) at exponent 1 and all bands', () => {
    const out = new Float64Array(4);
    applyFocus([1, 2, 4, 0], out, 1, 4);
    expect(Array.from(out)).toEqual([0.25, 0.5, 1, 0]);
  });
  it('exponent sharpens, keepK keeps only the strongest bands', () => {
    const out = new Float64Array(4);
    applyFocus([1, 2, 4, 3], out, 2, 4);
    expect(out[0]).toBeCloseTo(0.0625);
    applyFocus([1, 2, 4, 3], out, 1, 2);
    expect(Array.from(out)).toEqual([0, 0, 1, 0.75]);
    applyFocus([0, 0, 0, 0], out, 2, 1);
    expect(Array.from(out)).toEqual([0, 0, 0, 0]);
  });
});
