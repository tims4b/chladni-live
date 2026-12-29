// Dichte-Rampe: pro Font die Tinte jedes Zeichens messen und danach sortieren.

export interface RampChar {
  ch: string;
  /** Tintendichte normiert auf 0..1 (1 = dichtestes Zeichen des Satzes). */
  density: number;
}

export interface FontMetrics {
  /** Zellbreite in Einheiten der Schriftgroesse (Advance des Fonts). */
  advance: number;
  /** Zellhoehe in Einheiten der Schriftgroesse. */
  lineHeight: number;
}

export const LINE_HEIGHT = 1.15;

/** ASCII-Raster zu einer Flaeche: ganze Zeilen nahe der Zellhoehe, so viele Spalten, dass die Breite gefuellt ist. */
export function asciiGrid(w: number, h: number, cell: number, m: FontMetrics) {
  const rows = Math.max(1, Math.round(h / cell));
  const cellH = h / rows;
  const fontSize = cellH / m.lineHeight;
  const cellW = m.advance * fontSize;
  return { rows, cellH, fontSize, cellW, cols: Math.max(1, Math.ceil(w / cellW)) };
}

export function measureFont(family: string): FontMetrics {
  const c = document.createElement('canvas').getContext('2d')!;
  c.font = `100px ${family}`;
  return { advance: c.measureText('M').width / 100, lineHeight: LINE_HEIGHT };
}

/** Eindeutige Zeichen aus dem Eingabetext (ohne Steuerzeichen und Zeilenumbrueche). */
export function uniqueChars(text: string): string[] {
  const seen = new Set<string>();
  for (const ch of Array.from(text)) {
    if (ch === '\n' || ch === '\r' || ch === '\t') continue;
    seen.add(ch === ' ' ? ' ' : ch);
  }
  return [...seen];
}

/** Rendert jedes Zeichen auf ein Offscreen-Canvas und zaehlt die Tintenpixel (Alpha-Summe). */
export function measureRamp(family: string, chars: string[], metrics = measureFont(family)): RampChar[] {
  const size = 48;
  const w = Math.max(4, Math.ceil(metrics.advance * size));
  const h = Math.ceil(metrics.lineHeight * size);
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.font = `${size}px ${family}`;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillStyle = '#000';

  const raw = chars.map((ch) => {
    g.clearRect(0, 0, w, h);
    g.fillText(ch, 0, h / 2);
    const px = g.getImageData(0, 0, w, h).data;
    let ink = 0;
    for (let i = 3; i < px.length; i += 4) ink += px[i];
    return { ch, ink: ink / 255 / (w * h) };
  });
  return normalizeRamp(raw);
}

/** Sortiert nach Dichte (aufsteigend) und normiert auf 0..1 relativ zum dichtesten Zeichen. */
export function normalizeRamp(raw: { ch: string; ink: number }[]): RampChar[] {
  const max = Math.max(...raw.map((r) => r.ink), 1e-9);
  return raw
    .map((r) => ({ ch: r.ch, density: r.ink / max }))
    .sort((a, b) => a.density - b.density || a.ch.localeCompare(b.ch));
}

/**
 * LUT: Helligkeit h (0..1) -> Zeichen. h = 0 bedeutet leer, h = 1 dichtestes Zeichen.
 * Gewaehlt wird das Zeichen mit der naechstliegenden Dichte.
 */
export function buildLut(ramp: RampChar[], levels = 256): string[] {
  if (ramp.length === 0) return new Array<string>(levels).fill(' ');
  const lut: string[] = [];
  let j = 0;
  for (let i = 0; i < levels; i++) {
    const h = i / (levels - 1);
    while (j + 1 < ramp.length && Math.abs(ramp[j + 1].density - h) <= Math.abs(ramp[j].density - h)) j++;
    lut.push(ramp[j].ch);
  }
  return lut;
}

/**
 * Das Leerzeichen ist immer Stufe 0 (leer, Dichte 0). Aus dem Zeichensatz des Nutzers kommen nur die
 * sichtbaren Stufen darueber; Leerraum-Zeichen und Zeichen ohne Tinte fallen weg.
 */
export function withSpaceFirst(measured: RampChar[]): RampChar[] {
  return [{ ch: ' ', density: 0 }, ...measured.filter((r) => r.ch.trim() !== '' && r.density > 0)];
}
