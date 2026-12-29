// Sparsame Feldberechnung fuer Handys. Desktop und Referenz nutzen sie nie (siehe useReducedField).
//
// 1. Die globale Phase haengt nur von Summe w^2 und Summe |w|^2 ueber das Raster ab. Beides folgt exakt aus den
//    Modengewichten und der Tabelle G[n][m] = Summe phi_n phi_m, die je Platte einmal entsteht.
// 2. Steht die Phase vorher fest, genuegt ein reelles Feld: Re(w exp(-i theta)) = Summe (qRe c + qIm s) phi_n.
// 3. Summiert wird nur jeder zweite Punkt in beide Richtungen, dazwischen kubisch interpoliert.

import type { StageClock } from '../debug/stages';
import type { PhaseTracker } from '../physics/phase';
import type { Plate } from '../physics/plate';

/** Nur Handy-Layout. Mit ?debug=1 erzwingt ?fast=0 den vollen und ?fast=1 den sparsamen Weg. */
export function useReducedField(mobile: boolean, debugOn: boolean, fast: string | null): boolean {
  if (debugOn && fast === '0') return false;
  if (debugOn && fast === '1') return true;
  return mobile;
}

/** So viele Eintraege der Tabelle entstehen je Aufruf, damit beim Start kein Bild haengt. */
const PAIRS_PER_CALL = 16;

/**
 * Kubische Zwischenwerte auf einer Reihe: die Stuetzstellen stehen bei start, start + 2*stride, ...
 * (count Stueck, mindestens 4), die Werte dazwischen werden gesetzt. Am Rand einseitig.
 */
function fillBetween(a: Float32Array, start: number, stride: number, count: number): void {
  const s = 2 * stride;
  let i = start;
  a[i + stride] = (5 * a[i] + 15 * a[i + s] - 5 * a[i + 2 * s] + a[i + 3 * s]) / 16;
  for (let k = 1; k < count - 2; k++) {
    i += s;
    a[i + stride] = (9 * (a[i] + a[i + s]) - a[i - s] - a[i + 2 * s]) / 16;
  }
  i += s;
  a[i + stride] = (a[i - 2 * s] - 5 * a[i - s] + 15 * a[i] + 5 * a[i + s]) / 16;
}

export class ReducedField {
  private readonly cx: number;
  private readonly cy: number;
  /** Modenwerte an jedem zweiten Punkt. */
  private readonly coarse: Float32Array[];
  private readonly sum: Float32Array;
  private readonly gram: Float64Array;
  /** Naechster noch fehlender Eintrag (n, m) der Tabelle, m >= n. */
  private n = 0;
  private m = 0;

  constructor(private readonly plate: Plate) {
    const { nx, ny, nModes } = plate;
    if (nx % 2 !== 1 || ny % 2 !== 1 || nx < 7 || ny < 7) throw new Error('grid size not supported');
    this.cx = (nx + 1) / 2;
    this.cy = (ny + 1) / 2;
    this.coarse = plate.modes.map((mode) => {
      const out = new Float32Array(this.cx * this.cy);
      for (let y = 0; y < this.cy; y++) for (let x = 0; x < this.cx; x++) out[y * this.cx + x] = mode[2 * y * nx + 2 * x];
      return out;
    });
    this.sum = new Float32Array(this.cx * this.cy);
    this.gram = new Float64Array(nModes * nModes);
  }

  /** Arbeitet an der Tabelle weiter. true, sobald sie vollstaendig ist. */
  prepare(pairs = PAIRS_PER_CALL): boolean {
    const { nModes, nCells, modes } = this.plate;
    for (; pairs > 0 && this.n < nModes; pairs--) {
      const a = modes[this.n];
      const b = modes[this.m];
      let s = 0;
      for (let i = 0; i < nCells; i++) s += a[i] * b[i];
      this.gram[this.n * nModes + this.m] = this.gram[this.m * nModes + this.n] = s;
      if (++this.m === nModes) this.m = ++this.n;
    }
    return this.n === nModes;
  }

  /**
   * Schreibt das gedrehte reelle Feld nach out. false: noch nicht moeglich (Tabelle unfertig oder
   * Phase beim Start unbestimmt), dann rechnet der Aufrufer auf dem vollen Weg.
   */
  update(qRe: Float64Array, qIm: Float64Array, phase: PhaseTracker, out: Float32Array, dt: number, count: number, clock: StageClock | null): boolean {
    if (!this.prepare()) return false;
    const nModes = this.plate.nModes;
    const used = Math.min(count, nModes);
    const gram = this.gram;
    let sr = 0;
    let si = 0;
    let e = 0;
    for (let n = 0; n < used; n++) {
      let gr = 0;
      let gi = 0;
      for (let m = 0; m < used; m++) {
        const g = gram[n * nModes + m];
        gr += g * qRe[m];
        gi += g * qIm[m];
      }
      sr += qRe[n] * gr - qIm[n] * gi;
      si += qRe[n] * gi + qIm[n] * gr;
      e += qRe[n] * gr + qIm[n] * gi;
    }
    const theta = phase.applySums(sr, si, e, dt);
    if (theta === null) return false;
    clock?.lap('phase');
    this.superpose(qRe, qIm, theta, used);
    this.upsample(out);
    clock?.lap('sum');
    return true;
  }

  private superpose(qRe: Float64Array, qIm: Float64Array, theta: number, used: number): void {
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const sum = this.sum;
    const len = sum.length;
    sum.fill(0);
    let n = 0;
    for (; n + 4 <= used; n += 4) {
      const a0 = qRe[n] * c + qIm[n] * s;
      const a1 = qRe[n + 1] * c + qIm[n + 1] * s;
      const a2 = qRe[n + 2] * c + qIm[n + 2] * s;
      const a3 = qRe[n + 3] * c + qIm[n + 3] * s;
      const m0 = this.coarse[n];
      const m1 = this.coarse[n + 1];
      const m2 = this.coarse[n + 2];
      const m3 = this.coarse[n + 3];
      for (let i = 0; i < len; i++) sum[i] += a0 * m0[i] + a1 * m1[i] + a2 * m2[i] + a3 * m3[i];
    }
    for (; n < used; n++) {
      const a = qRe[n] * c + qIm[n] * s;
      const m = this.coarse[n];
      for (let i = 0; i < len; i++) sum[i] += a * m[i];
    }
  }

  /** Grobes Raster auf das volle: erst die Stuetzstellen, dann die Zeilen, dann die Spalten dazwischen. */
  private upsample(out: Float32Array): void {
    const { nx } = this.plate;
    const { cx, cy, sum } = this;
    for (let y = 0; y < cy; y++) {
      const row = 2 * y * nx;
      for (let x = 0; x < cx; x++) out[row + 2 * x] = sum[y * cx + x];
      fillBetween(out, row, 1, cx);
    }
    for (let x = 0; x < nx; x++) fillBetween(out, x, nx, cy);
  }
}

const perPlate = new WeakMap<Plate, ReducedField>();

/** Die sparsame Berechnung zu einer Platte, beim ersten Gebrauch angelegt. */
export function reducedFor(plate: Plate): ReducedField {
  let r = perPlate.get(plate);
  if (!r) perPlate.set(plate, (r = new ReducedField(plate)));
  return r;
}
