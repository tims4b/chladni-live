// Beat reactivity: does the picture react to kick and snare, and do kick and snare make distinguishable pictures?
// Analysis only. Uses the real app code offline (FFT, bands, BandProcessor, Shaper, peaks path, FieldEngine, Exciter,
// brightness), the same loop as main.ts and as scripts/tone-check-lib.ts. Changes nothing in the app, modes or tunings.
//
//   npx tsx scripts/diagnose-beat.ts
//
// Environment: OUT=<folder>   output (default reports/beat-check/<date>/, git ignored)
//              NO_SHEET=1     skip the contact sheet (needs Chrome)
//              QUICK=1        development: one plate, 4 s window, one configuration per exciter
//              CHROME=<path>  Chrome for the contact sheet
//
// Signals (20 s, 120 BPM, mono, 44100 Hz, fixed seeds):
//   a) kick on beats 1 to 4: sine gliding exponentially from 120 to 50 Hz in 80 ms, then 50 Hz; amplitude decays
//      exponentially with time constant 250 ms
//   b) snare on beats 2 and 4: noise band passed 200 to 6000 Hz plus a 190 Hz sine; time constant 150 ms
//   c) kick, snare and hi-hat (noise above 6 kHz, eighth notes, time constant 40 ms) as a simple beat
// Matrix: plate (quadrat, 16x9) x exciter (fixed at point A, fixed at the centre, auto) x character (0.25, 0.75)
// (the one tuning of src/audio/tuning.ts). Auto is simulated offline: the Shaper wander point jumps on onsets, as in the app.
//
// Metrics per configuration (frames at 60 fps, a frame at time t sees the audio up to t; onsets before 4 s are skipped
// so that the normalisation has settled):
//   reaction ratio: mean frame to frame change (1 minus the correlation of successive brightness fields) in the
//     100 ms after an onset, divided by the mean change in the 100 ms before the next onset (1 = no beat reaction).
//     If the picture is static before the next onset (mean change below 1e-4, the pattern stays when the sound has
//     decayed), the denominator is set to 1e-4, so the ratio is capped; the raw means are in results.json
//   distinguishability: correlation of the mean picture 150 ms after a kick (signal a) with the mean picture 150 ms
//     after a snare (signal b); 1 = same pictures, lower is better
//   N_eff = (sum |q|)^2 / sum |q|^2 of the mode amplitudes: mean over the 150 ms after kick, after snare, and the
//     mean over all frames of signal c
//   latency: time from the onset to the frame with the largest change within 300 ms (median over onsets, resolution
//     one frame, 16.7 ms; contains the FFT window and the attack of the processor)
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { bandAmplitudes, bandPlateFreqs, makeBands } from '../src/audio/bands';
import { DEFAULT_PEAKS, PeakTracker, pickPeaks } from '../src/audio/peaks';
import { BandProcessor, DEFAULT_PROC } from '../src/audio/processor';
import { AUTO_POINT, Shaper, type ShaperOpts } from '../src/audio/shaper';
import { TUNING } from '../src/audio/tuning';
import { Exciter } from '../src/input/exciter';
import { FieldEngine } from '../src/physics/engine';
import type { Plate } from '../src/physics/plate';
import { sampleGrid } from '../src/render/brightness';
import { DT, ETA_AUDIO, FPS, SR, brightnessField, loadPlate, mean, pearson, sha } from './tone-check-lib';
import { makeFft } from './fft';
import { renderHtml } from './tone-check-chrome';

const QUICK = process.env.QUICK === '1';
const today = new Date();
const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
const OUT = process.env.OUT ?? `reports/beat-check/${stamp}`;
const PLATES = QUICK ? (['quadrat'] as const) : (['quadrat', '16x9'] as const);
type ExciterName = 'A' | 'centre' | 'auto';
const EXCITERS: ExciterName[] = ['A', 'centre', 'auto'];
const CHARACTERS = QUICK ? [0.25] : [0.25, 0.75];
const DUR = QUICK ? 8 : 20;
const BEAT = 0.5; // 120 BPM
const SKIP_S = QUICK ? 4 : 4;
const log = (s: string) => console.log(s);
const r6 = (v: number) => Number(v.toPrecision(6));

