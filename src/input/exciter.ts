// Anregungspunkt: Modi auto / hand / fixed, Maus und Touch uebernehmen kurzzeitig die Kontrolle, jeder Wechsel
// gleitet (glide.ts), Marker nur bei Interaktion. Reine Logik mit expliziter Zeit (Sekunden), ohne DOM.

import { windowToPlate, type Stage } from '../layout/stage';
import type { Plate, Point } from '../physics/plate';
import { GLIDE_S, PointGlide } from './glide';

/** touch: nur fuers Handy. Der Punkt folgt dem Finger ohne Einrasten und bleibt beim Loslassen stehen. */
export type ExciterMode = 'auto' | 'hand' | 'fixed' | 'touch';
export const EXCITER_MODES: readonly ExciterMode[] = ['auto', 'hand', 'fixed'];

/** Der Marker blendet so lange nach der letzten Interaktion aus. */
export const MARKER_FADE_S = 0.8;

/** Fensterpixel -> Plattenposition in Metern (cover, Plattenwahl, Drehung), auf die Platte begrenzt (Capture ausserhalb). */
export function pointerToPlate(stage: Stage, px: number, py: number): Point {
  const [x, y] = windowToPlate(stage, px, py);
  return [Math.min(stage.Lx, Math.max(0, x)), Math.min(stage.Ly, Math.max(0, y))];
}

/** Standardposition von "fixed", normiert (u nach rechts, v nach oben): abseits der Symmetrieachsen. */
export const FIXED_DEFAULT = [0.32, 0.59] as const;
// ---- Einrasten der festen Position nach Absicht (alle Schwellen hier, nicht im UI) ----
/** Einrastraster in normierten Plattenkoordinaten: 1/8, also mit Raendern, Viertelpunkten, Achsen und Mitte. */
export const SNAP_DIV = 8;
/** Fangradius gewoehnlicher Rasterpunkte in Bildschirmpixeln: hoechstens SNAP_PX und hoechstens SNAP_SHARE des kleineren Rasterabstands. */
export const SNAP_PX = 24;
export const SNAP_SHARE = 0.2;
/** Mitte und Viertelpunkte (1/4, 1/2, 3/4 in beiden Richtungen) fangen weiter; die Schranke gilt auch hier. */
export const SNAP_PX_BIG = 40;
export const SNAP_SHARE_BIG = 0.3;
/** Zeigergeschwindigkeit ist die Verschiebung in SPEED_WINDOW_S (px/s). */
export const SPEED_WINDOW_S = 0.1;
/** Loslassen nach dem Ziehen rastet nur unter dieser Geschwindigkeit ein (ein Klick ohne Ziehen immer). */
export const SNAP_SPEED_PX_S = 250;
/** "settling" (Kreuze): gedrueckt und mindestens SETTLE_S am Stueck langsamer als SETTLE_SPEED_PX_S. */
export const SETTLE_SPEED_PX_S = 60;
export const SETTLE_S = 0.25;
/** "snap" beim Ziehen: mindestens SNAP_STILL_S am Stueck im Fangradius und nahezu still (Bewegung unter SNAP_STILL_PX). */
export const SNAP_STILL_S = 0.4;
export const SNAP_STILL_PX = 6;
/** Ein eingerasteter Punkt loest sich erst ausserhalb dieses Vielfachen seines Fangradius (Hysterese). */
export const SNAP_RELEASE_FACTOR = 1.5;
/** Bis zu dieser Bewegung seit dem Druck (Bildschirmpixel) zaehlt ein Druck als Klick, nicht als Ziehen. */
export const CLICK_PX = 10;
/** Einrastpunkte als schwache Kreuze: Zeiger gedrueckt, langsam, hoechstens so viele Fangradien entfernt. */
export const GUIDE_RADII = 3;
export const GUIDE_FADE_IN_S = 0.15;
/** hand, festgesetzt: der Druck, der den Punkt loest, setzt erst nach einer Bewegung ueber so viele Bildschirmpixel wieder fest. */
export const PIN_RELEASE_MOVE_PX = 12;
/** Zwei Taps zaehlen als Doppeltap, wenn sie so nah beieinander liegen (Bildschirmpixel). */
export const DOUBLE_PX = 24;
/** Doppelklick/-tap: zweiter Druck so kurz nach einem Tap (Sekunden), im Fangradius. */
export const DOUBLE_S = 0.4;

