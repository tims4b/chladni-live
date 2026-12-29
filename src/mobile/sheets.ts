// Die Blaetter "sound", "tune" und "more": von unten, im Querformat von der Seite.
// Darueber bleibt die Figur bedienbar.

import { saveVideo } from '../ui/record';
import type { AppApi } from './api';
import { button, el } from './dom';
import { icon } from './icons';
import { DENSITIES, type MicProblem, type Side } from './logic';
import { micText } from './micText';
import type { FanTarget } from './ring';
import { KEYS, read, write } from './storage';
import { TEXTS } from './texts';

const SWIPE_DOWN_PX = 60;

export interface Sheets {
  open(target: FanTarget, ringSide: Side): void;
  close(): void;
  /** Nach dem Stopp: die Aufnahme zum Speichern anbieten. */
  videoReady(file: File, ringSide: Side): void;
}

export function createSheets(api: () => AppApi, hooks: { closed(): void; intro(): void }): Sheets {
  let sheet: HTMLElement | null = null;
  let ticker: number | undefined;
  let refresh: (() => void) | null = null;
  let problem: MicProblem | null = null;
  let listening = false;

  const remove = () => {
    sheet?.remove();
    sheet = null;
    refresh = null;
    clearInterval(ticker);
  };
  const close = () => {
    if (!sheet) return;
    remove();
    hooks.closed();
  };

  const frame = (title: string, side: Side): HTMLElement => {
    remove();
    const win = el('section', 'm-sheet win');
    win.dataset.side = side;
    win.setAttribute('role', 'dialog');
    win.setAttribute('aria-label', title);
    const head = el('header', 'm-head');
    const bar = el('div', 'bar');
    const x = button('m-x', undefined, close);
    x.setAttribute('aria-label', TEXTS.ring.close);
    x.append(icon('close', 20));
    bar.append(el('span', '', title), x);
    head.append(el('div', 'm-grip'), bar);
    const body = el('div', 'inner m-body');
    win.append(head, body);
    document.body.append(win);
    sheet = win;

    // nach unten wischen schliesst
    let from: number | null = null;
    head.addEventListener('pointerdown', (e) => {
      if ((e.target as Element).closest('button')) return;
      from = e.clientY;
      head.setPointerCapture(e.pointerId);
    });
    head.addEventListener('pointermove', (e) => {
      if (from !== null) win.style.transform = `translateY(${Math.max(0, e.clientY - from)}px)`;
    });
    const up = (e: PointerEvent) => {
      if (from === null) return;
      const far = e.type === 'pointerup' && e.clientY - from > SWIPE_DOWN_PX;
      from = null;
      if (far) close();
      else win.style.transform = '';
    };
    head.addEventListener('pointerup', up);
    head.addEventListener('pointercancel', up);
    return body;
  };

  /** Grosse Wahlknoepfe, der gewaehlte ist invertiert. */
  function choice<T extends string>(label: string, options: readonly (readonly [T, string])[], get: () => T, set: (v: T) => void): HTMLElement {
    const line = el('div', 'm-line');
    const group = el('div', 'm-choice');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    const buttons = options.map(([value, text]) => {
      const b = button('m-btn', text, () => {
        set(value);
        mark();
      });
      b.dataset.value = value;
      return b;
    });
    const mark = () => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === get())));
    mark();
    group.append(...buttons);
    line.append(el('span', '', label), group);
    return line;
  }

  const sound = (body: HTMLElement) => {
    const T = TEXTS.sound;
    const row = el('div', 'm-three');
    const mic = button('m-btn', T.microphone, async () => {
      problem = null;
      listening = true;
      problem = await api().startMic();
      listening = false;
      refresh?.();
    });
    const file = button('m-btn', T.file, () => {
      problem = null;
      api().pickFile();
    });
    const stop = button('m-btn', T.stop, () => {
      problem = null;
      api().stop();
    });
    row.append(mic, file, stop);
    const status = el('p', 'm-status');
    status.setAttribute('aria-live', 'polite');
    const denied = el('p', 'm-denied');
    const meter = el('div', 'm-meter');
    const level = el('span');
    meter.setAttribute('aria-hidden', 'true');
    meter.append(level);
    body.append(row, status, meter, denied);
    refresh = () => {
      const kind = api().inputKind();
      mic.disabled = listening;
      stop.disabled = !kind;
      mic.setAttribute('aria-pressed', String(kind === 'mic'));
      file.setAttribute('aria-pressed', String(kind === 'file'));
      const text = kind === 'mic' ? T.listening : kind === 'file' ? T.playing : T.none;
      if (status.textContent !== text) status.textContent = text;
      denied.hidden = !problem || kind !== null;
      if (problem && denied.textContent !== micText(problem)) denied.textContent = micText(problem);
      level.style.transform = `scaleX(${api().level().toFixed(2)})`;
    };
    refresh();
    ticker = window.setInterval(() => refresh?.(), 100);
  };

  const tune = (body: HTMLElement) => {
    const T = TEXTS.tune;
    const a = api();
    const character = el('div', 'm-line');
    const range = el('input', 'm-range');
    range.type = 'range';
    range.min = '0';
    range.max = '1';
    range.step = '0.01';
    range.value = String(a.character());
    range.setAttribute('aria-label', T.character);
    range.addEventListener('input', () => a.setCharacter(Number(range.value)));
    const slider = el('div');
    const ends = el('div', 'm-ends');
    ends.append(el('span', '', T.texture), el('span', '', T.figures));
    slider.append(range, ends);
    character.append(el('span', '', T.character), slider);
    body.append(
      choice(T.moves, [['touch', T.finger], ['auto', T.music]], a.moves, a.setMoves),
      character,
      choice(T.look, [['ascii', T.ascii], ['draw', T.drawn]], a.look, a.setLook),
      choice(T.letters, DENSITIES.map((d) => [d, T[d]] as const), a.density, a.setDensity),
      choice(T.theme, [['dark', T.dark], ['light', T.light]], a.theme, a.setTheme),
    );
  };

  const about = (side: Side) => {
    const body = frame(TEXTS.more.about, side);
    for (const text of [TEXTS.about.first, TEXTS.about.second, TEXTS.about.third]) body.append(el('p', '', text));
  };

  const recordSheet = (side: Side) => {
    const T = TEXTS.record;
    const body = frame(TEXTS.more.record, side);
    const video = () => (read(KEYS.video) === 'spot' ? 'spot' : 'figure');
    body.append(
      choice(T.inVideo, [['spot', T.withSpot], ['figure', T.onlyFigure]], video, (v) => write(KEYS.video, v)),
      button('m-btn', T.start, () => {
        const withSpot = video() === 'spot';
        close();
        api().startRecording(withSpot);
      }),
    );
  };

  const more = (body: HTMLElement, side: Side) => {
    const T = TEXTS.more;
    const a = api();
    if (a.canRecord()) {
      body.append(button('m-btn', T.record, () => recordSheet(side)));
    }
    if (a.canFullscreen()) body.append(button('m-btn', T.fullscreen, () => a.toggleFullscreen()));
    body.append(
      button('m-btn', T.about, () => about(side)),
      button('m-btn', T.intro, () => {
        remove();
        hooks.intro();
      }),
    );
  };

  return {
    open(target, side) {
      problem = null;
      const body = frame(TEXTS[target].title, side);
      if (target === 'sound') sound(body);
      else if (target === 'tune') tune(body);
      else more(body, side);
    },
    close,
    videoReady(file, side) {
      const T = TEXTS.record;
      const body = frame(TEXTS.more.record, side);
      body.append(
        el('p', '', T.ready),
        // share muss direkt im Tipp aufgerufen werden
        button('m-btn', T.save, () => void saveVideo(file, navigator).then((r) => r !== 'kept' && close())),
      );
    },
  };
}
