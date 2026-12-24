// Verlaesslichkeits-Test fuer Einzelfrequenzen: Bibliothek (physikalische Referenz, App-Pipeline offline, Metriken,
// Selbsttest). Importiert den Code der App (src/physics, src/audio, src/render), keine Nachimplementierung.
// Aendert nichts an App, Solver oder Moden. Aufruf siehe scripts/tone-check.ts.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { bandAmplitudes, bandPlateFreqs, makeBands } from '../src/audio/bands';
import { DEFAULT_PEAKS, PeakTracker, pickPeaks, peakPlateHz } from '../src/audio/peaks';
import { BandProcessor, DEFAULT_PROC } from '../src/audio/processor';
import { AUTO_POINT, Shaper, type ShaperOpts } from '../src/audio/shaper';
import { TUNING } from '../src/audio/tuning';
import { Exciter, FIXED_DEFAULT } from '../src/input/exciter';
import { FieldEngine, computeQ } from '../src/physics/engine';
import { PhaseTracker } from '../src/physics/phase';
import { Plate, type Scene } from '../src/physics/plate';
import { brightness, maxAbs, NODE_WIDTH } from '../src/render/brightness';
import { makeFft } from './fft';

export { NODE_WIDTH };
/** Abtastrate des Browsers (AudioContext im Headless-Chrome mit gefaelschtem Eingang, bei der Messung festgestellt). */
export const SR = Number(process.env.SR ?? 44100);
export const FPS = 60;
export const DT = 1 / FPS;
/** Einschwingzeit vor dem Bild. */
export const SETTLE_S = 6;
export const AMPLITUDE = 0.3;
/** Dämpfung der Referenz wie im Idle-Sweep (plate.defaultEta); die App im Audiopfad nutzt 0.05 (params.eta). */
export const ETA_IDLE = 0.02;
export const ETA_AUDIO = 0.05;
export const CHARACTER = 0.25;

/** Exciter points in plate coordinates: u to the right, v upwards, origin at the lower left corner, both 0..1.
 *  A is the default fixed point of the app itself (imported, so the check cannot drift away from the app). */
export const POINTS: { readonly A: readonly [number, number]; readonly B: readonly [number, number] } = { A: FIXED_DEFAULT, B: [0.7, 0.3] };
export type PointName = keyof typeof POINTS;

