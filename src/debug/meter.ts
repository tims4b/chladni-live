// Messwerte fuer die Anzeige auf Touch-Geraeten und die Versuchs-Schalter. Reine Logik, ohne DOM.

import { STAGES, type StageTimes } from './stages';

export interface Switches {
  /** Obergrenze fuer das Pixelverhaeltnis des Canvas. */
  dpr: number | null;
  /** Obergrenze fuer die Bildrate des Zeichnens; Audioanalyse und Physik laufen weiter. */
  fps: number | null;
  /** ascii: nur geaenderte Zellen neu zeichnen. */
  dirty: boolean;
  /** Leeres Bild ohne Zeichen, als Grundaufwand. */
  plain: boolean;
  /** Feld hoechstens so oft pro Sekunde berechnen; gezeichnet wird weiter mit voller Rate. */
  physhz: number | null;
  /** Nur die ersten Moden summieren. */
  modes: number | null;
}

/** Die Schalter wirken nur mit ?debug=1. */
export function parseSwitches(q: URLSearchParams, debugOn: boolean): Switches {
  const positive = (name: string) => {
    const v = Number(q.get(name));
    return debugOn && Number.isFinite(v) && v > 0 ? v : null;
  };
  const modes = positive('modes');
  return {
    dpr: positive('dpr'),
    fps: positive('fps'),
    dirty: debugOn && q.get('dirty') === '1',
    plain: debugOn && q.get('plain') === '1',
    physhz: positive('physhz'),
    modes: modes === null ? null : Math.max(1, Math.floor(modes)),
  };
}

/** Laesst hoechstens fps Bilder pro Sekunde durch, im Mittel genau, auch wenn der Bildschirmtakt nicht aufgeht. */
export class FrameLimiter {
  private next = -Infinity;
  private readonly interval: number;
  constructor(fps: number) {
    this.interval = 1000 / fps;
  }

  ready(nowMs: number): boolean {
    if (nowMs < this.next - 1) return false; // 1 ms Spielraum fuer das Zittern des Takts
    // nach einer laengeren Pause neu beginnen statt aufzuholen
    this.next = nowMs - this.next > this.interval ? nowMs + this.interval : this.next + this.interval;
    return true;
  }
}

/** Ein gezeichnetes Bild: Zeitpunkt und Skriptzeiten in ms. */
export interface Frame {
  t: number;
  compute: number;
  draw: number;
  other: number;
  stages: StageTimes;
  /** Physiklaeufe fuer dieses Bild. */
  runs: number;
}

export interface Summary {
  fps: number;
  worstFps: number;
  gapMs: number;
  compute: number;
  draw: number;
  other: number;
  /** Bilder mit mehr als SLOW_MS Abstand. */
  slow: number;
  stages: StageTimes;
  runs: number;
}

export const WINDOW_MS = 2000;
export const SLOW_MS = 33.5;

export class FrameStats {
  private frames: (Frame & { gap: number })[] = [];
  private last: number | null = null;

  push(f: Frame): void {
    if (this.last !== null) this.frames.push({ ...f, gap: f.t - this.last });
    this.last = f.t;
    while (this.frames.length && f.t - this.frames[0].t > WINDOW_MS) this.frames.shift();
  }

  summary(): Summary | null {
    const n = this.frames.length;
    if (!n) return null;
    const mean = (k: 'gap' | 'compute' | 'draw' | 'other') => this.frames.reduce((s, f) => s + f[k], 0) / n;
    const gapMs = mean('gap');
    return {
      fps: 1000 / gapMs,
      worstFps: 1000 / Math.max(...this.frames.map((f) => f.gap)),
      gapMs,
      compute: mean('compute'),
      draw: mean('draw'),
      other: mean('other'),
      slow: this.frames.filter((f) => f.gap > SLOW_MS).length,
      stages: Object.fromEntries(STAGES.map((k) => [k, this.frames.reduce((s, f) => s + f.stages[k], 0) / n])) as StageTimes,
      runs: this.frames.reduce((s, f) => s + f.runs, 0) / n,
    };
  }
}

export type Verdict = 'smooth' | 'script' | 'gpu';

/** smooth: Bilder kommen rechtzeitig. script: das Skript fuellt den Bildabstand fast aus. Sonst GPU oder Zusammensetzen. */
export function verdict(scriptMs: number, gapMs: number, fpsLimit: number | null): Verdict {
  if (gapMs <= Math.max(20, fpsLimit ? 1150 / fpsLimit : 0)) return 'smooth';
  return scriptMs >= 0.7 * gapMs ? 'script' : 'gpu';
}
