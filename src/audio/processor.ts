// Bandamplituden -> Gewichte: Attack/Release, Normalisierung auf den langsamen Mittelwert pro Band,
// Kompression, Stille-Gate. Reine Logik ohne Web Audio (auch offline nutzbar).

import { smoothAmps } from './bands';
import { FocusSelector } from './shaper';
import { TUNING } from './tuning';

export interface ProcOpts {
  tauAttack: number; // s
  tauRelease: number; // s
  tauNorm: number; // s, Zeitkonstante des laufenden Mittelwerts pro Band
  floorDb: number; // dB (Analyser-Skala), Untergrenze fuer den Mittelwert
  baseline: number; // Anteil des Mittelwerts, der abgezogen wird (0 = reine Division, 1 = nur Ueberschuss ueber den Mittelwert)
  gamma: number; // Kompressionsexponent (1 = linear, 0.5 = Wurzel)
  gateDb: number; // dB, darunter gilt Stille
  gateHystDb: number; // dB, Hysterese: Stille beginnt erst bei gateDb minus diesem Wert
  relFloor: number; // Untergrenze des Teilers relativ zum Gesamtmittelwert (0 = aus)
  maxGainDb: number; // dB, Obergrenze der Normalisierungs-Verstaerkung (Infinity = aus)
  fadeS: number; // s, Einblenden nach der Stille
  holdDb: number; // dB: ein Signal mit staerkster Linie darueber und deutlichem Gewicht gilt immer als aktiv (gehaltener Ton, Whitening rechnet ihn auf Verhaeltnis 1)
  minActivity: number; // Mittel der Gewichte ueber alle Baender, darunter zaehlt es als Stille (Muster ist skaleninvariant: Rauschen sonst voller Kontrast)
  normalize: boolean; // false = alte Pipeline (lineare Amplitude)
  /**
   * Whitening-Staerke 0..1 (interne Konstante): Teiler = (Mittel des Bands)^w * (typischer Pegel)^(1-w).
   * 1 = jedes Band auf seinen eigenen Mittelwert, 0 = nur Pegelnormierung, die Spektralform bleibt.
   */
  whiten: number;
}

export const DEFAULT_PROC: ProcOpts = {
  tauAttack: 0.04,
  tauRelease: 0.1,
  tauNorm: 3,
  floorDb: -70,
  baseline: 0.5,
  gamma: 0.5,
  gateDb: -80,
  gateHystDb: 6,
  relFloor: 0.1,
  maxGainDb: 20,
  fadeS: 0.15,
  holdDb: -55,
  minActivity: 0.05,
  normalize: true,
  whiten: TUNING.whiten,
};

/** Zustandsloser Fokus (ohne Hysterese), siehe FocusSelector in shaper.ts. */
export function applyFocus(amps: ArrayLike<number>, out: Float64Array, exponent: number, keepK: number): void {
  new FocusSelector().apply(amps, out, exponent, keepK, 1);
}

export class BandProcessor {
  readonly sm: Float64Array;
  readonly mean: Float64Array;
  /** Ausgabe: Gewichte pro Band. */
  readonly amps: Float64Array;
  /** Verstaerkung (Teiler-Kehrwert, begrenzt) pro Band, nur zur Diagnose. */
  readonly gain: Float64Array;
  opts: ProcOpts;
  /** 0..1, Einblenden nach der Stille. */
  fade = 1;
  /** Stille-Zustand (mit Hysterese). */
  silent = true;
  /** Gate offen und genug Aktivitaet: Muster wird aktualisiert. */
  live = false;
  private primed = false;

  constructor(n: number, opts: Partial<ProcOpts> = {}) {
    this.sm = new Float64Array(n);
    this.mean = new Float64Array(n);
    this.amps = new Float64Array(n);
    this.gain = new Float64Array(n);
    this.opts = { ...DEFAULT_PROC, ...opts };
  }

