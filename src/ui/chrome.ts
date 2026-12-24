// Sichtbarkeit der Bedienoberflaeche (Panel, Vollbild-Icon, Mauszeiger, Hinweise) und die Tasten f und h.
// Reine Logik mit expliziter Zeit (Sekunden), ohne DOM.
//
// Fenster: das Panel ist immer da, h und die Titelleiste klappen es auf und zu.
// "Sauber" (Vollbild oder ?ui=0): das Panel ist samt Titelleiste weg, h blendet es aufgeklappt ein und wieder ganz aus.

// Mauszeiger: im Vollbild immer unsichtbar, ausser ueber dem eingeblendeten Panel und nah am Icon.

/** Das Icon erscheint nur, wenn der Zeiger hoechstens so weit von ihm entfernt ist. */
export const ICON_NEAR_PX = 80;
export const ICON_LEAVE_S = 0.5;
export const ICON_TAP_S = 3;
/** Lage des Icons unten rechts, wie in style.css (#fs). */
export const ICON_SIZE = 28;
export const ICON_INSET = 12;

/** Abstand eines Punkts zum Rechteck des Icons, 0 = darueber. */
export function distanceToIcon(x: number, y: number, winW: number, winH: number): number {
  const outside = (v: number, end: number) => Math.max(end - ICON_INSET - ICON_SIZE - v, 0, v - (end - ICON_INSET));
  return Math.hypot(outside(x, winW), outside(y, winH));
}

export interface PointerSample {
  x: number;
  y: number;
  winW: number;
  winH: number;
  /** PointerEvent.pointerType */
  type: string;
}

/** Rechteck in Fensterkoordinaten, wie getBoundingClientRect. */
export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ChromeView {
  /** Panel samt Titelleiste. */
  panel: boolean;
  /** Panel aufgeklappt (nur von Bedeutung, wenn panel). */
  panelOpen: boolean;
  icon: boolean;
  cursor: boolean;
  /** Erstaufruf-Hinweis und about-Box duerfen erscheinen. */
  extras: boolean;
}

export class Chrome {
  fullscreen = false;
  private windowOpen: boolean;
  private cleanShown = false;
  private cleanOpen = false;
  /** Letzter Ort von Maus oder Stift, null = unbekannt (nach Vollbildwechsel, ausserhalb des Fensters). */
  private pointer: [number, number] | null = null;
  private near = false;
  private iconUntil = -Infinity;

  constructor(
    /** ?ui=0 */
    readonly uiOff: boolean,
    readonly canFullscreen: boolean,
    /** Panel im Fenster zu Beginn aufgeklappt (erster Besuch, sonst der gemerkte Zustand). */
    windowOpen = false,
  ) {
    this.windowOpen = windowOpen;
  }

  /** Aufgeklappt im Fenster (der Zustand, der gemerkt wird). */
  get open(): boolean {
    return this.windowOpen;
  }

  setOpen(open: boolean): void {
    this.windowOpen = open;
  }

  private get hasIcon(): boolean {
    return this.canFullscreen && !this.uiOff;
  }

  get clean(): boolean {
    return this.fullscreen || this.uiOff;
  }

  /** Maus oder Stift bewegt. */
  move(s: PointerSample, t: number): void {
    if (s.type === 'touch') return; // Ziehen mit dem Finger zeigt das Icon nicht und hat keinen Zeiger
    this.pointer = [s.x, s.y];
    this.setNear(distanceToIcon(s.x, s.y, s.winW, s.winH) <= ICON_NEAR_PX, t);
  }

  /** Klick oder Antippen. */
  down(s: PointerSample, t: number): void {
    if (s.type !== 'mouse' && distanceToIcon(s.x, s.y, s.winW, s.winH) <= ICON_NEAR_PX) this.iconUntil = Math.max(this.iconUntil, t + ICON_TAP_S);
    if (s.type === 'mouse') this.move(s, t);
  }

  /** Maus oder Stift verlaesst das Fenster. */
  leave(t: number): void {
    this.pointer = null;
    this.setNear(false, t);
  }

  private setNear(near: boolean, t: number): void {
    if (this.near && !near) this.iconUntil = Math.max(this.iconUntil, t + ICON_LEAVE_S);
    this.near = near;
  }

  /** Sekunden bis zur naechsten Aenderung allein durch die Zeit (nur das Icon), Infinity = keine. */
  nextChange(t: number): number {
    return !this.near && this.iconUntil > t ? this.iconUntil - t : Infinity;
  }

  /** Vom Browser gemeldeter Zustand (auch nach Esc). Jeder Wechsel beginnt mit ausgeblendetem Panel. */
  setFullscreen(on: boolean): void {
    if (on === this.fullscreen) return;
    this.fullscreen = on;
    this.cleanShown = false;
    // das Fenster aendert seine Groesse: Zeigerort und Naehe zum Icon gelten nicht mehr
    this.pointer = null;
    this.near = false;
    this.iconUntil = -Infinity;
  }

  /** Taste h. */
  keyPanel(): void {
    if (!this.clean) this.windowOpen = !this.windowOpen;
    else {
      this.cleanShown = !this.cleanShown;
      this.cleanOpen = this.cleanShown;
    }
  }

  /** Klick auf die Titelleiste: auf- und zuklappen. */
  clickBar(): void {
    if (this.clean) this.cleanOpen = !this.cleanOpen;
    else this.windowOpen = !this.windowOpen;
  }

  /** panelRect: Lage des Panels, wie es gerade angezeigt wird (nur fuer den Mauszeiger gebraucht). */
  view(t: number, panelRect: Rect | null = null): ChromeView {
    const panel = !this.clean || this.cleanShown;
    const p = this.pointer;
    const overPanel = !!(panel && p && panelRect && p[0] >= panelRect.left && p[0] < panelRect.right && p[1] >= panelRect.top && p[1] < panelRect.bottom);
    return {
      panel,
      panelOpen: this.clean ? this.cleanShown && this.cleanOpen : this.windowOpen,
      icon: this.hasIcon && (this.near || t < this.iconUntil),
      cursor: !this.fullscreen || overPanel || (this.hasIcon && this.near),
      extras: !this.clean,
    };
  }
}

/** Felder, in denen man tippt: dort loesen f und h nichts aus. */
const TEXT_INPUTS = ['text', 'search', 'number', 'url', 'email', 'password', 'tel'];

export interface KeyLike {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  repeat?: boolean;
  target?: { tagName?: string; type?: string; isContentEditable?: boolean } | null;
}

export function chromeKey(e: KeyLike): 'panel' | 'fullscreen' | null {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return null;
  const t = e.target;
  if (t && (t.isContentEditable || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && TEXT_INPUTS.includes(t.type ?? 'text')))) return null;
  return e.key === 'h' ? 'panel' : e.key === 'f' ? 'fullscreen' : null;
}