export interface PlateSize {
  Lx: number;
  Ly: number;
}

/** Mitte und Viertelpunkte des Rasters: i und j in {1/4, 1/2, 3/4} der Teilung. */
export function isBigNode(i: number, j: number): boolean {
  const q = [SNAP_DIV / 4, SNAP_DIV / 2, (3 * SNAP_DIV) / 4];
  return q.includes(i) && q.includes(j);
}

/** Fangradius in Metern; pxPerM ist die Abbildung auf den Bildschirm (Stage.scale, CSS-Pixel pro Meter). */
export function snapRadius(size: PlateSize, pxPerM: number, big = false): number {
  const spacingPx = (Math.min(size.Lx, size.Ly) / SNAP_DIV) * pxPerM;
  return Math.min(big ? SNAP_PX_BIG : SNAP_PX, (big ? SNAP_SHARE_BIG : SNAP_SHARE) * spacingPx) / pxPerM;
}

export interface GridNode {
  i: number;
  j: number;
  point: Point;
}

/** Naechster Rasterpunkt (Meter). */
export function nearestNode(p: Point, size: PlateSize): GridNode {
  const i = Math.min(SNAP_DIV, Math.max(0, Math.round((p[0] / size.Lx) * SNAP_DIV)));
  const j = Math.min(SNAP_DIV, Math.max(0, Math.round((p[1] / size.Ly) * SNAP_DIV)));
  return { i, j, point: [(i / SNAP_DIV) * size.Lx, (j / SNAP_DIV) * size.Ly] };
}

/** Fangradius eines Rasterpunkts in Metern. */
export const nodeRadius = (size: PlateSize, pxPerM: number, n: { i: number; j: number }): number => snapRadius(size, pxPerM, isBigNode(n.i, n.j));

/** Rastet p (Meter) auf den naechsten Rasterpunkt, wenn er in dessen Fangradius liegt; node benennt ihn, sonst null. */
export function snapToGrid(p: Point, size: PlateSize, pxPerM: number): { point: Point; node: string | null } {
  const n = nearestNode(p, size);
  if (Math.hypot(n.point[0] - p[0], n.point[1] - p[1]) <= nodeRadius(size, pxPerM, n)) return { point: n.point, node: `${n.i},${n.j}` };
  return { point: p, node: null };
}

export interface MarkerState {
  points: Point[];
  /** 0..1 */
  alpha: number;
}

export class Exciter {
  private _mode: ExciterMode = 'auto';
  get mode(): ExciterMode {
    return this._mode;
  }
  /** Ein Moduswechsel loest einen festgesetzten Punkt (hand). */
  set mode(m: ExciterMode) {
    if (m !== this._mode) this.pin = null;
    this._mode = m;
  }
  showPoint = false;
  /** Debug: Breitband p=1 statt eines Punktantriebs (keine echte Quelle). */
  broadband = false;
  /** Debug: der feste Punkt ist die Plattenmitte (nur symmetrische Moden). */
  centerDebug = false;
  /** CSS-Pixel pro Meter der Buehne (main setzt Stage.scale). */
  pxPerM = 1000;
  private size: PlateSize = { Lx: 1, Ly: 1 };
  /** In dieser Sitzung abgelegter Antrieb, normiert; null = Standard. */
  private drop: [number, number] | null = null;
  private dropKey = 'fixed';
  /** Eingerasteter Rasterpunkt waehrend eines Drucks (fixed: der abgelegte Antrieb; hand: wird beim Loslassen festgesetzt). */
  private snap: { i: number; j: number } | null = null;
  private snapKey = 'snap';
  /** hand: festgesetzter Rasterpunkt nach dem Loslassen (nur diese Sitzung, nicht gespeichert). */
  private pin: { i: number; j: number } | null = null;
  /** hand: der laufende Druck hat einen festgesetzten Punkt gerade geloest und setzt noch nicht wieder fest. */
  private suppress = false;
  /** Seit wann der Zeiger durchgehend langsamer als SETTLE_SPEED_PX_S ist (settling), und der Stillstand fuer das Einrasten. */
  private slowSince: number | null = null;
  private stillNode: string | null = null;
  private stillAnchor: Point = [0, 0];
  private stillSince = 0;
  /** Zeigerverlauf des laufenden Drucks (fuer die geglaettete Geschwindigkeit) und letzter Zeigerort. */
  private samples: { t: number; p: Point }[] = [];
  private cur: Point = [0, 0];
  private dragged = false;
  private guide = { pts: [] as Point[], alpha: 0, t: -Infinity };
  /** Der laufende Druck legt ab (nicht, wenn er das Zuruecksetzen ausgeloest hat). */
  private placing = false;
  private pressAt: Point = [0, 0];
  private pressMoved = false;
  private tap: { t: number; p: Point } | null = null;
  private down = new Map<number, Point>();
  private hover: Point | null = null;
  /** Zuletzt gedrueckte Punkte, bis das Gleiten dorthin angekommen ist. */
  private held: Point[] = [];
  private gesture = 0;
  private pressStart = -Infinity;
  private lingerUntil = -Infinity;
  private markerPts: Point[] = [];
  private lastInteract = -Infinity;
  private readonly glide = new PointGlide();

