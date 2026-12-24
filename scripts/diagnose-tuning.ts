// Standardwerte abstimmen: Whitening-Staerke x Tilt x character, offline durch die Schleife aus main.ts,
// Anregung fixed an der Standardposition. Misst
//  (a) tonale Unterscheidbarkeit: Bildunterschied (1 - Korrelation) der eingeschwungenen Sandbilder zweier Toene,
//  (b) an Teststuecken (15 bis 45 s): N_eff, Weissanteil, Bewegung ueber 0,5 s, Wiederholungsabweichung je Schleife,
//  (c) stationaeres Rauschen (Pink Noise): Anteil nachgefuehrter Frames, Weiss, Bewegung.
// Aufruf je Platte:  PLATE=16x9 OUT=16x9.json npx tsx scripts/diagnose-tuning.ts a.raw b.raw c.raw
// Zwischenwerte:     WHITEN=0 TILT=0.9,0.85,0.8 (Messung und Tabelle)
// Tabelle:           npx tsx scripts/diagnose-tuning.ts --report quadrat.json 16x9.json 21x9.json
import { readFileSync, writeFileSync } from 'node:fs';
import { bandAmplitudes, bandPlateFreqs, makeBands } from '../src/audio/bands';
import { DEFAULT_PEAKS, PeakTracker, pickPeaks } from '../src/audio/peaks';
import { BandProcessor } from '../src/audio/processor';
import { AUTO_POINT, Shaper, type ShaperOpts } from '../src/audio/shaper';
import { FIXED_DEFAULT } from '../src/input/exciter';
import { FieldEngine } from '../src/physics/engine';
import { Plate, type Scene } from '../src/physics/plate';
import { brightness, maxAbs } from '../src/render/brightness';
import { makeFft } from './fft';

const SR = 44100;
const FPS = 60;
const DT = 1 / FPS;
const list = (env: string | undefined, def: number[]) => (env ? env.split(',').map(Number) : def);
const WHITEN = list(process.env.WHITEN, [1, 0.5, 0]);
const TILT = list(process.env.TILT, [1, 0.5]); // WHITEN und TILT per Umgebung fuer Zwischenwerte (auch beim --report)
const CHARS = [0, 0.25, 0.5, 0.75];
const TONES = { 'saw C2/C4': [65.406, 261.626, true], 'saw C4/C6': [261.626, 1046.502, true], 'sine C2/C4': [65.406, 261.626, false] } as const;
const NOISE = { 'pink -50 dBFS': [1, -50], 'pink -42 dBFS': [2, -42] } as const;

interface Row {
  tones: Record<string, number>;
  songs: Record<string, { neff: number; white: number; motion: number; repeat: number }>;
  noise: Record<string, { live: number; white: number; motion: number }>;
}
type Result = Record<string, Row>;
const key = (w: number, t: number, c: number) => `${w}|${t}|${c}`;
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / (a.length || 1);

// ---------- Tabelle ----------
if (process.argv[2] === '--report') {
  const plates: Result[] = process.argv.slice(3).map((f) => JSON.parse(readFileSync(f, 'utf8')) as Result);
  const avg = (k: string, get: (r: Row) => number) => mean(plates.map((p) => get(p[k])));
  const over = (rec: object, get: (name: string) => number) => mean(Object.keys(rec).map(get));
  const songNames = Object.keys(plates[0][key(WHITEN[0], TILT[0], 0)].songs);
  const noiseNames = Object.keys(NOISE);
  const metrics = (k: string) => ({
    tones: Object.keys(TONES).map((n) => ({ mean: avg(k, (r) => r.tones[n]), min: Math.min(...plates.map((p) => p[k].tones[n])) })),
    neff: over(plates[0][k].songs, (n) => avg(k, (r) => r.songs[n].neff)),
    white: over(plates[0][k].songs, (n) => avg(k, (r) => r.songs[n].white)),
    motion: over(plates[0][k].songs, (n) => avg(k, (r) => r.songs[n].motion)),
    repeat: over(plates[0][k].songs, (n) => avg(k, (r) => r.songs[n].repeat)),
    live: noiseNames.map((n) => avg(k, (r) => r.noise[n].live)),
    nwhite: mean(noiseNames.map((n) => avg(k, (r) => r.noise[n].white))),
    nmotion: mean(noiseNames.map((n) => avg(k, (r) => r.noise[n].motion))),
  });
  console.log(`mean over ${plates.length} plates; tones: image difference mean (worst plate); music: mean of ${songNames.length} pieces; noise: ${noiseNames.join(', ')}`);
  console.log('white  tilt char | saw C2/C4    saw C4/C6    sine C2/C4   | N_eff white  motion repeat | noise upd% -50/-42  white  motion');
  for (const w of WHITEN)
    for (const t of TILT)
      for (const c of CHARS) {
        const m = metrics(key(w, t, c));
        const now = w === 1 && t === 1 && c === 0.25 ? ' <- now' : '';
        console.log(
          `${String(w).padEnd(5)}  ${String(t).padEnd(4)} ${String(c).padEnd(4)} | ${m.tones.map((v) => `${v.mean.toFixed(2)} (${v.min.toFixed(2)})`).join('  ')}  | ${m.neff.toFixed(1).padStart(5)} ${m.white.toFixed(3)}  ${m.motion.toFixed(3)}  ${m.repeat.toFixed(3)}  | ${m.live.map((v) => v.toFixed(0).padStart(3)).join(' / ')}          ${m.nwhite.toFixed(3)}  ${m.nmotion.toFixed(3)}${now}`,
        );
      }
  console.log('\nper piece (mean over plates): white / motion / repeat');
  for (const w of WHITEN)
    for (const t of TILT)
      for (const c of CHARS) console.log(`  ${key(w, t, c).padEnd(11)} ${songNames.map((n) => `${n} ${(['white', 'motion', 'repeat'] as const).map((f) => avg(key(w, t, c), (r) => r.songs[n][f]).toFixed(3)).join('/')}`).join('   ')}`);
  process.exit(0);
}

