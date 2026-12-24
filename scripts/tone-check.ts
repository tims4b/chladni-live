// Verlaesslichkeits-Test: Weicht die App bei Einzelfrequenzen von der physikalischen Referenz ab?
// Reine Analyse, aendert nichts an App, Solver oder Moden (chladnitype und fem.py bleiben unveraendert).
//
//   npx tsx scripts/tone-check.ts
//
// Umgebung:  OUT=<ordner>        Ausgabe (Standard reports/tone-check/<datum>/, in .gitignore)
//            STAGE_B=0           ohne Browser (nur Referenz und Stufe A, deterministisch)
//            QUICK=1             Entwicklung: wenige Frequenzen, ein Konfigurationssatz
//            MODES150=<ordner>   vorhandener 150-Moden-Export (sonst wird er per tools/export_modes.py erzeugt)
//            SR=44100            Abtastrate der Pipeline (der Browser meldet 44100)
//            CHROME=<pfad>       Chrome
// Stufe A: Referenz (40 und 150 Moden) und App-Pipeline offline. Stufe B: echter Browser (npm run build, preview,
// Headless-Chrome mit gefaelschtem Mikrofon aus einer WAV je Ton, Fenster 1000x1000, ?ui=0).
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type { Plate } from '../src/physics/plate';
import { sampleGrid } from '../src/render/brightness';
import { brightness, maxAbs } from '../src/render/brightness';
import {
  POINTS, SR, ETA_AUDIO, ETA_IDLE, appField, brightnessField, fieldHash, loadPlate, mappedModeIndex, mappedPlateHz, mean, nearestMode,
  participationAt, pearson, referenceField, selfTest, sha, type Dominant, type PointName,
} from './tone-check-lib';
import { captureTone, renderHtml, sleep } from './tone-check-chrome';

const QUICK = process.env.QUICK === '1';
const STAGE_B = process.env.STAGE_B !== '0';
const today = new Date();
const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
const OUT = process.env.OUT ?? `reports/tone-check/${stamp}`;
const DATA = 'public/data';
const MODES150 = process.env.MODES150 ?? join(tmpdir(), 'chladni-tone-check-modes150');
const CHADNITYPE = join(process.cwd(), '..', 'chladnitype');
const PLATES = ['quadrat', '16x9'] as const;
const POINT_NAMES: PointName[] = ['A', 'B'];
const BASE_FREQS = [110, 165, 220, 330, 440, 660, 880, 1320, 1760, 2640, 3520];
const SHEET_CFG = { point: 'A' as PointName };

const log = (s: string) => console.log(s);
const r6 = (v: number) => Number(v.toPrecision(6));

// ---------------------------------------------------------------- Vorbereitung
function ensureModes150(): void {
  for (const name of PLATES) {
    if (existsSync(`${MODES150}/scene-${name}.json`) && existsSync(`${MODES150}/modes-${name}.bin`)) continue;
    log(`exporting 150 modes for ${name} into ${MODES150} (tools/export_modes.py, chladnitype unchanged)`);
    mkdirSync(MODES150, { recursive: true });
    execFileSync(join(CHADNITYPE, '.venv/bin/python'), ['tools/export_modes.py', '--out', MODES150, '--preset', name, '--k', '150'], { cwd: CHADNITYPE, stdio: 'inherit' });
  }
}

interface FreqItem {
  f: number;
  kind: 'std' | 'eig' | 'mid';
}
/** Die Testfrequenzen einer Platte: feste Liste, die ersten 8 verschiedenen Eigenfrequenzen und je ein Punkt dazwischen. */
function freqList(plate: Plate): FreqItem[] {
  if (QUICK) return [220, 880, plate.freqs[5]].map((f) => ({ f, kind: 'std' as const }));
  const distinct: number[] = [];
  for (const f of plate.freqs) if (!distinct.length || f > distinct[distinct.length - 1] * 1.005) distinct.push(f); // entartete Paare nur einmal
  const eig = distinct.slice(0, 8);
  const items: FreqItem[] = [
    ...BASE_FREQS.map((f) => ({ f, kind: 'std' as const })),
    ...eig.map((f) => ({ f, kind: 'eig' as const })),
    ...eig.slice(1).map((f, i) => ({ f: (f + eig[i]) / 2, kind: 'mid' as const })),
  ];
  return items.sort((a, b) => a.f - b.f);
}

