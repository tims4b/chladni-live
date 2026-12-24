// Zwischen Bandverarbeitung und Engine: Fokus (mit Hysterese), Onset-gesteuertes Slew-Limit und der
// automatische Anregungspunkt ("wander"). Reine Logik, auch offline nutzbar.

import type { Plate } from '../physics/plate';
import { OnsetDetector } from './onset';

/** Fokus: Exponent auf die Bandgewichte und nur die K staerksten Baender, mit Hysterese. */
export class FocusSelector {
  private inSet = new Uint8Array(0);

  reset(): void {
    this.inSet.fill(0);
  }

  /**
   * Ein Band tritt ein, wenn es zu den K staersten gehoert, und bleibt, bis es unter hyst * (K-tes Band) faellt.
   * hyst = 1: keine Hysterese. Ausgabe skaliert auf das Maximum, hoch exponent.
   */
  apply(amps: ArrayLike<number>, out: Float64Array, exponent: number, keepK: number, hyst = 1): void {
    const n = amps.length;
    if (this.inSet.length !== n) this.inSet = new Uint8Array(n);
    let max = 0;
    for (let i = 0; i < n; i++) if (amps[i] > max) max = amps[i];
    if (max <= 0) {
      out.fill(0);
      this.inSet.fill(0);
      return;
    }
    let thr = 0;
    if (keepK < n) {
      const sorted = Float64Array.from({ length: n }, (_, i) => amps[i]).sort();
      thr = sorted[n - Math.max(1, Math.floor(keepK))]; // k-groesster Wert; Gleichstand bleibt erhalten
    }
    for (let i = 0; i < n; i++) {
      const a = amps[i];
      const keep = a > 0 && (a >= thr || (this.inSet[i] === 1 && a >= hyst * thr));
      this.inSet[i] = keep ? 1 : 0;
      out[i] = keep ? (exponent === 1 ? a / max : Math.pow(a / max, exponent)) : 0;
    }
  }
}

const halton = (i: number, base: number) => {
  let f = 1;
  let r = 0;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
};

/** Automatischer Anregungspunkt im Einheitsquadrat (u rechts, v nach oben), unabhaengig von der Platte. */
export class Wander {
  u = 0.5;
  v = 0.5;
  /** Gleitdauer zum neuen Ziel in Sekunden. */
  glideS = 0.25;
  private fu = 0.5;
  private fv = 0.5;
  /** Aktuelles Ziel (Einheitsquadrat). */
  tu = 0.5;
  tv = 0.5;
  private t = 1;
  private idx = 1;
  /** Erlaubter Bereich der Ziele im Einheitsquadrat (Standard: ganze Platte mit 8 % Rand; main setzt den sichtbaren Ausschnitt). */
  u0 = 0.08;
  u1 = 0.92;
  v0 = 0.08;
  v1 = 0.92;

  reset(): void {
    this.u = this.fu = this.tu = 0.5;
    this.v = this.fv = this.tv = 0.5;
    this.t = 1;
  }

  /** Neues Ziel aus der Halton-Folge (Basen 2, 3, Rand 8 %), mindestens minDist Meter von der Vorposition. */
  retarget(Lx: number, Ly: number, minDist: number): void {
    let cu = this.tu;
    let cv = this.tv;
    for (let tries = 0; tries < 64; tries++) {
      cu = this.u0 + (this.u1 - this.u0) * halton(this.idx, 2);
      cv = this.v0 + (this.v1 - this.v0) * halton(this.idx, 3);
      this.idx++;
      if (Math.hypot((cu - this.tu) * Lx, (cv - this.tv) * Ly) >= minDist) break;
    }
    this.fu = this.u;
    this.fv = this.v;
    this.tu = cu;
    this.tv = cv;
    this.t = 0;
  }

  step(dt: number): void {
    if (this.t >= 1) return;
    this.t = Math.min(1, this.t + dt / this.glideS);
    const s = this.t * this.t * (3 - 2 * this.t);
    this.u = this.fu + (this.tu - this.fu) * s;
    this.v = this.fv + (this.tv - this.fv) * s;
  }
}

export interface ShaperOpts {
  focus: number;
  keepK: number;
  /** Hysterese-Anteil des K-ten Bandes (1 = aus). */
  hysteresis: number;
  /** Slew-Limit in den ersten onsetS Sekunden nach einem Onset, danach slewLow (Formen pro Sekunde). */
  slewHigh: number;
  slewLow: number;
  onsetS: number;
  onsetSens: number;
  wander: boolean;
  /** Sprung des Punkts nur, wenn der Fluss das jumpSens-fache des Mittelwerts uebersteigt (>= onsetSens). */
  jumpSens: number;
  /** Mindestabstand zwischen zwei Spruengen in Sekunden. */
  jumpMinS: number;
  /** Gleitdauer zum neuen Ziel. */
  glideS: number;
}

/** auto-Punkt: Sprung auf Onsets im Takt, Gleiten 250 ms, Mindestabstand 250 ms. */
export const AUTO_POINT = { jumpSens: 2, jumpMinS: 0.25, glideS: 0.25 } as const;

export interface ShaperOut {
  slew: number;
  onset: boolean;
}

export class Shaper {
  readonly amps = new Float64Array(64);
  readonly focus = new FocusSelector();
  readonly onset = new OnsetDetector();
  readonly wander = new Wander();
  /** Onsets seit reset (Diagnose). */
  onsets = 0;
  /** Spruenge des Punkts seit reset. */
  jumps = 0;
  private sinceJump = Infinity;
  private readonly out: ShaperOut = { slew: 1, onset: false };

  reset(): void {
    this.focus.reset();
    this.onset.reset();
    this.wander.reset();
    this.onsets = 0;
    this.jumps = 0;
    this.sinceJump = Infinity;
  }

  /**
   * Ein Frame mit Signal: amps = Ausgabe des BandProcessors. Schreibt Fokus-Gewichte nach this.amps; der
   * Wander-Punkt liegt in this.wander (nur aktiv bei o.wander). Gibt Slew-Limit und Onset-Flag zurueck.
   */
  step(procAmps: ArrayLike<number>, dt: number, plate: Plate, o: ShaperOpts): ShaperOut {
    this.onset.sensitivity = o.onsetSens;
    const on = this.onset.step(procAmps, dt);
    if (on) this.onsets++;
    this.sinceJump += dt;
    if (on && o.wander && this.onset.flux > o.jumpSens * this.onset.ref && this.sinceJump >= o.jumpMinS) {
      this.sinceJump = 0;
      this.jumps++;
      this.wander.glideS = o.glideS;
      this.wander.retarget(plate.Lx, plate.Ly, 0.3 * Math.min(plate.Lx, plate.Ly));
    }
    this.wander.step(dt);
    this.focus.apply(procAmps, this.amps, o.focus, o.keepK, o.hysteresis);
    this.out.onset = on;
    this.out.slew = this.onset.age < o.onsetS ? o.slewHigh : o.slewLow;
    return this.out;
  }
}
