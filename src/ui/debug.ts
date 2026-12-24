// Debug-Overlay (Taste "d"): Entwickler-Regler mit Einheiten und Messwerte.

import { TUNING } from '../audio/tuning';

export interface Params {
  fft: number; // samples
  attackMs: number;
  releaseMs: number;
  normS: number;
  floorDb: number;
  baseline: number;
  gamma: number;
  eta: number;
  tilt: number;
  phaseMs: number;
  relFloorPct: number;
  maxGainDb: number;
  fadeMs: number;
  minActPct: number;
  slewHigh: number;
  slewLow: number;
  onsetMs: number;
  onsetSens: number;
  qTauMs: number;
  hystPct: number;
  focus: number;
  keepK: number;
  forcePlate: string;
  character: number;
  excSource: string;
  peakK: number;
  peakTilt: number;
  sweepHz: number;
  sweepPeriodS: number;
}

export const DEFAULT_PARAMS: Params = {
  fft: 4096,
  attackMs: 40,
  releaseMs: 100,
  normS: 3,
  floorDb: -70,
  baseline: 0.5,
  gamma: 0.5,
  eta: 0.05,
  tilt: TUNING.tilt,
  phaseMs: 100,
  relFloorPct: 10,
  maxGainDb: 20,
  fadeMs: 150,
  minActPct: 5,
  slewHigh: 20,
  slewLow: 1,
  onsetMs: 150,
  onsetSens: 2,
  qTauMs: 150,
  hystPct: 70,
  focus: 1,
  keepK: 64,
  forcePlate: 'auto',
  character: 0.25,
  excSource: 'point',
  peakK: 6,
  peakTilt: 0.25,
  sweepHz: 64,
  sweepPeriodS: 90,
};

interface Slider {
  key: Exclude<keyof Params, 'fft' | 'eta' | 'forcePlate' | 'excSource' | 'character'>;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  hint: string;
}

const SLIDERS: Slider[] = [
  { key: 'attackMs', label: 'attack', unit: 'ms', min: 2, max: 100, step: 1, hint: 'how fast a band rises' },
  { key: 'releaseMs', label: 'release', unit: 'ms', min: 50, max: 1500, step: 10, hint: 'how slowly it falls' },
  { key: 'normS', label: 'normalize window', unit: 's', min: 0.5, max: 10, step: 0.5, hint: 'running mean per band' },
  { key: 'floorDb', label: 'noise floor', unit: 'db', min: -100, max: -40, step: 1, hint: 'mean never below this' },
  { key: 'baseline', label: 'baseline', unit: 'x mean', min: 0, max: 1, step: 0.05, hint: '0 = divide only, 1 = only what rises above the mean' },
  { key: 'gamma', label: 'compression', unit: 'exponent', min: 0.25, max: 1, step: 0.05, hint: '1 = linear, 0.5 = square root' },
  { key: 'tilt', label: 'low mode balance', unit: '0..1', min: 0, max: 1, step: 0.05, hint: '0 = formula as is (bass mode dominates), 1 = fully balanced' },
  { key: 'relFloorPct', label: 'relative floor', unit: '% of mean', min: 0, max: 50, step: 1, hint: 'divisor never below this share of the overall mean level' },
  { key: 'maxGainDb', label: 'max gain', unit: 'db', min: 0, max: 40, step: 1, hint: 'limit of the normalization boost' },
  { key: 'minActPct', label: 'min activity', unit: '% of weights', min: 0, max: 30, step: 1, hint: 'below this mean weight the input counts as silence (pattern holds)' },
  { key: 'fadeMs', label: 'fade in', unit: 'ms', min: 0, max: 400, step: 10, hint: 'blend in after silence' },
  { key: 'slewHigh', label: 'slew after onset', unit: 'shape/s', min: 1, max: 60, step: 1, hint: 'max speed of the pattern change right after an onset (unit-length q vector per second)' },
  { key: 'slewLow', label: 'slew between onsets', unit: 'shape/s', min: 0.2, max: 10, step: 0.2, hint: 'max speed of the change between onsets' },
  { key: 'onsetMs', label: 'onset window', unit: 'ms', min: 20, max: 400, step: 10, hint: 'how long the high slew limit applies after an onset' },
  { key: 'onsetSens', label: 'onset threshold', unit: 'x mean flux', min: 1, max: 5, step: 0.1, hint: 'lower = more onsets' },
  { key: 'qTauMs', label: 'weight smoothing', unit: 'ms', min: 0, max: 500, step: 10, hint: 'time constant of the mode weights, separate from the band release (0 = off)' },
  { key: 'hystPct', label: 'band hysteresis', unit: '% of Kth band', min: 30, max: 100, step: 5, hint: 'a band stays in the strongest set until it falls below this share of the Kth band (100 = off)' },
  { key: 'focus', label: 'focus', unit: 'exponent', min: 0.5, max: 3, step: 0.1, hint: '1 = as is, up to 3 = the strongest bands and modes win (fewer modes, clearer figures)' },
  { key: 'keepK', label: 'keep strongest bands', unit: 'bands', min: 1, max: 64, step: 1, hint: '64 = all, 8 to 1 = only the K strongest bands per frame' },
  { key: 'sweepHz', label: 'sweep start', unit: 'hz', min: 20, max: 400, step: 1, hint: 'idle sweep: start and lower turning point' },
  { key: 'sweepPeriodS', label: 'sweep duration', unit: 's per full pass', min: 20, max: 300, step: 5, hint: 'idle sweep: start to top mode and back, constant speed in octaves' },
  { key: 'peakK', label: 'peaks: lines', unit: 'count', min: 2, max: 12, step: 1, hint: 'peaks mode: number of strongest spectral lines' },
  { key: 'peakTilt', label: 'peaks: low mode balance', unit: '0..1', min: 0, max: 1, step: 0.05, hint: 'peaks mode only: like low mode balance. 1 = all modes about equal (many active), 0 = bass modes dominate' },
  { key: 'phaseMs', label: 'phase smoothing', unit: 'ms', min: 20, max: 400, step: 10, hint: 'time constant of the global phase' },
];