// ---------------------------------------------------------------- signals
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/** Second order Butterworth section (RBJ), type low or high. */
function biquad(x: Float64Array, type: 'low' | 'high', fc: number): Float64Array {
  const w = (2 * Math.PI * fc) / SR;
  const q = Math.SQRT1_2;
  const al = Math.sin(w) / (2 * q);
  const c = Math.cos(w);
  const a0 = 1 + al;
  const b = type === 'low' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : [(1 + c) / 2, -(1 + c), (1 + c) / 2];
  const a1 = -2 * c;
  const a2 = 1 - al;
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = (b[0] * x[i] + b[1] * x1 + b[2] * x2 - a1 * y1 - a2 * y2) / a0;
    y[i] = v;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v;
  }
  return y;
}
const noise = (n: number, seed: number) => {
  const r = rng(seed);
  return Float64Array.from({ length: n }, () => r());
};
const peak = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rms = (a: Float64Array) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);

const kickTimes = (): number[] => Array.from({ length: Math.floor(DUR / BEAT) }, (_, i) => i * BEAT);
const snareTimes = (): number[] => kickTimes().filter((_, i) => i % 2 === 1); // beats 2 and 4
const hatTimes = (): number[] => Array.from({ length: Math.floor(DUR / (BEAT / 2)) }, (_, i) => (i * BEAT) / 2);

function addKick(out: Float32Array, t0: number): void {
  const n0 = Math.round(t0 * SR);
  const len = Math.round(1.2 * SR);
  let phase = 0;
  for (let i = 0; i < len && n0 + i < out.length; i++) {
    const t = i / SR;
    const f = t < 0.08 ? 120 * Math.pow(50 / 120, t / 0.08) : 50;
    phase += (2 * Math.PI * f) / SR;
    const att = Math.min(1, t / 0.002);
    out[n0 + i] += 0.5 * att * Math.exp(-t / 0.25) * Math.sin(phase);
  }
}
function addTail(out: Float32Array, t0: number, src: Float64Array, tau: number, gain: number): void {
  const n0 = Math.round(t0 * SR);
  const len = Math.min(src.length, Math.round(8 * tau * SR));
  for (let i = 0; i < len && n0 + i < out.length; i++) {
    const t = i / SR;
    out[n0 + i] += gain * Math.min(1, t / 0.001) * Math.exp(-t / tau) * src[i];
  }
}
/** One shared noise burst per drum, normalised to unit RMS (deterministic, fixed seeds). */
function drums() {
  const L = Math.round(1.2 * SR);
  const sn = biquad(biquad(noise(L, 1), 'high', 200), 'low', 6000);
  const hh = biquad(noise(L, 2), 'high', 6000);
  const gSn = 1 / rms(sn);
  const gHh = 1 / rms(hh);
  const snare = Float64Array.from(sn, (v, i) => 0.12 * v * gSn + 0.25 * Math.sin((2 * Math.PI * 190 * i) / SR) * 1); // sine envelope shares the tail
  const hat = Float64Array.from(hh, (v) => 0.1 * v * gHh);
  return { snare, hat };
}
function makeSignals() {
  const n = Math.round(DUR * SR);
  const { snare, hat } = drums();
  const a = new Float32Array(n);
  for (const t of kickTimes()) addKick(a, t);
  const b = new Float32Array(n);
  for (const t of snareTimes()) addTail(b, t, snare, 0.15, 1);
  const c = new Float32Array(n);
  for (const t of kickTimes()) addKick(c, t);
  for (const t of snareTimes()) addTail(c, t, snare, 0.15, 1);
  for (const t of hatTimes()) addTail(c, t, hat, 0.04, 1);
  return { a, b, c };
}

// ---------------------------------------------------------------- app loop
const bands = makeBands(64, 40, Math.min(12000, SR * 0.45));
const fft = makeFft(4096);
const dbBuf = new Float32Array(2048);

/** Frame index whose picture sees the audio up to time t (the frame at t = (k + 1) / FPS). */
const frameAt = (t: number) => Math.round(t * FPS) - 1;

