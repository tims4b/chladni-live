// Laedt die Platten (scene-<name>.json klein vorab, modes-<name>.bin nur bei Bedarf) und haelt pro Platte
// Engine, Phase, Band-Zuordnung und Feldpuffer.

import { N_BANDS } from '../audio/analysis';
import { bandPlateFreqs } from '../audio/bands';
import type { PlateInfo } from '../layout/stage';
import { FieldEngine } from './engine';
import { Plate, type Scene } from './plate';

export const PLATE_NAMES = ['quadrat', '16x9', '21x9'] as const;

export interface PlateRuntime {
  name: string;
  plate: Plate;
  engine: FieldEngine;
  field: Float32Array;
  /** Band -> Modenfrequenz (gebrochener Modenindex), pro Platte. */
  plateHz: Float64Array;
  broadband: Float64Array;
  /** Teilnahme pro Frame (Breitband oder Wander-Punkt). */
  part: Float64Array;
  tmp: Float64Array;
  /** Idle-Sweep-Bereich in Hz: 0,7 f0 bis 1,05 f(N-1). */
  idleLo: number;
  idleHi: number;
}

export class PlateStore {
  readonly infos: PlateInfo[] = [];
  private scenes: Scene[] = [];
  private cache = new Map<string, Promise<PlateRuntime>>();

  constructor(private readonly base = `${import.meta.env.BASE_URL}data/`) {}

  /** Die kleinen scene-Dateien aller Platten (fuer Seitenverhaeltnisse). */
  async init(): Promise<void> {
    this.scenes = await Promise.all(
      PLATE_NAMES.map(async (n) => {
        const r = await fetch(`${this.base}scene-${n}.json`);
        if (!r.ok) throw new Error(`could not load scene-${n}.json`);
        return (await r.json()) as Scene;
      }),
    );
    this.infos.length = 0;
    this.scenes.forEach((s, i) => this.infos.push({ name: PLATE_NAMES[i], Lx: s.plate.Lx, Ly: s.plate.Ly }));
  }

  /** Lade (einmal) die Platte mit Index i. */
  load(i: number): Promise<PlateRuntime> {
    const name = PLATE_NAMES[i];
    let p = this.cache.get(name);
    if (!p) {
      p = (async () => {
        const r = await fetch(`${this.base}modes-${name}.bin`);
        if (!r.ok) throw new Error(`could not load modes-${name}.bin`);
        const plate = new Plate(this.scenes[i], await r.arrayBuffer());
        const f = plate.freqs;
        return {
          name,
          plate,
          engine: new FieldEngine(plate),
          field: new Float32Array(plate.nCells),
          plateHz: bandPlateFreqs(N_BANDS, f),
          broadband: plate.participation([]),
          part: new Float64Array(plate.nModes).fill(1),
          tmp: new Float64Array(plate.nModes),
          idleLo: 0.7 * f[0],
          idleHi: 1.05 * f[f.length - 1],
        };
      })();
      p.catch(() => this.cache.delete(name));
      this.cache.set(name, p);
    }
    return p;
  }

  get loaded(): string[] {
    return [...this.cache.keys()];
  }
}