// ---------- Messung ----------
const PL = process.env.PLATE ?? '16x9';
const scene = JSON.parse(readFileSync(`public/data/scene-${PL}.json`, 'utf8')) as Scene;
const bin = readFileSync(`public/data/modes-${PL}.bin`);
const plate = new Plate(scene, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
const N = plate.nModes;
const part = plate.participation([[FIXED_DEFAULT[0] * plate.Lx, FIXED_DEFAULT[1] * plate.Ly]]);
{
  const r = Math.sqrt(part.reduce((s, v) => s + v * v, 0) / N);
  for (let n = 0; n < N; n++) part[n] /= r;
}
const plateHz = bandPlateFreqs(64, plate.freqs);
const bands = makeBands(64, 40, 12000);
const so: ShaperOpts = { focus: 1, keepK: 64, hysteresis: 0.7, slewHigh: 20, slewLow: 1, onsetS: 0.15, onsetSens: 2, wander: false, ...AUTO_POINT };

const image = (field: Float32Array) => {
  const mx = maxAbs(field);
  return Float64Array.from(field, (v) => brightness(Math.abs(v), mx));
};

/** Ein Signal durch die App-Schleife: je Whitening-Staerke ein Prozessor, je Tilt x character eine Engine. */
function run(x: Float32Array, whiten: number, onFrame: (k: number, live: boolean, engines: { id: string; eng: FieldEngine; field: Float32Array; q: () => Float64Array }[], low: number) => void) {
  const fft = makeFft(4096);
  const db = new Float32Array(2048);
  const target = new Float64Array(64);
  const pr = new BandProcessor(64, { whiten });
  const sh = new Shaper();
  const tracker = new PeakTracker();
  const peakHz = new Float64Array(tracker.maxTracks);
  const engines = TILT.flatMap((tilt) =>
    CHARS.map((ch) => {
      const eng = new FieldEngine(plate);
      const st = eng as unknown as { qRe: Float64Array; qIm: Float64Array };
      return { id: key(whiten, tilt, ch), tilt, ch, eng, field: new Float32Array(plate.nCells), q: () => {
        const m = Float64Array.from(st.qRe, (r, n) => Math.hypot(r, st.qIm[n]));
        const s = Math.hypot(...m);
        return s > 0 ? m.map((v) => v / s) : m;
      } };
    }),
  );
  const nF = Math.floor((x.length / SR) * FPS);
  for (let k = 0; k < nF; k++) {
    fft(x, Math.round(((k + 1) * SR) / FPS), db);
    bandAmplitudes(db, SR / 4096, bands, target);
    const live = pr.step(target, DT);
    if (live) {
      const r = sh.step(pr.amps, DT, plate, so);
      tracker.step(pickPeaks(db, SR / 4096, { ...DEFAULT_PEAKS, floorDb: -75 }), DT);
      tracker.plateHz(plate.freqs, peakHz);
      for (const e of engines) e.eng.update(plateHz, sh.amps, part, 0.05, 1, DT, e.field, e.tilt, r.slew, pr.fade, 1, 0.15, e.ch > 0 ? { hz: peakHz, amps: tracker.amps, tilt: 0.25, mix: e.ch } : null);
    }
    let low = 0;
    for (let b = 0; b < 64; b++) if (bands.centers[b] < 120) low += target[b];
    onFrame(k, live, engines, low);
  }
}

const result: Result = {};
for (const w of WHITEN) for (const t of TILT) for (const c of CHARS) result[key(w, t, c)] = { tones: {}, songs: {}, noise: {} };

// (a) Toene: 12 Noten zu 3 s im Wechsel, Anschlag 5 ms, Fenster 1 bis 2,9 s, Bilder mit 10 Hz
const corr = (a: Float64Array, b: Float64Array) => {
  const ma = a.reduce((s, v) => s + v, 0) / a.length;
  const mb = b.reduce((s, v) => s + v, 0) / b.length;
  let c = 0;
  let va = 0;
  let vb = 0;
  for (let i = 0; i < a.length; i++) {
    c += (a[i] - ma) * (b[i] - mb);
    va += (a[i] - ma) ** 2;
    vb += (b[i] - mb) ** 2;
  }
  return va > 0 && vb > 0 ? c / Math.sqrt(va * vb) : 0;
};
for (const [name, [fa, fb, saw]] of Object.entries(TONES)) {
  const x = new Float32Array(36 * SR);
  for (let j = 0; j < 12; j++) {
    const f = j % 2 ? fb : fa;
    for (let i = 0; i < 3 * SR; i++) {
      const t = i / SR;
      let s = 0;
      for (let h = 1; h * f < 20000 && (saw || h === 1); h++) s += (0.3 / h) * Math.sin(2 * Math.PI * h * f * t);
      x[j * 3 * SR + i] = Math.min(1, t / 0.005, (3 - t) / 0.03) * s;
    }
  }
  for (const w of WHITEN) {
    const reps = new Map<string, { sum: Float64Array; n: number }[]>();
    run(x, w, (k, _live, engines) => {
      const j = Math.floor(k / (3 * FPS));
      const tn = (k % (3 * FPS)) / FPS;
      if (tn < 1 || tn >= 2.9 || k % 6) return;
      for (const e of engines) {
        let list = reps.get(e.id);
        if (!list) reps.set(e.id, (list = Array.from({ length: 12 }, () => ({ sum: new Float64Array(plate.nCells), n: 0 }))));
        const img = image(e.field);
        for (let i = 0; i < img.length; i++) list[j].sum[i] += img[i];
        list[j].n++;
      }
    });
    for (const [id, list] of reps) {
      const imgs = list.map((r) => r.sum.map((v) => v / r.n));
      const d: number[] = [];
      for (let i = 0; i < 12; i += 2) for (let j = 1; j < 12; j += 2) d.push(1 - corr(imgs[i], imgs[j]));
      result[id].tones[name] = mean(d);
    }
  }
  console.error(`${PL}: tones ${name} done`);
}

// (b) Teststuecke
for (const file of process.argv.slice(2)) {
  const raw = readFileSync(file);
  const full = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  const name = file.split('/').pop()!.replace('.raw', '');
  // Schleifenlaenge aus der Autokorrelation der Onset-Huellkurve (tiefe Baender)
  const lows: number[] = [];
  {
    const fft = makeFft(4096);
    const db = new Float32Array(2048);
    const target = new Float64Array(64);
    for (let k = 0; k < Math.floor((full.length / SR) * FPS); k++) {
      fft(full, Math.round(((k + 1) * SR) / FPS), db);
      bandAmplitudes(db, SR / 4096, bands, target);
      let low = 0;
      for (let b = 0; b < 64; b++) if (bands.centers[b] < 120) low += target[b];
      lows.push(low);
    }
  }
  const env = lows.map((v, i) => Math.max(0, v - (lows[i - 1] ?? v)));
  const m = mean(env);
  const ev = env.map((v) => v - m);
  const energy = ev.reduce((s, v) => s + v * v, 0);
  let best = 0;
  let lag = 0;
  for (let L = Math.round(1.5 * FPS); L < Math.round(16 * FPS); L++) {
    let c = 0;
    for (let i = 0; i + L < ev.length; i++) c += ev[i] * ev[i + L];
    c /= energy;
    if (c > best) {
      best = c;
      lag = L;
    }
  }
  const A = 15 * FPS;
  const len = 5 * FPS;
  const x = full.subarray(0, Math.max(45, (A + lag + len) / FPS) * SR);
  for (const w of WHITEN) {
    const acc = new Map<string, { neff: number[]; white: number[]; motion: number[]; hist: Float64Array[]; q: Map<number, Float64Array> }>();
    run(x, w, (k, live, engines) => {
      const inRepeat = (k >= A && k < A + len) || (k >= A + lag && k < A + lag + len);
      const inWindow = k >= A && k < 45 * FPS;
      if (!inWindow && !inRepeat) return;
      for (const e of engines) {
        let a = acc.get(e.id);
        if (!a) acc.set(e.id, (a = { neff: [], white: [], motion: [], hist: [], q: new Map() }));
        if (inRepeat) a.q.set(k, e.q());
        if (!inWindow) continue;
        if (live) {
          const q = e.q();
          const s1 = q.reduce((s, v) => s + v, 0);
          const s2 = q.reduce((s, v) => s + v * v, 0);
          if (s2 > 0) a.neff.push((s1 * s1) / s2);
        }
        if (k % 6) continue;
        const img = image(e.field);
        a.white.push(mean(Array.from(img)));
        a.hist.push(img);
        if (a.hist.length > 5) {
          const old = a.hist.shift()!;
          let d2 = 0;
          let n2 = 0;
          for (let i = 0; i < img.length; i++) {
            d2 += (img[i] - old[i]) ** 2;
            n2 += old[i] ** 2;
          }
          a.motion.push(Math.sqrt(d2 / (n2 || 1)));
        }
      }
    });
    for (const [id, a] of acc) {
      const dev: number[] = [];
      for (let k = 0; k < len; k++) {
        const p = a.q.get(A + k);
        const q = a.q.get(A + lag + k);
        if (!p || !q) continue;
        let d = 0;
        let n = 0;
        for (let i = 0; i < N; i++) {
          d += (p[i] - q[i]) ** 2;
          n += q[i] ** 2;
        }
        if (n > 0) dev.push(Math.sqrt(d / n));
      }
      result[id].songs[name] = { neff: mean(a.neff), white: mean(a.white), motion: mean(a.motion), repeat: mean(dev) };
    }
  }
  console.error(`${PL}: ${name} done (loop ${(lag / FPS).toFixed(2)} s, autocorrelation ${best.toFixed(2)})`);
}

// (c) stationaeres Rauschen, 30 s, gewertet ab Sekunde 5
function pink(seed: number, n: number, rmsDb: number): Float32Array {
  let s = seed;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const x = new Float32Array(n);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  let e = 0;
  for (let i = 0; i < n; i++) {
    const w = gauss();
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    x[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
    e += x[i] * x[i];
  }
  const g = Math.pow(10, rmsDb / 20) / Math.sqrt(e / n);
  for (let i = 0; i < n; i++) x[i] *= g;
  return x;
}
for (const [name, [seed, level]] of Object.entries(NOISE)) {
  const x = pink(seed, 30 * SR, level);
  for (const w of WHITEN) {
    const acc = new Map<string, { live: number; n: number; white: number[]; motion: number[]; hist: Float64Array[] }>();
    run(x, w, (k, live, engines) => {
      if (k < 5 * FPS) return;
      for (const e of engines) {
        let a = acc.get(e.id);
        if (!a) acc.set(e.id, (a = { live: 0, n: 0, white: [], motion: [], hist: [] }));
        a.n++;
        if (live) a.live++;
        if (k % 6) continue;
        const img = image(e.field); // leeres Feld (nie nachgefuehrt) zaehlt als kein Muster
        const empty = maxAbs(e.field) === 0;
        a.white.push(empty ? 0 : mean(Array.from(img)));
        a.hist.push(img);
        if (a.hist.length > 5) {
          const old = a.hist.shift()!;
          let d2 = 0;
          let n2 = 0;
          for (let i = 0; i < img.length; i++) {
            d2 += (img[i] - old[i]) ** 2;
            n2 += old[i] ** 2;
          }
          a.motion.push(empty ? 0 : Math.sqrt(d2 / (n2 || 1)));
        }
      }
    });
    for (const [id, a] of acc) result[id].noise[name] = { live: (100 * a.live) / a.n, white: mean(a.white), motion: mean(a.motion) };
  }
  console.error(`${PL}: ${name} done`);
}

writeFileSync(process.env.OUT ?? `tuning-${PL}.json`, JSON.stringify(result));
console.error(`${PL}: written`);