  reset(): void {
    this.sm.fill(0);
    this.mean.fill(0);
    this.amps.fill(0);
    this.gain.fill(0);
    this.primed = false;
    this.silent = true;
    this.live = false;
    this.fade = this.opts.fadeS > 0 ? 0 : 1;
  }

  /** target: lineare Bandamplituden des aktuellen Frames. Gibt zurueck, ob Signal anliegt. */
  step(target: ArrayLike<number>, dt: number): boolean {
    const o = this.opts;
    const floor = Math.pow(10, o.floorDb / 20);
    const maxGain = Math.pow(10, o.maxGainDb / 20);
    // Absolute Untergrenze: unter dem Rauschboden zaehlt ein Band als null; das Gate liegt nie darunter
    const gateOpen = Math.max(Math.pow(10, o.gateDb / 20), floor);
    const gateClose = gateOpen * Math.pow(10, -o.gateHystDb / 20);
    smoothAmps(this.sm, target, dt, o.tauAttack, o.tauRelease);
    let max = 0;
    for (let i = 0; i < this.sm.length; i++) if (this.sm[i] > max) max = this.sm[i];
    this.silent = this.silent ? !(max > gateOpen) : max < gateClose;
    const signal = !this.silent;

    if (!o.normalize) {
      this.amps.set(this.sm);
      return signal;
    }
    if (!signal) {
      // Stille: laufende Mittelwerte einfrieren, Muster bleibt stehen
      this.gain.fill(0);
      this.live = false;
      return false;
    }
    if (!this.primed) {
      for (let i = 0; i < this.mean.length; i++) this.mean[i] = Math.max(this.sm[i], floor);
      this.primed = true;
    }
    const k = 1 - Math.exp(-Math.max(0, dt) / o.tauNorm);
    let g = 0;
    let g2 = 0;
    for (let i = 0; i < this.mean.length; i++) {
      this.mean[i] += k * (this.sm[i] - this.mean[i]);
      g += this.mean[i];
      g2 += this.mean[i] * this.mean[i];
    }
    // typischer Pegel: pegelgewichtetes Mittel der Bandmittel (leere Baender zaehlen nicht mit)
    const typical = Math.max(g > 0 ? g2 / g : 0, floor);
    const rel = (o.relFloor * g) / this.mean.length; // Untergrenze relativ zum Gesamtmittelwert
    let sum = 0;
    let maxAmp = 0;
    for (let i = 0; i < this.sm.length; i++) {
      const own = Math.max(this.mean[i], floor, rel);
      const denom = o.whiten === 1 ? own : Math.pow(own, o.whiten) * Math.pow(typical, 1 - o.whiten);
      const ratio = this.sm[i] < floor ? 0 : Math.min(this.sm[i] / denom, maxGain);
      this.gain[i] = this.sm[i] < floor ? 0 : Math.min(1 / denom, maxGain / Math.max(this.sm[i], 1e-12));
      this.amps[i] = Math.pow(Math.max(ratio - o.baseline, 0), o.gamma);
      sum += this.amps[i];
      if (this.amps[i] > maxAmp) maxAmp = this.amps[i];
    }
    // zu wenig Aktivitaet (alles unter dem eigenen Mittelwert oder nur Rauschen): Muster bleibt
    // Gehaltener Ton: stationaere Signale werden vom Whitening auf Verhaeltnis 1 gezogen, ihr Gewicht liegt dann in
    // wenigen Baendern (Mittel unter minActivity). Absoluter Pegel (vor dem Whitening) und deutliches Gewicht halten das Muster aktiv.
    const held = max > Math.pow(10, o.holdDb / 20) && maxAmp > 0.35;
    const live = sum > 0 && (sum / this.amps.length > o.minActivity || held);
    if (live && !this.live) this.fade = o.fadeS > 0 ? 0 : 1;
    if (live && this.fade < 1) this.fade = Math.min(1, this.fade + (o.fadeS > 0 ? dt / o.fadeS : 1));
    this.live = live;
    return live;
  }
}
