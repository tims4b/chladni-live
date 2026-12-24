import { describe, expect, it } from 'vitest';
import { OnsetDetector } from '../src/audio/onset';
import { FocusSelector, Wander } from '../src/audio/shaper';

describe('FocusSelector hysteresis', () => {
  it('keeps a band until it falls below 70% of the Kth band', () => {
    const f = new FocusSelector();
    const out = new Float64Array(4);
    f.apply([1, 0.9, 0.2, 0.1], out, 1, 2, 0.7); // set: band 0, 1
    expect(out[1]).toBeGreaterThan(0);
    f.apply([1, 0.5, 0.6, 0.1], out, 1, 2, 0.7); // band 1 is 2nd..: K-th (2nd) = 0.6 -> 0.5 >= 0.42 stays, band 2 enters
    expect(out[1]).toBeGreaterThan(0);
    expect(out[2]).toBeGreaterThan(0);
    f.apply([1, 0.3, 0.6, 0.1], out, 1, 2, 0.7); // 0.3 < 0.42: leaves
    expect(out[1]).toBe(0);
    const g = new FocusSelector(); // ohne Hysterese: strikt die K staerksten
    g.apply([1, 0.9, 0.2, 0.1], out, 1, 2, 1);
    g.apply([1, 0.5, 0.6, 0.1], out, 1, 2, 1);
    expect(out[1]).toBe(0);
  });
});

describe('OnsetDetector', () => {
  it('fires on a rising edge, not on a steady signal, and respects the refractory time', () => {
    const d = new OnsetDetector();
    const quiet = new Array(8).fill(0.1);
    const loud = new Array(8).fill(0.8);
    let n = 0;
    for (let i = 0; i < 120; i++) if (d.step(quiet, 1 / 60)) n++;
    expect(n).toBe(0);
    expect(d.step(loud, 1 / 60)).toBe(true);
    expect(d.step(quiet, 1 / 60)).toBe(false);
    expect(d.step(loud, 1 / 60)).toBe(false); // innerhalb von 120 ms
    expect(d.age).toBeLessThan(0.1);
  });
});

describe('Wander', () => {
  it('jumps at least minDist away and glides there in glideS', () => {
    const w = new Wander();
    let prevU = w.u;
    let prevV = w.v;
    for (let i = 0; i < 40; i++) {
      w.retarget(0.48, 0.27, 0.3 * 0.27);
      for (let k = 0; k < 20; k++) w.step(1 / 60); // 333 ms > 250 ms
      expect(Math.hypot((w.u - prevU) * 0.48, (w.v - prevV) * 0.27)).toBeGreaterThanOrEqual(0.3 * 0.27 - 1e-9);
      expect(w.u).toBeGreaterThanOrEqual(0.08 - 1e-9);
      expect(w.u).toBeLessThanOrEqual(0.92 + 1e-9);
      prevU = w.u;
      prevV = w.v;
    }
  });
  it('covers the plate evenly (Halton)', () => {
    const w = new Wander();
    const cells = new Set<string>();
    for (let i = 0; i < 40; i++) {
      w.retarget(1, 1, 0.1);
      for (let k = 0; k < 20; k++) w.step(1 / 60);
      cells.add(`${Math.floor(w.u * 4)},${Math.floor(w.v * 4)}`);
    }
    expect(cells.size).toBeGreaterThanOrEqual(12); // 16 Zellen, 40 Spruenge
  });
});

describe('auto point', () => {
  it('targets stay inside the given bounds and cover them evenly', () => {
    const w = new Wander();
    w.u0 = 0.2;
    w.u1 = 0.7;
    w.v0 = 0.1;
    w.v1 = 0.9;
    const hist = [0, 0, 0, 0];
    for (let i = 0; i < 400; i++) {
      w.retarget(1.6, 0.9, 0.1);
      for (let k = 0; k < 20; k++) w.step(1 / 60);
      expect(w.u).toBeGreaterThanOrEqual(0.2 - 1e-9);
      expect(w.u).toBeLessThanOrEqual(0.7 + 1e-9);
      hist[Math.min(3, Math.floor(((w.u - 0.2) / 0.5) * 4))]++;
    }
    for (const h of hist) expect(h).toBeGreaterThan(60); // keine Seite bevorzugt (100 pro Viertel erwartet)
  });
  it('left and right halves are used equally with the default bounds', () => {
    const w = new Wander();
    let left = 0;
    for (let i = 0; i < 400; i++) {
      w.retarget(1.6, 0.9, 0.3 * 0.9);
      for (let k = 0; k < 20; k++) w.step(1 / 60);
      if (w.u < 0.5) left++;
    }
    expect(left).toBeGreaterThan(160);
    expect(left).toBeLessThan(240);
  });
  it('glides in 250 ms', () => {
    const w = new Wander();
    w.retarget(1, 1, 0.1);
    const d = Math.hypot(w.tu - w.u, w.tv - w.v);
    expect(d).toBeGreaterThan(0.1);
    for (let k = 0; k < 8; k++) w.step(1 / 60); // 133 ms
    expect(Math.hypot(w.tu - w.u, w.tv - w.v)).toBeGreaterThan(0.01);
    for (let k = 0; k < 8; k++) w.step(1 / 60); // 267 ms
    expect(Math.hypot(w.tu - w.u, w.tv - w.v)).toBeLessThan(1e-9);
  });
  it('shaper jumps on onsets, at least 250 ms apart, and not on constant signals', async () => {
    const { Shaper, AUTO_POINT } = await import('../src/audio/shaper');
    const { Plate } = await import('../src/physics/plate');
    const { readFileSync } = await import('node:fs');
    const scene = JSON.parse(readFileSync('public/data/scene-quadrat.json', 'utf8'));
    const bin = readFileSync('public/data/modes-quadrat.bin');
    const plate = new Plate(scene, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
    const sh = new Shaper();
    const o = { focus: 1, keepK: 64, hysteresis: 0.7, slewHigh: 20, slewLow: 1, onsetS: 0.15, onsetSens: 2, wander: true, ...AUTO_POINT };
    const amps = new Float64Array(64);
    const times: number[] = [];
    let t = 0;
    for (let i = 0; i < 600; i++) {
      t += 1 / 60;
      const hit = i % 9 === 4; // Schlag alle 150 ms: schneller als der Mindestabstand
      for (let b = 0; b < 64; b++) amps[b] = hit ? 0.9 : 0.1;
      const j0 = sh.jumps;
      sh.step(amps, 1 / 60, plate, o);
      if (sh.jumps > j0) times.push(t);
    }
    expect(times.length).toBeGreaterThan(10);
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(0.25 - 1e-9);
    const sh2 = new Shaper();
    amps.fill(0.3);
    for (let i = 0; i < 300; i++) sh2.step(amps, 1 / 60, plate, o);
    expect(sh2.jumps).toBe(0);
  });
});