  cycle(): ExciterMode {
    this.mode = EXCITER_MODES[(EXCITER_MODES.indexOf(this.mode) + 1) % EXCITER_MODES.length];
    return this.mode;
  }

  get pressed(): boolean {
    return this.down.size > 0;
  }

  /** Zeiger gedrueckt oder gezogen (Touch, Maus mit Taste). */
  press(id: number, p: Point, t: number): void {
    if (this.mode === 'touch') return this.drag(id, p, t);
    const first = this.down.size === 0;
    const isNew = !this.down.has(id);
    if (first) {
      this.gesture++;
      this.pressStart = t;
      this.pressAt = p;
      this.pressMoved = false;
      this.placing = true;
      this.snap = null; // ein neuer Druck legt frei am Zeiger ab; Einrasten entscheidet die Absicht
      this.suppress = this.mode === 'hand' && this.pin !== null; // jeder neue Druck loest pinned, setzt aber nicht gleich wieder fest
      this.pin = null;
      this.slowSince = null;
      this.stillNode = null;
      this.stillAnchor = p;
      this.stillSince = t;
      this.samples = [];
      this.dragged = false;
      if (this.mode === 'fixed' && this.tap && t - this.tap.t <= DOUBLE_S && this.within(p, this.tap.p)) {
        this.resetFixed();
        this.placing = false;
        this.tap = null;
      } else if (this.mode === 'hand' && this.tap && t - this.tap.t <= DOUBLE_S && this.within(p, this.tap.p)) {
        this.suppress = true; // Doppelklick: bleibt geloest
        this.tap = null;
      }
    } else if (!this.within(p, this.pressAt)) this.pressMoved = true;
    this.down.set(id, p);
    // fixed: ein einziger Antrieb; neu aufgesetzte oder bewegte Finger legen ihn um
    if (this.mode === 'fixed' && this.placing && (isNew || this.down.size === 1)) this.place(p, t);
    else if (this.mode === 'hand' && this.placing && (isNew || this.down.size === 1)) this.track(p, t);
    this.touch(t);
  }

  /** touch: jeder Druck gleitet zum Finger und folgt ihm dann. */
  private drag(id: number, p: Point, t: number): void {
    if (this.down.size === 0) {
      this.gesture++;
      this.pressStart = t;
      this.placing = false;
      this.pin = null;
    }
    this.down.set(id, p);
    this.drop = [p[0] / this.size.Lx, p[1] / this.size.Ly];
    this.dropKey = `touch ${this.gesture}`;
    this.touch(t);
  }

  private within(a: Point, b: Point): boolean {
    return Math.hypot(a[0] - b[0], a[1] - b[1]) * this.pxPerM <= DOUBLE_PX;
  }

  /** Zeiger setzt den Antrieb: frei am Zeiger; Einrasten (dwell, Hysterese) entscheidet advance(). */
  private place(p: Point, t: number): void {
    this.track(p, t);
    if (!this.snap) this.setFree(p);
    this.advance(t);
  }

