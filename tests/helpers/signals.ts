// Vier Testsignale und die App-Kette offline (Analyse wie der AnalyserNode, dann wie die Bildschleife):
// liefert je Bild die Eingaben fuer FieldEngine.update.

import { makeFft } from '../../scripts/fft';
import { bandAmplitudes, bandPlateFreqs, makeBands } from '../../src/audio/bands';
import { BandProcessor } from '../../src/audio/processor';
import { PeakTracker, pickPeaks, DEFAULT_PEAKS } from '../../src/audio/peaks';
import { Shaper, AUTO_POINT } from '../../src/audio/shaper';
import type { AltPath, FieldEngine } from '../../src/physics/engine';
import type { Plate } from '../../src/physics/plate';
import { DEFAULT_PARAMS as P } from '../../src/ui/debug';

const SR = 44100;
const FPS = 60;
const N = P.fft;

export type SignalName = 'tone' | 'sweep' | 'noise' | 'music';
export const SIGNALS: SignalName[] = ['tone', 'sweep', 'noise', 'music'];

/** music ist ein Ersatzsignal: Basstoene, Akkorde mit Obertoenen und ein Schlag je Viertel. */
export function makeSignal(name: SignalName, seconds: number): Float32Array {
  const x = new Float32Array(Math.ceil(seconds * SR));
  let seed = 12345;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  let phase = 0;
  const chords = [[220, 277.2, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7], [164.8, 207.7, 246.9]];
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    if (name === 'tone') x[i] = 0.3 * Math.sin(2 * Math.PI * 440 * t);
    else if (name === 'sweep') {
      phase += (2 * Math.PI * 80 * Math.pow(50, t / seconds)) / SR;
      x[i] = 0.3 * Math.sin(phase);
    } else if (name === 'noise') x[i] = 0.2 * rnd();
    else {
      const beat = (t * 2) % 1;
      const chord = chords[Math.floor(t / 1) % chords.length];
      let v = 0.25 * Math.sin(2 * Math.PI * (chord[0] / 2) * t) * Math.exp(-2 * beat);
      for (const f of chord) for (let h = 1; h <= 4; h++) v += (0.08 / h) * Math.sin(2 * Math.PI * f * h * t);
      v += 0.3 * rnd() * Math.exp(-30 * beat);
      x[i] = v;
    }
  }
  return x;
}

export interface Drive {
  hz: ArrayLike<number>;
  amps: ArrayLike<number>;
  part: Float64Array;
  slew: number;
  fade: number;
  alt: AltPath;
  dt: number;
}

/** Ruft fn fuer jedes Bild mit Signal auf. */
export function forEachFrame(plate: Plate, signal: Float32Array, fn: (d: Drive, frame: number) => void): void {
  const fft = makeFft(N);
  const db = new Float32Array(N / 2);
  const bands = makeBands(64, 40, Math.min(12000, SR * 0.45));
  const target = new Float64Array(64);
  const processor = new BandProcessor(64);
  const shaper = new Shaper();
  const tracker = new PeakTracker();
  const peakHz = new Float64Array(tracker.maxTracks);
  const plateHz = bandPlateFreqs(64, plate.freqs);
  const part = plate.participation([[0.3 * plate.Lx, 0.6 * plate.Ly]]);
  const rms = Math.sqrt(part.reduce((s, v) => s + v * v, 0) / part.length);
  for (let n = 0; n < part.length; n++) part[n] /= rms;
  const dt = 1 / FPS;
  const frames = Math.floor((signal.length / SR) * FPS);
  for (let k = 0; k < frames; k++) {
    fft(signal, Math.round(((k + 1) * SR) / FPS), db);
    bandAmplitudes(db, SR / N, bands, target);
    if (!processor.step(target, dt)) continue;
    const sh = shaper.step(processor.amps, dt, plate, {
      focus: P.focus,
      keepK: P.keepK,
      hysteresis: P.hystPct / 100,
      slewHigh: P.slewHigh,
      slewLow: P.slewLow,
      onsetS: P.onsetMs / 1000,
      onsetSens: P.onsetSens,
      wander: false,
      ...AUTO_POINT,
    });
    tracker.step(pickPeaks(db, SR / N, { ...DEFAULT_PEAKS, k: P.peakK, floorDb: P.floorDb - 5 }), dt);
    tracker.plateHz(plate.freqs, peakHz);
    const alt = { hz: peakHz, amps: tracker.amps, tilt: P.peakTilt, mix: P.character };
    fn({ hz: plateHz, amps: shaper.amps, part, slew: sh.slew, fade: processor.fade, alt, dt }, k);
  }
}

export function step(engine: FieldEngine, d: Drive, out: Float32Array): void {
  engine.update(d.hz, d.amps, d.part, P.eta, 1, d.dt, out, P.tilt, d.slew, d.fade, P.focus, P.qTauMs / 1000, d.alt);
}
