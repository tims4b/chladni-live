// Spektrum -> ca. 64 logarithmische Baender, plus Attack/Release-Glaettung.

export interface Bands {
  /** Bandmitten in Hz (geometrisch). */
  centers: Float64Array;
  /** Bandgrenzen, Laenge n+1. */
  edges: Float64Array;
}

export function makeBands(n: number, fMin: number, fMax: number): Bands {
  const edges = new Float64Array(n + 1);
  const centers = new Float64Array(n);
  for (let i = 0; i <= n; i++) edges[i] = fMin * Math.pow(fMax / fMin, i / n);
  for (let i = 0; i < n; i++) centers[i] = Math.sqrt(edges[i] * edges[i + 1]);
  return { centers, edges };
}

/**
 * Lineare Bandamplituden aus einem dB-Spektrum (Analyser-Bins).
 * Mittlere Leistung der Bins im Band (Spektraldichte, unabhaengig von der Bandbreite);
 * schmaler als ein Bin: linear zwischen den Nachbar-Bins interpoliert.
 */
export function bandAmplitudes(dbSpectrum: ArrayLike<number>, binHz: number, bands: Bands, out: Float64Array): void {
  const nb = dbSpectrum.length;
  const lin = (i: number) => Math.pow(10, Math.max(dbSpectrum[Math.min(Math.max(i, 0), nb - 1)], -200) / 20);
  for (let b = 0; b < out.length; b++) {
    const lo = bands.edges[b] / binHz;
    const hi = bands.edges[b + 1] / binHz;
    const i0 = Math.ceil(lo);
    const i1 = Math.floor(hi);
    if (i1 < i0) {
      const c = bands.centers[b] / binHz;
      const k = Math.floor(c);
      const t = c - k;
      out[b] = lin(k) * (1 - t) + lin(k + 1) * t;
    } else {
      let sum = 0;
      for (let i = i0; i <= i1; i++) {
        const m = lin(i);
        sum += m * m;
      }
      out[b] = Math.sqrt(sum / (i1 - i0 + 1));
    }
  }
}

/** Schneller Attack, langsamer Release (zeitbasiert, Sekunden). */
export function smoothAmps(state: Float64Array, target: ArrayLike<number>, dt: number, tauAttack: number, tauRelease: number): void {
  const up = 1 - Math.exp(-dt / tauAttack);
  const down = 1 - Math.exp(-dt / tauRelease);
  for (let i = 0; i < state.length; i++) {
    state[i] += (target[i] > state[i] ? up : down) * (target[i] - state[i]);
  }
}

/**
 * Musical mapping by design, see docs/VERIFICATION.md.
 *
 * Zuordnung statt Skalierungsfaktor: Das Band mit log-Position u = b/(n-1) wird auf die
 * Modenfrequenz am gebrochenen Modenindex u*(N-1) abgebildet (lineare Interpolation in Hz).
 * So bekommt jede Oktave Musik etwa gleich viele Moden. Ergebnis sind Plattenfrequenzen in Hz.
 */
export function bandPlateFreqs(nBands: number, modeHz: ArrayLike<number>): Float64Array {
  const out = new Float64Array(nBands);
  const last = modeHz.length - 1;
  for (let b = 0; b < nBands; b++) {
    const idx = (nBands > 1 ? b / (nBands - 1) : 0) * last;
    const i0 = Math.min(Math.floor(idx), last - 1);
    const t = idx - i0;
    out[b] = modeHz[i0] * (1 - t) + modeHz[i0 + 1] * t;
  }
  return out;
}
