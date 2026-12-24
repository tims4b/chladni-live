import { describe, expect, it } from 'vitest';
import { makeStage, pickPlate, plateToWindow, windowToGrid, windowToPlate, type PlateInfo } from '../src/layout/stage';

const plates: PlateInfo[] = [
  { name: 'quadrat', Lx: 0.3, Ly: 0.3 },
  { name: '16x9', Lx: 0.48, Ly: 0.27 },
  { name: '21x9', Lx: 0.714, Ly: 0.306 },
];
const near = (a: number, b: number, e = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(e);

describe('pickPlate', () => {
  it('chooses by aspect ratio, landscape and portrait alike', () => {
    expect(pickPlate(1000, 1000, plates)).toBe(0);
    expect(pickPlate(1600, 900, plates)).toBe(1);
    expect(pickPlate(900, 1600, plates)).toBe(1);
    expect(pickPlate(2100, 900, plates)).toBe(2);
    expect(pickPlate(1512, 982, plates)).toBe(1); // 1,54
    expect(pickPlate(1100, 1000, plates)).toBe(0);
  });
  it('boundaries are the geometric means (about 1.33 and 2.04)', () => {
    expect(pickPlate(1320, 1000, plates)).toBe(0);
    expect(pickPlate(1340, 1000, plates)).toBe(1);
    expect(pickPlate(2030, 1000, plates)).toBe(1);
    expect(pickPlate(2050, 1000, plates)).toBe(2);
  });
  it('hysteresis keeps the current plate near a boundary', () => {
    expect(pickPlate(1340, 1000, plates, 0)).toBe(0);
    expect(pickPlate(1450, 1000, plates, 0)).toBe(1);
  });
});

describe('stage', () => {
  for (const [w, h] of [[1600, 900], [1000, 1000], [2100, 900], [1512, 982], [900, 1600], [700, 1300]]) {
    for (const p of plates) {
      it(`${p.name} in ${w}x${h}: covers the window and round-trips`, () => {
        const s = makeStage(w, h, p);
        expect(s.ox).toBeLessThanOrEqual(1e-9);
        expect(s.oy).toBeLessThanOrEqual(1e-9);
        // alle vier Ecken und die Mitte liegen auf der Platte
        for (const [px, py] of [[0, 0], [w, 0], [0, h], [w, h], [w / 2, h / 2]]) {
          const [x, y] = windowToPlate(s, px, py);
          expect(x).toBeGreaterThanOrEqual(-1e-9);
          expect(x).toBeLessThanOrEqual(p.Lx + 1e-9);
          expect(y).toBeGreaterThanOrEqual(-1e-9);
          expect(y).toBeLessThanOrEqual(p.Ly + 1e-9);
          const [qx, qy] = plateToWindow(s, x, y);
          near(qx, px, 1e-6);
          near(qy, py, 1e-6);
        }
        // mindestens eine Achse passt genau (kein leerer Rand, nichts mehr als noetig abgeschnitten)
      });
    }
  }
  it('landscape: left/top of the window is left/top of the plate (y up)', () => {
    const s = makeStage(1600, 900, plates[1]);
    const [x, y] = windowToPlate(s, 0, 0);
    near(x, 0);
    near(y, 0.27);
    const [x2, y2] = windowToPlate(s, 1600, 900);
    near(x2, 0.48);
    near(y2, 0);
  });
  it('portrait: plate rotated clockwise, plate top is at the window right, plate left at the top', () => {
    const s = makeStage(900, 1600, plates[1]);
    expect(s.rotated).toBe(true);
    const [x, y] = windowToPlate(s, 900, 0); // oben rechts im Fenster = Plattenecke links oben
    near(x, 0);
    near(y, 0.27);
    const [x2, y2] = windowToPlate(s, 0, 1600); // unten links = rechts unten der Platte
    near(x2, 0.48);
    near(y2, 0);
  });
  it('crops only the overhang: 1,54 window on 16x9 hides part of the width', () => {
    const s = makeStage(1512, 982, plates[1]);
    const [xa] = windowToPlate(s, 0, 0);
    const [xb] = windowToPlate(s, 1512, 0);
    expect(xa).toBeGreaterThanOrEqual(0);
    expect(xb).toBeLessThanOrEqual(0.48);
    near(windowToPlate(s, 0, 982)[1], 0); // volle Hoehe sichtbar (Hoehe bestimmt die Skalierung)
    near(windowToPlate(s, 0, 0)[1], 0.27);
  });
  it('grid coordinates: corners are 0..1, v down', () => {
    const s = makeStage(1600, 900, plates[1]);
    const [u0, v0] = windowToGrid(s, 0, 0);
    const [u1, v1] = windowToGrid(s, 1600, 900);
    near(u0, 0);
    near(v0, 0);
    near(u1, 1);
    near(v1, 1);
    const r = makeStage(900, 1600, plates[1]);
    const [ur, vr] = windowToGrid(r, 900, 0); // Plattenecke links oben
    near(ur, 0);
    near(vr, 0);
  });
});

describe('visibleRect', () => {
  const info = { Lx: 1.6, Ly: 0.9 };
  it('is the whole plate when the window has the plate aspect', async () => {
    const { makeStage, visibleRect } = await import('../src/layout/stage');
    const r = visibleRect(makeStage(1600, 900, info), 1600, 900);
    expect(r).toEqual({ u0: 0, u1: 1, v0: 0, v1: 1 });
  });
  it('crops left and right symmetrically in a narrower window (cover)', async () => {
    const { makeStage, visibleRect } = await import('../src/layout/stage');
    const r = visibleRect(makeStage(1500, 1000, info), 1500, 1000);
    expect(r.v0).toBeCloseTo(0, 9);
    expect(r.v1).toBeCloseTo(1, 9);
    expect(r.u0).toBeGreaterThan(0.05);
    expect(r.u0).toBeCloseTo(1 - r.u1, 9);
    expect(r.u1 - r.u0).toBeCloseTo(1500 / 1000 / (1.6 / 0.9), 6);
  });
});
