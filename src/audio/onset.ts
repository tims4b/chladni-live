// Onset-Erkennung ueber den spektralen Fluss der normierten Bandgewichte.

export class OnsetDetector {
  /** Schwelle als Vielfaches des laufenden Mittelwerts des Flusses. */
  sensitivity = 2;
  /** Mindestabstand zwischen zwei Onsets in Sekunden. */
  refractory = 0.12;
  /** Absolute Untergrenze des Flusses (mittleres Gewicht pro Band und Frame). */
  floor = 0.01;
  /** Sekunden seit dem letzten Onset. */
  age = Infinity;
  /** Letzter Fluss und laufender Mittelwert (Diagnose). */
  flux = 0;
  mean = 0;
  /** Mittelwert, gegen den der letzte Fluss verglichen wurde. */
  ref = 0;
  private prev: Float64Array | null = null;

  reset(): void {
    this.prev = null;
    this.age = Infinity;
    this.flux = 0;
    this.mean = 0;
  }

  /** Gibt true zurueck, wenn in diesem Frame ein Onset erkannt wurde. */
  step(amps: ArrayLike<number>, dt: number): boolean {
    const n = amps.length;
    this.age += dt;
    if (!this.prev || this.prev.length !== n) {
      this.prev = Float64Array.from(amps as ArrayLike<number> as number[]);
      return false;
    }
    let f = 0;
    for (let i = 0; i < n; i++) {
      const d = amps[i] - this.prev[i];
      if (d > 0) f += d;
      this.prev[i] = amps[i];
    }
    f /= n;
    this.flux = f;
    this.ref = this.mean;
    const on = f > Math.max(this.floor, this.sensitivity * this.mean) && this.age >= this.refractory;
    this.mean += (1 - Math.exp(-Math.max(0, dt) / 1)) * (f - this.mean);
    if (on) this.age = 0;
    return on;
  }
}