interface Run {
  change: Float64Array; // change[k] = 1 - corr(brightness k, brightness k-1)
  neff: Float64Array;
  snaps: Map<number, Float32Array>;
}

function run(plate: Plate, x: Float32Array, exName: ExciterName, character: number, snapFrames: Set<number>): Run {
  const N = plate.nModes;
  const plateHz = bandPlateFreqs(64, plate.freqs);
  const target = new Float64Array(64);
  const pr = new BandProcessor(64, { whiten: TUNING.whiten });
  const sh = new Shaper();
  const so: ShaperOpts = { focus: 1, keepK: 64, hysteresis: 0.7, slewHigh: 20, slewLow: 1, onsetS: 0.15, onsetSens: 2, wander: exName === 'auto', ...AUTO_POINT };
  const eng = new FieldEngine(plate);
  const field = new Float32Array(plate.nCells);
  const tracker = new PeakTracker();
  const peakHz = new Float64Array(tracker.maxTracks);
  const exc = new Exciter();
  exc.mode = exName === 'auto' ? 'auto' : 'fixed';
  exc.centerDebug = exName === 'centre';
  exc.setPlate(plate);
  const part = new Float64Array(N);
  const st = eng as unknown as { qRe: Float64Array; qIm: Float64Array };
  const frames = Math.floor((x.length / SR) * FPS);
  const change = new Float64Array(frames);
  const neff = new Float64Array(frames);
  const snaps = new Map<number, Float32Array>();
  let prev: Float64Array | null = null;
  for (let k = 0; k < frames; k++) {
    fft(x, Math.round(((k + 1) * SR) / FPS), dbBuf);
    bandAmplitudes(dbBuf, SR / 4096, bands, target);
    const live = pr.step(target, DT);
    if (live) {
      const r = sh.step(pr.amps, DT, plate, so);
      const auto: [number, number] | null = exName === 'auto' ? [sh.wander.u * plate.Lx, sh.wander.v * plate.Ly] : null;
      exc.participation(plate, k * DT, auto, part);
      tracker.opts.tauAttack = DEFAULT_PROC.tauAttack;
      tracker.opts.tauRelease = DEFAULT_PROC.tauRelease;
      tracker.opts.tauNorm = DEFAULT_PROC.tauNorm;
      tracker.opts.gamma = DEFAULT_PROC.gamma;
      tracker.step(pickPeaks(dbBuf, SR / 4096, { ...DEFAULT_PEAKS, k: 6, floorDb: DEFAULT_PROC.floorDb - 5 }), DT);
      tracker.plateHz(plate.freqs, peakHz);
      const alt = { hz: peakHz, amps: tracker.amps, tilt: 0.25, mix: character };
      eng.update(plateHz, sh.amps, part, ETA_AUDIO, 1, DT, field, TUNING.tilt, r.slew, pr.fade, 1, 0.15, alt);
    }
    const b = brightnessField(field);
    change[k] = prev ? 1 - pearson(b, prev) : 0;
    prev = b;
    let s1 = 0, s2 = 0;
    for (let n = 0; n < N; n++) {
      const m = Math.hypot(st.qRe[n], st.qIm[n]);
      s1 += m;
      s2 += m * m;
    }
    neff[k] = s2 > 0 ? (s1 * s1) / s2 : 0;
    if (snapFrames.has(k)) snaps.set(k, Float32Array.from(b));
  }
  return { change, neff, snaps };
}

// ---------------------------------------------------------------- metrics
const usable = (times: number[]) => times.filter((t, i) => t >= SKIP_S && i + 1 < times.length && t + 0.3 <= DUR);
const winMean = (a: Float64Array, t0: number, t1: number) => {
  // frames whose time (k + 1) / FPS lies in (t0, t1]
  let s = 0, n = 0;
  for (let k = Math.max(1, frameAt(t0) + 1); k <= frameAt(t1) && k < a.length; k++) { s += a[k]; n++; }
  return n ? s / n : 0;
};
const median = (v: number[]) => {
  const s = [...v].sort((p, q) => p - q);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN;
};

