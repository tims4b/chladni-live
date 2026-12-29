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
}

export function createShell(q: URLSearchParams): Shell {
  const root = document.documentElement;
  const coarse = window.matchMedia('(pointer: coarse)');
  const listeners: ((mobile: boolean) => void)[] = [];
  const detect = () => isMobile(coarse.matches, window.innerWidth, window.innerHeight);
  let mobile = detect();
  root.classList.toggle('mobile', mobile);
  if (q.get('ui') === '0') root.classList.add('mobile-bare');

  const loading = el('div', 'm-loading m-box', TEXTS.hints.loading);
  document.body.append(loading);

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
    loaded: () => loading.remove(),
  };
}
