// Gemeinsame Feldberechnung fuer Idle-Sweep und Audio: Baender (Frequenz, Amplitude) -> Modengewichte
// -> Superposition -> globale Phase (PhaseTracker). Der Idle-Sweep ist ein einzelnes Band.

import type { StageClock } from '../debug/stages';
import type { ReducedField } from '../mobile/field';
import { PhaseTracker } from './phase';
import type { Plate } from './plate';

export const TILT_REF_HZ = 100;

/**
 * q_n = p_n * Summe_b A_b / (wn^2 - wb^2 + i eta wn wb), wn = 2 pi f_n * scale.
 * Die Moden bleiben unveraendert, nur die Plattenfrequenzen werden mit `scale` verschoben.
 * tilt (0..1): Gewicht (f_n/100 Hz)^(2 tilt) gleicht die statische Nachgiebigkeit 1/wn^2 aus (0 = Formel unveraendert).
 */
export function computeQ(
  plate: Plate,
  bandHz: ArrayLike<number>,
  amps: ArrayLike<number>,
  participation: ArrayLike<number>,
  eta: number,
  scale: number,
  qRe: Float64Array,
  qIm: Float64Array,
  tilt = 0,
): void {
  for (let n = 0; n < plate.nModes; n++) {
    const wn = 2 * Math.PI * plate.freqs[n] * scale;
    let sr = 0;
    let si = 0;
    for (let b = 0; b < bandHz.length; b++) {
      const a = amps[b];
      if (a === 0) continue;
      const wb = 2 * Math.PI * bandHz[b];
      const dr = wn * wn - wb * wb;
      const di = eta * wn * wb;
      const d2 = dr * dr + di * di;
      sr += (a * dr) / d2;
      si += (-a * di) / d2;
    }
    // Ausgleich der statischen Nachgiebigkeit 1/wn^2: tiefe Moden sonst um Groessenordnungen staerker
    const comp = tilt === 0 ? 1 : Math.pow(plate.freqs[n] / TILT_REF_HZ, 2 * tilt);
    qRe[n] = participation[n] * sr * comp;
    qIm[n] = participation[n] * si * comp;
  }
}

/**
 * Fokus auf der Modenebene: |q_n| -> |q_n| * (|q_n|/max)^(e-1), die Phase bleibt. Nach der tilt-Normalisierung
 * tragen sonst alle Moden aehnlich bei (N_eff ~ 30); e = 2 bis 3 bringt N_eff auf etwa 11 bis 7.
 */
export function focusModes(qRe: Float64Array, qIm: Float64Array, e: number): void {
  let max = 0;
  for (let n = 0; n < qRe.length; n++) max = Math.max(max, Math.hypot(qRe[n], qIm[n]));
  if (max <= 0) return;
  for (let n = 0; n < qRe.length; n++) {
    const f = Math.pow(Math.hypot(qRe[n], qIm[n]) / max, e - 1);
    qRe[n] *= f;
    qIm[n] *= f;
  }
}

/**
 * Crossfade zweier q-Vektoren: beide auf Norm 1, B auf die Phase von A ausgerichtet, dann (1-m) A + m B.
 * Hat einer keine Energie, gilt der andere. Ergebnis steht in a.
 */
export function mixQ(aRe: Float64Array, aIm: Float64Array, bRe: Float64Array, bIm: Float64Array, m: number): void {
  const n = aRe.length;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    na += aRe[i] ** 2 + aIm[i] ** 2;
    nb += bRe[i] ** 2 + bIm[i] ** 2;
  }
  na = Math.sqrt(na);
  nb = Math.sqrt(nb);
  if (m <= 0 || nb < 1e-300) return;
  if (na < 1e-300) {
    for (let i = 0; i < n; i++) {
      aRe[i] = bRe[i] / nb;
      aIm[i] = bIm[i] / nb;
    }
    return;
  }
  let cr = 0;
  let ci = 0;
  for (let i = 0; i < n; i++) {
    cr += aRe[i] * bRe[i] + aIm[i] * bIm[i];
    ci += aIm[i] * bRe[i] - aRe[i] * bIm[i];
  }
  const cm = Math.hypot(cr, ci);
  const pr = cm > 1e-300 ? cr / cm : 1;
  const pi = cm > 1e-300 ? ci / cm : 0; // Phase von <A,B>: B * e^{i phi} liegt in Phase mit A
  for (let i = 0; i < n; i++) {
    const tr = (bRe[i] * pr - bIm[i] * pi) / nb;
    const ti = (bRe[i] * pi + bIm[i] * pr) / nb;
    aRe[i] = ((1 - m) * aRe[i]) / na + m * tr;
    aIm[i] = ((1 - m) * aIm[i]) / na + m * ti;
  }
}

/** Zweiter Pfad (Peaks): eigene Frequenzen, Gewichte, tilt; Anteil mix 0..1 am Ergebnis. */
export interface AltPath {
  hz: ArrayLike<number>;
  amps: ArrayLike<number>;
  tilt: number;
  mix: number;
}

export class FieldEngine {
  readonly phase = new PhaseTracker();
  private readonly qRe: Float64Array;
  private readonly qIm: Float64Array;
  private readonly bRe: Float64Array;
  private readonly bIm: Float64Array;
  private readonly re: Float32Array;
  private readonly im: Float32Array;