export class DebugOverlay {
  readonly root: HTMLElement;
  private readonly out: Record<string, HTMLElement> = {};

  constructor(
    params: Params,
    onChange: (key: keyof Params) => void,
    enabled = true,
  ) {
    const root = document.createElement('div');
    root.id = 'debug';
    root.hidden = true;
    this.root = root;
    // Not enabled (no ?debug=1 in the url): nothing is built or shown, key d does nothing
    if (!enabled) return;
    root.innerHTML = '<b>debug (press d to hide)</b>';

    // fft
    root.append(this.row('fft size', 'samples', 'window length of the spectrum analysis', (box) => {
      const sel = document.createElement('select');
      for (const n of [2048, 4096, 8192]) sel.add(new Option(String(n), String(n)));
      sel.value = String(params.fft);
      sel.addEventListener('change', () => {
        params.fft = Number(sel.value);
        onChange('fft');
      });
      box.append(sel);
    }));

    // Platte erzwingen
    root.append(this.row('force plate', 'plate', 'auto = by window shape', (box) => {
      const sel = document.createElement('select');
      for (const n of ['auto', 'quadrat', '16x9', '21x9']) sel.add(new Option(n, n));
      sel.value = params.forcePlate;
      sel.addEventListener('change', () => {
        params.forcePlate = sel.value;
        onChange('forcePlate');
      });
      box.append(sel);
    }));

    // Anregungsquelle: Punktantrieb (Standard) oder Breitband p=1 (nur Diagnose)
    root.append(this.row('exciter source', 'debug', 'point = real exciter (auto, hand, fixed). centre = the fixed point is the plate middle (symmetric modes only). broadband = every mode equal, not a real source', (box) => {
      const sel = document.createElement('select');
      for (const n of ['point', 'centre', 'broadband']) sel.add(new Option(n, n));
      sel.value = params.excSource;
      sel.addEventListener('change', () => {
        params.excSource = sel.value;
        onChange('excSource');
      });
      box.append(sel);
    }));

    // eta (log)
    root.append(this.row('damping eta', 'dimensionless', 'resonance width: small = sharp single modes, large = blend', (box, val) => {
      const r = document.createElement('input');
      r.type = 'range';
      r.min = '0';
      r.max = '100';
      const toS = (e: number) => (100 * Math.log(e / 0.005)) / Math.log(0.3 / 0.005);
      const toE = (v: number) => 0.005 * Math.pow(0.3 / 0.005, v / 100);
      r.value = String(toS(params.eta));
      val.textContent = params.eta.toFixed(3);
      r.addEventListener('input', () => {
        params.eta = toE(Number(r.value));
        val.textContent = params.eta.toFixed(3);
        onChange('eta');
      });
      box.append(r);
    }));

    for (const s of SLIDERS) {
      root.append(this.row(s.label, s.unit, s.hint, (box, val) => {
        const r = document.createElement('input');
        r.type = 'range';
        r.min = String(s.min);
        r.max = String(s.max);
        r.step = String(s.step);
        r.id = `dbg-${s.key}`;
        r.value = String(params[s.key]);
        val.textContent = String(params[s.key]);
        r.addEventListener('input', () => {
          params[s.key] = Number(r.value);
          val.textContent = r.value;
          onChange(s.key);
        });
        box.append(r);
      }));
    }

    for (const id of ['pointer', 'latency', 'phase', 'shares', 'frame']) {
      const pre = document.createElement('pre');
      this.out[id] = pre;
      root.append(pre);
    }

    window.addEventListener('keydown', (e) => {
      if (e.key !== 'd' || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') && (t as HTMLInputElement).type !== 'range') return;
      root.hidden = !root.hidden;
    });
    document.body.append(root);
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  set(id: 'pointer' | 'latency' | 'phase' | 'shares' | 'frame', text: string): void {
    if (this.out[id]) this.out[id].textContent = text;
  }

  private row(label: string, unit: string, hint: string, fill: (box: HTMLElement, val: HTMLElement) => void): HTMLElement {
    const row = document.createElement('label');
    const head = document.createElement('span');
    const val = document.createElement('span');
    val.className = 'v';
    head.append(`${label} (${unit}) `, val);
    const h = document.createElement('small');
    h.textContent = hint;
    const box = document.createElement('div');
    fill(box, val);
    row.append(head, box, h);
    return row;
  }
}
