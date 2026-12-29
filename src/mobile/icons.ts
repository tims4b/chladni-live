// Selbst gezeichnete Linien-Symbole im Strichstil der App.

const NS = 'http://www.w3.org/2000/svg';

const SHAPES = {
  sound: '<path d="M3 12v2M8 8v10M13 3v20M18 8v10M23 11v4"/>',
  tune: '<path d="M3 8h20M3 18h20"/><path class="solid" d="M7 5h4v6H7zM16 15h4v6h-4z"/>',
  more: '<path class="solid" d="M11 3h4v4h-4zM11 11h4v4h-4zM11 19h4v4h-4z"/>',
  ring: '<circle cx="13" cy="13" r="10"/><circle class="solid" cx="13" cy="13" r="2.5"/>',
  close: '<path d="M6 6l14 14M20 6L6 20"/>',
};

export type IconName = keyof typeof SHAPES;

export function icon(name: IconName, size = 26): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 26 26');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'm-icon');
  svg.innerHTML = SHAPES[name]; // feste Zeichnungen, kein Text
  return svg;
}
