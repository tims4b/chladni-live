// Startablauf: vier Karten ueber der Buehne.

import type { AppApi } from './api';
import { button, el } from './dom';
import { icon } from './icons';
import type { MicProblem } from './logic';
import { micText } from './micText';
import { TEXTS } from './texts';

const T = TEXTS.onboarding;
const SWIPE_PX = 50;

export interface Intro {
  /** true, solange die Karten die Buehne ganz verdecken. */
  covering(): boolean;
  /** Die App ist bereit, Ton kann gestartet werden. */
  attach(api: AppApi): void;
  close(): void;
}

export function showIntro(done: () => void): Intro {
  let api: AppApi | null = null;
  let card = 0;
  let problem: MicProblem | null = null;
  let busy = false;
  /** Karte 3 wurde durch eine Datei erreicht; laesst sie sich nicht abspielen, geht es zurueck. */
  let viaFile = false;
  const root = el('div', 'm-intro');
  root.setAttribute('role', 'dialog');
  document.body.append(root);

  const close = () => {
    root.remove();
    done();
  };
  const go = (n: number) => {
    card = n;
    if (card > 3) close();
    else render();
  };

  const mic = async () => {
    if (!api || busy) return;
    busy = true;
    problem = await api.startMic();
    busy = false;
    if (problem === null) go(2);
    else render();
  };

  const demo = () => {
    const box = el('div', 'm-demo');
    box.setAttribute('aria-hidden', 'true');
    const ring = el('span', 'm-demo-ring');
    ring.append(icon('ring', 30));
    for (const name of ['sound', 'tune', 'more'] as const) {
      const b = el('span', `m-demo-btn m-demo-${name}`);
      b.append(icon(name, 18));
      box.append(b);
    }
    box.append(ring, el('span', 'm-demo-strip'));
    return box;
  };

  function render(): void {
    const win = el('section', 'm-card win');
    const bar = el('header', 'bar');
    bar.append(el('span'), button('m-skip', T.skip, close));
    const body = el('div', 'inner');
    const [title, text] = [
      [T.welcomeTitle, T.welcomeText],
      [T.listenTitle, T.listenText],
      [T.touchTitle, T.touchText],
      [T.ringTitle, T.ringText],
    ][card];
    body.append(el('h1', '', title), el('p', '', text));
    if (card === 3) body.append(demo());
    if (card === 1) {
      if (problem) {
        const p = el('p', 'm-denied', micText(problem));
        p.setAttribute('role', 'alert');
        body.append(p);
      }
      const row = el('div', 'm-row');
      const b1 = button('m-btn', T.microphone, () => void mic());
      const b2 = button('m-btn', T.file, () => api?.pickFile());
      b1.disabled = b2.disabled = !api;
      row.append(b1, b2);
      body.append(row, button('m-quiet', T.later, () => go(2)));
    } else body.append(button('m-btn', card === 3 ? T.start : T.next, () => go(card + 1)));
    const dots = el('div', 'm-dots');
    dots.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 4; i++) dots.append(el('span', i === card ? 'on' : ''));
    body.append(dots);
    win.append(bar, body);
    root.replaceChildren(win);
  }

  // Wischen nach links geht weiter
  let start: [number, number] | null = null;
  root.addEventListener('pointerdown', (e) => (start = [e.clientX, e.clientY]));
  root.addEventListener('pointerup', (e) => {
    if (!start) return;
    const dx = e.clientX - start[0];
    const dy = e.clientY - start[1];
    start = null;
    if (dx < -SWIPE_PX && Math.abs(dx) > Math.abs(dy)) go(card + 1);
  });

  render();
  return {
    attach(a) {
      api = a;
      a.onInput(() => {
        if (!root.isConnected) return;
        if (card === 1 && a.inputKind() === 'file') {
          viaFile = true;
          go(2);
        } else if (viaFile && card === 2 && !a.inputKind()) {
          viaFile = false;
          go(1);
        }
      });
      if (card === 1) render();
    },
    close: () => root.remove(),
    covering: () => root.isConnected,
  };
}