const isStatic = (pre: number) => pre < STATIC_CHANGE;
/** Below this mean change the picture counts as static (the pattern stays when the sound is gone), the ratio is then capped. */
const STATIC_CHANGE = 1e-4;
interface Reaction {
  post: number;
  pre: number;
  ratio: number;
}
function reaction(r: Run, times: number[]): Reaction {
  const ons = usable(times);
  let post = 0, pre = 0;
  for (const T of ons) {
    const next = times[times.indexOf(T) + 1];
    post += winMean(r.change, T, T + 0.1) / ons.length;
    pre += winMean(r.change, next - 0.1, next) / ons.length;
  }
  return { post, pre, ratio: post / Math.max(pre, STATIC_CHANGE) };
}
function latencyMs(r: Run, times: number[]): number {
  const v: number[] = [];
  for (const T of usable(times)) {
    let best = -1, bk = -1;
    for (let k = frameAt(T) + 1; k <= frameAt(T + 0.3); k++) if (r.change[k] > best) { best = r.change[k]; bk = k; }
    v.push(((bk + 1) / FPS - T) * 1000);
  }
  return median(v);
}
function neffAfter(r: Run, times: number[]): number {
  return mean(usable(times).map((T) => winMean(r.neff, T, T + 0.15)));
}
function meanImage(r: Run, times: number[], dtAfter: number): Float64Array {
  const ons = usable(times);
  const first = r.snaps.get(frameAt(ons[0] + dtAfter))!;
  const acc = new Float64Array(first.length);
  for (const T of ons) {
    const im = r.snaps.get(frameAt(T + dtAfter))!;
    for (let i = 0; i < acc.length; i++) acc[i] += im[i] / ons.length;
  }
  return acc;
}

// ---------------------------------------------------------------- main
interface Row {
  plate: string;
  exciter: ExciterName;
  character: number;
  ratioKick: number;
  changePostKick: number;
  changePreKick: number;
  ratioSnare: number;
  changePostSnare: number;
  changePreSnare: number;
  ratioBeat: number;
  changePostBeat: number;
  changePreBeat: number;
  kickSnareCorr: number;
  neffKick: number;
  neffSnare: number;
  neffMean: number;
  latencyKickMs: number;
  latencySnareMs: number;
  latencyBeatMs: number;
  imgHash: string;
}
interface Sheet {
  before: Float32Array;
  kick80: Float32Array;
  snare80: Float32Array;
  snare300: Float32Array;
}
const sheets = new Map<string, Sheet>();
const rowKey = (r: { plate: string; exciter: string; character: number }) => `${r.plate}|${r.exciter}|${r.character}`;
const SHEET_KICK = QUICK ? 6.0 : 10.0;
const SHEET_SNARE = QUICK ? 6.5 : 10.5;