// ---------------------------------------------------------------- Bilder (PNG ohne Abhaengigkeiten, HTML fuer Chrome)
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
const uri = (b: Buffer) => `data:image/png;base64,${b.toString('base64')}`;
const GRAY = (b: number) => Math.round(17 + 215 * b); // Palette der App: Hintergrund 17, Vordergrund 232

/** Helligkeitsbild eines Felds wie die Darstellung der App (bilinear gesampelt, dann Helligkeitsfunktion). */
function tileBrightness(field: ArrayLike<number>, nx: number, ny: number, w: number, h: number): Float64Array {
  const wmax = maxAbs(field);
  const out = new Float64Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = brightness(sampleGrid(field, nx, ny, (x + 0.5) / w, (y + 0.5) / h), wmax);
  return out;
}
/** Small faint cross at the exciter point (same size and colour everywhere; u to the right, v upwards). */
const cross = (uv: readonly [number, number]) => {
  const st = `position:absolute;background:rgba(255,70,70,0.7);`;
  return `<span style="${st}left:calc(${(uv[0] * 100).toFixed(2)}% - 6px);top:calc(${((1 - uv[1]) * 100).toFixed(2)}% - 0.5px);width:12px;height:1px"></span><span style="${st}left:calc(${(uv[0] * 100).toFixed(2)}% - 0.5px);top:calc(${((1 - uv[1]) * 100).toFixed(2)}% - 6px);width:1px;height:12px"></span>`;
};
const marked = (img: string, uv: readonly [number, number]) => `<div class="t" style="position:relative">${img}${cross(uv)}</div>`;
function tilePng(b: ArrayLike<number>, w: number, h: number): string {
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = GRAY(b[i]);
  return uri(png(w, h, rgb));
}
/** App minus Referenz: rot = App heller, blau = Referenz heller. */
function diffPng(app: ArrayLike<number>, ref: ArrayLike<number>, w: number, h: number): string {
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const d = app[i] - ref[i];
    rgb[i * 3] = Math.round(30 + 225 * Math.max(0, d));
    rgb[i * 3 + 1] = 30;
    rgb[i * 3 + 2] = Math.round(30 + 225 * Math.max(0, -d));
  }
  return uri(png(w, h, rgb));
}

// ---------------------------------------------------------------- Stufe A
interface Row {
  plate: string;
  point: PointName;
  kind: string;
  f: number;
  nearestMode: number;
  nearestHz: number;
  cents: number;
  mappedModeIndex: number;
  mappedPlateHz: number;
  corrRef40App: number;
  corrRef150App: number;
  corrRef40Ref150: number;
  corrRef40Eta005App: number;
  whiteRef40: number;
  whiteRef150: number;
  whiteApp: number;
  refTop: string;
  ref150Top: string;
  appTop: string;
  appDominantMode: number;
  sameDominant: boolean;
  appLive: boolean;
  corrAppBrowser?: number;
  whiteBrowser?: number;
}
const topStr = (t: Dominant[]) => t.map((d) => `${d.mode}:${(100 * d.share).toFixed(0)}%`).join(' ');

interface Fields {
  ref40: Float32Array;
  ref150: Float32Array;
  app: Float32Array;
}
const fieldStore = new Map<string, Fields>();
const key = (plate: string, point: string, f: number) => `${plate}|${point}|${f.toFixed(4)}`;

