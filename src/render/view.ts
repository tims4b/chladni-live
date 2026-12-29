import { plateToWindow, windowToGrid, type Stage } from '../layout/stage';
import { brightness, maxAbs, sampleGrid } from './brightness';
import { FontEntry, ensureFont } from './fonts';
import { LINE_HEIGHT, asciiGrid, buildLut, measureFont, measureRamp, uniqueChars, withSpaceFirst, type FontMetrics } from './ramp';

export type ViewMode = 'ascii' | 'draw';

export const DEFAULT_CHARSET = ' .,:;-~=+*xX%#@';
export const DEFAULT_CELL = 14; // CSS-Pixel Zeilenhoehe
const PIX_DIV = 4; // Zeichnungs-Modus: Zwischenbild bei 1/4 der Fensterauflösung

function parseHex(s: string): [number, number, number] {
  const m = /#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(s.trim());
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 0, 0];
}

export class View {
  mode: ViewMode = 'ascii';
  /** Zeilenhoehe einer Zelle in CSS-Pixeln. */
  cell = DEFAULT_CELL;
  /** Anzahl Zeichen/Zeilen im letzten ASCII-Frame (Anzeige). */
  cols = 0;
  rows = 0;
  /** Marker der Anregungspunkte (Plattenmeter) und Deckkraft 0..1. */
  markers: readonly (readonly [number, number])[] = [];
  markerAlpha = 0;
  /** Einrastpunkte als schwache Kreuze (Meter) und ihre Deckkraft. */
  guides: readonly (readonly [number, number])[] = [];
  guideAlpha = 0;
  private ctx: CanvasRenderingContext2D;
  private font: FontEntry | null = null;
  private lut: string[] = [' '];
  private metrics: FontMetrics = { advance: 0.6, lineHeight: LINE_HEIGHT };
  private token = 0;
  private off = document.createElement('canvas');
  private offCtx: CanvasRenderingContext2D;
  private img: ImageData | null = null;
  private lastRamp = '';
  private stage: Stage | null = null;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private uv = new Float32Array(0);
  private uvKey = '';
  private pixUv = new Float64Array(0);
  private pixUvKey = '';
  private colors: { theme: string | undefined; fg: [number, number, number]; bg: [number, number, number] } | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.offCtx = this.off.getContext('2d')!;
  }

  /** Canvas fuellt das Fenster (CSS-Pixel), scharf bei devicePixelRatio. */
  resize(w: number, h: number, dpr = window.devicePixelRatio || 1): void {
    this.w = Math.max(1, Math.floor(w));
    this.h = Math.max(1, Math.floor(h));
    this.dpr = dpr;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    this.off.width = Math.max(2, Math.ceil(this.w / PIX_DIV));
    this.off.height = Math.max(2, Math.ceil(this.h / PIX_DIV));
    this.img = this.offCtx.createImageData(this.off.width, this.off.height);
    this.uvKey = '';
    this.pixUvKey = '';
  }

  setStage(s: Stage): void {
    this.stage = s;
    this.uvKey = '';
    this.pixUvKey = '';
  }

  /** Font und/oder Zeichensatz setzen; misst die Rampe erst, wenn der Font geladen ist. */
  async configure(font: FontEntry, charset: string): Promise<{ ramp: string }> {
    const tok = ++this.token;
    // Leerzeichen ist immer Stufe 0 und kommt nicht aus dem Nutzertext
    const visible = (t: string) => uniqueChars(t).filter((c) => c.trim() !== '');
    let chars = visible(charset);
    if (chars.length === 0) chars = visible(DEFAULT_CHARSET);
    await ensureFont(font, chars.join(''));
    if (tok !== this.token) return { ramp: this.lastRamp };
    this.font = font;
    this.metrics = measureFont(font.family);
    const ramp = withSpaceFirst(measureRamp(font.family, chars, this.metrics));
    this.lut = buildLut(ramp);
    this.lastRamp = ramp.map((r) => r.ch).join('');
    this.uvKey = '';
    return { ramp: this.lastRamp };
  }

  get rampText(): string {
    return this.lastRamp;
  }

  draw(field: Float32Array, nx: number, ny: number): void {
    if (!this.stage) return;
    // Die Farben haengen nur am Theme; der berechnete Stil wird nicht in jedem Bild gelesen
    const theme = document.documentElement.dataset.theme;
    if (!this.colors || this.colors.theme !== theme) {
      const css = getComputedStyle(document.documentElement);
      this.colors = { theme, fg: parseHex(css.getPropertyValue('--fg')), bg: parseHex(css.getPropertyValue('--bg')) };
    }
    const { fg, bg } = this.colors;
    const wmax = maxAbs(field);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.mode === 'ascii') this.drawAscii(field, nx, ny, wmax, fg, bg);
    else this.drawPixels(field, nx, ny, wmax, fg, bg);
    if (this.guides.length && this.guideAlpha > 0.01) {
      const g = this.ctx;
      g.globalAlpha = 0.5 * this.guideAlpha;
      for (const [x, y] of this.guides) {
        const [gx, gy] = plateToWindow(this.stage, x, y);
        g.beginPath();
        g.moveTo(gx - 5, gy);
        g.lineTo(gx + 5, gy);
        g.moveTo(gx, gy - 5);
        g.lineTo(gx, gy + 5);
        g.lineWidth = 3;
        g.strokeStyle = `rgb(${bg})`;
        g.stroke();
        g.lineWidth = 1;
        g.strokeStyle = `rgb(${fg})`;
        g.stroke();
      }
      g.globalAlpha = 1;
    }
    if (this.markers.length && this.markerAlpha > 0.01) {
      const g = this.ctx;
      g.globalAlpha = this.markerAlpha;
      for (const [x, y] of this.markers) {
        const [mx, my] = plateToWindow(this.stage, x, y);
        g.beginPath();
        g.arc(mx, my, 7, 0, Math.PI * 2);
        g.lineWidth = 4;
        g.strokeStyle = `rgb(${bg})`;
        g.stroke();
        g.lineWidth = 1.5;
        g.strokeStyle = `rgb(${fg})`;
        g.stroke();
        g.beginPath();
        g.arc(mx, my, 1.5, 0, Math.PI * 2);
        g.fillStyle = `rgb(${fg})`;
        g.fill();
      }
      g.globalAlpha = 1;
    }
  }

  private drawAscii(
    f: Float32Array,
    nx: number,
    ny: number,
    wmax: number,
    fg: [number, number, number],
    bg: [number, number, number],
  ): void {
    const g = this.ctx;
    const st = this.stage!;
    g.fillStyle = `rgb(${bg})`;
    g.fillRect(0, 0, this.w, this.h);
    if (!this.font) return;
    const m = this.metrics;
    const { rows, cellH, fontSize, cellW, cols } = asciiGrid(this.w, this.h, this.cell, m);
    const x0 = (this.w - cols * cellW) / 2;
    this.cols = cols;
    this.rows = rows;
    // Zellmitte -> Rasterkoordinate (u,v), nur neu berechnen, wenn sich Layout, Buehne oder Font aendern
    const key = `${rows}x${cols}:${cellW.toFixed(3)}:${st.winW}x${st.winH}:${st.Lx}x${st.Ly}`;
    if (key !== this.uvKey) {
      this.uv = new Float32Array(rows * cols * 2);
      let k = 0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const [u, v] = windowToGrid(st, x0 + (c + 0.5) * cellW, (r + 0.5) * cellH);
          this.uv[k++] = u;
          this.uv[k++] = v;
        }
      }
      this.uvKey = key;
    }
    g.font = `${fontSize}px ${this.font.family}`;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.fillStyle = `rgb(${fg})`;
    g.fontKerning = 'none';
    g.textRendering = 'optimizeSpeed'; // keine Ligaturen
    const last = this.lut.length - 1;
    const uv = this.uv;
    let k = 0;
    for (let r = 0; r < rows; r++) {
      let line = '';
      for (let c = 0; c < cols; c++, k += 2) {
        line += this.lut[Math.round(brightness(sampleGrid(f, nx, ny, uv[k], uv[k + 1]), wmax) * last)];
      }
      g.fillText(line, x0, (r + 0.5) * cellH);
    }
  }

  private drawPixels(
    f: Float32Array,
    nx: number,
    ny: number,
    wmax: number,
    fg: [number, number, number],
    bg: [number, number, number],
  ): void {
    if (!this.img) return;
    const st = this.stage!;
    const W = this.off.width;
    const H = this.off.height;
    const d = this.img.data;
    // Pixelmitte -> Rasterkoordinate, nur neu berechnen, wenn sich Fenster oder Buehne aendern
    const key = `${W}x${H}:${this.w}x${this.h}`;
    if (key !== this.pixUvKey) {
      this.pixUv = new Float64Array(W * H * 2);
      let j = 0;
      for (let y = 0; y < H; y++) {
        const py = ((y + 0.5) / H) * this.h;
        for (let x = 0; x < W; x++) {
          const [u, v] = windowToGrid(st, ((x + 0.5) / W) * this.w, py);
          this.pixUv[j++] = u;
          this.pixUv[j++] = v;
        }
      }
      this.pixUvKey = key;
    }
    const uv = this.pixUv;
    let k = 0;
    for (let y = 0, j = 0; y < H; y++) {
      for (let x = 0; x < W; x++, j += 2) {
        const h = brightness(sampleGrid(f, nx, ny, uv[j], uv[j + 1]), wmax);
        d[k++] = bg[0] + (fg[0] - bg[0]) * h;
        d[k++] = bg[1] + (fg[1] - bg[1]) * h;
        d[k++] = bg[2] + (fg[2] - bg[2]) * h;
        d[k++] = 255;
      }
    }
    this.offCtx.putImageData(this.img, 0, 0);
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = 'high';
    this.ctx.drawImage(this.off, 0, 0, this.w, this.h);
  }
}
