// Was die Handy-Oberflaeche von der App braucht. main.ts stellt es bereit.

export type InputKind = 'mic' | 'file';

export interface AppApi {
  /** Aus einem Tipp heraus aufrufen (iOS). false: das Mikrofon liess sich nicht oeffnen. */
  startMic(): Promise<boolean>;
  /** Oeffnet die Dateiauswahl; aus einem Tipp heraus aufrufen. */
  pickFile(): void;
  inputKind(): InputKind | null;
  /** Wird nach jedem Start und Ende eines Eingangs gerufen. */
  onInput(fn: () => void): void;
}