export function loadPlate(dir: string, name: string): Plate {
  const scene = JSON.parse(readFileSync(`${dir}/scene-${name}.json`, 'utf8')) as Scene;
  const bin = readFileSync(`${dir}/modes-${name}.bin`);
  return new Plate(scene, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
}

/** Teilnahme p_n eines Punktes (u rechts, v oben, normiert), auf RMS 1 wie in Exciter.participation. */
export function participationAt(plate: Plate, uv: readonly [number, number]): Float64Array {
  const p = plate.participation([[uv[0] * plate.Lx, uv[1] * plate.Ly]]);
  const rms = Math.sqrt(p.reduce((s, v) => s + v * v, 0) / p.length);
  if (rms > 1e-300) for (let i = 0; i < p.length; i++) p[i] /= rms;
  return p;
}

export const mean = (a: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return a.length ? s / a.length : 0;
};

/** Pearson-Korrelation (0, wenn eines der Felder konstant ist). */
export function pearson(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const ma = mean(a);
  const mb = mean(b);
  let c = 0;
  let va = 0;
  let vb = 0;
  for (let i = 0; i < a.length; i++) {
    c += (a[i] - ma) * (b[i] - mb);
    va += (a[i] - ma) ** 2;
    vb += (b[i] - mb) ** 2;
  }
  return va > 1e-300 && vb > 1e-300 ? c / Math.sqrt(va * vb) : 0;
}

/** Helligkeitsfeld der Darstellung: exp(-(|w| / (NODE_WIDTH wmax))^2) je Rasterpunkt. */
export function brightnessField(field: ArrayLike<number>): Float64Array {
  const mx = maxAbs(field);
  return Float64Array.from({ length: field.length }, (_, i) => brightness(Math.abs(field[i]), mx));
}

export interface Dominant {
  mode: number; // 1-basiert
  share: number; // Anteil an sum |q|^2
}
export function dominant(qRe: ArrayLike<number>, qIm: ArrayLike<number>, k = 3): Dominant[] {
  const e = Array.from({ length: qRe.length }, (_, n) => qRe[n] ** 2 + qIm[n] ** 2);
  const sum = e.reduce((s, v) => s + v, 0);
  if (sum <= 0) return [];
  return e
    .map((v, n) => ({ mode: n + 1, share: v / sum }))
    .sort((a, b) => b.share - a.share || a.mode - b.mode)
    .slice(0, k);
}

export interface Reference {
  /** Feld mit der Phasenwahl der App (PhaseTracker, erster Frame), Rasterwerte. */
  field: Float32Array;
  top: Dominant[];
}

/**
 * Physikalische Referenz bei Frequenz f (echte Eigenfrequenzen in Hz, kein Mapping, kein Tilt): stationaere
 * erzwungene Antwort q_n = p_n / (w_n^2 - w^2 + i eta w_n w) (computeQ mit einem Band, Amplitude 1, Skalierung 1),
 * w = Summe q_n phi_n, Phase wie die Darstellung der App (PhaseTracker.apply).
 */
export function referenceField(plate: Plate, f: number, part: ArrayLike<number>, eta: number): Reference {
  const N = plate.nModes;
  const qRe = new Float64Array(N);
  const qIm = new Float64Array(N);
  computeQ(plate, [f], [1], part, eta, 1, qRe, qIm, 0);
  const re = new Float32Array(plate.nCells);
  const im = new Float32Array(plate.nCells);
  plate.superpose(qRe, qIm, re, im);
  const field = new Float32Array(plate.nCells);
  new PhaseTracker().apply(re, im, field, DT);
  return { field, top: dominant(qRe, qIm) };
}

export interface AppResult {
  field: Float32Array;
  top: Dominant[];
  /** Das Gate war offen und das Muster wurde aktualisiert. */
  live: boolean;
}

const bands = makeBands(64, 40, Math.min(12000, SR * 0.45));
const fft = makeFft(4096);
const dbBuf = new Float32Array(2048);

/** Sinus der Frequenz f, Amplitude AMPLITUDE, ab Sample 0 (hartes Einsetzen wie in der WAV-Datei fuer den Browser). */
export function sine(f: number, seconds: number): Float32Array {
  const x = new Float32Array(Math.ceil(seconds * SR));
  for (let i = 0; i < x.length; i++) x[i] = AMPLITUDE * Math.sin((2 * Math.PI * f * i) / SR);
  return x;
}

/**
 * Die App-Pipeline offline wie die Audio-Schleife in main.ts: FFT 4096 -> 64 Baender -> BandProcessor (Whitening,
 * Kompression, Gate) -> Shaper -> Peaks-Pfad (character 0.25) -> FieldEngine (Mapping, Tilt, Dämpfung 0.05,
 * Glaettung, PhaseTracker). Rendert den letzten Frame nach SETTLE_S.
 */
export function appField(plate: Plate, f: number, part: Float64Array, seconds = SETTLE_S): AppResult {
  const N = plate.nModes;
  const x = sine(f, seconds);
  const plateHz = bandPlateFreqs(64, plate.freqs);
  const target = new Float64Array(64);
  const pr = new BandProcessor(64, { whiten: TUNING.whiten });
  const sh = new Shaper();
  const so: ShaperOpts = { focus: 1, keepK: 64, hysteresis: 0.7, slewHigh: 20, slewLow: 1, onsetS: 0.15, onsetSens: 2, wander: false, ...AUTO_POINT };
  const eng = new FieldEngine(plate);
  const field = new Float32Array(plate.nCells);
  const tracker = new PeakTracker();
  const peakHz = new Float64Array(tracker.maxTracks);
  let live = false;
  const frames = Math.round(seconds * FPS);
  for (let k = 0; k < frames; k++) {
    fft(x, Math.round(((k + 1) * SR) / FPS), dbBuf);
    bandAmplitudes(dbBuf, SR / 4096, bands, target);
    live = pr.step(target, DT);
    if (!live) continue;
    const r = sh.step(pr.amps, DT, plate, so);
    tracker.opts.tauAttack = DEFAULT_PROC.tauAttack;
    tracker.opts.tauRelease = DEFAULT_PROC.tauRelease;
    tracker.opts.tauNorm = DEFAULT_PROC.tauNorm;
    tracker.opts.gamma = DEFAULT_PROC.gamma;
    tracker.step(pickPeaks(dbBuf, SR / 4096, { ...DEFAULT_PEAKS, k: 6, floorDb: DEFAULT_PROC.floorDb - 5 }), DT);
    tracker.plateHz(plate.freqs, peakHz);
    const alt = { hz: peakHz, amps: tracker.amps, tilt: 0.25, mix: CHARACTER };
    eng.update(plateHz, sh.amps, part, ETA_AUDIO, 1, DT, field, TUNING.tilt, r.slew, pr.fade, 1, 0.15, alt);
  }
  const st = eng as unknown as { qRe: Float64Array; qIm: Float64Array };
  return { field, top: live ? dominant(st.qRe, st.qIm) : [], live };
  void N;
}

/** Naechste echte Eigenfrequenz (1-basierte Modennummer) und Abstand in Cent (f gegen f_n). */
export function nearestMode(plate: Plate, f: number): { mode: number; hz: number; cents: number } {
  let best = 0;
  for (let n = 1; n < plate.nModes; n++) if (Math.abs(Math.log(f / plate.freqs[n])) < Math.abs(Math.log(f / plate.freqs[best]))) best = n;
  return { mode: best + 1, hz: plate.freqs[best], cents: 1200 * Math.log2(f / plate.freqs[best]) };
}

/** Gebrochener 1-basierter Modenindex, auf den das Mapping der App die Musikfrequenz f legt (log-Position 40..12000 Hz). */
export function mappedModeIndex(plate: Plate, f: number): number {
  const u = Math.min(1, Math.max(0, Math.log(f / 40) / Math.log(12000 / 40)));
  return u * (plate.nModes - 1) + 1;
}
/** Die Plattenfrequenz in Hz, auf die das Mapping f legt (wie der Peaks-Pfad der App). */
export const mappedPlateHz = (plate: Plate, f: number) => peakPlateHz(f, plate.freqs);

export const sha = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);

