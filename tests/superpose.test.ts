import { describe, expect, it } from 'vitest';
import { Plate } from '../src/physics/plate';

/** Kleine Platte mit Zufallsmoden. */
function plate(nModes: number): Plate {
  const nx = 17;
  const ny = 11;
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647);
  const bin = new DataView(new ArrayBuffer(nModes * nx * ny * 2));
  for (let i = 0; i < nModes * nx * ny; i++) bin.setInt16(i * 2, (next() % 60000) - 30000, true);
  return new Plate(
    { n_modes: nModes, grid: { nx, ny }, plate: { Lx: 1, Ly: 1 }, frequencies_hz: Array.from({ length: nModes }, (_, i) => 100 + i), scale: 9973, default_eta: 0.01, dtype: 'int16-le', layout: '' },
    bin.buffer,
  );
}

describe('mode superposition', () => {
  const p = plate(40);
  const q = (seed: number) => Float64Array.from({ length: 40 }, (_, n) => (n % 7 === seed ? 0 : Math.sin(n * 12.9898 + seed) * 3));
  const reference = (qRe: Float64Array, qIm: Float64Array, count: number) => {
    const re = new Float32Array(p.nCells);
    const im = new Float32Array(p.nCells);
    for (let n = 0; n < count; n++) {
      for (let i = 0; i < p.nCells; i++) {
        re[i] += qRe[n] * p.modes[n][i];
        im[i] += qIm[n] * p.modes[n][i];
      }
    }
    return { re, im };
  };

  it('is bit identical to adding one mode at a time, for any number of modes', () => {
    const re = new Float32Array(p.nCells);
    const im = new Float32Array(p.nCells);
    for (const count of [1, 2, 3, 4, 5, 6, 23, 39, 40]) {
      p.superpose(q(1), q(2), re, im, count);
      expect({ re, im }, `${count} modes`).toEqual(reference(q(1), q(2), count));
    }
  });
});
