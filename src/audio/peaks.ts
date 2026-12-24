// Modus "peaks": die K stärksten Spektrallinien regen die Platte direkt an (ohne Whitening pro Band).

export interface PeakOpts {
  k: number; // Anzahl Linien
  minOct: number; // Mindestabstand in Oktaven (1/3)
  fMin: number;
  fMax: number;
  /** Mindestabstand der Linie zum lokalen Mittel (dB). */
  promDb: number;
  /** Absolute Rauschschwelle (dB, wie das Analyser-Spektrum). */
  floorDb: number;
  /** Linie muss innerhalb dieser dB unter der staerksten liegen. */
  rangeDb: number;
}

export const DEFAULT_PEAKS: PeakOpts = { k: 6, minOct: 1 / 3, fMin: 40, fMax: 12000, promDb: 6, floorDb: -75, rangeDb: 40 };

export interface Peak {
  f: number; // Hz, parabolisch interpoliert
  amp: number; // lineare Amplitude der Linie
  prom: number; // lineare Prominenz (Amplitude minus lokales Mittel)
}

const lin = (db: number) => Math.pow(10, Math.max(db, -200) / 20);

/** Lokale Maxima ueber Rausch- und Prominenzschwelle, stärkste zuerst, mit Mindestabstand, hoechstens k. */
export function pickPeaks(db: ArrayLike<number>, binHz: number, o: PeakOpts): Peak[] {
  const i0 = Math.max(1, Math.ceil(o.fMin / binHz));
  const i1 = Math.min(db.length - 2, Math.floor(o.fMax / binHz));
  let top = -Infinity;
  for (let i = i0; i <= i1; i++) top = Math.max(top, db[i]);
  const thr = Math.max(o.floorDb, top - o.rangeDb);
  const cand: Peak[] = [];
  for (let i = i0; i <= i1; i++) {
    const m = db[i];
    if (m < thr || !(m > db[i - 1]) || !(m >= db[i + 1])) continue;
    // lokales Mittel (lineare Leistung) im Fenster von etwa +-1/6 Oktave, ohne die Linie selbst (+-1 Bin)
    const w = Math.max(3, Math.round((i * (Math.pow(2, 1 / 6) - 1))));
    let s = 0;
    let c = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(db.length - 1, i + w); j++) {
      if (Math.abs(j - i) <= 1) continue;
      const a = lin(db[j]);
      s += a * a;
      c++;
    }
    const local = c ? Math.sqrt(s / c) : 0;
    const amp = lin(m);
    if (20 * Math.log10(amp / Math.max(local, 1e-12)) < o.promDb) continue;
    // parabolische Interpolation in dB
    const a = db[i - 1];
    const b = m;
    const g = db[i + 1];
    const den = a - 2 * b + g;
    const d = den < 0 ? (0.5 * (a - g)) / den : 0;
    cand.push({ f: (i + Math.max(-0.5, Math.min(0.5, d))) * binHz, amp, prom: Math.max(0, amp - local) });
  }
  cand.sort((x, y) => y.prom - x.prom);
  const out: Peak[] = [];
  for (const p of cand) {
    if (out.length >= o.k) break;
    if (out.every((q) => Math.abs(Math.log2(p.f / q.f)) >= o.minOct)) out.push(p);
  }
  return out;
}

/** Musical mapping by design, see docs/VERIFICATION.md.
 * Musikfrequenz -> Plattenfrequenz: log-Position im Bereich fMin..fMax auf den gebrochenen Modenindex (wie bandPlateFreqs). */
export function peakPlateHz(f: number, modeHz: ArrayLike<number>, fMin = 40, fMax = 12000): number {
  const last = modeHz.length - 1;
  const u = Math.min(1, Math.max(0, Math.log(f / fMin) / Math.log(fMax / fMin)));
  const idx = u * last;
  const i0 = Math.min(Math.floor(idx), last - 1);
  const t = idx - i0;
  return modeHz[i0] * (1 - t) + modeHz[i0 + 1] * t;
}

