// Markierung der Anregungsstelle als eigenes Element ueber dem Canvas: waehrend einer Aufnahme
// "only the figure" bleibt sie sichtbar, kommt aber nicht ins Video.

import { paintMarker } from '../render/view';
import { el } from './dom';

const SIZE = 22; // CSS-Pixel, deckt den Ring samt Rand

export interface SpotLayer {
  show(points: readonly (readonly [number, number])[], alpha: number): void;
  remove(): void;
}

export function createSpotLayer(): SpotLayer {
  const css = getComputedStyle(document.documentElement);
  const fg = css.getPropertyValue('--fg').trim();
  const bg = css.getPropertyValue('--bg').trim();
  const dpr = window.devicePixelRatio || 1;
  const spots: HTMLCanvasElement[] = [];
  const make = () => {
    const c = el('canvas', 'm-spot');
    c.width = c.height = Math.round(SIZE * dpr);
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    paintMarker(g, SIZE / 2, SIZE / 2, fg, bg);
    c.setAttribute('aria-hidden', 'true');
    document.body.append(c);
    spots.push(c);
    return c;
  };
  return {
    show(points, alpha) {
      points.forEach(([x, y], i) => {
        const c = spots[i] ?? make();
        c.style.transform = `translate(${x - SIZE / 2}px, ${y - SIZE / 2}px)`;
        c.style.opacity = String(alpha);
      });
      for (let i = points.length; i < spots.length; i++) spots[i].style.opacity = '0';
    },
    remove: () => spots.splice(0).forEach((c) => c.remove()),
  };
}