function stageA(plates: Record<string, { p40: Plate; p150: Plate }>): Row[] {
  const rows: Row[] = [];
  for (const name of PLATES) {
    const { p40, p150 } = plates[name];
    const items = freqList(p40);
    const points = QUICK ? (['A'] as PointName[]) : POINT_NAMES;
    for (const point of points) {
      const part40 = participationAt(p40, POINTS[point]);
      const part150 = participationAt(p150, POINTS[point]);
      for (const it of items) {
        const r40 = referenceField(p40, it.f, part40, ETA_IDLE);
        const r40b = referenceField(p40, it.f, part40, ETA_AUDIO);
        const r150 = referenceField(p150, it.f, part150, ETA_IDLE);
        const nm = nearestMode(p40, it.f);
        const b40 = brightnessField(r40.field);
        const b150 = brightnessField(r150.field);
        const b40b = brightnessField(r40b.field);
        {
          const app = appField(p40, it.f, part40);
          const ba = brightnessField(app.field);
          rows.push({
            plate: name, point, kind: it.kind, f: it.f,
            nearestMode: nm.mode, nearestHz: nm.hz, cents: nm.cents,
            mappedModeIndex: mappedModeIndex(p40, it.f), mappedPlateHz: mappedPlateHz(p40, it.f),
            corrRef40App: pearson(b40, ba), corrRef150App: pearson(b150, ba), corrRef40Ref150: pearson(b40, b150), corrRef40Eta005App: pearson(b40b, ba),
            whiteRef40: mean(b40), whiteRef150: mean(b150), whiteApp: mean(ba),
            refTop: topStr(r40.top), ref150Top: topStr(r150.top), appTop: topStr(app.top),
            appDominantMode: app.top[0]?.mode ?? 0,
            sameDominant: !!app.top[0] && app.top[0].mode === r40.top[0].mode,
            appLive: app.live,
          });
          fieldStore.set(key(name, point, it.f), { ref40: r40.field, ref150: r150.field, app: app.field });
        }
      }
      log(`  stage A: plate ${name}, exciter ${point}: ${items.length} frequencies done`);
    }
  }
  return rows;
}

/** Quantisierte Ergebnisse (6 signifikante Stellen) fuer den Determinismus-Hash. */
function stageAHash(rows: Row[]): string {
  const num = (v: unknown) => (typeof v === 'number' ? r6(v) : v);
  return sha(JSON.stringify(rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !k.endsWith('Browser')).map(([k, v]) => [k, num(v)])))));
}

// ---------------------------------------------------------------- Stufe B
function writeWav(file: string, f: number): void {
  const N = 12 * SR;
  const b = Buffer.alloc(44 + N * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + N * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24);
  b.writeUInt32LE(SR * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(N * 2, 40);
  for (let i = 0; i < N; i++) b.writeInt16LE(Math.round(0.3 * 32767 * Math.sin((2 * Math.PI * f * i) / SR)), 44 + i * 2);
  writeFileSync(file, b);
}

const BROWSER_SIZE = 250;
const browserShots = new Map<string, { png: Buffer; gray: Uint8Array }>();

async function stageB(rows: Row[], plates: Record<string, { p40: Plate; p150: Plate }>): Promise<{ sampleRate: number; errors: string[] }> {
  log('\nstage B: building the app and starting vite preview');
  execFileSync('npm', ['run', 'build'], { stdio: 'ignore' });
  const PORT = 4999;
  const preview = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
  let sampleRate = 0;
  const errors: string[] = [];
  try {
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(`http://localhost:${PORT}/`)).ok) break;
      } catch {
        await sleep(250);
      }
    }
    const dir = join(tmpdir(), 'chladni-tone-check-wav');
    mkdirSync(dir, { recursive: true });
    const sel = rows.filter((r) => r.plate === 'quadrat' && r.point === SHEET_CFG.point);
    const p = plates.quadrat.p40;
    let k = 0;
    for (const r of sel) {
      const id = `f_${Math.round(r.f * 100)}`;
      const saved = `${OUT}/browser/${id}`;
      let shot: { png: Buffer; gray: Uint8Array };
      if (process.env.REUSE_B === '1' && existsSync(`${saved}.png`) && existsSync(`${saved}.gray`)) {
        shot = { png: readFileSync(`${saved}.png`), gray: new Uint8Array(readFileSync(`${saved}.gray`)) };
        sampleRate = SR;
      } else {
        const wav = join(dir, `${id}.wav`);
        writeWav(wav, r.f);
        const t = await captureTone(`http://localhost:${PORT}/`, wav, 9400 + (k++ % 50), { win: 1000, settleMs: 6000, size: BROWSER_SIZE, query: 'view=draw&exciter=fixed&about=0' });
        sampleRate = t.sampleRate;
        errors.push(...t.errors);
        shot = { png: t.png, gray: t.gray };
        mkdirSync(`${OUT}/browser`, { recursive: true });
        writeFileSync(`${saved}.png`, t.png);
        writeFileSync(`${saved}.gray`, t.gray);
      }
      browserShots.set(key('quadrat', r.point, r.f), shot);
      // Stufe A im Rendering der App (bilinear gesampelt, Helligkeitsfunktion) gegen das Canvas
      const fl = fieldStore.get(key('quadrat', r.point, r.f))!;
      const a = tileBrightness(fl.app, p.nx, p.ny, BROWSER_SIZE, BROWSER_SIZE);
      const b = Float64Array.from(shot.gray, (g) => Math.min(1, Math.max(0, (g - 17) / 215)));
      r.corrAppBrowser = pearson(a, b);
      r.whiteBrowser = mean(b);
      log(`  stage B ${r.f.toFixed(1).padStart(7)} Hz: correlation app offline / browser ${r.corrAppBrowser.toFixed(3)}`);
    }
  } finally {
    preview.kill();
  }
  return { sampleRate, errors };
}

