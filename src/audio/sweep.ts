// Idle-Sweep: Zustandsautomat (Idle <-> Input) und Ping-Pong-Oszillator. Ohne Audio testbar.

export const SWEEP_IN_S = 1; // Einblenden (Start und nach Stille)
export const SWEEP_OUT_S = 0.5; // Ausblenden, sobald ein Input Signal liefert
export const SWEEP_SILENCE_S = 5; // Stille, nach der der Sweep wieder einblendet

/** level 0..1: Anteil des Sweeps am Feld. */
export class SweepGate {
  level = 0;
  silentFor = 0;
  /** true, solange der Sweep gerade einblendet (level < 1). */
  get rising(): boolean {
    return this.level < 1;
  }

  /** hasInput: Input verbunden. live: Input liefert gerade Signal. */
  step(dt: number, hasInput: boolean, live: boolean): number {
    if (!hasInput) {
      this.silentFor = 0;
      this.level = Math.min(1, this.level + dt / SWEEP_IN_S);
    } else if (live) {
      this.silentFor = 0;
      this.level = Math.max(0, this.level - dt / SWEEP_OUT_S);
    } else {
      this.silentFor += dt;
      if (this.silentFor > SWEEP_SILENCE_S) this.level = Math.min(1, this.level + dt / SWEEP_IN_S);
    }
    return this.level;
  }
}

/** Frequenz faehrt logarithmisch (konstante Oktavgeschwindigkeit) von startHz nach topHz und zurueck. */
export class SweepOsc {
  pos = 0; // Oktaven ueber startHz
  dir = 1;
  constructor(
    public startHz = 64,
    /** Dauer eines vollen Durchlaufs (hin und zurueck) in Sekunden. */
    public periodS = 90,
  ) {}

  step(dt: number, topHz: number): number {
    const span = Math.max(0, Math.log2(topHz / this.startHz));
    this.pos += (this.dir * 2 * span * dt) / this.periodS;
    if (this.pos >= span) {
      this.pos = span;
      this.dir = -1;
    } else if (this.pos <= 0) {
      this.pos = 0;
      this.dir = 1;
    }
    return this.startHz * Math.pow(2, this.pos);
  }
}
