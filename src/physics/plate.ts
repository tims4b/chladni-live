// Kirchhoff-Platte als Modensuperposition auf dem vorberechneten 101x101-Raster.
// Port von chladnitype/chladni/response.py (forced_response), mit globaler Phase
// ueber argmax|w| auf dem Raster (nicht ueber die Freiheitsgrade).

export interface Scene {
  n_modes: number;
  grid: { nx: number; ny: number };
  plate: { Lx: number; Ly: number };
  frequencies_hz: number[];
  scale: number;
  default_eta: number;
  dtype: string;
  layout: string;
}

export type Point = readonly [x: number, y: number]; // Meter, y=0 unten

export class Plate {
  readonly nModes: number;
  readonly nx: number;
  readonly ny: number;
  readonly nCells: number;
  readonly Lx: number;
  readonly Ly: number;
  readonly defaultEta: number;
  /** Eigenfrequenzen in Hz (unskaliert). */
  readonly freqs: Float64Array;
  /** Modenfelder [mode][row*nx+col], row 0 = oben (y = Ly). Echte Einheiten (int16/scale). */
  readonly modes: Float32Array[];

  constructor(scene: Scene, bin: ArrayBuffer) {
    if (scene.dtype !== 'int16-le') throw new Error(`unsupported dtype ${scene.dtype}`);
    this.nModes = scene.n_modes;
    this.nx = scene.grid.nx;
    this.ny = scene.grid.ny;
    this.nCells = this.nx * this.ny;
    this.Lx = scene.plate.Lx;
    this.Ly = scene.plate.Ly;
    this.defaultEta = scene.default_eta;
    this.freqs = Float64Array.from(scene.frequencies_hz);
    if (this.freqs.length !== this.nModes) throw new Error('frequency count mismatch');
    if (bin.byteLength !== this.nModes * this.nCells * 2) {
      throw new Error(`modes.bin size ${bin.byteLength}, expected ${this.nModes * this.nCells * 2}`);
    }
    const dv = new DataView(bin); // explizit little-endian, unabhaengig von der Host-Endianness
    this.modes = [];
    for (let n = 0; n < this.nModes; n++) {
      const f = new Float32Array(this.nCells);
      const base = n * this.nCells * 2;
      for (let i = 0; i < this.nCells; i++) f[i] = dv.getInt16(base + i * 2, true) / scene.scale;
      this.modes.push(f);
    }
  }

  /** Modenwert an (x,y) in Metern per bilinearer Interpolation. */
  modeValueAt(n: number, x: number, y: number): number {
    const fc = Math.min(Math.max((x / this.Lx) * (this.nx - 1), 0), this.nx - 1);
    const fr = Math.min(Math.max((1 - y / this.Ly) * (this.ny - 1), 0), this.ny - 1);
    const c0 = Math.min(Math.floor(fc), this.nx - 2);
    const r0 = Math.min(Math.floor(fr), this.ny - 2);
    const tc = fc - c0;
    const tr = fr - r0;
    const m = this.modes[n];
    const i = r0 * this.nx + c0;
    return (
      m[i] * (1 - tc) * (1 - tr) +
      m[i + 1] * tc * (1 - tr) +
      m[i + this.nx] * (1 - tc) * tr +
      m[i + this.nx + 1] * tc * tr
    );
  }

  /** p_n = Summe phi_n(x_e). Ohne Punkte: Breitband, alle Moden gleich (1). */
  participation(points: readonly Point[], out: Float64Array = new Float64Array(this.nModes)): Float64Array {
    if (points.length === 0) {
      out.fill(1);
      return out;
    }
    for (let n = 0; n < this.nModes; n++) {
      let s = 0;
      for (const [x, y] of points) s += this.modeValueAt(n, x, y);
      out[n] = s;
    }
    return out;
  }

  /** Arbeitsliste fuer superpose: Moden mit Gewicht. */
  private active: Int32Array | null = null;