// ---------------------------------------------------------------- Uebersichtsbilder
const css = `body{margin:0;padding:12px;background:#161616;color:#ddd;font:12px/1.35 ui-monospace,Menlo,monospace}
h2{font-size:14px;margin:18px 0 6px;color:#fff} .row{display:flex;gap:6px;align-items:flex-start;margin-bottom:6px;border-top:1px solid #333;padding-top:6px}
.lab{width:330px;flex:none;white-space:pre} .t{flex:none} .t img{display:block} .t div{color:#999;font-size:10px;margin-top:2px}
.hd{display:flex;gap:6px;color:#fff;margin-bottom:4px} .good{color:#8f8} .mid{color:#fd6} .bad{color:#f88}`;
const cls = (c: number) => (c >= 0.9 ? 'good' : c >= 0.6 ? 'mid' : 'bad');

async function contactSheet(rows: Row[], plates: Record<string, { p40: Plate; p150: Plate }>, file: string): Promise<void> {
  const photos = existsSync('reference-photos');
  let html = `<html><head><meta charset="utf-8"><style>${css}</style></head><body><div style="max-width:1100px"><b>contact sheet</b>, exciter A = (u ${POINTS.A[0].toFixed(2)}, v ${POINTS.A[1].toFixed(2)}), same point in all columns; exciter B = (u ${POINTS.B[0].toFixed(2)}, v ${POINTS.B[1].toFixed(2)}). u to the right, v upwards, origin lower left. this sheet: exciter ${SHEET_CFG.point}. the small cross marks the point (not in the difference column). columns: reference 40 modes | reference 150 modes | app offline | app in browser | difference (red: app brighter, blue: reference brighter)${photos ? ' | photo' : ''}. correlations are of the brightness fields.</div>`;
  for (const name of PLATES) {
    const p = plates[name].p40;
    const tw = name === 'quadrat' ? 150 : 224;
    const th = name === 'quadrat' ? 150 : 126;
    html += `<h2>plate ${name}</h2><div class="hd"><span style="width:330px">frequency, nearest eigenfrequency, correlations</span>${['reference 40', 'reference 150', 'app offline', 'app browser', 'difference', ...(photos ? ['photo'] : [])].map((t) => `<span style="width:${tw + 6}px">${t}</span>`).join('')}</div>`;
    for (const r of rows.filter((x) => x.plate === name && x.point === SHEET_CFG.point)) {
      const fl = fieldStore.get(key(name, r.point, r.f))!;
      const t40 = tileBrightness(fl.ref40, p.nx, p.ny, tw, th);
      const tApp = tileBrightness(fl.app, p.nx, p.ny, tw, th);
      const pt = POINTS[r.point];
      const p150 = plates[name].p150;
      const t150 = tileBrightness(fl.ref150, p150.nx, p150.ny, tw, th);
      const shot = browserShots.get(key(name, r.point, r.f));
      let browser = '<div class="t" style="color:#777">no browser run</div>';
      if (shot) {
        const g = new Uint8Array(BROWSER_SIZE * BROWSER_SIZE * 3);
        for (let i = 0; i < BROWSER_SIZE * BROWSER_SIZE; i++) g[i * 3] = g[i * 3 + 1] = g[i * 3 + 2] = shot.gray[i];
        browser = marked(`<img width="${tw}" height="${th}" src="${uri(png(BROWSER_SIZE, BROWSER_SIZE, g))}">`, pt);
      }
      const photoFile = `reference-photos/f_${String(Math.round(r.f)).padStart(4, '0')}.png`;
      const photo = photos && existsSync(photoFile) ? `<div class="t"><img width="${tw}" height="${th}" src="${uri(readFileSync(photoFile))}"></div>` : photos ? '<div class="t" style="color:#777">no photo</div>' : '';
      const lab =
        `${r.f.toFixed(1)} Hz  (${r.kind})\nnearest: mode ${r.nearestMode} at ${r.nearestHz.toFixed(1)} Hz, ${r.cents >= 0 ? '+' : ''}${r.cents.toFixed(0)} ct\n` +
        `app mode ${r.appDominantMode} | ref ${r.refTop.split(' ')[0]}\n` +
        `<span class="${cls(r.corrRef40App)}">ref40/app ${r.corrRef40App.toFixed(2)}</span>  ref150/app ${r.corrRef150App.toFixed(2)}\nref40/ref150 ${r.corrRef40Ref150.toFixed(2)}` +
        (r.corrAppBrowser !== undefined ? `  app/browser ${r.corrAppBrowser.toFixed(2)}` : '') +
        `\nwhite ref ${r.whiteRef40.toFixed(2)} app ${r.whiteApp.toFixed(2)}`;
      html += `<div class="row"><div class="lab">${lab}</div>${marked(`<img src="${tilePng(t40, tw, th)}">`, pt)}${marked(`<img src="${tilePng(t150, tw, th)}">`, pt)}${marked(`<img src="${tilePng(tApp, tw, th)}">`, pt)}${browser}<div class="t"><img src="${diffPng(tApp, t40, tw, th)}"></div>${photo}</div>`;
    }
  }
  await renderHtml(`${html}</body></html>`, 330 + 6 * (224 + 8) + 60, file, 9390);
}

