// Diagnose: Anteil der Bandgruppen (<250 Hz, 250 Hz bis 2 kHz, >2 kHz) an den Modengewichten.

import { computeQ } from '../physics/engine';
import type { Plate } from '../physics/plate';

export const GROUP_LABELS = ['<250 hz', '250-2k hz', '>2k hz'] as const;
export const groupOf = (hz: number) => (hz < 250 ? 0 : hz < 2000 ? 1 : 2);

export interface ShareReport {
  frames: number;
  /** Anteil an der Summe |q_n| (ueber alle Frames gepoolt), pro Gruppe in %. */
  q: number[];
  /** Anteil am Eingangsspektrum (Summe der Bandgewichte), in %. */
  input: number[];
  /** Mittel der Frame-Anteile an |q| (jeder Frame zaehlt gleich), in %. */
  qPerFrame: number[];
  /** Mittlere effektive Zahl aktiver Moden (Summe|q|)^2 / Summe|q|^2. */
  neff: number;
  nModes: number;
}

export class GroupShares {
  private readonly group: Uint8Array;
  private readonly qRe: Float64Array;
  private readonly qIm: Float64Array;
  private readonly masked: Float64Array;
  private sumQ = [0, 0, 0];
  private sumIn = [0, 0, 0];
  private sumFrame = [0, 0, 0];
  private neffSum = 0;
  private frames = 0;

  constructor(
    private readonly plate: Plate,
    bandMusicHz: ArrayLike<number>,
  ) {
    this.group = Uint8Array.from(Array.from(bandMusicHz, groupOf));
    this.qRe = new Float64Array(plate.nModes);
    this.qIm = new Float64Array(plate.nModes);
    this.masked = new Float64Array(bandMusicHz.length);
  }

  reset(): void {
    this.sumQ = [0, 0, 0];
    this.sumIn = [0, 0, 0];
    this.sumFrame = [0, 0, 0];
    this.neffSum = 0;
    this.frames = 0;
  }

  add(bandPlateHz: ArrayLike<number>, amps: ArrayLike<number>, participation: ArrayLike<number>, eta: number, scale: number, tilt = 0): void {
    const gq = [0, 0, 0];
    for (let g = 0; g < 3; g++) {
      for (let b = 0; b < amps.length; b++) {
        this.masked[b] = this.group[b] === g ? amps[b] : 0;
        if (this.group[b] === g) this.sumIn[g] += amps[b];
      }
      computeQ(this.plate, bandPlateHz, this.masked, participation, eta, scale, this.qRe, this.qIm, tilt);
      let s = 0;
      for (let n = 0; n < this.plate.nModes; n++) s += Math.hypot(this.qRe[n], this.qIm[n]);
      gq[g] = s;
    }
    const tot = gq[0] + gq[1] + gq[2];
    if (tot <= 0) return;
    for (let g = 0; g < 3; g++) {
      this.sumQ[g] += gq[g];
      this.sumFrame[g] += gq[g] / tot;
    }
    // effektive Modenzahl aus dem Gesamt-q
    computeQ(this.plate, bandPlateHz, amps, participation, eta, scale, this.qRe, this.qIm, tilt);
    let s1 = 0;
    let s2 = 0;
    for (let n = 0; n < this.plate.nModes; n++) {
      const m = Math.hypot(this.qRe[n], this.qIm[n]);
      s1 += m;
      s2 += m * m;
    }
    if (s2 > 0) this.neffSum += (s1 * s1) / s2;
    this.frames++;
  }

  report(): ShareReport {
    const pct = (a: number[]) => {
      const t = a[0] + a[1] + a[2];
      return a.map((v) => (t > 0 ? (100 * v) / t : 0));
    };
    return {
      frames: this.frames,
      q: pct(this.sumQ),
      input: pct(this.sumIn),
      qPerFrame: this.frames ? this.sumFrame.map((v) => (100 * v) / this.frames) : [0, 0, 0],
      neff: this.frames ? this.neffSum / this.frames : 0,
      nModes: this.plate.nModes,
    };
  }
}

export function formatReport(r: ShareReport): string {
  const f = (a: number[]) => a.map((v, i) => `${GROUP_LABELS[i]} ${v.toFixed(1)}%`).join(' | ');
  return `frames ${r.frames}\n  input spectrum: ${f(r.input)}\n  |q| pooled:     ${f(r.q)}\n  |q| per frame:  ${f(r.qPerFrame)}\n  effective modes: ${r.neff.toFixed(1)} of ${r.nModes}`;
}
