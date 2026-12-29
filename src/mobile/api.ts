// Was die Handy-Oberflaeche von der App braucht. main.ts stellt es bereit.

import type { Density, MicProblem } from './logic';

export type InputKind = 'mic' | 'file';

export interface AppApi {
  /** Aus einem Tipp heraus aufrufen (iOS). Liefert null oder den Grund, warum das Mikrofon nicht startete. */
  startMic(): Promise<MicProblem | null>;
  /** Oeffnet die Dateiauswahl; aus einem Tipp heraus aufrufen. */
  pickFile(): void;
  inputKind(): InputKind | null;
  /** Wird nach jedem Start und Ende eines Eingangs gerufen. */
  onInput(fn: () => void): void;
  stop(): void;
  /** true, wenn der Ton ausgefallen oder unterbrochen ist. */
  soundStopped(): boolean;
  /** Aus einem Tipp heraus aufrufen. */
  restart(): void;
  /** Pegel des Eingangs, 0 bis 1. */
  level(): number;
  moves(): 'touch' | 'auto';
  setMoves(v: 'touch' | 'auto'): void;
  character(): number;
  setCharacter(v: number): void;
  look(): 'ascii' | 'draw';
  setLook(v: 'ascii' | 'draw'): void;
  density(): Density;
  setDensity(v: Density): void;
  theme(): 'dark' | 'light';
  setTheme(v: 'dark' | 'light'): void;
  canRecord(): boolean;
  recording(): boolean;
  /** Aus einem Tipp heraus aufrufen. withSpot: die Anregungsstelle ist im Video zu sehen. */
  startRecording(withSpot: boolean): void;
  stopRecording(): void;
  onRecording(fn: (on: boolean) => void): void;
  /** Die fertige Aufnahme. */
  onVideo(fn: (file: File) => void): void;
  canFullscreen(): boolean;
  toggleFullscreen(): void;
}