/** Hash eines Felds (auf 6 Stellen gerundet, damit er nur echte Unterschiede meldet). */
export const fieldHash = (a: ArrayLike<number>) => sha(Array.from(a as ArrayLike<number> as number[], (v) => v.toPrecision(6)).join(','));

export interface Check {
  name: string;
  ok: boolean;
  info: string;
}

/** Selbsttest: Referenz bei exakter Eigenfrequenz, Korrelation mit sich selbst, Determinismus, Phase gegen die Idle-Sweep-Engine. */
export function selfTest(plate: Plate): Check[] {
  const out: Check[] = [];
  const part = participationAt(plate, POINTS.A);
  // 1. exakte Eigenfrequenz: fast nur eine Mode (die mit gutem p_n unter den ersten zehn)
  let n0 = 0;
  for (let n = 0; n < 10; n++) if (Math.abs(part[n]) > Math.abs(part[n0])) n0 = n;
  const ref = referenceField(plate, plate.freqs[n0], part, ETA_IDLE);
  const share = ref.top[0].share;
  out.push({ name: 'reference at an exact eigenfrequency shows almost only that mode', ok: ref.top[0].mode === n0 + 1 && share > 0.9, info: `mode ${n0 + 1} at ${plate.freqs[n0].toFixed(2)} Hz, energy share ${share.toFixed(4)}` });
  // 2. Korrelation mit sich selbst
  const b = brightnessField(ref.field);
  const self = pearson(b, b);
  out.push({ name: 'correlation of the reference with itself is 1', ok: Math.abs(self - 1) < 1e-12, info: `${self}` });
  // 3. Determinismus der Referenz (zweimal berechnet) und der Pipeline (zweimal, ein Ton)
  const h1 = fieldHash(referenceField(plate, 220, part, ETA_IDLE).field);
  const h2 = fieldHash(referenceField(plate, 220, part, ETA_IDLE).field);
  out.push({ name: 'reference is deterministic (hash of two runs)', ok: h1 === h2, info: `${h1} ${h2}` });
  const a1 = appField(plate, 440, part, 2);
  const a2 = appField(plate, 440, part, 2);
  out.push({ name: 'app pipeline is deterministic (hash of two runs)', ok: fieldHash(a1.field) === fieldHash(a2.field) && a1.live, info: `${fieldHash(a1.field)} ${fieldHash(a2.field)}, live ${a1.live}` });
  // 4. dieselbe Phasenwahl wie die Idle-Sweep-Engine: ein Frame FieldEngine (Tilt 0, Dämpfung 0.02) gegen die Referenz
  const eng = new FieldEngine(plate);
  const viaEngine = new Float32Array(plate.nCells);
  eng.update([220], [1], part, ETA_IDLE, 1, DT, viaEngine, 0);
  const c = pearson(brightnessField(viaEngine), brightnessField(referenceField(plate, 220, part, ETA_IDLE).field));
  out.push({ name: 'reference equals the idle sweep path of the engine', ok: c > 1 - 1e-9, info: `correlation ${c}` });
  // 5. Plausibilitaet: bei einer exakten Eigenfrequenz (eine Mode) liefert die Formel der Plate-Klasse (argmax-Phase) dasselbe
  //    Helligkeitsbild; ausserhalb der Resonanz unterscheiden sich die Phasenkonventionen (argmax gegen Hauptachse) legitim etwas
  const f0 = plate.freqs[n0];
  const viaPlate = plate.forcedResponse(f0, part, ETA_IDLE);
  const c2 = pearson(brightnessField(viaPlate), brightnessField(referenceField(plate, f0, part, ETA_IDLE).field));
  out.push({ name: 'reference equals Plate.forcedResponse at an eigenfrequency (one mode, phase conventions agree)', ok: c2 > 0.999, info: `correlation ${c2.toFixed(6)}` });
  // 6. the weights of the script (participationAt) equal the weights of the app class (Exciter.participation), points A and B
  for (const name of ['A', 'B'] as const) {
    const ex = new Exciter();
    ex.mode = 'fixed';
    ex.setPlate(plate); // the pointer position is in plate metres, so the plate size must be known before the press
    if (name === 'B') ex.press(1, [POINTS.B[0] * plate.Lx, POINTS.B[1] * plate.Ly], 0); // fixed mode places the exciter at the pointer (no snap without dwell)
    const viaApp = new Float64Array(plate.nModes);
    ex.participation(plate, 0, null, viaApp);
    const viaScript = participationAt(plate, POINTS[name]);
    let d = 0;
    for (let i = 0; i < plate.nModes; i++) d = Math.max(d, Math.abs(viaApp[i] - viaScript[i]));
    out.push({ name: `point ${name}: script weights equal Exciter.participation of the app (${plate.nModes} modes)`, ok: d < 1e-9, info: `max difference ${d.toExponential(2)}` });
  }
  return out;
}
