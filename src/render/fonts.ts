// Font-Registry: gebuendelte OFL-Fonts (public/fonts), "system mono" und lokale Dateien.

export interface FontEntry {
  id: string;
  label: string;
  /** CSS font-family Wert (ohne Groesse). */
  family: string;
  /** Schon geladen? Fuer system mono sofort true. */
  custom?: boolean;
}

const BUNDLED: { id: string; label: string; file: string }[] = [
  { id: 'Departure Mono', label: 'departure mono', file: 'DepartureMono-Regular.woff2' },
  { id: 'Commit Mono', label: 'commit mono', file: 'CommitMono-Regular.woff2' },
  { id: 'Martian Mono', label: 'martian mono', file: 'MartianMono-Regular.woff2' },
  { id: 'Azeret Mono', label: 'azeret mono', file: 'AzeretMono-Regular.woff2' },
  { id: 'VT323', label: 'vt323', file: 'VT323-Regular.woff2' },
];

export const SYSTEM_MONO = 'ui-monospace, Menlo, Consolas, monospace';

export const fontList: FontEntry[] = [
  ...BUNDLED.map((b) => ({ id: b.id, label: b.label, family: `"${b.id}", monospace` })),
  { id: 'system mono', label: 'system mono', family: SYSTEM_MONO },
];

/** Registriert die gebundelten Fonts per FontFace (kein CSS noetig). */
export function registerBundledFonts(base = `${import.meta.env.BASE_URL}fonts/`): void {
  for (const b of BUNDLED) {
    const face = new FontFace(b.id, `url(${base}${b.file})`, { display: 'block' });
    document.fonts.add(face);
  }
}

/** Font laden und warten, bis er nutzbar ist. Text sorgt dafuer, dass die richtigen Glyphen da sind. */
export async function ensureFont(entry: FontEntry, text: string): Promise<void> {
  if (entry.id === 'system mono') return;
  await document.fonts.load(`32px ${entry.family}`, text || 'M');
  await document.fonts.ready;
}

/** Eigene Font-Datei laden (bleibt im Browser). */
export async function loadCustomFont(file: File): Promise<FontEntry> {
  const buf = await file.arrayBuffer();
  const id = `custom-${fontList.filter((f) => f.custom).length + 1}`;
  const face = new FontFace(id, buf);
  await face.load(); // wirft bei ungueltiger Datei
  document.fonts.add(face);
  const entry: FontEntry = {
    id,
    label: `${file.name.replace(/\.[^.]+$/, '').toLowerCase()} (file)`,
    family: `"${id}", monospace`,
    custom: true,
  };
  fontList.push(entry);
  return entry;
}

/** Schrift fuer UI und ASCII-Darstellung (CSS-Variable --font). */
export function applyUiFont(family: string): void {
  document.documentElement.style.setProperty('--font', family);
  document.documentElement.style.setProperty('--nudge', `${textNudge(family)}px`);
}

/**
 * Vertikaler Versatz (px) der Kleinbuchstaben-Mitte gegen die Mitte einer Zeile mit line-height 1.
 * Positiv: Text sitzt zu tief. Wird als --nudge auf Buttons und Selects angewandt.
 */
export function textNudge(family: string, sizePx = 12): number {
  const g = document.createElement('canvas').getContext('2d');
  if (!g) return 0;
  g.font = `${sizePx}px ${family}`;
  const m = g.measureText('xaeos');
  if (!m.fontBoundingBoxAscent) return 0;
  const inkCenterAbove = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
  const baselineFromTop = (sizePx - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 + m.fontBoundingBoxAscent;
  return Math.round((baselineFromTop - inkCenterAbove - sizePx / 2) * 2) / 2;
}
