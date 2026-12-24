// Weiches Gleiten der Anregungspunkte, hinter der Wahl der Quelle: Jede Quelle (Maus, Touch, spaeter Kamera,
// fester Punkt, Auto-Punkt) liefert nur Zielpunkte und einen Schluessel. Wechselt der Schluessel, gleiten die
// Punkte mit Ease-in-out zum neuen Ziel (das sich dabei bewegen darf); danach folgen sie direkt.
// Es wird nichts ein- oder ausgeblendet, nur die Position aendert sich.

import type { Point } from '../physics/plate';

/** Dauer eines Wechsels in Sekunden. */
export const GLIDE_S = 0.5;
/** Liegen alle neuen Ziele so nah (Meter), wird nicht geglitten (z. B. Klick an der Zeigerposition). */
export const NEAR_M = 0.003;

const ease = (x: number) => x * x * (3 - 2 * x);
const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const nearest = (p: Point, list: readonly Point[], free?: boolean[]) => {
  let best = -1;
  for (let i = 0; i < list.length; i++) {
    if (free && !free[i]) continue;
    if (best < 0 || dist(p, list[i]) < dist(p, list[best])) best = i;
  }
  return best;
};

export class PointGlide {
  /** Zuletzt ausgegebene (wirksame) Punkte. */
  current: Point[] = [];
  private key: string | null = null;
  /** Laufender Wechsel: Startpunkt und Index des Ziels, je ausgegebenem Punkt. */
  private pairs: { from: Point; to: number }[] | null = null;
  private t0 = 0;
  private lastT = -Infinity;

  reset(): void {
    this.current = [];
    this.key = null;
    this.pairs = null;
    this.lastT = -Infinity;
  }

  /** t in Sekunden; key benennt die Quelle; target sind ihre Punkte (innerhalb eines Schluessels gleich viele). */
  step(t: number, key: string, target: readonly Point[]): Point[] {
    if (key !== this.key) {
      this.key = key;
      this.pairs = this.current.length && target.length ? pair(this.current, target) : null;
      // Der Wechsel beginnt beim letzten Frame (hoechstens 50 ms zurueck)
      this.t0 = Math.max(this.lastT, t - 0.05);
    }
    this.lastT = t;
    const x = Math.min(1, Math.max(0, (t - this.t0) / GLIDE_S));
    if (!this.pairs || x >= 1) {
      this.pairs = null;
      this.current = [...target];
    } else {
      const s = ease(x);
      this.current = this.pairs.map(({ from, to }) => [from[0] + (target[to][0] - from[0]) * s, from[1] + (target[to][1] - from[1]) * s]);
    }
    return this.current;
  }
}

/**
 * Ordnet jedem Ziel den naechsten freien Startpunkt zu. Gibt es mehr Ziele (neuer Finger), teilt sich der naechste
 * Punkt; gibt es weniger (Finger weg), laufen die uebrigen in das naechste Ziel und fallen am Ende zusammen.
 */
function pair(from: readonly Point[], to: readonly Point[]): { from: Point; to: number }[] | null {
  const free = from.map(() => true);
  const out = to.map((p, i) => {
    let k = nearest(p, from, free);
    if (k < 0) k = nearest(p, from);
    free[k] = false;
    return { from: from[k], to: i };
  });
  from.forEach((p, k) => {
    if (free[k]) out.push({ from: p, to: nearest(p, to) });
  });
  return out.every((o) => dist(o.from, to[o.to]) < NEAR_M) ? null : out;
}
