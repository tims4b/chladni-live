// Darstellungsmodus: ascii oder drawn. Zustand und Sichtbarkeit der Panelzeilen.

export type RenderMode = 'ascii' | 'draw';
export const RENDER_MODES: readonly RenderMode[] = ['ascii', 'draw'];
export const RENDER_LABEL: Record<RenderMode, string> = { ascii: 'ascii', draw: 'drawn' };

export function nextRenderMode(m: RenderMode): RenderMode {
  return m === 'ascii' ? 'draw' : 'ascii';
}

/** Welche Zeilen im Panel sichtbar sind: font, load font file und charset nur im ascii Modus. */
export function panelRows(m: RenderMode): { font: boolean; fontFile: boolean; charset: boolean } {
  const ascii = m === 'ascii';
  return { font: ascii, fontFile: ascii, charset: ascii };
}
