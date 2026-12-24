import { bandAmplitudes, makeBands, type Bands } from './bands';
import { BandProcessor, type ProcOpts } from './processor';

export const N_BANDS = 64;
const F_MIN = 40;
const F_MAX = 12000;

export class BandAnalyser {
  readonly node: AnalyserNode;
  readonly bands: Bands;
  readonly processor = new BandProcessor(N_BANDS);
  private readonly target = new Float64Array(N_BANDS);
  private spec: Float32Array<ArrayBuffer>;
  private binHz: number;
  private readonly sampleRate: number;

  constructor(ctx: AudioContext, fftSize = 4096) {
    this.sampleRate = ctx.sampleRate;
    this.node = ctx.createAnalyser();
    this.node.smoothingTimeConstant = 0; // Glaettung machen wir selbst
    this.node.minDecibels = -120;
    this.node.maxDecibels = 0;
    this.node.fftSize = fftSize;
    this.spec = new Float32Array(this.node.frequencyBinCount);
    this.binHz = ctx.sampleRate / fftSize;
    this.bands = makeBands(N_BANDS, F_MIN, Math.min(F_MAX, ctx.sampleRate * 0.45));
  }

  /** Letztes dB-Spektrum und Bin-Breite (fuer Peak-Picking). */
  get spectrum(): Float32Array {
    return this.spec;
  }

  get binWidthHz(): number {
    return this.binHz;
  }

  get amps(): Float64Array {
    return this.processor.amps;
  }

  get fftSize(): number {
    return this.node.fftSize;
  }

  /** Fensterlaenge der FFT in Sekunden. */
  get windowSeconds(): number {
    return this.node.fftSize / this.sampleRate;
  }

  setFftSize(n: number): void {
    this.node.fftSize = n;
    this.spec = new Float32Array(this.node.frequencyBinCount);
    this.binHz = this.sampleRate / n;
  }

  setOpts(o: Partial<ProcOpts>): void {
    Object.assign(this.processor.opts, o);
  }

  reset(): void {
    this.processor.reset();
  }

  /** Spektrum lesen und verarbeiten. Gibt zurueck, ob ein Signal ueber der Stille-Schwelle anliegt. */
  update(dt: number): boolean {
    this.node.getFloatFrequencyData(this.spec);
    bandAmplitudes(this.spec, this.binHz, this.bands, this.target);
    return this.processor.step(this.target, dt);
  }
}