  constructor(readonly plate: Plate) {
    this.qRe = new Float64Array(plate.nModes);
    this.qIm = new Float64Array(plate.nModes);
    this.bRe = new Float64Array(plate.nModes);
    this.bIm = new Float64Array(plate.nModes);
    this.sRe = new Float64Array(plate.nModes);
    this.sIm = new Float64Array(plate.nModes);
    this.re = new Float32Array(plate.nCells);
    this.im = new Float32Array(plate.nCells);
  }

  /** Nur mit Messanzeige gesetzt. */
  clock: StageClock | null = null;

  /** Versuch (?debug=1): nur die ersten Moden summieren. */
  maxModes = Infinity;

  /** Sparsame Feldberechnung, nur im Handy-Layout gesetzt. */
  reduced: ReducedField | null = null;

  /** Slew-Limit: Zustand der normierten q-Form und Statistik (Diagnose). */
  private readonly sRe: Float64Array;
  private readonly sIm: Float64Array;
  private hasState = false;
  slewStats = { frames: 0, clipped: 0, sumDelta: 0, maxDelta: 0 };

  /** Beim Wechsel Idle/Audio oder Eingangswechsel: Phase ohne Glaettung neu setzen. */
  resetPhase(): void {
    this.phase.reset();
    this.hasState = false;
  }

  /**
   * Begrenzt die Aenderung der (auf Norm 1 gebrachten) q-Form pro Frame auf slew*fade*dt.
   * Die globale Phase wird vorher auf den Zustand ausgerichtet, damit sie keine Spruenge erzeugt.
   */
  private limit(slew: number, fade: number, dt: number, tau: number): void {
    const n = this.qRe.length;
    let nt = 0;
    for (let i = 0; i < n; i++) nt += this.qRe[i] ** 2 + this.qIm[i] ** 2;
    nt = Math.sqrt(nt);
    if (nt < 1e-300) return;
    for (let i = 0; i < n; i++) {
      this.qRe[i] /= nt;
      this.qIm[i] /= nt;
    }
    if (!this.hasState) {
      this.sRe.set(this.qRe);
      this.sIm.set(this.qIm);
      this.hasState = true;
    } else {
      let cr = 0;
      let ci = 0;
      for (let i = 0; i < n; i++) {
        cr += this.sRe[i] * this.qRe[i] + this.sIm[i] * this.qIm[i];
        ci += this.sRe[i] * this.qIm[i] - this.sIm[i] * this.qRe[i];
      }
      const cm = Math.hypot(cr, ci);
      const pr = cm > 1e-12 ? cr / cm : 1;
      const pi = cm > 1e-12 ? -ci / cm : 0; // Multiplikation mit conj(c)/|c|
      let d2 = 0;
      for (let i = 0; i < n; i++) {
        const tr = this.qRe[i] * pr - this.qIm[i] * pi;
        const ti = this.qRe[i] * pi + this.qIm[i] * pr;
        this.qRe[i] = tr;
        this.qIm[i] = ti;
        d2 += (tr - this.sRe[i]) ** 2 + (ti - this.sIm[i]) ** 2;
      }
      const d = Math.sqrt(d2);
      const maxStep = slew * fade * dt;
      const f0 = tau > 0 ? 1 - Math.exp(-dt / tau) : 1; // Glaettung der fertigen Modengewichte
      const f = d * f0 > maxStep ? maxStep / d : f0;
      const st = this.slewStats;
      st.frames++;
      st.sumDelta += d;
      st.maxDelta = Math.max(st.maxDelta, d);
      if (f < f0) st.clipped++;
      let ns = 0;
      for (let i = 0; i < n; i++) {
        this.sRe[i] += f * (this.qRe[i] - this.sRe[i]);
        this.sIm[i] += f * (this.qIm[i] - this.sIm[i]);
        ns += this.sRe[i] ** 2 + this.sIm[i] ** 2;
      }
      ns = Math.sqrt(ns) || 1;
      for (let i = 0; i < n; i++) {
        this.sRe[i] /= ns;
        this.sIm[i] /= ns;
      }
    }
    this.qRe.set(this.sRe);
    this.qIm.set(this.sIm);
  }

  update(
    bandHz: ArrayLike<number>,
    amps: ArrayLike<number>,
    participation: ArrayLike<number>,
    eta: number,
    scale: number,
    dt: number,
    out: Float32Array,
    tilt = 0,
    slew = Infinity,
    fade = 1,
    modeFocus = 1,
    qTau = 0,
    alt: AltPath | null = null,
  ): void {
    computeQ(this.plate, bandHz, amps, participation, eta, scale, this.qRe, this.qIm, tilt);
    if (modeFocus !== 1) focusModes(this.qRe, this.qIm, modeFocus);
    if (alt && alt.mix > 0) {
      computeQ(this.plate, alt.hz, alt.amps, participation, eta, scale, this.bRe, this.bIm, alt.tilt);
      if (modeFocus !== 1) focusModes(this.bRe, this.bIm, modeFocus);
      mixQ(this.qRe, this.qIm, this.bRe, this.bIm, alt.mix);
    }
    if (Number.isFinite(slew)) this.limit(slew, fade, dt, qTau);
    this.clock?.lap('weights');
    if (this.reduced?.update(this.qRe, this.qIm, this.phase, out, dt, this.maxModes, this.clock)) {
      if (this.clock) this.clock.runs++;
      return;
    }
    this.plate.superpose(this.qRe, this.qIm, this.re, this.im, this.maxModes);
    this.clock?.lap('sum');
    this.phase.apply(this.re, this.im, out, dt);
    if (this.clock) {
      this.clock.lap('phase');
      this.clock.runs++;
    }
  }
}