async function sweepSheet(plates: Record<string, { p40: Plate; p150: Plate }>, file: string): Promise<{ n: number }> {
  const N = QUICK ? 6 : 60;
  const freqs = Array.from({ length: N }, (_, i) => 64 * Math.pow(4000 / 64, i / (N - 1)));
  let html = `<html><head><meta charset="utf-8"><style>${css} .sw{display:flex;gap:2px} .sw .c{flex:none;text-align:center;font-size:9px;color:#aaa} .sw img{display:block}</style></head><body><b>sweep sheet</b>: ${N} log spaced frequencies 64 Hz to 4 kHz. per block: reference (40 modes, damping 0.02, tilt 0) above, app below, exciter ${SHEET_CFG.point}.`;
  for (const name of PLATES) {
    const p = plates[name].p40;
    const part = participationAt(p, POINTS[SHEET_CFG.point]);
    const tw = name === 'quadrat' ? 84 : 128;
    const th = name === 'quadrat' ? 84 : 72;
    const cells = freqs.map((f) => {
      const ref = referenceField(p, f, part, ETA_IDLE);
      const app = appField(p, f, part);
      return { f, ref: tilePng(tileBrightness(ref.field, p.nx, p.ny, tw, th), tw, th), app: tilePng(tileBrightness(app.field, p.nx, p.ny, tw, th), tw, th), c: pearson(brightnessField(ref.field), brightnessField(app.field)) };
    });
    html += `<h2>plate ${name}</h2>`;
    const per = Math.ceil(N / 3);
    for (let g = 0; g < N; g += per) {
      const blk = cells.slice(g, g + per);
      html += `<div class="sw">${blk.map((c) => `<div class="c"><img src="${c.ref}"><img src="${c.app}">${c.f.toFixed(0)}<br><span class="${cls(c.c)}">${c.c.toFixed(2)}</span></div>`).join('')}</div><div style="height:10px"></div>`;
    }
  }
  await renderHtml(`${html}</body></html>`, 3000, file, 9391);
  return { n: N };
}

// ---------------------------------------------------------------- Ausgabe
function csv(rows: Row[]): string {
  const cols = Object.keys(rows[0]) as (keyof Row)[];
  return [cols.join(','), ...rows.map((r) => cols.map((c) => { const v = r[c]; return typeof v === 'string' ? `"${v}"` : typeof v === 'number' ? r6(v) : String(v ?? ''); }).join(','))].join('\n');
}

interface RangeStat {
  plate: string;
  point: PointName;
  lastModeHz: number;
  /** (a) Frequenzen bis zur letzten Mode der 40-Moden-Platte: bewertbar */
  valid: { n: number; meanCorr: number | null; shareAbove09: number | null; sameDominant: number };
  /** (b) darueber: nicht bewertbar, Referenz unphysikalisch (keine Mittelwerte, kein Anteil) */
  notAssessable: { n: number; frequencies: number[] };
}