  /**
   * w = Summe q_n phi_n (komplex), ohne Phasenrotation. count: nur die ersten Moden.
   * Vier Moden je Durchlauf sparen Speicherzugriffe (deutlich ohne JIT-Compiler). Math.fround rundet nach
   * jedem Schritt wie das Speichern im Float32Array, das Ergebnis ist bitgleich zur Schleife je Mode.
   */
  superpose(
    qRe: ArrayLike<number>,
    qIm: ArrayLike<number>,
    re: Float32Array,
    im: Float32Array,
    count = this.nModes,
  ): void {
    re.fill(0);
    im.fill(0);
    const active = (this.active ??= new Int32Array(this.nModes));
    let k = 0;
    for (let n = 0, end = Math.min(count, this.nModes); n < end; n++) if (qRe[n] !== 0 || qIm[n] !== 0) active[k++] = n;
    const f = Math.fround;
    const cells = this.nCells;
    let j = 0;
    for (; j + 4 <= k; j += 4) {
      const n0 = active[j];
      const n1 = active[j + 1];
      const n2 = active[j + 2];
      const n3 = active[j + 3];
      const a0 = qRe[n0];
      const a1 = qRe[n1];
      const a2 = qRe[n2];
      const a3 = qRe[n3];
      const b0 = qIm[n0];
      const b1 = qIm[n1];
      const b2 = qIm[n2];
      const b3 = qIm[n3];
      const m0 = this.modes[n0];
      const m1 = this.modes[n1];
      const m2 = this.modes[n2];
      const m3 = this.modes[n3];
      for (let i = 0; i < cells; i++) {
        const x = m0[i];
        const y = m1[i];
        const z = m2[i];
        const w = m3[i];
        re[i] = f(f(f(re[i] + a0 * x) + a1 * y) + a2 * z) + a3 * w;
        im[i] = f(f(f(im[i] + b0 * x) + b1 * y) + b2 * z) + b3 * w;
      }
    }
    for (; j < k; j++) {
      const n = active[j];
      const a = qRe[n];
      const b = qIm[n];
      const m = this.modes[n];
      for (let i = 0; i < cells; i++) {
        re[i] += a * m[i];
        im[i] += b * m[i];
      }
    }
  }

  /**
   * Feld aus komplexen Modengewichten q_n mit der argmax-Phasenkonvention (Referenz/Tests):
   * globale Phase ueber argmax|w| auf dem Raster herausrotieren, Realteil nach `out`.
   */
  fieldFromQ(
    qRe: ArrayLike<number>,
    qIm: ArrayLike<number>,
    out: Float32Array,
    re = new Float32Array(this.nCells),
    im = new Float32Array(this.nCells),
  ): Float32Array {
    this.superpose(qRe, qIm, re, im);
    let k = 0;
    let best = -1;
    for (let i = 0; i < this.nCells; i++) {
      const a2 = re[i] * re[i] + im[i] * im[i];
      if (a2 > best) {
        best = a2;
        k = i;
      }
    }
    if (best > 0) {
      const r = Math.sqrt(best);
      const c = re[k] / r; // exp(-i angle) = (c - i s)
      const s = im[k] / r;
      for (let i = 0; i < this.nCells; i++) out[i] = re[i] * c + im[i] * s; // Re(w * (c - i s))
    } else {
      out.fill(0);
    }
    return out;
  }

  /** forced_response: q_n = p_n / (w_n^2 - w^2 + i eta w_n w), freq in Hz. */
  forcedResponse(
    freqHz: number,
    participation: ArrayLike<number>,
    eta: number,
    out = new Float32Array(this.nCells),
  ): Float32Array {
    const w = 2 * Math.PI * freqHz;
    const qRe = new Float64Array(this.nModes);
    const qIm = new Float64Array(this.nModes);
    for (let n = 0; n < this.nModes; n++) {
      const wn = 2 * Math.PI * this.freqs[n];
      const dr = wn * wn - w * w;
      const di = eta * wn * w;
      const d2 = dr * dr + di * di;
      qRe[n] = (participation[n] * dr) / d2;
      qIm[n] = (-participation[n] * di) / d2;
    }
    return this.fieldFromQ(qRe, qIm, out);
  }
}

export async function loadPlate(base = `${import.meta.env.BASE_URL}data/`): Promise<Plate> {
  const [sceneRes, binRes] = await Promise.all([fetch(`${base}scene.json`), fetch(`${base}modes.bin`)]);
  if (!sceneRes.ok || !binRes.ok) throw new Error('could not load plate data');
  return new Plate((await sceneRes.json()) as Scene, await binRes.arrayBuffer());
}
