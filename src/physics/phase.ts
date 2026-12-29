// Globale Phase fuer die Darstellung. Die argmax-Konvention in plate.ts bleibt nur fuer die Tests
// gegen field_grid_phase; die App nutzt PhaseTracker.

export function wrapPi(x: number): number {
  return x - 2 * Math.PI * Math.round(x / (2 * Math.PI));
}

export function argmaxIndex(re: ArrayLike<number>, im: ArrayLike<number>): number {
  let k = 0;
  let best = -1;
  for (let i = 0; i < re.length; i++) {
    const a = re[i] * re[i] + im[i] * im[i];
    if (a > best) {
      best = a;
      k = i;
    }
  }
  return k;
}

/** out = Re(w * exp(-i theta)). */
export function rotateReal(re: ArrayLike<number>, im: ArrayLike<number>, theta: number, out: Float32Array): void {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  for (let i = 0; i < re.length; i++) out[i] = re[i] * c + im[i] * s;
}

/** Hauptachse: theta = 0.5 * arg(Summe w^2), gueltig modulo pi. Maximiert die Energie im Realteil. */
export function principalTheta(re: ArrayLike<number>, im: ArrayLike<number>): number {
  let sr = 0;
  let si = 0;
  for (let i = 0; i < re.length; i++) {
    sr += re[i] * re[i] - im[i] * im[i];
    si += 2 * re[i] * im[i];
  }
  return 0.5 * Math.atan2(si, sr);
}

/** Schwelle fuer |Summe w^2| / Summe |w|^2: darunter ist das Feld zirkular polarisiert, die Hauptachse undefiniert. */
export const CIRC_THRESHOLD = 0.05;
export const PHASE_TAU = 0.1; // Sekunden

export interface PhaseStats {
  frames: number;
  circular: number;
  minRatio: number;
  longestHold: number;
}

/**
 * Globale Phase ueber die Hauptachse, zeitbasiert geglaettet.
 * Geglaettet wird der Einheitsvektor exp(2i theta) (theta gilt nur modulo pi); die Darstellung
 * haengt nur von w^2 ab, daher ist keine Vorzeichenfortsetzung noetig.
 * Zirkularer Fall (Hauptachse undefiniert): theta wird gehalten.
 */
export class PhaseTracker {
  private ux = 1;
  private uy = 0;
  private inited = false;
  private run = 0;
  private st: PhaseStats = { frames: 0, circular: 0, minRatio: 1, longestHold: 0 };

  /** Zeitkonstante in Sekunden (zur Laufzeit aenderbar). */
  tau: number;
  private readonly threshold: number;

  constructor(tau = PHASE_TAU, threshold = CIRC_THRESHOLD) {
    this.tau = tau;
    this.threshold = threshold;
  }

  /** Neu initialisieren (ohne Glaettung beim naechsten Frame), z. B. bei Eingangswechsel. */
  reset(): void {
    this.inited = false;
    this.run = 0;
  }

  get stats(): Readonly<PhaseStats> {
    return this.st;
  }

  resetStats(): void {
    this.st = { frames: 0, circular: 0, minRatio: 1, longestHold: 0 };
    this.run = 0;
  }

  /** Aktuelles theta (modulo pi). */
  get theta(): number {
    return 0.5 * Math.atan2(this.uy, this.ux);
  }

  /**
   * Wie apply, aber aus fertigen Summen (sr + i si = Summe w^2, e = Summe |w|^2) und ohne Feld.
   * null: Start mit unbestimmter Hauptachse, dafuer braucht es apply.
   */
  applySums(sr: number, si: number, e: number, dt: number): number | null {
    const mag = Math.hypot(sr, si);
    const ratio = e > 0 ? mag / e : 0;
    const circular = ratio < this.threshold;
    if (!this.inited && circular) return null;
    const st = this.st;
    st.frames++;
    if (ratio < st.minRatio) st.minRatio = ratio;
    if (circular) {
      st.circular++;
      this.run++;
      if (this.run > st.longestHold) st.longestHold = this.run;
    } else this.run = 0;
    if (!this.inited) {
      this.ux = sr / mag;
      this.uy = si / mag;
      this.inited = true;
    } else if (!circular) {
      const alpha = 1 - Math.exp(-Math.max(0, dt) / this.tau);
      const ux = this.ux + alpha * (sr / mag - this.ux);
      const uy = this.uy + alpha * (si / mag - this.uy);
      const n = Math.hypot(ux, uy);
      if (n > 1e-6) {
        this.ux = ux / n;
        this.uy = uy / n;
      }
    }
    return this.theta;
  }

  /** Schreibt Re(w exp(-i theta)) nach out, dt in Sekunden. Gibt theta zurueck. */
  apply(re: ArrayLike<number>, im: ArrayLike<number>, out: Float32Array, dt: number): number {
    let sr = 0;
    let si = 0;
    let e = 0;
    for (let i = 0; i < re.length; i++) {
      const a = re[i];
      const b = im[i];
      sr += a * a - b * b;
      si += 2 * a * b;
      e += a * a + b * b;
    }
    const mag = Math.hypot(sr, si);
    const ratio = e > 0 ? mag / e : 0;
    const circular = ratio < this.threshold;
    const st = this.st;
    st.frames++;
    if (ratio < st.minRatio) st.minRatio = ratio;
    if (circular) {
      st.circular++;
      this.run++;
      if (this.run > st.longestHold) st.longestHold = this.run;
    } else this.run = 0;

    if (!this.inited) {
      if (!circular) {
        this.ux = sr / mag;
        this.uy = si / mag;
      } else if (e > 0) {
        // Fallback nur beim Start: Phase des staerksten Rasterpunkts (2 theta)
        const k = argmaxIndex(re, im);
        const t = Math.atan2(im[k], re[k]);
        this.ux = Math.cos(2 * t);
        this.uy = Math.sin(2 * t);
      }
      this.inited = e > 0;
    } else if (!circular) {
      const alpha = 1 - Math.exp(-Math.max(0, dt) / this.tau);
      const ux = this.ux + alpha * (sr / mag - this.ux);
      const uy = this.uy + alpha * (si / mag - this.uy);
      const n = Math.hypot(ux, uy);
      if (n > 1e-6) {
        this.ux = ux / n;
        this.uy = uy / n;
      } // sonst: gegenlaeufige Vektoren, theta halten
    }
    const th = this.theta;
    rotateReal(re, im, th, out);
    return th;
  }
}
