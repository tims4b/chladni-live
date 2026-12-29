import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { asciiGrid } from '../src/render/ramp';
import { brightness, maxAbs, sampleGrid } from '../src/render/brightness';
import { makeStage, windowToGrid } from '../src/layout/stage';
import { ReducedField, reducedFor, useReducedField } from '../src/mobile/field';
import { FieldEngine } from '../src/physics/engine';
import { Plate } from '../src/physics/plate';
import { SIGNALS, forEachFrame, makeSignal, step } from './helpers/signals';

const load = (name: string) =>
  new Plate(JSON.parse(readFileSync(`public/data/scene-${name}.json`, 'utf8')), new Uint8Array(readFileSync(`public/data/modes-${name}.bin`)).buffer);

/** Rasterkoordinaten der Zellen (ascii) und Pixel (drawn) auf einem Handy, hochkant, passend zur Platte. */
function samples(plate: Plate, w: number, h: number) {
  const stage = makeStage(w, h, plate);
  const g = asciiGrid(w, h, 18, { advance: 0.6, lineHeight: 1.15 });
  const x0 = (w - g.cols * g.cellW) / 2;
  const cells: (readonly [number, number])[] = [];
  for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) cells.push(windowToGrid(stage, x0 + (c + 0.5) * g.cellW, (r + 0.5) * g.cellH));
  const W = Math.ceil(w / 4);
  const H = Math.ceil(h / 4);
  const pixels: (readonly [number, number])[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) pixels.push(windowToGrid(stage, ((x + 0.5) / W) * w, ((y + 0.5) / H) * h));
  return { cells, pixels };
}

/** Zeichenstufe von 16 und Grauwert im dunklen Theme, wie View. */
const look = (f: Float32Array, p: Plate, uv: readonly [number, number][] | (readonly [number, number])[], wmax: number, levels: (h: number) => number) =>
  uv.map(([u, v]) => levels(brightness(sampleGrid(f, p.nx, p.ny, u, v), wmax)));
const char = (h: number) => Math.round(h * 15);
const gray = new Uint8ClampedArray(1);
const pixel = (h: number) => {
  gray[0] = 17 + (232 - 17) * h;
  return gray[0];
};

describe('reduced field on phones', () => {
  for (const [name, w, h] of [['21x9', 375, 812], ['16x9', 414, 736], ['quadrat', 500, 500]] as const) {
    const plate = load(name);
    const at = samples(plate, w, h);
    for (const signal of SIGNALS) {
      it(`looks like the full field, ${name} plate, ${signal}`, () => {
        const full = new FieldEngine(plate);
        const fast = new FieldEngine(plate);
        fast.reduced = new ReducedField(plate);
        fast.reduced.prepare(Infinity);
        const a = new Float32Array(plate.nCells);
        const b = new Float32Array(plate.nCells);
        let frames = 0;
        let changed = 0;
        let compared = 0;
        let worstPixel = 0;
        let worstPeak = 0;
        forEachFrame(plate, makeSignal(signal, 4), (d, k) => {
          step(full, d, a);
          step(fast, d, b);
          if (k % 5) return;
          frames++;
          const wa = maxAbs(a);
          const wb = maxAbs(b);
          worstPeak = Math.max(worstPeak, Math.abs(wb / wa - 1));
          const ca = look(a, plate, at.cells, wa, char);
          const cb = look(b, plate, at.cells, wb, char);
          for (let i = 0; i < ca.length; i++) if (ca[i] !== cb[i]) changed++;
          compared += ca.length;
          const pa = look(a, plate, at.pixels, wa, pixel);
          const pb = look(b, plate, at.pixels, wb, pixel);
          for (let i = 0; i < pa.length; i++) worstPixel = Math.max(worstPixel, Math.abs(pa[i] - pb[i]));
        });
        console.log(`${name} ${signal}: ${frames} frames, ${((100 * changed) / compared).toFixed(3)} % other characters, largest pixel difference ${worstPixel} of 255, field maximum off by ${(worstPeak * 100).toFixed(3)} %`);
        expect(frames).toBeGreaterThan(20);
        expect(changed / compared).toBeLessThan(0.005);
        expect(worstPixel).toBeLessThanOrEqual(2);
      }, 60000);
    }
  }
});

describe('desktop settings', () => {
  afterEach(() => vi.restoreAllMocks());

  it('use the reduced field only on phones, the switch only with debug', () => {
    expect(useReducedField(false, false, null)).toBe(false);
    expect(useReducedField(false, false, '1')).toBe(false);
    expect(useReducedField(false, true, null)).toBe(false);
    expect(useReducedField(false, true, '1')).toBe(true);
    expect(useReducedField(true, false, null)).toBe(true);
    expect(useReducedField(true, false, '0')).toBe(true);
    expect(useReducedField(true, true, '0')).toBe(false);
  });

  it('never call the phone code', () => {
    const update = vi.spyOn(ReducedField.prototype, 'update');
    const prepare = vi.spyOn(ReducedField.prototype, 'prepare');
    const plate = load('16x9');
    const engine = new FieldEngine(plate);
    const out = new Float32Array(plate.nCells);
    // wie die Bildschleife: angehaengt wird nur, wenn useReducedField es verlangt
    engine.reduced = useReducedField(false, false, null) ? reducedFor(plate) : null;
    forEachFrame(plate, makeSignal('music', 1), (d) => step(engine, d, out));
    expect(engine.reduced).toBeNull();
    expect(update).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
  });
});