/** Trennt die Auswertung nach gueltigem Bereich. Mittelwert und Anteil ueber 0.9 nur fuer (a), je Platte und Punkt. */
function rangeSummary(rows: Row[], plates: Record<string, { p40: Plate; p150: Plate }>): RangeStat[] {
  const out: RangeStat[] = [];
  for (const name of PLATES)
    for (const point of POINT_NAMES)
      {
        const sel = rows.filter((r) => r.plate === name && r.point === point);
        if (!sel.length) continue;
        const lastModeHz = plates[name].p40.freqs[plates[name].p40.nModes - 1];
        const a = sel.filter((r) => r.f <= lastModeHz);
        const b = sel.filter((r) => r.f > lastModeHz);
        out.push({
          plate: name, point, lastModeHz,
          valid: { n: a.length, meanCorr: a.length ? mean(a.map((r) => r.corrRef40App)) : null, shareAbove09: a.length ? a.filter((r) => r.corrRef40App > 0.9).length / a.length : null, sameDominant: a.filter((r) => r.sameDominant).length },
          notAssessable: { n: b.length, frequencies: b.map((r) => r.f) },
        });
      }
  return out;
}

function logRangeSummary(stats: RangeStat[]): void {
  log('\n=== summary by valid range (reference of 40 modes) ===');
  log('(a) f <= last mode of the 40-mode plate (quadrat 1077 Hz, 16x9 727 Hz): assessed. mean and share above 0.9 only here.');
  log('(b) f above: not assessable, reference unphysical (no mean, no share).');
  log('plate     point | (a) n  mean corr  corr>0.9     same dominant mode | (b) n  not assessable');
  for (const s of stats) {
    const v = s.valid;
    log(`${s.plate.padEnd(9)} ${s.point}     |     ${String(v.n).padStart(2)}   ${v.meanCorr === null ? '  n/a' : v.meanCorr.toFixed(2).padStart(5)}     ${v.shareAbove09 === null ? 'n/a' : `${Math.round(v.shareAbove09 * v.n)} of ${v.n} (${(100 * v.shareAbove09).toFixed(0)} %)`}`.padEnd(70) + `${v.sameDominant} of ${v.n}`.padEnd(9) + `| ${String(s.notAssessable.n).padStart(2)}     ${s.notAssessable.n ? s.notAssessable.frequencies.map((f) => f.toFixed(0)).join(', ') + ' Hz' : '-'}`);
  }
}

function summary(rows: Row[]): void {
  for (const name of PLATES) {
    const sel = rows.filter((r) => r.plate === name && r.point === SHEET_CFG.point);
    if (!sel.length) continue;
    log(`\n=== plate ${name}, exciter ${SHEET_CFG.point}: reference against app per frequency ===`);
    log('   f Hz  kind | corr ref40/app  ref150/app  ref40/ref150 | dominant mode ref40 -> app | nearest eigenmode (cents) | mapped mode idx | white ref/app' + (sel.some((r) => r.corrAppBrowser !== undefined) ? ' | app/browser' : ''));
    for (const r of sel)
      log(`${r.f.toFixed(1).padStart(7)}  ${r.kind} |   ${r.corrRef40App.toFixed(2).padStart(5)}       ${r.corrRef150App.toFixed(2).padStart(5)}       ${r.corrRef40Ref150.toFixed(2).padStart(5)}    | ${r.refTop.split(' ')[0].padEnd(8)} -> ${String(r.appDominantMode).padEnd(3)} ${r.sameDominant ? 'same' : '    '} | mode ${String(r.nearestMode).padEnd(3)} (${(r.cents >= 0 ? '+' : '') + r.cents.toFixed(0)}) | ${r.mappedModeIndex.toFixed(1).padStart(5)} | ${r.whiteRef40.toFixed(2)}/${r.whiteApp.toFixed(2)}` + (r.corrAppBrowser !== undefined ? ` | ${r.corrAppBrowser.toFixed(3)}` : ''));
  }
  log('\n=== summary per configuration (all frequencies of the plate) ===');
  log('plate     point n  | corr>0.9 (ref40/app)  mean corr  | same dominant mode | corr>0.9 (ref150/app) | worst case ref40/app');
  for (const name of PLATES)
    for (const point of POINT_NAMES)
      {
        const sel = rows.filter((r) => r.plate === name && r.point === point);
        if (!sel.length) continue;
        const worst = sel.reduce((a, b) => (b.corrRef40App < a.corrRef40App ? b : a));
        log(`${name.padEnd(9)} ${point}     ${String(sel.length).padStart(2)} | ${String(sel.filter((r) => r.corrRef40App > 0.9).length).padStart(3)} of ${sel.length}               ${mean(sel.map((r) => r.corrRef40App)).toFixed(2).padStart(5)}      | ${String(sel.filter((r) => r.sameDominant).length).padStart(3)} of ${sel.length}           | ${String(sel.filter((r) => r.corrRef150App > 0.9).length).padStart(3)} of ${sel.length}             | ${worst.f.toFixed(1)} Hz: ${worst.corrRef40App.toFixed(2)} (corr ref40/ref150 ${worst.corrRef40Ref150.toFixed(2)})`);
      }
  const b = rows.filter((r) => r.corrAppBrowser !== undefined);
  if (b.length) {
    const worst = b.reduce((a, c) => (c.corrAppBrowser! < a.corrAppBrowser! ? c : a));
    log(`\nstage B against stage A (quadrat, exciter ${SHEET_CFG.point}): ${b.length} frequencies, correlation > 0.95 in ${b.filter((r) => r.corrAppBrowser! > 0.95).length}, > 0.9 in ${b.filter((r) => r.corrAppBrowser! > 0.9).length}, mean ${mean(b.map((r) => r.corrAppBrowser!)).toFixed(3)}, worst ${worst.f.toFixed(1)} Hz: ${worst.corrAppBrowser!.toFixed(3)}`);
  }
}