function main(): void {
  mkdirSync(OUT, { recursive: true });
  const sig = makeSignals();
  log(`signals ${DUR} s, ${SR} Hz: peak a ${peak(sig.a).toFixed(2)}, b ${peak(sig.b).toFixed(2)}, c ${peak(sig.c).toFixed(2)}`);
  const kt = kickTimes();
  const stT = snareTimes();
  const beatT = kt; // signal c: every beat carries a kick
  const rows: Row[] = [];
  for (const name of PLATES) {
    const plate = loadPlate('public/data', name);
    for (const exName of EXCITERS)
      for (const ch of CHARACTERS)
        {
          const want = (times: number[], offs: number[]) => {
            const s = new Set<number>();
            for (const T of usable(times)) for (const o of offs) s.add(frameAt(T + o));
            return s;
          };
          const sa = want(kt, [0.15]);
          for (const o of [0, 0.08]) sa.add(frameAt(SHEET_KICK + o));
          const sb = want(stT, [0.15]);
          for (const o of [0.08, 0.3]) sb.add(frameAt(SHEET_SNARE + o));
          const ra = run(plate, sig.a, exName, ch, sa);
          const rb = run(plate, sig.b, exName, ch, sb);
          const rc = run(plate, sig.c, exName, ch, new Set());
          const qa = reaction(ra, kt);
          const qb = reaction(rb, stT);
          const qc = reaction(rc, beatT);
          const ia = meanImage(ra, kt, 0.15);
          const ib = meanImage(rb, stT, 0.15);
          const startC = frameAt(SKIP_S);
          const row: Row = {
            plate: name, exciter: exName, character: ch,
            ratioKick: qa.ratio, changePostKick: qa.post, changePreKick: qa.pre,
            ratioSnare: qb.ratio, changePostSnare: qb.post, changePreSnare: qb.pre,
            ratioBeat: qc.ratio, changePostBeat: qc.post, changePreBeat: qc.pre,
            kickSnareCorr: pearson(ia, ib),
            neffKick: neffAfter(ra, kt), neffSnare: neffAfter(rb, stT), neffMean: mean(Array.from(rc.neff.subarray(startC))),
            latencyKickMs: latencyMs(ra, kt), latencySnareMs: latencyMs(rb, stT), latencyBeatMs: latencyMs(rc, beatT),
            imgHash: sha([...ia, ...ib].map((v) => v.toPrecision(5)).join(',')),
          };
          rows.push(row);
          sheets.set(rowKey(row), {
            before: ra.snaps.get(frameAt(SHEET_KICK))!, kick80: ra.snaps.get(frameAt(SHEET_KICK + 0.08))!,
            snare80: rb.snaps.get(frameAt(SHEET_SNARE + 0.08))!, snare300: rb.snaps.get(frameAt(SHEET_SNARE + 0.3))!,
          });
          log(`  ${name} ${exName} character ${ch}: ratio kick ${row.ratioKick.toFixed(2)} snare ${row.ratioSnare.toFixed(2)} beat ${row.ratioBeat.toFixed(2)}, kick/snare corr ${row.kickSnareCorr.toFixed(2)}`);
        }
  }
  const rounded = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? r6(v) : v])));
  const hash = sha(JSON.stringify(rounded));
  writeFileSync(`${OUT}/results.json`, JSON.stringify({ date: stamp, sampleRate: SR, durationS: DUR, resultHash: hash, rows: rounded }, null, 1));
  const cols = Object.keys(rounded[0]);
  writeFileSync(`${OUT}/results.csv`, [cols.join(','), ...rounded.map((r) => cols.map((c) => String((r as Record<string, unknown>)[c])).join(','))].join('\n'));
  summary(rows);
  log(`\nresult hash ${hash}`);
  if (process.env.NO_SHEET !== '1') {
    void contactSheet(rows).then(() => log(`contact sheet written to ${OUT}/contact-sheet.png`)).catch((e) => log(`contact sheet failed: ${(e as Error).message}`));
  }
  log(`written to ${OUT}: results.json, results.csv`);
}

/** Ratio for the tables; '*' marks a capped ratio (the picture was static before the next onset). */
const fr = (v: number, pre: number) => (v >= 1000 ? '>1000' : v.toFixed(1)) + (isStatic(pre) ? '*' : '');

function summary(rows: Row[]): void {
  const f = (v: number, d = 2) => v.toFixed(d);
  log('\nplate    exciter character | reaction ratio kick snare beat | kick/snare corr | N_eff kick snare mean | latency ms kick snare beat');
  for (const r of rows)
    log(`${r.plate.padEnd(8)} ${r.exciter.padEnd(7)} ${String(r.character).padEnd(9)} |        ${fr(r.ratioKick, r.changePreKick).padStart(6)} ${fr(r.ratioSnare, r.changePreSnare).padStart(6)} ${fr(r.ratioBeat, r.changePreBeat).padStart(6)} |      ${f(r.kickSnareCorr).padStart(5)}      |  ${f(r.neffKick, 1).padStart(5)} ${f(r.neffSnare, 1).padStart(5)} ${f(r.neffMean, 1).padStart(5)} | ${f(r.latencyKickMs, 0).padStart(4)} ${f(r.latencySnareMs, 0).padStart(5)} ${f(r.latencyBeatMs, 0).padStart(5)}`);
  const lab = (r: Row) => `${r.plate}/${r.exciter}/c${r.character}`;
  const weak = rows.filter((r) => Math.min(r.ratioKick, r.ratioSnare, r.ratioBeat) < 1.5);
  const same = rows.filter((r) => r.kickSnareCorr > 0.9);
  log('(* = the picture was static before the next onset, mean change below 1e-4, so the ratio is capped by the floor and only the change after the onset is meaningful)');
  log(`\nratio below 1.5 (hardly any reaction) for kick, snare or beat: ${weak.length} of ${rows.length}${weak.length ? ' [' + weak.map((r) => `${lab(r)} (${[['kick', r.ratioKick], ['snare', r.ratioSnare], ['beat', r.ratioBeat]].filter(([, v]) => (v as number) < 1.5).map(([n]) => n).join(',')})`).join('; ') + ']' : ''}.`);
  log(`kick/snare correlation above 0.9 (not distinguishable): ${same.length} of ${rows.length}${same.length ? ' [' + same.map(lab).join('; ') + ']' : ''}.`);
}

