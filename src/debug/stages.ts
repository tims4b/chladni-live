// Zeit je Rechenstufe fuer die Messanzeige. Ohne ?debug=1 gibt es keine Uhr, die Aufrufstellen tun dann nichts.

export const STAGES = ['audio', 'drive', 'weights', 'sum', 'phase', 'peak', 'cells'] as const;
export type Stage = (typeof STAGES)[number];
export type StageTimes = Record<Stage, number>;

const zero = (): StageTimes => ({ audio: 0, drive: 0, weights: 0, sum: 0, phase: 0, peak: 0, cells: 0 });

export class StageClock {
  private ms = zero();
  private last = 0;
  /** Physiklaeufe seit dem letzten take(). */
  runs = 0;

  start(): void {
    this.last = performance.now();
  }

  /** Zeit seit start() oder dem letzten lap() der Stufe zuschlagen. */
  lap(stage: Stage): void {
    const now = performance.now();
    this.ms[stage] += now - this.last;
    this.last = now;
  }

  take(): { stages: StageTimes; runs: number } {
    const out = { stages: this.ms, runs: this.runs };
    this.ms = zero();
    this.runs = 0;
    return out;
  }
}

/** Fester kleiner Rechentest, um Geraete zu vergleichen (eine Million Gleitkomma-Schritte). Liefert ms. */
export function jsTest(): number {
  const a = new Float32Array(10000).fill(0.5);
  const b = new Float32Array(10000);
  const start = performance.now();
  for (let k = 0; k < 100; k++) for (let i = 0; i < a.length; i++) b[i] += a[i] * 1.0001;
  const ms = performance.now() - start;
  return b[0] > 0 ? ms : 0; // das Ergebnis wird gebraucht, sonst darf die Schleife entfallen
}
