// Grundgeruest der Handy-Oberflaeche: Erkennung, Klasse am Wurzelelement, Farbe der Browserleiste, Ladehinweis.

import './mobile.css';
import { el } from './dom';
import { isMobile } from './logic';
import { TEXTS } from './texts';

export interface Shell {
  /** true im Handy-Modus. */
  readonly mobile: boolean;
  /** Meldet Wechsel zwischen Handy und Desktop (Drehen, anderes Zeigergeraet). */
  onChange(fn: (mobile: boolean) => void): void;
  /** Passt die Farbe der Browserleiste an das Theme an (nur auf Touch-Geraeten). */
  themeColor(): void;
  /** Das erste Bild ist da. */
  loaded(): void;
  /** Kurze Meldung oben, nur im Handy-Modus. */
  notice(text: string): void;
  /** Die Platte liess sich nicht laden. Erfuellt sich beim Antippen. */
  failed(): Promise<void>;
  /** Am Handy: bei einem Fehler nachfragen und erneut versuchen, bis es klappt. */
  retry<T>(load: () => Promise<T>): Promise<T>;
}

export function createShell(q: URLSearchParams): Shell {
  const root = document.documentElement;
  const coarse = window.matchMedia('(pointer: coarse)');
  const listeners: ((mobile: boolean) => void)[] = [];
  const detect = () => isMobile(coarse.matches, window.innerWidth, window.innerHeight);
  let mobile = detect();
  root.classList.toggle('mobile', mobile);
  if (q.get('ui') === '0') root.classList.add('mobile-bare');

  // Drehhinweis: sichtbar nur im Querformat (CSS), liegt ueber allem
  const rotate = el('div', 'm-rotate', TEXTS.hints.rotate);
  rotate.setAttribute('role', 'alert');
  document.body.append(rotate);

  const loading = el('button', 'm-loading m-box', TEXTS.hints.loading);
  loading.type = 'button';
  loading.disabled = true;
  document.body.append(loading);
  let shown = false;
  let note: HTMLElement | null = null;
  let noteTimer: number | undefined;

  const failed = () =>
    new Promise<void>((resolve) => {
      loading.textContent = TEXTS.hints.plateFailed;
      loading.classList.add('m-failed');
      loading.disabled = false;
      document.body.append(loading);
      loading.addEventListener(
        'click',
        () => {
          loading.classList.remove('m-failed');
          loading.disabled = true;
          // vor dem ersten Bild steht wieder der Ladehinweis, danach bleibt die alte Figur
          if (shown) loading.remove();
          else loading.textContent = TEXTS.hints.loading;
          resolve();
        },
        { once: true },
      );
    });

  const update = () => {
    const next = detect();
    if (next === mobile) return;
    mobile = next;
    root.classList.toggle('mobile', mobile);
    listeners.forEach((fn) => fn(mobile));
  };
  window.addEventListener('resize', update);
  coarse.addEventListener('change', update);

  return {
    get mobile() {
      return mobile;
    },
    onChange: (fn) => void listeners.push(fn),
    themeColor() {
      if (!coarse.matches) return;
      const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
    },
    loaded() {
      shown = true;
      loading.remove();
    },
    notice(text) {
      if (!mobile) return;
      note?.remove();
      note = el('div', 'm-notice m-box', text);
      note.setAttribute('role', 'alert');
      document.body.append(note);
      clearTimeout(noteTimer);
      noteTimer = window.setTimeout(() => note?.remove(), 6000);
    },
    failed,
    async retry(load) {
      for (;;) {
        try {
          return await load();
        } catch (e) {
          if (!mobile) throw e;
          await failed();
        }
      }
    },
  };
}