  /** Zeigerverlauf des Drucks fuer die Absichtserkennung (Geschwindigkeit, Stillstand, Ziehen). */
  private track(p: Point, t: number): void {
    this.cur = p;
    this.samples.push({ t, p });
    while (this.samples.length > 2 && this.samples[1].t <= t - SPEED_WINDOW_S) this.samples.shift();
    if (Math.hypot(p[0] - this.pressAt[0], p[1] - this.pressAt[1]) * this.pxPerM > CLICK_PX) this.dragged = true;
    if (Math.hypot(p[0] - this.stillAnchor[0], p[1] - this.stillAnchor[1]) * this.pxPerM > SNAP_STILL_PX) {
      this.stillAnchor = p; // Bewegung ueber SNAP_STILL_PX setzt die Zeit zurueck
      this.stillSince = t;
    }
    if (this.suppress && Math.hypot(p[0] - this.pressAt[0], p[1] - this.pressAt[1]) * this.pxPerM > PIN_RELEASE_MOVE_PX) {
      this.suppress = false; // genug bewegt: ab jetzt kann wieder festgesetzt werden, die Zeiten beginnen neu
      this.slowSince = null;
      this.stillNode = null;
      this.stillAnchor = p;
      this.stillSince = t;
    }
    if (this.mode === 'hand') this.advance(t);
  }

  private setFree(p: Point): void {
    this.drop = [p[0] / this.size.Lx, p[1] / this.size.Ly];
    this.dropKey = `fixed ${this.gesture} free`;
  }

  private snapTo(n: GridNode): void {
    this.snap = { i: n.i, j: n.j };
    this.snapKey = `snap ${this.gesture} ${n.i},${n.j}`; // mit dem Gleiten (glide.ts)
    if (this.mode === 'fixed') {
      this.drop = [n.i / SNAP_DIV, n.j / SNAP_DIV];
      this.dropKey = this.snapKey;
    }
    this.markerPts = [n.point]; // der Snap-Marker
  }

  /** Zeigergeschwindigkeit in Bildschirmpixeln pro Sekunde: Verschiebung der letzten SPEED_WINDOW_S, ein ruhender Zeiger hat 0. */
  private speed(t: number): number {
    const s = this.samples;
    if (s.length < 2) return 0;
    let ref = s[0].p;
    for (let k = s.length - 1; k >= 0; k--) {
      if (s[k].t <= t - SPEED_WINDOW_S) {
        ref = s[k].p;
        break;
      }
    }
    const last = s[s.length - 1].p;
    return (Math.hypot(last[0] - ref[0], last[1] - ref[1]) * this.pxPerM) / SPEED_WINDOW_S;
  }

  /** Absichtserkennung waehrend eines Drucks in fixed: settling (Kreuze) und snap (Einrasten beim Ziehen); Weiterziehen loest nach Hysterese. */
  private advance(t: number): void {
    if ((this.mode !== 'fixed' && this.mode !== 'hand') || !this.placing || !this.pressed || this.suppress) return;
    const p = this.cur;
    if (this.speed(t) < SETTLE_SPEED_PX_S) this.slowSince ??= t;
    else this.slowSince = null;
    if (this.snap) {
      const n = this.nodeAt(this.snap.i, this.snap.j);
      if (Math.hypot(p[0] - n.point[0], p[1] - n.point[1]) <= SNAP_RELEASE_FACTOR * nodeRadius(this.size, this.pxPerM, n)) return;
      this.snap = null; // weitergezogen: der Antrieb folgt dem Zeiger wieder frei (mit Gleiten)
      if (this.mode === 'fixed') {
        this.setFree(p);
        this.markerPts = [this.fixedPoint()];
      }
      this.stillNode = null;
      this.stillAnchor = p;
      this.stillSince = t;
    }
    const n = nearestNode(p, this.size);
    const inside = Math.hypot(p[0] - n.point[0], p[1] - n.point[1]) <= nodeRadius(this.size, this.pxPerM, n);
    const id = inside ? `${n.i},${n.j}` : null;
    if (id !== this.stillNode) {
      this.stillNode = id; // die Zeit zaehlt erst ab dem Eintritt in den Fangradius
      this.stillAnchor = p;
      this.stillSince = t;
    }
    if (id && t - this.stillSince >= SNAP_STILL_S) this.snapTo(n);
  }

