// Der Ring: das einzige Bedienelement ueber der Figur. Antippen faechert drei Knoepfe auf,
// ziehen verschiebt ihn in die andere untere Ecke oder dockt ihn am Rand an.

import { button, el } from './dom';
import { icon } from './icons';
import { fanPositions, settleRing, type Row, type Side } from './logic';
import { KEYS, read, write } from './storage';
import { TEXTS } from './texts';

const DRAG_PX = 6;
const HINT_MS = 6000;
/** Der Hinweis zum angedockten Ring bleibt kuerzer. */
const DOCK_HINT_MS = 4000;
/** Danach verschwindet der angedockte Streifen; seine Flaeche bleibt antippbar. */
const STRIP_FADE_MS = 3000;

export type FanTarget = 'sound' | 'tune' | 'more';

export interface Ring {
  readonly side: Side;
  setVisible(on: boolean): void;
  /** Kurzer Hinweis neben dem Ring. */
  hint(text: string): void;
  clearHint(): void;
  /** Dauerhafter, antippbarer Hinweis mit Zeichen am Ring; null nimmt ihn zurueck. */
  alert(text: string | null, onTap?: () => void): void;
  /** Waehrend der Aufnahme steht "recording" am Ring, ein Antippen beendet sie und der Ring bleibt sichtbar. */
  setRecording(on: boolean): void;
  readonly row: Row;
  closeFan(): void;
}