// ---------------------------------------------------------------- contact sheet
function png(w: number, h: number, rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body) >>> 0, body.length + 4);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function tile(b: Float32Array, nx: number, ny: number, w: number, h: number): string {
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const g = Math.round(17 + 215 * sampleGrid(b, nx, ny, (x + 0.5) / w, (y + 0.5) / h));
      const i = (y * w + x) * 3;
      rgb[i] = rgb[i + 1] = rgb[i + 2] = g;
    }
  return `data:image/png;base64,${png(w, h, rgb).toString('base64')}`;
}
async function contactSheet(rows: Row[]): Promise<void> {
  const css = `body{margin:0;padding:12px;background:#161616;color:#ddd;font:12px/1.35 ui-monospace,Menlo,monospace}
.row{display:flex;gap:6px;align-items:flex-start;border-top:1px solid #333;padding:6px 0}.lab{width:300px;flex:none;white-space:pre}
.hd{display:flex;gap:6px;color:#fff;margin:8px 0 2px} h2{font-size:14px;color:#fff;margin:14px 0 4px}`;
  let html = `<html><head><meta charset="utf-8"><style>${css}</style></head><body><div style="max-width:1100px"><b>beat check</b>: rows are configurations, columns are the picture just before a kick, 80 ms after a kick, 80 ms after a snare, 300 ms after a snare (kick at ${SHEET_KICK} s from signal a, snare at ${SHEET_SNARE} s from signal b). ratio = reaction ratio (1 means no beat reaction), k/s = kick against snare correlation (1 means same pictures), N = N_eff after kick and snare, lat = latency of the largest change.</div>`;
  for (const name of PLATES) {
    const plate = loadPlate('public/data', name);
    const tw = name === 'quadrat' ? 150 : 224;
    const th = name === 'quadrat' ? 150 : 126;
    html += `<h2>plate ${name}</h2><div class="hd"><span style="width:300px">configuration and measures</span>${['before kick', 'kick +80 ms', 'snare +80 ms', 'snare +300 ms'].map((t) => `<span style="width:${tw + 6}px">${t}</span>`).join('')}</div>`;
    for (const r of rows.filter((x) => x.plate === name)) {
      const s = sheets.get(rowKey(r))!;
      const lab = `${r.exciter}, character ${r.character}\nratio kick ${fr(r.ratioKick, r.changePreKick)} snare ${fr(r.ratioSnare, r.changePreSnare)} beat ${fr(r.ratioBeat, r.changePreBeat)}\nchange after kick ${r.changePostKick.toFixed(4)} snare ${r.changePostSnare.toFixed(4)}\nk/s corr ${r.kickSnareCorr.toFixed(2)}\nN kick ${r.neffKick.toFixed(1)} snare ${r.neffSnare.toFixed(1)} mean ${r.neffMean.toFixed(1)}\nlat kick ${r.latencyKickMs.toFixed(0)} snare ${r.latencySnareMs.toFixed(0)} ms`;
      html += `<div class="row"><div class="lab">${lab}</div>${[s.before, s.kick80, s.snare80, s.snare300].map((b) => `<img src="${tile(b, plate.nx, plate.ny, tw, th)}">`).join('')}</div>`;
    }
  }
  await renderHtml(`${html}</body></html>`, 300 + 4 * 236 + 60, `${OUT}/contact-sheet.png`, 9391);
}

main();