  /** settling: gedrueckt und seit SETTLE_S am Stueck langsam (zeigt die Kreuze). */
  private settling(t: number): boolean {
    return !this.suppress && this.slowSince !== null && t - this.slowSince >= SETTLE_S;
  }

  private nodeAt(i: number, j: number): GridNode {
    return { i, j, point: [(i / SNAP_DIV) * this.size.Lx, (j / SNAP_DIV) * this.size.Ly] };
  }

  /** Letzter Zeiger weg: Klick (ohne Ziehen) oder langsames Loslassen im Fangradius rastet ein, schnelles Wischen nie. */
  private finishPlacement(t: number): void {
    this.advance(t);
    if (!this.snap && !this.suppress) {
      const n = nearestNode(this.cur, this.size);
      const inside = Math.hypot(this.cur[0] - n.point[0], this.cur[1] - n.point[1]) <= nodeRadius(this.size, this.pxPerM, n);
      if (inside && (!this.dragged || this.speed(t) < SNAP_SPEED_PX_S)) this.snapTo(n);
    }
    if (this.mode === 'hand') this.pin = this.snap; // festgesetzt, bis ein neuer Druck oder ein Moduswechsel ihn loest
  }

  /** hand: der Exciter ist festgesetzt (waehrend eines Drucks: eingerastet, nach dem Loslassen: bleibt dort). */
  get pinned(): boolean {
    return this.mode === 'hand' && (this.pressed ? this.snap !== null : this.pin !== null);
  }

  /** Abgelegten Antrieb verwerfen (Doppelklick). */
  resetFixed(): void {
    this.drop = null;
    this.snap = null;
    this.dropKey = `fixed default ${this.gesture}`;
  }

  /** Der feste Punkt in Metern: abgelegt oder Standard. */
  fixedPoint(): Point {
    const [u, v] = this.centerDebug ? [0.5, 0.5] : (this.drop ?? FIXED_DEFAULT);
    return [u * this.size.Lx, v * this.size.Ly];
  }

  /** Plattenmasse setzen; nach einem Wechsel werden die Positionen ohne Gleiten neu gesetzt. */
  setPlate(size: PlateSize): void {
    if (size.Lx === this.size.Lx && size.Ly === this.size.Ly) return;
    this.size = { Lx: size.Lx, Ly: size.Ly };
    this.markerPts = [];
    this.glide.reset();
  }

  /** Zeigerquelle ohne Druck: Maus ueber der Buehne (spaeter auch eine erkannte Hand). Wirkt nur im Modus hand. */
  hoverAt(p: Point, t: number): void {
    void t;
    this.hover = p; // Hover zeichnet nie einen Marker
  }

  /** Zeiger weg (Maus verlaesst die Buehne, Erkennung verloren): der Punkt gleitet zum festen Punkt. */
  leave(): void {
    this.hover = null;
  }

  release(id: number, t: number): void {
    if (!this.down.has(id)) return;
    if (this.down.size === 1 && (this.mode === 'fixed' || this.mode === 'hand') && this.placing) this.finishPlacement(t);
    this.down.delete(id);
    if (this.down.size === 0) {
      // auch ein kurzer Tap kommt an: die Quelle bleibt mindestens eine Gleitdauer lang bestehen
      this.lingerUntil = Math.max(t, this.pressStart + GLIDE_S);
      this.tap = this.placing && !this.pressMoved && t - this.pressStart <= DOUBLE_S ? { t, p: this.pressAt } : null;
      this.lastInteract = t;
    } else this.touch(t);
  }

  private touch(t: number): void {
    this.held = [...this.down.values()];
    // fixed: zeigt, wo er (eingerastet) sitzt; hand: am Zeiger, eingerastet am Rasterpunkt
    this.markerPts = this.mode === 'fixed' || this.mode === 'touch' ? [this.fixedPoint()] : this.mode === 'hand' && this.snap ? [this.nodeAt(this.snap.i, this.snap.j).point] : this.held;
    this.lastInteract = t;
  }

  /** Zielpunkte des eingestellten Modus: auto = Auto-Punkt, hand = Zeiger, fixed = fester Punkt (fehlt ein Punkt: fester Punkt). */
  modePoints(auto: Point | null, rest: Point): Point[] {
    if (this.broadband) return [];
    if (this.mode === 'auto') return [auto ?? rest];
    if (this.mode === 'hand') return [this.hover ?? rest];
    return [rest];
  }

