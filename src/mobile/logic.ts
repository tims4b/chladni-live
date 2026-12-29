// Reine Logik der Handy-Oberflaeche, ohne DOM.

/** Handy: grober Zeiger und die kuerzeste Fensterseite unter diesem Wert (CSS-Pixel). */
export const MOBILE_MAX_SIDE = 600;

export function isMobile(coarsePointer: boolean, width: number, height: number): boolean {
  return coarsePointer && Math.min(width, height) < MOBILE_MAX_SIDE;
}

/** Handys nur im Hochformat: quer liegt der Drehhinweis ueber allem und das Bild bleibt stehen. */
export function isSideways(mobile: boolean, width: number, height: number): boolean {
  return mobile && width > height;
}

export type Density = 'big' | 'medium' | 'small';
export const DENSITIES: readonly Density[] = ['big', 'medium', 'small'];
/** Zeilenhoehe in CSS-Pixeln je Dichte auf dem Handy. */
export const LINE_PX: Record<Density, number> = { big: 22, medium: 18, small: 15 };

/** Zeilenhoehe: ?size= gewinnt (fuer Tests), sonst auf dem Handy die Dichte, am Desktop der feste Wert. */
export function cellSize(mobile: boolean, density: Density, sizeParam: string | null, desktop: number): number {
  return Math.min(40, Math.max(6, Number(sizeParam) || (mobile ? LINE_PX[density] : desktop)));
}

export interface Size {
  w: number;
  h: number;
}

/** Ab dieser Groessenaenderung in einer Richtung wird die Platte neu gewaehlt. */
export const REBUILD_SHARE = 0.25;

/** Neu aufbauen nur beim Drehen oder bei mehr als 25 Prozent Aenderung. Die Browserleiste liegt darunter. */
export function needsRebuild(ref: Size, now: Size): boolean {
  if (ref.h > ref.w !== now.h > now.w) return true;
  const change = (a: number, b: number) => Math.abs(a - b) / Math.max(a, b, 1);
  return change(ref.w, now.w) > REBUILD_SHARE || change(ref.h, now.h) > REBUILD_SHARE;
}

export type Side = 'left' | 'right';

/** Ring-Mitte so nah am Rand (oder dahinter) heisst: andocken. */
export const DOCK_EDGE_PX = 22;
/** Wischen zum Rand: Geschwindigkeit (px pro ms) und hoechster Abstand beim Loslassen. */
export const DOCK_FLING = 0.5;
export const DOCK_FLING_PX = 90;

export type Row = 'top' | 'bottom';

/**
 * Wohin der Ring nach dem Loslassen gehoert: x, y ist seine Mitte, vx die waagrechte Geschwindigkeit in px pro ms.
 * Vier Ecken; angedockt wird nur am linken oder rechten Rand.
 */
export function settleRing(x: number, y: number, vx: number, width: number, height: number): { side: Side; row: Row; docked: boolean } {
  const side: Side = x < width / 2 ? 'left' : 'right';
  const edge = side === 'left' ? x : width - x;
  const outward = side === 'left' ? -vx : vx;
  return { side, row: y < height / 2 ? 'top' : 'bottom', docked: edge <= DOCK_EDGE_PX || (outward > DOCK_FLING && edge <= DOCK_FLING_PX) };
}

export const FAN_RADIUS = 100;
export const FAN_BUTTON = 64;

/** Mitten der drei Faecher-Knoepfe (sound, tune, more): im Bogen zur Bildmitte hin, links und oben gespiegelt. */
export function fanPositions(side: Side, ringX: number, ringY: number, row: Row = 'bottom'): { x: number; y: number }[] {
  const dx = side === 'right' ? -1 : 1;
  const dy = row === 'bottom' ? -1 : 1;
  return [0, 45, 90].map((deg) => {
    const a = (deg * Math.PI) / 180;
    return { x: ringX + dx * FAN_RADIUS * Math.sin(a), y: ringY + dy * FAN_RADIUS * Math.cos(a) };
  });
}

/** Eingebaute Browser in Apps. Dient nur dazu, den passenden Text zu waehlen. */
export function isInAppBrowser(userAgent: string): boolean {
  return /FBAN|FBAV|Instagram|\bLine\/|MicroMessenger|WhatsApp/.test(userAgent);
}

export type MicProblem = 'denied' | 'unusable' | 'missing';

/** Warum das Mikrofon nicht startete. errorName ist der Name des Fehlers aus der Abfrage, falls es eine gab. */
export function micProblem(env: { hasApi: boolean; secure: boolean; userAgent: string; errorName?: string }): MicProblem {
  if (!env.hasApi || !env.secure) return 'unusable';
  if (env.errorName === 'NotFoundError' || env.errorName === 'OverconstrainedError') return 'missing';
  if ((env.errorName === 'NotAllowedError' || env.errorName === 'SecurityError') && !isInAppBrowser(env.userAgent)) return 'denied';
  return 'unusable';
}
