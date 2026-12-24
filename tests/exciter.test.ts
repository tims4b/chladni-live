import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DOUBLE_S,
  FIXED_DEFAULT,
  GUIDE_RADII,
  MARKER_FADE_S,
  SNAP_DIV,
  SETTLE_S,
  SETTLE_SPEED_PX_S,
  SNAP_STILL_PX,
  SNAP_STILL_S,
  SNAP_PX,
  SNAP_PX_BIG,
  SNAP_RELEASE_FACTOR,
  Exciter,
  isBigNode,
  pointerToPlate,
  snapRadius,
  snapToGrid,
} from '../src/input/exciter';
import { GLIDE_S, PointGlide } from '../src/input/glide';
import { makeStage, plateToWindow } from '../src/layout/stage';
import { Plate, type Point, type Scene } from '../src/physics/plate';

const load = (name: string) => {
  const scene = JSON.parse(readFileSync(`public/data/scene-${name}.json`, 'utf8')) as Scene;
  const bin = readFileSync(`public/data/modes-${name}.bin`);
  return new Plate(scene, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
};
const plate = load('quadrat');
const N = plate.nModes;
const rms = (a: Float64Array) => {
  const r = Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
  return Float64Array.from(a, (v) => v / r);
};
const ref = (pts: Point[]) => rms(plate.participation(pts));
const near = (a: ArrayLike<number>, b: ArrayLike<number>, e = 1e-9) => {
  for (let i = 0; i < a.length; i++) expect(Math.abs(a[i] - b[i])).toBeLessThan(e);
};
const part = (ex: Exciter, t: number, auto: Point | null) => {
  const out = new Float64Array(N);
  ex.participation(plate, t, auto, out);
  return out;
};
/** Eingeschwungen: ein Gleiten spaeter. */
const settled = (ex: Exciter, t: number, auto: Point | null) => {
  part(ex, t, auto);
  return part(ex, t + GLIDE_S + 0.1, auto);
};
const ones = new Float64Array(N).fill(1);
const d0 = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const A: Point = [0.07, 0.21];
const H: Point = [0.2, 0.1];
const D: Point = [0.25, 0.25];
const C: Point = [FIXED_DEFAULT[0] * plate.Lx, FIXED_DEFAULT[1] * plate.Ly]; // fester Punkt
const PPM = 1440 / plate.Lx; // grosses Fenster
const mk = () => {
  const ex = new Exciter();
  ex.setPlate(plate);
  ex.pxPerM = PPM;
  return ex;
};

describe('pointer to plate position', () => {
  const p16 = { name: '16x9', Lx: 0.48, Ly: 0.27 };
  it('uses the stage mapping: landscape corners and centre', () => {
    const s = makeStage(1600, 900, p16);
    near(pointerToPlate(s, 0, 0), [0, 0.27], 1e-9);
    near(pointerToPlate(s, 1600, 900), [0.48, 0], 1e-9);
    near(pointerToPlate(s, 800, 450), [0.24, 0.135], 1e-9);
  });
  it('portrait (rotated clockwise): top-right of the window is the top-left of the plate', () => {
    const s = makeStage(900, 1600, p16);
    near(pointerToPlate(s, 900, 0), [0, 0.27], 1e-9);
    near(pointerToPlate(s, 0, 1600), [0.48, 0], 1e-9);
  });
  it('cover: a cropped window shows only the visible part; round trip through plateToWindow', () => {
    const s = makeStage(1512, 982, p16);
    const [x, y] = pointerToPlate(s, 300, 500);
    const [px, py] = plateToWindow(s, x, y);
    expect(px).toBeCloseTo(300, 6);
    expect(py).toBeCloseTo(500, 6);
    expect(pointerToPlate(s, 0, 500)[0]).toBeGreaterThan(0); // linker Rand abgeschnitten
  });
  it('clamps pointers outside the window (capture) onto the plate', () => {
    const s = makeStage(1600, 900, p16);
    near(pointerToPlate(s, -500, 5000), [0, 0], 1e-9);
    near(pointerToPlate(s, 9000, -10), [0.48, 0.27], 1e-9);
  });
});

describe('exciter modes', () => {
  it('cycles auto -> hand -> fixed -> auto, default auto', () => {
    const ex = mk();
    expect(ex.mode).toBe('auto');
    expect([ex.cycle(), ex.cycle(), ex.cycle()]).toEqual(['hand', 'fixed', 'auto']);
  });
  it('auto follows the automatic point, hand follows the hover, fixed drives at the fixed point', () => {
    const ex = mk();
    ex.hoverAt(H, 0);
    near(settled(ex, 1, A), ref([A]));
    ex.mode = 'hand';
    near(settled(ex, 2, A), ref([H]));
    ex.leave();
    near(settled(ex, 3, A), ref([C])); // Zeiger weg: fester Punkt
    ex.mode = 'fixed';
    ex.hoverAt(H, 4);
    near(settled(ex, 5, A), ref([C]));
    ex.mode = 'auto';
    near(settled(ex, 6, null), ref([C]));
  });
  it('broadband p=1 exists only as a debug option', () => {
    const ex = mk();
    expect(ex.broadband).toBe(false);
    ex.broadband = true;
    for (const m of ['auto', 'hand', 'fixed'] as const) {
      ex.mode = m;
      near(part(ex, 1, A), ones);
    }
  });
  it('in auto and hand a pressed pointer takes over, several fingers add up', () => {
    for (const mode of ['auto', 'hand'] as const) {
      const ex = mk();
      ex.mode = mode;
      ex.press(1, D, 10);
      near(settled(ex, 10.1, A), ref([D]));
      ex.press(2, H, 11);
      near(settled(ex, 11.1, A), ref([D, H])); // Teilnahmen addieren sich
    }
  });
  it('after release the point glides back into the mode within one glide', () => {
    const ex = mk();
    ex.press(1, D, 5);
    near(settled(ex, 5, A), ref([D]));
    near(ex.points(7 - 1 / 60, A, C)[0], D);
    ex.release(1, 7);
    expect(d0(ex.points(7, A, C)[0], D)).toBeLessThan(0.002); // erster Frame: kein Sprung
    const mid = ex.points(7 + GLIDE_S / 2, A, C)[0];
    expect(mid[0]).toBeLessThan(D[0] - 0.03);
    expect(mid[0]).toBeGreaterThan(A[0] + 0.03);
    near(ex.points(7 + GLIDE_S + 0.05, A, C)[0], A);
  });
  it('releasing one of two fingers keeps control until the last one is up', () => {
    const ex = mk();
    ex.press(1, D, 0);
    ex.press(2, H, 0);
    settled(ex, 0, A);
    ex.release(1, 1);
    near(settled(ex, 1, A), ref([H]));
    ex.release(2, 6);
    near(settled(ex, 6, A), ref([A]));
  });
});

describe('glide', () => {
  const DT = 1 / 60;
  const d = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  /** Positionsverlauf ueber n Frames. */
  const run = (ex: Exciter, t0: number, n: number, auto: Point | null, each?: (i: number, t: number) => void) => {
    const out: Point[] = [];
    for (let i = 1; i <= n; i++) {
      const t = t0 + i * DT;
      each?.(i, t);
      out.push(ex.points(t, auto, C)[0]);
    }
    return out;
  };
  const noJump = (path: Point[], start: Point, total: number) => {
    let prev = start;
    for (const p of path) {
      expect(d(p, prev)).toBeLessThanOrEqual((1.5 * total * DT) / GLIDE_S + 1e-9); // smoothstep: Spitzentempo 1.5-fach
      prev = p;
    }
  };
  it('takes between 400 and 600 ms', () => {
    expect(GLIDE_S).toBeGreaterThanOrEqual(0.4);
    expect(GLIDE_S).toBeLessThanOrEqual(0.6);
  });
  it('entering the stage: no jump, ease in and out, arrives after one glide', () => {
    const ex = mk();
    ex.mode = 'hand';
    run(ex, 0, 30, null);
    const E: Point = [0.31, 0.05];
    ex.hoverAt(E, 0.5);
    const path = run(ex, 0.5, 40, null);
    noJump(path, C, d(C, E));
    expect(d(path[0], C)).toBeLessThan(0.01 * d(C, E)); // sanft los
    expect(d(path[28], E)).toBeLessThan(0.01 * d(C, E)); // sanft an
    expect(d(path[13], C) / d(C, E)).toBeGreaterThan(0.3);
    expect(d(path[13], C) / d(C, E)).toBeLessThan(0.7);
    near(path[39], E);
  });
  it('follows a moving cursor during and after the glide without a jump or lag at the end', () => {
    const ex = mk();
    ex.mode = 'hand';
    run(ex, 0, 30, null);
    let target: Point = [0.05, 0.05];
    const path = run(ex, 0.5, 60, null, (i, t) => {
      target = [0.05 + 0.001 * i, 0.05];
      ex.hoverAt(target, t);
    });
    noJump(path, C, d(C, [0.05, 0.05]) + 0.06);
    near(path[59], target); // danach ohne Nachlauf
  });
  it('leaving, clicking and releasing glide too, also when interrupted', () => {
    const ex = mk();
    ex.mode = 'hand';
    ex.hoverAt(H, 0);
    run(ex, 0, 30, null);
    ex.leave();
    const back = run(ex, 0.5, 10, null); // mitten im Gleiten
    noJump(back, H, d(H, C));
    ex.press(1, D, 0.5 + 10 * DT);
    const click = run(ex, 0.5 + 10 * DT, 40, null);
    noJump(click, back[9], d(back[9], D));
    near(click[39], D);
    ex.release(1, 2);
    const home = run(ex, 2, 40, null);
    noJump(home, D, d(D, C));
    near(home[39], C);
  });
  it('a short tap still reaches its target, then glides back', () => {
    const ex = mk();
    run(ex, 0, 30, A);
    ex.press(1, D, 0.5);
    ex.release(1, 0.505); // vor dem naechsten Frame
    const path = run(ex, 0.5, 90, A);
    noJump(path, A, d(A, D));
    expect(Math.min(...path.map((p) => d(p, D)))).toBeLessThan(0.01 * d(A, D));
    near(path[89], A);
  });
  it('a second finger splits off the first one and merges back', () => {
    const g = new PointGlide();
    g.step(0, 'a', [D]);
    const split = g.step(DT, 'b', [D, H]);
    for (const p of split) expect(d(p, D)).toBeLessThan(0.01);
    near(g.step(1, 'b', [D, H])[1], H);
    const merge = g.step(1 + DT, 'c', [D]);
    expect(merge.length).toBe(2);
    expect(d(merge[1], H)).toBeLessThan(0.01);
    expect(g.step(2, 'c', [D])).toEqual([D]);
  });
});

describe('marker', () => {
  it('is hidden by default and in all modes without interaction', () => {
    const ex = mk();
    expect(ex.marker(100).alpha).toBe(0);
    ex.mode = 'hand';
    expect(ex.marker(100).alpha).toBe(0);
  });
  it('shows while pressing and fades out about 800 ms after the last interaction', () => {
    const ex = mk();
    ex.press(1, D, 10);
    expect(ex.marker(11)).toEqual({ points: [D], alpha: 1 });
    ex.release(1, 12);
    expect(ex.marker(12 + MARKER_FADE_S / 2).alpha).toBeCloseTo(0.5, 9);
    expect(ex.marker(12 + MARKER_FADE_S).alpha).toBe(0);
    expect(ex.marker(12.2).points).toEqual([D]);
  });
  it('hover never draws a marker, in any mode, also while moving', () => {
    const ex = mk();
    for (const m of ['auto', 'hand', 'fixed'] as const) {
      ex.mode = m;
      for (let t = 0; t < 3; t += 0.1) {
        ex.hoverAt(H, t);
        expect(ex.marker(t).alpha).toBe(0);
      }
    }
  });
  it('press draws, release fades out over 800 ms even after hovering', () => {
    const ex = mk();
    ex.mode = 'hand';
    ex.hoverAt(H, 1);
    ex.press(1, D, 2);
    expect(ex.marker(2.1)).toEqual({ points: [D], alpha: 1 });
    ex.release(1, 3);
    expect(ex.marker(3 + MARKER_FADE_S / 2).alpha).toBeCloseTo(0.5, 9);
    ex.hoverAt(H, 3.5);
    expect(ex.marker(3 + MARKER_FADE_S + 0.01).alpha).toBe(0);
  });
  it('"show point" shows the effective point permanently', () => {
    const ex = mk();
    ex.showPoint = true;
    settled(ex, 0, A);
    expect(ex.marker(1)).toEqual({ points: [A], alpha: 1 });
    ex.mode = 'fixed';
    settled(ex, 2, A);
    expect(ex.marker(3).points).toEqual([C]);
    ex.mode = 'hand';
    ex.hoverAt(H, 4);
    settled(ex, 4, A);
    expect(ex.marker(5).points).toEqual([H]);
  });
});

describe('fixed: drop and snap', () => {
  const uv = (u: number, v: number): Point => [u * plate.Lx, v * plate.Ly];
  const at = (ex: Exciter, t: number) => ex.points(t, null, ex.fixedPoint())[0];
  const click = (ex: Exciter, p: Point, t: number) => {
    ex.press(1, p, t);
    ex.release(1, t + 0.08);
  };
  const fixed = () => {
    const ex = mk();
    ex.mode = 'fixed';
    return ex;
  };
  it('default is off the symmetry axes and many modes take part on every plate', () => {
    const [u, v] = FIXED_DEFAULT;
    for (const d of [Math.abs(u - 0.5), Math.abs(v - 0.5), Math.abs(u - v) / Math.SQRT2, Math.abs(u + v - 1) / Math.SQRT2]) expect(d).toBeGreaterThanOrEqual(0.05);
    for (const name of ['quadrat', '16x9', '21x9']) {
      const pl = load(name);
      const p = pl.participation([[u * pl.Lx, v * pl.Ly]]);
      const mx = Math.max(...Array.from(p, Math.abs));
      expect(Array.from(p).filter((x) => Math.abs(x) > 0.05 * mx).length).toBeGreaterThanOrEqual(39);
    }
  });
  it('snap radius is in screen pixels: 24 px at most, else a fifth of the smaller grid spacing', () => {
    const s = { Lx: 0.48, Ly: 0.27 };
    // gross: 3000 px/m, kleinerer Rasterabstand 101 px -> 20 px
    expect(snapRadius(s, 3000) * 3000).toBeCloseTo(0.2 * (0.27 / 8) * 3000, 6);
    // sehr gross: gedeckelt
    expect(snapRadius(s, 6000) * 6000).toBeCloseTo(SNAP_PX, 6);
    // klein: 1250 px/m -> 8,4 px
    expect(snapRadius(s, 1250) * 1250).toBeCloseTo(8.4375, 6);
  });
  it('centre and quarter points catch further: 40 px at most, else 0.3 of the grid spacing', () => {
    const s = { Lx: 0.48, Ly: 0.27 };
    expect(snapRadius(s, 6000, true) * 6000).toBeCloseTo(SNAP_PX_BIG, 6);
    expect(snapRadius(s, 3000, true) * 3000).toBeCloseTo(0.3 * (0.27 / 8) * 3000, 6);
    expect(snapRadius(s, 1250, true) * 1250).toBeCloseTo(0.3 * (0.27 / 8) * 1250, 6);
    const big: [number, number][] = [];
    for (let i = 0; i <= SNAP_DIV; i++) for (let j = 0; j <= SNAP_DIV; j++) if (isBigNode(i, j)) big.push([i, j]);
    expect(big.length).toBe(9); // Mitte, vier Achsen-Viertelpunkte, vier Viertelpunkte
    expect(isBigNode(4, 4)).toBe(true);
    expect(isBigNode(1, 1)).toBe(false);
    expect(isBigNode(0, 4)).toBe(false);
  });
  it('catch areas never overlap, also with the release hysteresis, on every plate shape and size', () => {
    for (const s of [{ Lx: 0.3, Ly: 0.3 }, { Lx: 0.48, Ly: 0.27 }, { Lx: 0.63, Ly: 0.27 }]) {
      for (const ppm of [300, 800, 1444, 3333, 5333, 9000]) {
        const spacing = (Math.min(s.Lx, s.Ly) / SNAP_DIV) * ppm;
        const big = snapRadius(s, ppm, true) * ppm;
        expect(2 * big).toBeLessThan(spacing); // zwei Nachbarn
        expect(SNAP_RELEASE_FACTOR * big + big).toBeLessThan(spacing); // gehaltener Punkt gegen die Nachbarflaeche
      }
    }
  });
  it('snaps to eighths inside the radius, else stays free', () => {
    const s = { Lx: 0.48, Ly: 0.27 };
    const r = snapRadius(s, 3000, true); // Mitte und Viertelpunkte
    expect(snapToGrid([0.24 + 0.9 * r, 0.135], s, 3000)).toEqual({ point: [0.24, 0.135], node: '4,4' });
    const free: Point = [0.24 + 1.1 * r, 0.135];
    expect(snapToGrid(free, s, 3000)).toEqual({ point: free, node: null });
    expect(snapToGrid([0.12 - 0.7 * r, 0.0675 + 0.7 * r], s, 3000).node).toBe('2,2'); // schraeg, Abstand 0,99 r
    const rf = snapRadius(s, 3000);
    expect(snapToGrid([0.06 + 0.9 * rf, 0.03375], s, 3000).node).toBe('1,1'); // gewoehnlicher Punkt, kleiner Radius
    expect(snapToGrid([0.06 + 1.1 * rf, 0.03375], s, 3000).node).toBeNull();
    expect(snapToGrid([0, 0], s, 3000).node).toBe('0,0');
  });
  it('a click drops the drive and it stays there, hover is ignored', () => {
    const ex = fixed();
    const P = uv(0.31, 0.2);
    click(ex, P, 1);
    at(ex, 1.1);
    near(at(ex, 2), snapToGrid(P, plate, PPM).point);
    ex.hoverAt(H, 3);
    near(at(ex, 100), snapToGrid(P, plate, PPM).point);
  });
  it('the drop glides there without a jump', () => {
    const ex = fixed();
    at(ex, 0.99);
    ex.press(1, D, 1);
    const first = at(ex, 1.007);
    expect(d0(first, C)).toBeLessThan(0.002);
    ex.release(1, 1.05);
    near(at(ex, 2), snapToGrid(D, plate, PPM).point);
  });
  it('the marker shows the snapped position for 800 ms', () => {
    const ex = fixed();
    const P = uv(0.26, 0.74);
    click(ex, P, 1);
    expect(ex.marker(1.08 + MARKER_FADE_S / 2)).toEqual({ points: [uv(0.25, 0.75)], alpha: expect.closeTo(0.5, 6) });
    expect(ex.marker(1.09 + MARKER_FADE_S).alpha).toBe(0);
  });
  it('dragging places, the position survives mode changes', () => {
    const ex = fixed();
    ex.press(1, uv(0.1, 0.1), 1);
    ex.press(1, uv(0.55, 0.3), 1.5);
    ex.press(1, uv(0.8125, 0.3125), 2);
    ex.release(1, 2.2);
    at(ex, 2.3);
    near(at(ex, 3), uv(0.8125, 0.3125)); // frei, zwischen den Rasterpunkten
    ex.mode = 'hand';
    at(ex, 4);
    near(at(ex, 5), uv(0.8125, 0.3125)); // Hand ohne Zeiger ruht auf dem festen Punkt
    ex.mode = 'fixed';
    near(at(ex, 6), uv(0.8125, 0.3125));
  });
  it('double click or double tap resets to the default', () => {
    const ex = fixed();
    const P = uv(0.75, 0.25);
    click(ex, P, 1);
    click(ex, P, 1.2);
    at(ex, 1.3);
    near(at(ex, 2.5), C);
  });
  it('two slow clicks, or two quick clicks far apart, do not reset', () => {
    const ex = fixed();
    const P = uv(0.75, 0.25);
    click(ex, P, 1);
    click(ex, P, 1.08 + DOUBLE_S + 0.05);
    at(ex, 2);
    near(at(ex, 3), P);
    const Q = uv(0.25, 0.75);
    click(ex, Q, 3.1);
    click(ex, P, 3.3);
    at(ex, 3.4);
    near(at(ex, 5), P);
  });
  it('the dropped position is kept in plate coordinates across plates', () => {
    const ex = fixed();
    click(ex, uv(0.75, 0.25), 1);
    ex.setPlate({ Lx: 0.48, Ly: 0.27 });
    near(at(ex, 5), [0.36, 0.0675]);
  });
  it('the centre is only a debug option', () => {
    const ex = fixed();
    near(settled(ex, 1, null), ref([C]));
    ex.centerDebug = true;
    near(settled(ex, 2, null), ref([[plate.Lx / 2, plate.Ly / 2]]));
  });
});

describe('fixed: snapping by intent', () => {
  const DT = 1 / 120;
  const node = (i: number, j: number): Point => [(i / SNAP_DIV) * plate.Lx, (j / SNAP_DIV) * plate.Ly];
  const off = (p: Point, dxPx: number, dyPx = 0): Point => [p[0] + dxPx / PPM, p[1] + dyPx / PPM];
  const fixed = () => {
    const ex = mk();
    ex.mode = 'fixed';
    return ex;
  };
  const N44 = node(4, 4); // Mitte: grosser Fangradius (40 px)
  const N11 = node(1, 1); // gewoehnlicher Punkt: 24 px
  /** Zeiger gleitet mit konstanter Geschwindigkeit (px/s) von a nach b, Ereignisse und Frames mit 120 Hz; liefert die Endzeit. */
  const move = (ex: Exciter, a: Point, b: Point, v: number, t0: number, each?: (p: Point, t: number) => void) => {
    const dist = d0(a, b) * PPM;
    const n = Math.max(1, Math.round(dist / v / DT));
    let t = t0;
    for (let k = 0; k <= n; k++) {
      t = t0 + k * DT;
      const p: Point = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      if (k === 0) ex.press(1, p, t);
      else ex.press(1, p, t);
      ex.points(t, null, ex.fixedPoint());
      each?.(p, t);
    }
    return t;
  };
  /** Zeiger ruht (ohne Ereignisse, nur Frames) bis t1. */
  const rest = (ex: Exciter, t0: number, t1: number) => {
    for (let t = t0 + DT; t <= t1 + 1e-9; t += DT) ex.points(t, null, ex.fixedPoint());
    return t1;
  };
  const isNode = (ex: Exciter, n: Point) => d0(ex.fixedPoint(), n) < 1e-9;
  /** Eingerastet, obwohl der Zeiger woanders ist (der Zeiger selbst kann frei genau auf dem Punkt liegen). */
  const heldAt = (ex: Exciter, n: Point, pointer: Point) => isNode(ex, n) && d0(pointer, n) * PPM > 1;
  const at = (ex: Exciter, t: number) => ex.points(t, null, ex.fixedPoint())[0];
  const click = (ex: Exciter, p: Point, t: number) => {
    ex.press(1, p, t);
    ex.release(1, t + 0.08);
  };

  it('a fast swipe never snaps, not on the way and not on letting go inside a catch area', () => {
    const ex = fixed();
    const from = off(N44, -400, 3);
    const to = off(N44, 20, 3); // endet im Fangradius der Mitte, aber mit 1500 px/s
    let snapped = 0;
    const t = move(ex, from, to, 1500, 1, (p) => {
      if (!(d0(ex.fixedPoint(), p) < 1e-9)) snapped++;
    });
    ex.release(1, t);
    ex.points(t + 0.01, null, ex.fixedPoint());
    expect(snapped).toBe(0); // der Antrieb liegt immer frei am Zeiger
    expect(d0(ex.fixedPoint(), to)).toBeLessThan(1e-9);
  });
  /** Zeiger bremst ab (quadratisch, Spitze 2 L / T) und steht dann bei `to`; liefert die Stillstandszeit. */
  const settle = (ex: Exciter, from: Point, to: Point, T: number, t0: number, each?: (p: Point, t: number) => void) => {
    const n = Math.round(T / DT);
    let t = t0;
    for (let k = 0; k <= n; k++) {
      t = t0 + k * DT;
      const u = k / n;
      const e = 1 - (1 - u) * (1 - u);
      const p: Point = [from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e];
      ex.press(1, p, t);
      ex.points(t, null, ex.fixedPoint());
      each?.(p, t);
    }
    return t;
  };
  /** Ruht (nur Frames) und meldet je Frame den groessten Kreuz-Alpha und ob eingerastet ist. */
  const watch = (ex: Exciter, t0: number, t1: number, pointer: Point) => {
    let alpha = 0;
    let snappedAt = -1;
    for (let t = t0 + DT; t <= t1 + 1e-9; t += DT) {
      ex.points(t, null, ex.fixedPoint());
      alpha = Math.max(alpha, ex.guides(t).alpha);
      if (snappedAt < 0 && heldAt(ex, N44, pointer)) snappedAt = t - t0;
    }
    return { alpha, snappedAt };
  };
  it('(a) gliding slowly and steadily over a point, 70 to 240 px/s, neither shows crosses nor snaps', () => {
    expect(SETTLE_SPEED_PX_S).toBeLessThan(70);
    for (const v of [70, 100, 160, 240]) {
      const ex = fixed();
      let alpha = 0;
      let held = false;
      move(ex, off(N44, -150), off(N44, 150), v, 1, (p, t) => {
        alpha = Math.max(alpha, ex.guides(t).alpha);
        if (heldAt(ex, N44, p)) held = true;
      });
      expect(alpha).toBe(0);
      expect(held).toBe(false);
    }
  });
  it('(b) slowing down and holding still 10 px beside the centre: first the crosses, then the snap', () => {
    const ex = fixed();
    const to = off(N44, 10);
    const stop = settle(ex, off(N44, -90), to, 0.4, 1);
    const early = watch(ex, stop, stop + 0.12, to);
    expect(early.alpha).toBe(0); // noch nicht lange genug langsam
    expect(early.snappedAt).toBe(-1);
    const mid = watch(ex, stop + 0.12, stop + 0.3, to);
    expect(mid.alpha).toBeGreaterThan(0); // settling: die Kreuze blenden ein
    expect(mid.snappedAt).toBe(-1); // aber noch nicht eingerastet
    const late = watch(ex, stop + 0.3, stop + 0.5, to);
    expect(late.snappedAt).toBeGreaterThan(0);
    expect(late.alpha).toBe(1);
    expect(isNode(ex, N44)).toBe(true);
  });
  it('(c) holding still with a light tremor of 4 px snaps, a tremor above the limit does not', () => {
    const run = (tremorPx: number) => {
      const ex = fixed();
      const to = off(N44, 10);
      let t = settle(ex, off(N44, -90), to, 0.4, 1);
      let snapped = false;
      for (let k = 0; k < 120; k++) {
        t += 1 / 60;
        ex.press(1, k % 2 ? off(to, tremorPx * 0.7, tremorPx * 0.7) : to, t); // Betrag tremorPx
        ex.points(t, null, ex.fixedPoint());
        if (isNode(ex, N44)) snapped = true;
      }
      return snapped;
    };
    expect(run(4)).toBe(true);
    expect(SNAP_STILL_PX).toBe(6);
    expect(run(8)).toBe(false);
  });
  it('the still time counts from entering the catch radius, and holding beyond it never snaps', () => {
    const ex = fixed();
    const to = off(N44, 70); // ausserhalb des Fangradius (40 px)
    const stop = settle(ex, off(N44, 160), to, 0.4, 1);
    expect(watch(ex, stop, stop + 1.5, to).snappedAt).toBe(-1);
    expect(SNAP_STILL_S).toBe(0.4);
    expect(SETTLE_S).toBe(0.25);
  });
  it('a snapped point holds until the pointer is further than 1.5 times the radius, then follows freely again', () => {
    const ex = fixed();
    let t = settle(ex, off(N44, -80), N44, 0.4, 1);
    t = rest(ex, t, t + 0.6);
    expect(isNode(ex, N44)).toBe(true);
    const R = SNAP_PX_BIG; // 40 px: Rasterabstand gross genug
    const hold = off(N44, SNAP_RELEASE_FACTOR * R - 2);
    t = move(ex, N44, hold, 100, t);
    expect(isNode(ex, N44)).toBe(true);
    const away = off(N44, SNAP_RELEASE_FACTOR * R + 6);
    move(ex, hold, away, 100, t);
    expect(d0(ex.fixedPoint(), away)).toBeLessThan(1e-9);
  });
  it('a click inside a catch area snaps, outside it does not; centre and quarters catch further', () => {
    const cases: [Point, boolean][] = [
      [off(N44, 36, 10), true], // 37 px von der Mitte, Radius 40
      [off(N44, 44), false],
      [off(N11, 20, 8), true], // 21 px von einem gewoehnlichen Punkt, Radius 24
      [off(N11, 28), false],
      [off(N11, 30, 10), false], // 32 px: im grossen, nicht im kleinen Radius
    ];
    for (const [p, snaps] of cases) {
      const ex = fixed();
      click(ex, p, 1);
      at(ex, 1.2);
      const q = at(ex, 3);
      const n = snapToGrid(p, plate, PPM);
      expect(n.node !== null).toBe(snaps);
      near(q, snaps ? n.point : p);
    }
  });
  it('letting go slowly in a catch area snaps, letting go fast does not', () => {
    const slow = fixed();
    const t = move(slow, off(N11, -120), off(N11, -10), 150, 1);
    slow.release(1, t);
    expect(isNode(slow, N11)).toBe(true);
    const fast = fixed();
    const t2 = move(fast, off(N11, -600), off(N11, -10), 1200, 1);
    fast.release(1, t2);
    expect(isNode(fast, N11)).toBe(false);
  });
  it('a click always counts as deliberate, even a hurried one', () => {
    const ex = fixed();
    ex.press(1, off(N44, 15), 1);
    ex.release(1, 1.01);
    expect(isNode(ex, N44)).toBe(true);
  });
  it('double click still resets to the default after a snapped click', () => {
    const ex = fixed();
    click(ex, off(N44, 5), 1);
    click(ex, off(N44, 5), 1.2);
    at(ex, 1.3);
    near(at(ex, 2.5), C);
  });
  it('a new press places the exciter freely at the pointer, the old snap does not hold it', () => {
    const ex = fixed();
    click(ex, off(N44, 5), 1);
    const p = off(N44, 90, 70);
    ex.press(1, p, 3);
    ex.points(3.01, null, ex.fixedPoint());
    expect(d0(ex.fixedPoint(), p)).toBeLessThan(1e-9);
  });

  describe('crosses at the catch points', () => {
    const g = (ex: Exciter, t: number) => ex.guides(t);
    const frames = (ex: Exciter, t0: number, t1: number) => {
      let r = g(ex, t0);
      for (let t = t0 + DT; t <= t1 + 1e-9; t += DT) r = g(ex, t);
      return r;
    };
    it('show while pressed, slow and within 3 radii; their positions are the nearby grid points', () => {
      const ex = fixed();
      const start = off(N44, 100, 0); // 100 px: im 3-fachen grossen Radius (120 px)
      ex.press(1, start, 1);
      expect(frames(ex, 1, 1.2).alpha).toBe(0); // vor SETTLE_S keine Kreuze
      const r = frames(ex, 1.2, 1.6);
      expect(r.alpha).toBeCloseTo(1, 6);
      expect(r.points.some((q) => d0(q, N44) < 1e-9)).toBe(true);
      for (const q of r.points) {
        const n = snapToGrid(q, plate, 1e9); // liegt auf dem Raster
        expect(d0(n.point, q)).toBeLessThan(1e-9);
      }
    });
    it('show nothing far from every catch point', () => {
      const ex = fixed();
      const far: Point = [node(0, 0)[0] + (0.5 * plate.Lx) / SNAP_DIV, node(0, 0)[1] + (0.5 * plate.Ly) / SNAP_DIV];
      ex.press(1, far, 1);
      expect(frames(ex, 1, 1.6).points.length).toBe(0);
      expect(GUIDE_RADII).toBe(3);
    });
    it('are invisible during fast movement', () => {
      const ex = fixed();
      let alpha = 0;
      move(ex, off(N44, -600), off(N44, 100), 1500, 1, (_p, t) => {
        alpha = Math.max(alpha, g(ex, t).alpha * (t > 1.3 ? 1 : 0));
      });
      expect(alpha).toBe(0);
    });
    it('fade out about 800 ms after letting go, and never show in auto', () => {
      const ex = fixed();
      ex.press(1, off(N44, 60), 1);
      frames(ex, 1, 1.5);
      ex.release(1, 1.5);
      expect(frames(ex, 1.5, 1.5 + MARKER_FADE_S / 2).alpha).toBeCloseTo(0.5, 1);
      expect(frames(ex, 1.5 + MARKER_FADE_S / 2, 1.5 + MARKER_FADE_S + 0.05).alpha).toBe(0);
      const auto = mk();
      auto.mode = 'auto';
      auto.press(1, off(N44, 60), 1);
      expect(frames(auto, 1, 1.6).alpha).toBe(0);
    });
  });
});

describe('hand: pinned', () => {
  const DT = 1 / 120;
  const node = (i: number, j: number): Point => [(i / SNAP_DIV) * plate.Lx, (j / SNAP_DIV) * plate.Ly];
  const off = (p: Point, dxPx: number, dyPx = 0): Point => [p[0] + dxPx / PPM, p[1] + dyPx / PPM];
  const N44 = node(4, 4);
  const hand = () => {
    const ex = mk();
    ex.mode = 'hand';
    return ex;
  };
  const eff = (ex: Exciter, t: number) => ex.points(t, null, ex.fixedPoint())[0];
  /** Frames von t0 bis t1; liefert die Endzeit. */
  const run = (ex: Exciter, t0: number, t1: number, each?: (t: number) => void) => {
    let t = t0;
    for (t = t0 + DT; t <= t1 + 1e-9; t += DT) {
      eff(ex, t);
      each?.(t);
    }
    return t1;
  };
  /** Gedrueckt, gezogen mit v px/s von a nach b (Ereignisse mit 120 Hz). */
  const drag = (ex: Exciter, a: Point, b: Point, v: number, t0: number, each?: (t: number) => void) => {
    const n = Math.max(1, Math.round(((d0(a, b) * PPM) / v) / DT));
    let t = t0;
    for (let k = 0; k <= n; k++) {
      t = t0 + k * DT;
      ex.press(1, [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], t);
      eff(ex, t);
      each?.(t);
    }
    return t;
  };
  /** Pinnt am Mittelpunkt durch Klick; liefert die Zeit danach. */
  const pinAtCentre = (ex: Exciter, t0 = 1) => {
    ex.press(1, off(N44, 8), t0);
    ex.release(1, t0 + 0.08);
    run(ex, t0 + 0.08, t0 + 1);
    return t0 + 1;
  };

  it('hovering without a press never pins and shows no crosses, however long it rests on a point', () => {
    const ex = hand();
    ex.hoverAt(N44, 1);
    let alpha = 0;
    run(ex, 1, 4, (t) => {
      alpha = Math.max(alpha, ex.guides(t).alpha);
    });
    expect(ex.pinned).toBe(false);
    expect(alpha).toBe(0);
    near(eff(ex, 5), N44); // folgt dem Zeiger
    ex.hoverAt(off(N44, 300), 5);
    run(ex, 5, 6);
    near(eff(ex, 6.5), off(N44, 300));
  });
  it('pins by dwelling: slow, still for 400 ms inside the radius; the exciter then stays after letting go', () => {
    const ex = hand();
    const p = off(N44, 12);
    ex.press(1, p, 1);
    run(ex, 1, 1.3);
    expect(ex.pinned).toBe(false);
    run(ex, 1.3, 1.6);
    expect(ex.pinned).toBe(true);
    ex.release(1, 1.7);
    run(ex, 1.7, 3);
    near(eff(ex, 3), N44);
    expect(ex.pinned).toBe(true);
    expect(ex.marker(3).alpha).toBe(0); // Marker nach 800 ms weg (ohne show point)
  });
  it('pins by a plain click or tap inside the catch radius, not outside', () => {
    const ex = hand();
    ex.press(1, off(N44, 30, 8), 1);
    ex.release(1, 1.06);
    expect(ex.pinned).toBe(true);
    near(ex.marker(1.1).points[0], N44); // kurz der Snap-Marker
    const other = hand();
    other.press(1, off(N44, 60), 1);
    other.release(1, 1.06);
    expect(other.pinned).toBe(false);
  });
  it('show point keeps the marker at the pinned position', () => {
    const ex = hand();
    ex.showPoint = true;
    pinAtCentre(ex);
    near(ex.marker(10).points[0], N44);
  });
  it('survives hover and leaving the stage; hover is ignored', () => {
    const ex = hand();
    const t = pinAtCentre(ex);
    ex.hoverAt(off(N44, 400, 100), t + 0.1);
    run(ex, t, t + 1);
    near(eff(ex, t + 1.2), N44);
    ex.leave();
    run(ex, t + 1.2, t + 3);
    near(eff(ex, t + 3.2), N44);
    expect(ex.pinned).toBe(true);
  });
  it('without a pointer an unpinned hand exciter rests on the fixed point as before', () => {
    const ex = hand();
    run(ex, 0, 2);
    near(eff(ex, 2.5), ex.fixedPoint());
    expect(ex.pinned).toBe(false);
  });
  it('a press on the pinned point grabs it without a jump and does not pin again on letting go', () => {
    const ex = hand();
    const t = pinAtCentre(ex);
    ex.press(1, N44, t);
    expect(ex.pinned).toBe(false); // geloest
    let worst = 0;
    run(ex, t, t + 0.3, (tt) => {
      worst = Math.max(worst, d0(eff(ex, tt), N44));
    });
    expect(worst * PPM).toBeLessThan(0.5);
    ex.release(1, t + 0.3);
    run(ex, t + 0.3, t + 1.5);
    expect(ex.pinned).toBe(false);
    near(eff(ex, t + 2), ex.fixedPoint()); // zurueck auf den Ruhepunkt, kein Festsetzen
  });
  it('a press beside it releases and glides to the pointer; letting go there does not pin even inside a radius', () => {
    const ex = hand();
    const t = pinAtCentre(ex);
    const q = off(N44, 30, 4);
    ex.press(1, q, t);
    expect(ex.pinned).toBe(false);
    const first = eff(ex, t + 1 / 60);
    expect(d0(first, N44) * PPM).toBeLessThan(2); // gleitet sanft los
    run(ex, t, t + 0.6);
    near(eff(ex, t + 0.7), q);
    ex.release(1, t + 0.7);
    expect(ex.pinned).toBe(false);
  });
  it('after releasing, moving more than 12 px and settling again pins anew', () => {
    const ex = hand();
    const t = pinAtCentre(ex);
    ex.press(1, off(N44, 10), t);
    run(ex, t, t + 0.6); // ruht, aber der loesende Druck setzt nicht fest
    expect(ex.pinned).toBe(false);
    const t2 = drag(ex, off(N44, 10), off(N44, -15), 80, t + 0.6);
    run(ex, t2, t2 + 0.5);
    expect(ex.pinned).toBe(true);
  });
  it('a new press while pressed-and-pinned after dwelling: dragging on beyond 1.5 radii unpins and follows freely', () => {
    const ex = hand();
    ex.press(1, off(N44, 5), 1);
    run(ex, 1, 1.6);
    expect(ex.pinned).toBe(true);
    const away = off(N44, 90);
    drag(ex, off(N44, 5), away, 100, 1.6);
    expect(ex.pinned).toBe(false);
  });
  it('a mode change, or a double click, releases', () => {
    const ex = hand();
    pinAtCentre(ex);
    ex.mode = 'fixed';
    ex.mode = 'hand';
    expect(ex.pinned).toBe(false);
    const dbl = hand();
    const t = pinAtCentre(dbl);
    dbl.press(1, off(N44, 8), t);
    dbl.release(1, t + 0.06);
    dbl.press(1, off(N44, 8), t + 0.2);
    dbl.release(1, t + 0.26);
    expect(dbl.pinned).toBe(false);
  });
  it('there is no pinned in auto or fixed', () => {
    for (const mode of ['auto', 'fixed'] as const) {
      const ex = mk();
      ex.mode = mode;
      ex.press(1, off(N44, 8), 1);
      ex.release(1, 1.06);
      run(ex, 1.06, 2);
      expect(ex.pinned).toBe(false);
    }
  });
  it('a fast swipe with a press over points never pins', () => {
    const ex = hand();
    let pinned = false;
    const t = drag(ex, off(N44, -500, 3), off(N44, 20, 3), 1500, 1, () => {
      if (ex.pinned) pinned = true;
    });
    ex.release(1, t);
    run(ex, t, t + 1);
    expect(pinned).toBe(false);
    expect(ex.pinned).toBe(false);
  });
  it('slow steady gliding with a press over a point neither pins nor shows crosses', () => {
    const ex = hand();
    let alpha = 0;
    drag(ex, off(N44, -150), off(N44, 150), 100, 1, (t) => {
      alpha = Math.max(alpha, ex.guides(t).alpha);
      expect(ex.pinned).toBe(false);
    });
    expect(alpha).toBe(0);
  });
});