// ---------------------------------------------------------------- Ablauf
async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  ensureModes150();
  const plates: Record<string, { p40: Plate; p150: Plate }> = {};
  for (const name of PLATES) plates[name] = { p40: loadPlate(DATA, name), p150: loadPlate(MODES150, name) };
  log(`tone check, output ${OUT}, sample rate ${SR}, ${QUICK ? 'QUICK' : 'full'}`);
  for (const name of PLATES) log(`plate ${name}: 40 modes ${plates[name].p40.freqs[0].toFixed(1)} to ${plates[name].p40.freqs[39].toFixed(0)} Hz, 150 modes up to ${plates[name].p150.freqs[149].toFixed(0)} Hz`);

  log('\nself test');
  let ok = true;
  for (const name of PLATES) for (const c of selfTest(plates[name].p40)) {
    log(`  ${c.ok ? 'ok  ' : 'FAIL'} [${name}] ${c.name} (${c.info})`);
    ok &&= c.ok;
  }
  if (!ok) {
    log('self test failed, aborting');
    process.exit(1);
  }

  log('\nstage A');
  const rows = stageA(plates);
  const hashA = stageAHash(rows);
  log(`stage A result hash ${hashA}`);

  let meta: { sampleRate: number; errors: string[] } | null = null;
  if (STAGE_B) meta = await stageB(rows, plates);
  else log('\nstage B skipped (STAGE_B=0)');

  const rangeStats = rangeSummary(rows, plates);
  writeFileSync(`${OUT}/results.json`, JSON.stringify({ date: stamp, sampleRate: SR, browserSampleRate: meta?.sampleRate ?? null, browserErrors: meta?.errors ?? null, stageAHash: hashA, validRangeSummary: rangeStats, rows }, null, 1));
  writeFileSync(`${OUT}/results.csv`, csv(rows));
  if (process.env.NO_SHEETS !== '1') {
    const t0 = Date.now();
    log('\nrendering the contact sheet');
    await contactSheet(rows, plates, `${OUT}/contact-sheet.png`);
    log(`  done in ${((Date.now() - t0) / 1000).toFixed(0)} s; rendering the sweep sheet`);
    await sweepSheet(plates, `${OUT}/sweep-sheet.png`);
    log(`  done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  summary(rows);
  logRangeSummary(rangeStats);
  if (meta) log(`browser: AudioContext sample rate ${meta.sampleRate} Hz, console errors ${meta.errors.length}`);
  log(`\nstage A hash ${hashA}\nwritten to ${OUT}: results.json, results.csv${process.env.NO_SHEETS === '1' ? '' : ', contact-sheet.png, sweep-sheet.png'}`);
}

void fieldHash;
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
