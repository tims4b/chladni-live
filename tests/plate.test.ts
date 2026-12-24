import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Plate, type Point, type Scene } from '../src/physics/plate';

const NAMES = ['quadrat', '16x9', '21x9'] as const;
type Ref = {
  cases: {
    id: string;
    freq_hz: number;
    eta: number;
    points: Point[];
    participation: number[];
    field_forced_response: number[];
    field_grid_phase: number[];
  }[];
};

const maxAbs = (a: ArrayLike<number>) => Math.max(...Array.from(a, Math.abs));
function maxErr(a: ArrayLike<number>, b: ArrayLike<number>, sign = 1) {
  let e = 0;
  for (let i = 0; i < a.length; i++) e = Math.max(e, Math.abs(a[i] - sign * b[i]));
  return e / maxAbs(b);
}

for (const name of NAMES) {
  describe(`plate ${name}`, () => {
    const scene = JSON.parse(readFileSync(`public/data/scene-${name}.json`, 'utf8')) as Scene;
    const bin = readFileSync(`public/data/modes-${name}.bin`);
    const ref = JSON.parse(readFileSync(`tests/fixtures/reference-${name}.json`, 'utf8')) as Ref;
    const plate = new Plate(scene, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));

    it('has the shape from its scene file', () => {
      expect(plate.nModes).toBe(scene.n_modes);
      expect(plate.nCells).toBe(scene.grid.nx * scene.grid.ny);
      expect(plate.modes).toHaveLength(scene.n_modes);
      expect(Array.from(plate.participation([]))).toEqual(new Array(scene.n_modes).fill(1));
    });

    for (const c of ref.cases) {
      it(`${c.id}: participation vs exact (bilinear)`, () => {
        const p = plate.participation(c.points);
        const scaleRef = maxAbs(c.participation);
        const errs = c.participation.map((v, n) => Math.abs(p[n] - v) / scaleRef);
        const worst = Math.max(...errs);
        console.log(`[${name}] participation ${c.id}: max err ${(worst * 100).toFixed(2)}%`);
        expect(worst).toBeLessThan(0.01);
      });
      it(`${c.id}: grid phase (tight, fixed limit 1e-4)`, () => {
        const f = plate.forcedResponse(c.freq_hz, c.participation, c.eta);
        const e = maxErr(f, c.field_grid_phase);
        console.log(`[${name}] grid_phase ${c.id}: max err ${e.toExponential(2)}`);
        expect(e).toBeLessThan(1e-4);
      });
      it(`${c.id}: forced_response (loose 0.35, sign invariant)`, () => {
        const f = plate.forcedResponse(c.freq_hz, c.participation, c.eta);
        const e = Math.min(maxErr(f, c.field_forced_response, 1), maxErr(f, c.field_forced_response, -1));
        console.log(`[${name}] forced_response ${c.id}: max err ${e.toExponential(2)}`);
        // andere Phasenreferenz (argmax ueber alle DOFs statt Raster): bei fast entarteten Moden sichtbar anders
        expect(e).toBeLessThan(0.35);
      });
      it(`${c.id}: full pipeline (bilinear participation)`, () => {
        const f = plate.forcedResponse(c.freq_hz, plate.participation(c.points), c.eta);
        const e = Math.min(maxErr(f, c.field_grid_phase, 1), maxErr(f, c.field_grid_phase, -1));
        console.log(`[${name}] pipeline ${c.id}: max err ${e.toExponential(2)}`);
        expect(e).toBeLessThan(5e-3);
      });
    }
  });
}