export function createRing(open: (target: FanTarget) => void, stopRecording: () => void): Ring {
  let side: Side = read(KEYS.ringSide) === 'left' ? 'left' : 'right';
  let row: Row = read(KEYS.ringRow) === 'top' ? 'top' : 'bottom';
  let recording = false;
  let fadeTimer: number | undefined;
  let faded = false;
  let docked = false;
  let fanOpen = false;
  let visible = false;
  let hintTimer: number | undefined;
  let note: string | null = null;
  let warning: string | null = null;
  let warningTap: (() => void) | undefined;

  const layer = el('div', 'm-ring-layer');
  const scrim = el('div', 'm-scrim');
  const ring = el('button', 'm-ring');
  const strip = el('button', 'm-strip');
  const stripFace = el('span', 'm-strip-face');
  const mark = () => el('span', 'm-mark');
  const hint = el('button', 'm-hint');
  ring.type = strip.type = hint.type = 'button';
  strip.setAttribute('aria-label', TEXTS.ring.back);
  stripFace.append(mark());
  strip.append(stripFace);
  hint.setAttribute('aria-live', 'polite');

  const fan = (['sound', 'tune', 'more'] as const).map((name) => {
    const b = button('m-fan', undefined, () => {
      closeFan();
      open(name);
    });
    b.append(icon(name, 24), el('span', '', TEXTS.ring[name]));
    return b;
  });

  const render = () => {
    layer.hidden = !visible;
    layer.dataset.side = side;
    layer.dataset.row = row;
    // Meldungen oben weichen dem Ring in einer oberen Ecke aus
    document.documentElement.classList.toggle('ring-top', row === 'top');
    layer.classList.toggle('recording', recording);
    // angedockt verschwindet der Streifen nach kurzer Zeit, nie waehrend einer Aufnahme oder mit Warnung
    if (docked && !recording && warning === null) {
      if (!faded && fadeTimer === undefined)
        fadeTimer = window.setTimeout(() => {
          fadeTimer = undefined;
          faded = true;
          render();
        }, STRIP_FADE_MS);
    } else {
      clearTimeout(fadeTimer);
      fadeTimer = undefined;
      faded = false;
    }
    strip.classList.toggle('faded', faded);
    scrim.hidden = !fanOpen;
    fan.forEach((b) => (b.hidden = !fanOpen));
    ring.hidden = docked;
    strip.hidden = !docked;
    ring.replaceChildren(icon(fanOpen ? 'close' : 'ring', 34), mark());
    ring.setAttribute('aria-label', recording ? TEXTS.record.stop : fanOpen ? TEXTS.ring.close : TEXTS.ring.open);
    ring.setAttribute('aria-expanded', String(fanOpen));
    const text = warning ?? (recording ? TEXTS.record.recording : note);
    hint.hidden = fanOpen || text === null;
    hint.textContent = text;
    hint.classList.toggle('docked', docked);
    layer.classList.toggle('warn', warning !== null);
  };

  const placeFan = () => {
    const r = ring.getBoundingClientRect();
    fanPositions(side, r.left + r.width / 2, r.top + r.height / 2, row).forEach((p, i) => {
      fan[i].style.left = `${p.x}px`;
      fan[i].style.top = `${p.y}px`;
    });
  };
  function closeFan(): void {
    if (!fanOpen) return;
    fanOpen = false;
    render();
  }
  let fanSize = '';
  const windowSize = () => `${window.innerWidth}x${window.innerHeight}`;
  const toggleFan = () => {
    if (recording) {
      stopRecording();
      return;
    }
    fanOpen = !fanOpen;
    note = null;
    render();
    if (fanOpen) {
      fanSize = windowSize();
      placeFan();
    }
  };
  const showNote = (text: string, ms = HINT_MS) => {
    note = text;
    clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => {
      note = null;
      render();
    }, ms);
    render();
  };
  const dock = () => {
    docked = true;
    fanOpen = false;
    note = null;
    render();
    if (read(KEYS.dockHint) !== '1') {
      write(KEYS.dockHint, '1');
      showNote(TEXTS.hints.ringBack, DOCK_HINT_MS);
    }
  };

  // Ziehen: der Ring folgt dem Finger, beim Loslassen Ecke oder Rand
  let drag: { id: number; x0: number; y0: number; moved: boolean; trail: { t: number; x: number }[] } | null = null;
  ring.addEventListener('pointerdown', (e) => {
    ring.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, trail: [{ t: e.timeStamp, x: e.clientX }] };
  });
  ring.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.trail.push({ t: e.timeStamp, x: e.clientX });
    while (drag.trail.length > 2 && e.timeStamp - drag.trail[0].t > 100) drag.trail.shift();
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < DRAG_PX) return;
    if (!drag.moved) closeFan();
    drag.moved = true;
    ring.style.transform = `translate(${e.clientX - drag.x0}px, ${e.clientY - drag.y0}px)`;
  });
  const release = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.moved) {
      if (e.type === 'pointerup') toggleFan();
      return;
    }
    const first = d.trail[0];
    const vx = (e.clientX - first.x) / Math.max(1, e.timeStamp - first.t);
    const r = ring.getBoundingClientRect();
    const next = settleRing(r.left + r.width / 2, r.top + r.height / 2, vx, window.innerWidth, window.innerHeight);
    ring.style.transform = '';
    side = next.side;
    row = next.row;
    write(KEYS.ringSide, side);
    write(KEYS.ringRow, row);
    if (next.docked) dock();
    else render();
  };
  ring.addEventListener('pointerup', release);
  ring.addEventListener('pointercancel', release);
  // nur Tastatur und Screenreader: Antippen laeuft ueber die Zeiger-Ereignisse
  ring.addEventListener('click', (e) => e.detail === 0 && toggleFan());
  strip.addEventListener('click', () => {
    docked = false;
    note = null;
    render();
  });
  hint.addEventListener('click', () => {
    if (warning !== null) warningTap?.();
    else if (recording) stopRecording();
    else {
      note = null;
      render();
    }
  });
  scrim.addEventListener('pointerdown', closeFan);
  // Kurz quer und zurueck laesst den Faecher offen
  window.addEventListener('resize', () => {
    if (window.innerWidth <= window.innerHeight && windowSize() !== fanSize) closeFan();
  });

  layer.append(scrim, ...fan, ring, strip, hint);
  document.body.append(layer);
  render();

  return {
    get side() {
      return side;
    },
    get row() {
      return row;
    },
    setVisible(on) {
      visible = on;
      if (!on) fanOpen = false;
      render();
    },
    hint: showNote,
    clearHint() {
      note = null;
      render();
    },
    alert(text, onTap) {
      warningTap = onTap;
      if (text === warning) return;
      warning = text;
      render();
    },
    setRecording(on) {
      if (on === recording) return;
      recording = on;
      fanOpen = false;
      note = null;
      render();
    },
    closeFan,
  };
}
