import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FieldEngine } from '../src/physics/engine';
import { Plate, type Scene } from '../src/physics/plate';
import { makeBands, smoothAmps } from '../src/audio/bands';

const scene = JSON.parse(readFileSync('public/data/scene-quadrat.json', 'utf8')) as Scene;
const bin = readFileSync('public/data/modes-quadrat.bin');
const plate = new Plate(scene, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));

describe('FieldEngine pipeline (synthetic spectra, not real music)', () => {
  it('stays finite and non-trivial over 20 s of fluctuating band amplitudes', () => {
    const engine = new FieldEngine(plate);
    const bands = makeBands(64, 40, 12000);
    const state = new Float64Array(64);
    const target = new Float64Array(64);
    const out = new Float32Array(plate.nCells);
    const p = plate.participation([]);
    let seed = 12345;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let f = 0; f < 1200; f++) {
      // pinkish spectrum with random bursts
      for (let b = 0; b < 64; b++) target[b] = (1 / Math.sqrt(1 + b)) * Math.pow(rnd(), 3) * 0.1;
      smoothAmps(state, target, 1 / 60, 0.03, 0.6);
      engine.update(bands.centers, state, p, 0.02, 2, 1 / 60, out);
    }
    expect(out.every(Number.isFinite)).toBe(true);
    expect(Math.max(...out.map(Math.abs))).toBeGreaterThan(0);
    const s = engine.phase.stats;
    console.log(`synthetic: ${s.frames} frames, circular ${s.circular}, min ratio ${s.minRatio.toFixed(3)}`);
    expect(s.frames).toBe(1200);
  });

  it('idle (single band) and audio use the same function and give a finite field', () => {
    const engine = new FieldEngine(plate);
    const out = new Float32Array(plate.nCells);
    engine.update([167.8], [1], plate.participation([]), 0.02, 1, 0.016, out);
    expect(out.every(Number.isFinite)).toBe(true);
  });
});

describe('focusModes', () => {
  it('keeps the phase, sharpens the amplitudes and is the identity at 1', async () => {
    const { focusModes } = await import('../src/physics/engine');
    const re = Float64Array.from([1, 0.5, 0]);
    const im = Float64Array.from([0, 0.5, 0.1]);
    const a = Float64Array.from(re);
    focusModes(re, im, 1);
    expect(Array.from(re)).toEqual(Array.from(a));
    focusModes(re, im, 3);
    expect(re[0]).toBeCloseTo(1);
    expect(Math.atan2(im[1], re[1])).toBeCloseTo(Math.PI / 4);
    expect(Math.hypot(re[1], im[1])).toBeCloseTo(0.7071 ** 3, 3);
  });
});

describe('weight smoothing and slew', () => {
  it('moves only a fraction toward a new target per frame and not faster than slew*dt', () => {
    const eng = new FieldEngine(plate);
    const out = new Float32Array(plate.nCells);
    const p = plate.participation([]);
    eng.update([100], [1], p, 0.05, 1, 1 / 60, out, 0, 1, 1, 1, 0.15);
    eng.slewStats.frames = 0;
    eng.update([400], [1], p, 0.05, 1, 1 / 60, out, 0, 1, 1, 1, 0.15);
    expect(eng.slewStats.frames).toBe(1);
    expect(eng.slewStats.maxDelta).toBeGreaterThan(0.5); // Ziel weit weg
    expect(eng.slewStats.clipped).toBe(1); // von 1/s begrenzt (1/60 pro Frame < 0,11*d)
  });
});
