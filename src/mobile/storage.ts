// localStorage, ohne Fehler, wenn es gesperrt ist.

export function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* nicht gespeichert */
  }
}

export const KEYS = {
  intro: 'chladni.m.intro',
  moves: 'chladni.m.moves',
  character: 'chladni.m.character',
  look: 'chladni.m.look',
  size: 'chladni.m.size',
  ringSide: 'chladni.m.ringSide',
  ringRow: 'chladni.m.ringRow',
  video: 'chladni.m.video',
  ringHint: 'chladni.m.ringHint',
  dockHint: 'chladni.m.dockHint',
} as const;