  /** Wirksame Antriebspunkte zur Zeit t: Quelle waehlen, dann weich dorthin gleiten. */
  points(t: number, auto: Point | null, rest: Point): Point[] {
    this.advance(t);
    if (this.mode === 'hand' && !this.broadband) {
      // festgesetzt: Hover, Wischen ohne Druck und Zeiger-Verlassen werden ignoriert
      const node = this.pressed ? this.snap : this.pin;
      if (node) return this.glide.step(t, this.snapKey, [this.nodeAt(node.i, node.j).point]);
    }
    if (this.mode === 'touch' && !this.broadband) return this.glide.step(t, this.dropKey, [rest]);
    if (this.mode !== 'fixed' && (this.pressed || t < this.lingerUntil)) {
      const ids = [...this.down.keys()].join(',');
      const target = this.pressed ? [...this.down.values()] : this.held;
      // beim Verweilen nach dem Loslassen bleibt der Schluessel der Geste
      return this.glide.step(t, this.pressed ? `press ${this.gesture} ${ids}` : `held ${this.gesture}`, target);
    }
    const key = this.mode === 'auto' ? (auto ? 'auto' : 'rest') : this.mode === 'hand' ? (this.hover ? 'hover' : 'rest') : this.centerDebug ? 'fixed centre' : this.dropKey;
    return this.glide.step(t, key, this.modePoints(auto, rest));
  }

  /** Teilnahme p_n an den wirksamen Punkten, auf RMS 1 normiert. Mehrere Punkte addieren sich in Plate.participation. */
  participation(plate: Plate, t: number, auto: Point | null, out: Float64Array): void {
    this.setPlate(plate);
    const pts = this.points(t, auto, this.fixedPoint());
    if (this.broadband || !pts.length) out.fill(1);
    else plate.participation(pts, out);
    unitRms(out);
  }

  /** Einrastpunkte in der Naehe des Zeigers als schwache Kreuze: nur im Zustand settling und nah; 800 ms Ausblenden nach dem Loslassen. */
  guides(t: number): MarkerState {
    const g = this.guide;
    const dt = Math.min(0.1, Math.max(0, t - g.t));
    g.t = t;
    if ((this.mode === 'fixed' || this.mode === 'hand') && this.placing && this.pressed) {
      this.advance(t);
      if (this.settling(t)) {
        const c = nearestNode(this.cur, this.size);
        g.pts = [];
        for (let di = -1; di <= 1; di++)
          for (let dj = -1; dj <= 1; dj++) {
            const i = c.i + di;
            const j = c.j + dj;
            if (i < 0 || j < 0 || i > SNAP_DIV || j > SNAP_DIV) continue;
            const n = this.nodeAt(i, j);
            if (Math.hypot(this.cur[0] - n.point[0], this.cur[1] - n.point[1]) <= GUIDE_RADII * nodeRadius(this.size, this.pxPerM, n)) g.pts.push(n.point);
          }
        g.alpha = Math.min(1, g.alpha + dt / GUIDE_FADE_IN_S);
      } else g.alpha = Math.max(0, g.alpha - dt / GUIDE_FADE_IN_S);
    } else g.alpha = Math.max(0, g.alpha - dt / MARKER_FADE_S);
    return { points: g.pts, alpha: g.alpha };
  }

  /** Marker: nur bei Interaktion (Druecken, Ziehen; Hover nie), 800 ms Ausblenden; showPoint zeigt den wirksamen Punkt. */
  marker(t: number): MarkerState {
    if (this.showPoint) return { points: this.glide.current, alpha: 1 };
    if (this.pressed) return { points: this.markerPts, alpha: 1 };
    const a = 1 - (t - this.lastInteract) / MARKER_FADE_S;
    return { points: this.markerPts, alpha: Math.max(0, Math.min(1, a)) };
  }
}

function unitRms(a: Float64Array): void {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  const r = Math.sqrt(s / a.length);
  if (r > 1e-300) for (let i = 0; i < a.length; i++) a[i] /= r;
}

/** Standardmodus: hand, auf Geraeten ohne Hover (Touch) auto. */
export function defaultExciterMode(canHover: boolean): ExciterMode {
  return canHover ? 'hand' : 'auto';
}