export interface PeakTrackerOpts {
  tauAttack: number;
  tauRelease: number;
  tauNorm: number; // langsame globale Pegelnormierung
  gamma: number;
  matchOct: number; // Zuordnung neuer Linien zu bestehenden Spuren
}

export const DEFAULT_TRACKER: PeakTrackerOpts = { tauAttack: 0.04, tauRelease: 0.1, tauNorm: 3, gamma: 0.5, matchOct: 1 / 6 };

interface Track {
  f: number;
  amp: number; // geglaettetes Gewicht
  target: number;
}

/**
 * Verfolgt Linien ueber Frames: neue Linien blenden mit Attack ein, verschwundene mit Release aus.
 * Gewichte = Prominenz / langsamer globaler Pegel, komprimiert mit gamma.
 */
export class PeakTracker {
  readonly maxTracks: number;
  readonly hz: Float64Array;
  readonly amps: Float64Array;
  private tracks: Track[] = [];
  private level = 0;
  private frames = 0;

  constructor(
    maxTracks = 32,
    public opts: PeakTrackerOpts = { ...DEFAULT_TRACKER },
  ) {
    this.maxTracks = maxTracks;
    this.hz = new Float64Array(maxTracks).fill(1);
    this.amps = new Float64Array(maxTracks);
  }

  reset(): void {
    this.tracks = [];
    this.level = 0;
    this.frames = 0;
    this.amps.fill(0);
  }

  get active(): number {
    return this.tracks.length;
  }

  /** Plattenfrequenzen der Spuren (Musik-Hz -> Modenindex wie bei den Baendern). */
  plateHz(modeHz: ArrayLike<number>, out: Float64Array): void {
    for (let i = 0; i < this.hz.length; i++) out[i] = this.amps[i] === 0 ? 1 : peakPlateHz(this.hz[i], modeHz);
  }

  /** Ein Frame. peaks: Ergebnis von pickPeaks. Schreibt hz (Musik-Hz) und amps (Gewichte), Rest 0. Gibt Summe der Gewichte zurueck. */
  step(peaks: Peak[], dt: number): number {
    const o = this.opts;
    // slow level: running mean of the strongest prominence (frozen without peaks)
    if (peaks.length) {
      const m = peaks.reduce((a, p) => Math.max(a, p.prom), 0);
      const a = this.frames === 0 ? 1 : 1 - Math.exp(-dt / o.tauNorm);
      this.level = this.frames === 0 ? m : this.level + a * (m - this.level);
      this.frames++;
    }
    const level = Math.max(this.level, 1e-6);
    for (const t of this.tracks) t.target = 0;
    for (const p of peaks) {
      let best: Track | null = null;
      let bd = o.matchOct;
      for (const t of this.tracks) {
        const d = Math.abs(Math.log2(p.f / t.f));
        if (d < bd && t.target === 0) {
          bd = d;
          best = t;
        }
      }
      const w = Math.pow(Math.min(p.prom / level, 4), o.gamma);
      if (best && best.target === 0) {
        best.f = p.f;
        best.target = w;
      } else if (this.tracks.length < this.maxTracks) this.tracks.push({ f: p.f, amp: 0, target: w });
    }
    const up = 1 - Math.exp(-dt / o.tauAttack);
    const down = 1 - Math.exp(-dt / o.tauRelease);
    for (const t of this.tracks) t.amp += (t.target > t.amp ? up : down) * (t.target - t.amp);
    this.tracks = this.tracks.filter((t) => t.target > 0 || t.amp > 0.02);
    this.hz.fill(1);
    this.amps.fill(0);
    let sum = 0;
    this.tracks.forEach((t, i) => {
      this.hz[i] = t.f;
      this.amps[i] = t.amp;
      sum += t.amp;
    });
    return sum;
  }
}
