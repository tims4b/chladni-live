// Buehne: Abbildung Fenster <-> Platte (Plattenwahl, Drehung, cover-Skalierung). Rein, ohne DOM.
// Fensterkoordinaten: CSS-Pixel, Ursprung links oben, y nach unten.
// Plattenkoordinaten: Meter, Ursprung links unten (wie `Point`), y nach oben.
// Hochkantfenster: Platte um 90 Grad im Uhrzeigersinn gedreht (oben der Platte liegt dann rechts).

export interface PlateInfo {
  name: string;
  Lx: number;
  Ly: number;
}

export interface Stage {
  winW: number;
  winH: number;
  Lx: number;
  Ly: number;
  rotated: boolean;
  /** Pixel pro Meter (cover: die Platte fuellt das Fenster ganz, ein Rand wird abgeschnitten). */
  scale: number;
  /** Position der Platten-Ecke links oben (angezeigt, nach Drehung) in Fensterpixeln, <= 0. */
  ox: number;
  oy: number;
}

/** Hysterese in ln(Seitenverhaeltnis): die bisherige Platte bleibt, bis eine andere um mehr als das besser passt. */
export const PICK_HYSTERESIS = 0.04;

/** Seitenverhaeltnis des Fensters, immer >= 1 (Hochkant wird gedreht, nicht anders gewaehlt). */
export const windowAspect = (w: number, h: number) => Math.max(w, h) / Math.max(1, Math.min(w, h));

/** Index der Platte, deren Seitenverhaeltnis dem Fenster logarithmisch am naechsten ist. */
export function pickPlate(winW: number, winH: number, plates: readonly PlateInfo[], current = -1): number {
  const a = Math.log(windowAspect(winW, winH));
  const d = (i: number) => Math.abs(a - Math.log(Math.max(plates[i].Lx, plates[i].Ly) / Math.min(plates[i].Lx, plates[i].Ly)));
  let best = 0;
  for (let i = 1; i < plates.length; i++) if (d(i) < d(best)) best = i;
  if (current >= 0 && current < plates.length && d(current) - d(best) <= PICK_HYSTERESIS) return current;
  return best;
}

export function makeStage(winW: number, winH: number, plate: Pick<PlateInfo, 'Lx' | 'Ly'>): Stage {
  const rotated = winH > winW;
  const dw = rotated ? plate.Ly : plate.Lx;
  const dh = rotated ? plate.Lx : plate.Ly;
  const scale = Math.max(winW / dw, winH / dh);
  return {
    winW,
    winH,
    Lx: plate.Lx,
    Ly: plate.Ly,
    rotated,
    scale,
    ox: (winW - dw * scale) / 2,
    oy: (winH - dh * scale) / 2,
  };
}

/** Fensterpixel -> Plattenmeter (x rechts, y oben, y=0 unten). Liegt im Fenster immer auf der Platte. */
export function windowToPlate(s: Stage, px: number, py: number): [x: number, y: number] {
  const dx = (px - s.ox) / s.scale; // Meter in der angezeigten (gedrehten) Platte, von links
  const dy = (py - s.oy) / s.scale; // von oben
  return s.rotated ? [dy, dx] : [dx, s.Ly - dy];
}

/** Plattenmeter -> Fensterpixel. */
export function plateToWindow(s: Stage, x: number, y: number): [px: number, py: number] {
  const dx = s.rotated ? y : x;
  const dy = s.rotated ? x : s.Ly - y;
  return [s.ox + dx * s.scale, s.oy + dy * s.scale];
}

/** Fensterpixel -> normierte Rasterkoordinate (u nach rechts ueber die Spalten, v nach unten ueber die Zeilen, 0..1). */
export function windowToGrid(s: Stage, px: number, py: number): [u: number, v: number] {
  const [x, y] = windowToPlate(s, px, py);
  return [x / s.Lx, 1 - y / s.Ly];
}

/** Sichtbarer Ausschnitt der Platte im Fenster als Anteil von Lx und Ly (cover schneidet an), jeweils 0..1. */
export function visibleRect(s: Stage, winW: number, winH: number): { u0: number; u1: number; v0: number; v1: number } {
  const [xa, ya] = windowToPlate(s, 0, 0);
  const [xb, yb] = windowToPlate(s, winW, winH);
  const c = (v: number) => Math.min(1, Math.max(0, v));
  return {
    u0: c(Math.min(xa, xb) / s.Lx),
    u1: c(Math.max(xa, xb) / s.Lx),
    v0: c(Math.min(ya, yb) / s.Ly),
    v1: c(Math.max(ya, yb) / s.Ly),
  };
}
