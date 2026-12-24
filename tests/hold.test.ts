import { describe, expect, it } from 'vitest';
import { BandProcessor } from '../src/audio/processor';
import { SweepGate } from '../src/audio/sweep';
import { TUNING } from '../src/audio/tuning';

// Gehaltener Sinuston: ein Band bei -20 dB, Nachbarn durch Leckage schwaecher, Rest unter dem Rauschboden.
const tone = (): Float64Array => {
  const t = new Float64Array(64).fill(1e-6);
  t[30] = 0.1;
  t[29] = 0.02;
  t[31] = 0.02;
  return t;
};

describe('held tone', () => {
  it('keeps the pattern live and stable for 60 s and never hands over to the idle sweep', () => {
    const pr = new BandProcessor(64, { whiten: TUNING.whiten });
    const gate = new SweepGate();
    for (let i = 0; i < 180; i++) gate.step(1 / 60, false, false); // Idle bis level 1
    expect(gate.level).toBe(1);
    const x = tone();
    let liveFrames = 0;
    let frames = 0;
    let maxLevelAfterStart = 0;
    let prev: number[] | null = null;
    let lateChange = 0;
    for (let i = 0; i < 60 * 60; i++) {
      const live = pr.step(x, 1 / 60);
      gate.step(1 / 60, true, !pr.silent); // Sweep haengt am absoluten Pegel mit Hysterese
      if (i > 60) {
        frames++;
        if (live) liveFrames++;
        maxLevelAfterStart = Math.max(maxLevelAfterStart, gate.level);
      }
      if (i > 30 * 60 && prev) lateChange = Math.max(lateChange, ...Array.from(pr.amps, (v, k) => Math.abs(v - prev![k])));
      prev = Array.from(pr.amps);
    }
    expect(liveFrames).toBe(frames); // das Muster wird durchgehend aktualisiert
    expect(maxLevelAfterStart).toBe(0); // kein Wechsel zu Idle
    expect(Math.max(...pr.amps)).toBeGreaterThan(0.5); // Whitening zieht den Ton nicht auf null
    expect(lateChange).toBeLessThan(1e-3); // stabil
  });
  it('a held tone below the hold level still counts as silence, quiet noise does not hold the pattern', () => {
    const pr = new BandProcessor(64, { whiten: TUNING.whiten });
    const x = new Float64Array(64).fill(1e-6);
    x[30] = 10 ** (-70 / 20); // knapp ueber dem Rauschboden, aber unter dem Haltepegel
    let live = 0;
    for (let i = 0; i < 600; i++) if (pr.step(x, 1 / 60)) live++;
    expect(live).toBe(0);
  });
});
