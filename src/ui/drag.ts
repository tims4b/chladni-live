// Movable floating panels (control panel and about box): drag the title bar with mouse, finger or pen.
// The position is remembered per panel, a double click on the title bar resets it, and a panel always stays fully inside
// the window. On windows narrower than DRAG_MIN_WIDTH the panels stay where the layout puts them.

/** Below this window width the panels are not movable (they lie below each other there). */
export const DRAG_MIN_WIDTH = 700;
/** Movement in px before a press on the title bar counts as a drag (a click stays a click). */
export const DRAG_START_PX = 3;
const KEY_PREFIX = 'chladni.pos.';

export interface Pos {
  left: number;
  top: number;
}

/** Keeps a panel of size w x h completely inside a window of vw x vh. A panel larger than the window sticks to the top left. */
export function clampPosition(left: number, top: number, w: number, h: number, vw: number, vh: number): Pos {
  return {
    left: Math.round(Math.max(0, Math.min(left, vw - w))),
    top: Math.round(Math.max(0, Math.min(top, vh - h))),
  };
}

type StoreGetter = () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
const defaultStore: StoreGetter = () => {
  try {
    return localStorage;
  } catch {
    return null; // storage can be blocked
  }
};

export function readPosition(id: string, store: StoreGetter = defaultStore): Pos | null {
  try {
    const raw = store()?.getItem(KEY_PREFIX + id);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<Pos>;
    return Number.isFinite(p.left) && Number.isFinite(p.top) ? { left: p.left as number, top: p.top as number } : null;
  } catch {
    return null;
  }
}
export function writePosition(id: string, pos: Pos, store: StoreGetter = defaultStore): void {
  try {
    store()?.setItem(KEY_PREFIX + id, JSON.stringify(pos));
  } catch {
    /* not saved */
  }
}
export function clearPosition(id: string, store: StoreGetter = defaultStore): void {
  try {
    store()?.removeItem(KEY_PREFIX + id);
  } catch {
    /* nothing to clear */
  }
}

/** Stacking order of the panels: the one used last is on top. Gives each element z-index base + place in the order. */
export class WindowStack<T> {
  private order: T[] = [];
  constructor(
    private readonly apply: (el: T, z: number) => void,
    private readonly base = 5,
  ) {}

  add(el: T): void {
    if (!this.order.includes(el)) this.order.push(el);
    this.paint();
  }

  raise(el: T): void {
    this.order = [...this.order.filter((e) => e !== el), el];
    this.paint();
  }

  zOf(el: T): number {
    return this.base + this.order.indexOf(el);
  }

  private paint(): void {
    this.order.forEach((e, i) => this.apply(e, this.base + i));
  }
}

const CONTROLS = 'button, a, input, select, textarea, label';

/** The stack shared by all panels. */
export const stack = new WindowStack<HTMLElement>((el, z) => {
  el.style.zIndex = String(z);
});

/** Makes el movable by its handle. Returns a function that re-applies the layout (call it after the window changed). */
export function makeDraggable(el: HTMLElement, handle: HTMLElement, id: string): () => void {
  let pos: Pos | null = readPosition(id);
  let drag: { x: number; y: number; left: number; top: number; moved: boolean } | null = null;
  stack.add(el);

  const enabled = () => window.innerWidth >= DRAG_MIN_WIDTH;
  const place = (p: Pos) => {
    el.style.left = `${p.left}px`;
    el.style.top = `${p.top}px`;
    el.style.right = 'auto';
    el.style.bottom = 'auto';
  };
  const unplace = () => {
    el.style.left = el.style.top = el.style.right = el.style.bottom = '';
  };
  const size = () => {
    const r = el.getBoundingClientRect();
    return { w: r.width, h: r.height };
  };
  /** Applies the remembered position (clamped) or the default layout. */
  const layout = () => {
    const on = enabled();
    handle.classList.toggle('draggable', on);
    if (!on || !pos) return unplace();
    const { w, h } = size();
    place(clampPosition(pos.left, pos.top, w, h, window.innerWidth, window.innerHeight));
  };
  /** Keeps the shown position inside the window without changing the remembered one more than needed. */
  const keepInside = () => {
    if (!enabled() || !el.style.left) return;
    const { w, h } = size();
    if (w === 0 && h === 0) return; // hidden
    const r = el.getBoundingClientRect();
    place(clampPosition(r.left, r.top, w, h, window.innerWidth, window.innerHeight));
  };

  el.addEventListener('pointerdown', () => stack.raise(el), true);

  handle.addEventListener('pointerdown', (e) => {
    if (!enabled() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((e.target as Element).closest(CONTROLS)) return;
    const r = el.getBoundingClientRect();
    drag = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, moved: false };
    handle.setPointerCapture(e.pointerId); // the canvas below never sees this pointer, so the exciter is not touched
  });
  handle.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_START_PX) return;
    if (!drag.moved) {
      drag.moved = true;
      document.body.classList.add('dragging');
    }
    const { w, h } = size();
    place(clampPosition(drag.left + dx, drag.top + dy, w, h, window.innerWidth, window.innerHeight));
  });
  const end = (e: PointerEvent) => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
    document.body.classList.remove('dragging');
    if (moved) {
      const r = el.getBoundingClientRect();
      pos = { left: Math.round(r.left), top: Math.round(r.top) };
      writePosition(id, pos);
      // the click that follows a drag must not toggle the panel
      const swallow = (ev: Event) => ev.stopPropagation();
      handle.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => handle.removeEventListener('click', swallow, true), 50);
    }
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
  handle.addEventListener('dblclick', (e) => {
    if (!enabled() || (e.target as Element).closest(CONTROLS)) return;
    pos = null; // back to the default position
    clearPosition(id);
    unplace();
  });

  window.addEventListener('resize', layout);
  document.addEventListener('fullscreenchange', layout);
  // the size of a panel changes when it opens or closes, or when it is shown again
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(keepInside).observe(el);
  layout();
  return layout;
}
