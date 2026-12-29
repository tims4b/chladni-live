import './style.css';
import { PLATE_NAMES, PlateStore, type PlateRuntime } from './physics/store';
import { AUTO_POINT, Shaper, type ShaperOpts } from './audio/shaper';
import { makeStage, pickPlate, visibleRect, type Stage } from './layout/stage';
import { EXCITER_MODES, Exciter, defaultExciterMode, pointerToPlate, type ExciterMode } from './input/exciter';
import { makeDraggable } from './ui/drag';
import { Chrome, chromeKey, type PointerSample } from './ui/chrome';
import { nextRenderMode, panelRows, RENDER_LABEL, RENDER_MODES, type RenderMode } from './ui/renderMode';
import { createWakeLock } from './audio/wakeLock';
import { canRecord, download, startRecording, type Recorder } from './ui/record';
import { createSpotLayer, type SpotLayer } from './mobile/spot';
import type { AltPath } from './physics/engine';
import { DEFAULT_PEAKS, PeakTracker, pickPeaks } from './audio/peaks';
import { SweepGate, SweepOsc } from './audio/sweep';
import { BandAnalyser } from './audio/analysis';
import { GroupShares, formatReport } from './audio/diag';
import { DEFAULT_PARAMS, DebugOverlay, type Params } from './ui/debug';
import { InputError, openFile, openMic, openSystemAudio, primeMedia, systemAudioSupported, type AudioInput } from './audio/inputs';
import { DEFAULT_CELL, DEFAULT_CHARSET, View } from './render/view';
import { DENSITIES, cellSize, isSideways, micProblem, needsRebuild, type Density } from './mobile/logic';
import { createShell } from './mobile/shell';
import { createMobileUi, type MobileUi } from './mobile/ui';
import type { AppApi } from './mobile/api';
import { KEYS, read, write } from './mobile/storage';
import { TOUCH_ACCEPT } from './audio/files';
import { micText } from './mobile/micText';
import { FrameLimiter, FrameStats, parseSwitches } from './debug/meter';
import { createHud } from './debug/hud';
import { reducedFor, useReducedField } from './mobile/field';
import { StageClock } from './debug/stages';
import { TEXTS } from './mobile/texts';
import { applyUiFont, fontList, loadCustomFont, registerBundledFonts, type FontEntry } from './render/fonts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const HINT_KEY = 'chladni.panelSeen';
const ABOUT_KEY = 'chladni.aboutClosed';
const THEME_KEY = 'chladni.theme';
const PANEL_KEY = 'chladni.panelOpen';
const PIN_KEY = 'chladni.pinNoteSeen';
const store0 = (fn: () => void) => {
  try {
    fn();
  } catch {
    /* localStorage nicht verfuegbar */
  }
};

/** Panel, Vollbild-Icon, Mauszeiger, Hinweise: Zustand in ui/chrome.ts, hier nur DOM und Ereignisse. */
function setupChrome(q: URLSearchParams) {
  const root = document.documentElement;
  const fsBtn = $<HTMLButtonElement>('fs');
  const hint = $('hint');
  const about = $('about');
  const canFullscreen = document.fullscreenEnabled === true && typeof root.requestFullscreen === 'function';
  const now = () => performance.now() / 1000;
  // Erster Besuch (und ohne Speicher): Panel offen, damit der Eingang sofort sichtbar ist; danach der gemerkte Zustand
  let startOpen = true;
  store0(() => {
    startOpen = localStorage.getItem(PANEL_KEY) !== '0';
  });
  const chrome = new Chrome(q.get('ui') === '0', canFullscreen, startOpen);
  let savedOpen = startOpen;
  let seen = false;
  let inputChosen = false;
  let aboutClosed = false;
  store0(() => {
    seen = localStorage.getItem(HINT_KEY) === '1';
    aboutClosed = localStorage.getItem(ABOUT_KEY) === '1';
  });
  if (q.get('about') === '0') aboutClosed = true;

  // Kurze Notiz in der unteren Zeile (z. B. beim ersten Festsetzen), 4 s; nicht im Vollbild und nicht mit ?ui=0
  const hintText = hint.textContent ?? '';
  let note: string | null = null;
  let noteT: number | undefined;
  const showNote = (text: string): boolean => {
    if (chrome.clean) return false;
    note = text;
    clearTimeout(noteT);
    noteT = window.setTimeout(() => {
      note = null;
      show();
    }, 4000);
    show();
    return true;
  };
  // Die Tastenzeile bleibt, bis das Panel zum ersten Mal bedient wurde
  const markSeen = () => {
    if (seen) return;
    seen = true;
    store0(() => localStorage.setItem(HINT_KEY, '1'));
  };
  let idleT: number | undefined;
  const show = () => {
    const v = chrome.view(now());
    if (!chrome.clean && chrome.open !== savedOpen) {
      savedOpen = chrome.open;
      store0(() => localStorage.setItem(PANEL_KEY, savedOpen ? '1' : '0'));
    }
    $('panel').hidden = !v.panel;
    $('panelBody').hidden = !v.panelOpen;
    $('panelMark').textContent = v.panelOpen ? '-' : '+';
    hint.textContent = note ?? hintText;
    hint.classList.toggle('note', note !== null && v.extras);
    hint.hidden = !v.extras || (note === null && seen);
    about.hidden = !v.extras || aboutClosed || inputChosen;
    fsBtn.hidden = !canFullscreen || chrome.uiOff;
    fsBtn.classList.toggle('idle', !v.icon);
    // Zeiger erst jetzt: das Panel hat nun seine aktuelle Groesse
    root.classList.toggle('cursor-hidden', !chrome.view(now(), v.panel ? $('panel').getBoundingClientRect() : null).cursor);
    // naechste Aenderung allein durch die Zeit (Icon)
    clearTimeout(idleT);
    const next = chrome.nextChange(now());
    if (Number.isFinite(next)) idleT = window.setTimeout(show, next * 1000 + 20);
  };
  const sample = (e: PointerEvent): PointerSample => ({ x: e.clientX, y: e.clientY, winW: window.innerWidth, winH: window.innerHeight, type: e.pointerType });
  window.addEventListener('pointermove', (e) => {
    chrome.move(sample(e), now());
    show();
  }, true);
  window.addEventListener('pointerdown', (e) => {
    chrome.down(sample(e), now());
    show();
  }, true);
  window.addEventListener('pointerout', (e) => {
    if (e.relatedTarget || e.pointerType === 'touch') return; // nur beim Verlassen des Fensters
    chrome.leave(now());
    show();
  });
  const pointerStatus = () =>
    `mouse pointer\n  fullscreen api active ${chrome.fullscreen ? 'yes' : 'no'}, page ${root.classList.contains('cursor-hidden') ? 'hides' : 'shows'} the pointer`;

  const toggleFullscreen = () => {
    if (!canFullscreen) return;
    const done = document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen();
    done.catch((e) => {
      $('msg').textContent = `fullscreen is not possible here (${(e as Error).message.toLowerCase()})`;
    });
  };
  // Ein ausgeblendetes Icon darf der Tap, der es erst sichtbar macht, nicht ausloesen
  let armed = false;
  fsBtn.addEventListener('pointerdown', () => {
    armed = true;
  });
  fsBtn.addEventListener('click', (e) => {
    if (armed || e.detail === 0) toggleFullscreen();
    armed = false;
  });

  // Das Debug-Overlay ist im Vollbild zunaechst zu (d oeffnet es wie gewohnt)
  let debugWasOpen = false;
  document.addEventListener('fullscreenchange', () => {
    const on = !!document.fullscreenElement;
    const dbg = document.getElementById('debug');
    if (dbg && on) {
      debugWasOpen = !dbg.hidden;
      dbg.hidden = true;
    } else if (dbg && debugWasOpen) dbg.hidden = false;
    chrome.setFullscreen(on);
    show();
  });

  window.addEventListener('keydown', (e) => {
    const cmd = chromeKey(e as Parameters<typeof chromeKey>[0]);
    if (cmd === 'fullscreen') toggleFullscreen();
    else if (cmd === 'panel') {
      chrome.keyPanel();
      markSeen();
      show();
    }
  });
  const clickBar = () => {
    chrome.clickBar();
    markSeen();
    show();
  };
  $('panelBar').addEventListener('click', clickBar);
  makeDraggable($('panel'), $('panelBar'), 'panel');
  makeDraggable(about, about.querySelector<HTMLElement>('.bar')!, 'about');
  $('aboutClose').addEventListener('click', () => {
    aboutClosed = true;
    show();
    store0(() => localStorage.setItem(ABOUT_KEY, '1'));
  });
  const pq = q.get('panel');
  if (pq !== null && !chrome.uiOff) chrome.setOpen(pq !== '0'); // Debug (Headless-Screenshot)
  show();
  // Die Erklaerbox verschwindet, sobald ein Eingang laeuft (nur fuer diese Sitzung; das x merkt sich)
  const inputStarted = () => {
    inputChosen = true;
    show();
  };
  return { pointerStatus, inputStarted, showNote, canFullscreen, toggleFullscreen };
}

/** Kurzes Label in der Mitte unten bei Tastenwechsel (e, r); nicht mit ?ui=0. */
let toastT: number | undefined;
function flash(text: string) {
  if (new URLSearchParams(location.search).get('ui') === '0') return;
  const el = $('toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toastT);
  toastT = window.setTimeout(() => el.classList.remove('on'), 1500);
}

async function main() {
  // URL-Parameter: ?ui=0 (nur Visuals), ?view=draw, ?font=VT323 und weitere Voreinstellungen; ?debug=1 schaltet die Entwicklerwerkzeuge ein
  const q = new URLSearchParams(location.search);
  // Developer tools (overlay with key d, __bench, ?f, ?marker, ?input=mic) exist only with ?debug=1
  const debugOn = q.get('debug') === '1';
  const shell = createShell(q);
  // Die Handy-Oberflaeche entsteht nur im Handy-Modus; die Karten stehen schon, waehrend die Platte laedt
  let ui: MobileUi | null = shell.mobile ? createMobileUi(q) : null;
  const inputListeners: (() => void)[] = [];
  const inputChanged = () => inputListeners.forEach((fn) => fn());
  const { pointerStatus, inputStarted, showNote, canFullscreen, toggleFullscreen } = setupChrome(q);
  registerBundledFonts();
  const view = new View($<HTMLCanvasElement>('plate'));
  const msg = $('msg');
  const fontSel = $<HTMLSelectElement>('font');
  const charsetEl = $<HTMLInputElement>('charset');
  charsetEl.value = DEFAULT_CHARSET;

  const fillFonts = () => {
    fontSel.replaceChildren(...fontList.map((f) => new Option(f.label, f.id)));
  };
  fillFonts();
  const currentFont = (): FontEntry => fontList.find((f) => f.id === fontSel.value) ?? fontList[0];

  let lastConfigMs = 0;
  let fontFrames: number[] | null = null;
  const apply = async () => {
    try {
      msg.textContent = '';
      const t0 = performance.now();
      const font = currentFont();
      await view.configure(font, charsetEl.value); // laedt den Font
      applyUiFont(font.family);
      lastConfigMs = performance.now() - t0;
      fontFrames = [];
    } catch (e) {
      msg.textContent = `font problem, ${(e as Error).message}`;
    }
  };
  fontSel.addEventListener('change', apply);
  let t: number | undefined;
  charsetEl.addEventListener('input', () => {
    clearTimeout(t);
    t = window.setTimeout(apply, 200);
  });
  $('fontFile').addEventListener('click', () => $('fontInput').click());
  $<HTMLInputElement>('fontInput').addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const entry = await loadCustomFont(file);
      fillFonts();
      fontSel.value = entry.id;
      await apply();
    } catch {
      msg.textContent = 'could not read that font file. use ttf, otf or woff.';
    }
  });

  // Darstellung: Auswahl im Panel und Taste r
  const renderSel = $<HTMLSelectElement>('render');
  renderSel.replaceChildren(...RENDER_MODES.map((m) => new Option(RENDER_LABEL[m], m)));
  const setRender = (m: RenderMode) => {
    view.mode = m;
    renderSel.value = m;
    const rows = panelRows(m);
    $('rowFont').hidden = !rows.font;
    $('rowFontFile').hidden = !rows.fontFile;
    $('rowCharset').hidden = !rows.charset;
  };
  renderSel.addEventListener('change', () => setRender(renderSel.value as RenderMode));
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'r' || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || (t.tagName === 'INPUT' && (t as HTMLInputElement).type === 'text'))) return;
    setRender(nextRenderMode(view.mode));
    flash(`render ${RENDER_LABEL[view.mode]}`);
  });
  setRender('ascii');
  if (q.get('view') === 'draw') {
    setRender('draw');
  }
  if (q.get('font') && fontList.some((f) => f.id === q.get('font'))) fontSel.value = q.get('font')!;
  const store = new PlateStore();
  await shell.retry(() => store.init());
  let curIdx = pickPlate(window.innerWidth, window.innerHeight, store.infos);
  let cur: PlateRuntime = await shell.retry(() => store.load(curIdx));
  await apply();

  const shaper = new Shaper();
  const exciter = new Exciter();
  exciter.setPlate(cur.plate);
  exciter.mode = defaultExciterMode(window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  const gate = new SweepGate();
  const osc = new SweepOsc();
  let hopT = 0;
  const tracker = new PeakTracker();
  const peakHz = new Float64Array(tracker.maxTracks);
  const mixSize = Math.max(cur.plateHz.length, tracker.maxTracks) + 1;
  const mixHz = new Float64Array(mixSize);
  const mixAmp = new Float64Array(mixSize);
  const mixHz2 = new Float64Array(mixSize);
  const mixAmp2 = new Float64Array(mixSize);
  // Sweep-Band (Frequenz sf, Anteil level) in ein Band-Set mischen; Ergebnis in den Puffern
  const blendSweep = (hzIn: ArrayLike<number>, ampIn: ArrayLike<number>, level: number, sf: number, bh: Float64Array, ba: Float64Array) => {
    const n = hzIn.length;
    bh.fill(1);
    ba.fill(0);
    let mx = 0;
    for (let b = 0; b < n; b++) {
      bh[b] = hzIn[b];
      ba[b] = ampIn[b] * (1 - level);
      mx = Math.max(mx, ampIn[b]);
    }
    bh[n] = sf;
    ba[n] = level * Math.max(mx, 0.1) * 2;
    return { hz: bh, amps: ba };
  };
  // Debug (Headless-Screenshot): ?marker=0.3,0.6 zeigt den Marker ohne Eingang
  const mk = (debugOn ? q.get('marker') ?? '' : '').split(',').map(Number);
  const demoMarker: [number, number] | null = mk.length === 2 && mk.every(Number.isFinite) ? [mk[0] * cur.plate.Lx, mk[1] * cur.plate.Ly] : null;
  const shaperOpts = (): ShaperOpts => ({
    focus: params.focus,
    keepK: params.keepK,
    hysteresis: params.hystPct / 100,
    slewHigh: params.slewHigh,
    slewLow: params.slewLow,
    onsetS: params.onsetMs / 1000,
    onsetSens: params.onsetSens,
    wander: exciter.mode === 'auto',
    ...AUTO_POINT,
  });
  const idleBand = new Float64Array(1);
  const idleAmp = [1];
  // Debug (Headless-Screenshot): ?f=167 haelt die Idle-Frequenz fest
  const fixedF: number | null = debugOn && q.get('f') ? Number(q.get('f')) : null;

  // Debug-Overlay (Taste d): Entwickler-Regler, Messwerte
  const params: Params = { ...DEFAULT_PARAMS };
  let analyser: BandAnalyser | null = null;
  const applyParams = () => {
    cur.engine.phase.tau = params.phaseMs / 1000;
    analyser?.setOpts({
      tauAttack: params.attackMs / 1000,
      tauRelease: params.releaseMs / 1000,
      tauNorm: params.normS,
      floorDb: params.floorDb,
      baseline: params.baseline,
      gamma: params.gamma,
      relFloor: params.relFloorPct / 100,
      maxGainDb: params.maxGainDb,
      fadeS: params.fadeMs / 1000,
      minActivity: params.minActPct / 100,
    });
  };
  const overlay = new DebugOverlay(params, (key) => {
    if (key === 'forcePlate') {
      considerPlate();
      return;
    }
    if (key === 'fft') analyser?.setFftSize(params.fft);
    applyParams();
  }, debugOn);
  applyParams();
  // auf Touch-Geraeten verdeckt das grosse Overlay das Bild; dort erscheint die kleine Messanzeige
  if (debugOn && !window.matchMedia('(pointer: coarse)').matches) overlay.root.hidden = false;
  let shares: GroupShares | null = null;

  // Audio
  let ctx: AudioContext | null = null;
  let input: AudioInput | null = null;
  /** Der Eingang ist von selbst ausgefallen (nicht durch "stop"). */
  let lost = false;
  const coarse = window.matchMedia('(pointer: coarse)');
  const wakeLock = createWakeLock(() => coarse.matches && input !== null);
  inputListeners.push(wakeLock.update);
  const inputEl = $('input');
  const ensureAudio = () => {
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      analyser = new BandAnalyser(ctx, params.fft);
      shares = new GroupShares(cur.plate, analyser.bands.centers);
      applyParams();
    }
    void ctx.resume();
    return ctx;
  };
  const statsText = () => {
    const s = cur.engine.phase.stats;
    const pct = s.frames ? ((100 * s.circular) / s.frames).toFixed(2) : '0';
    return `phase stats: ${s.frames} frames with signal, circular ${s.circular} (${pct}%), min ratio ${s.minRatio.toFixed(3)}, longest hold ${s.longestHold} frames`;
  };
  const stopInput = () => {
    lost = false;
    if (!input) return;
    input.onEnded = undefined;
    input.stop();
    input = null;
    cur.engine.resetPhase();
    shaper.reset();
    tracker.reset();
    inputEl.textContent = 'no input';
    inputChanged();
  };
  /** Fehler des letzten gescheiterten Starts */
  let startError: unknown;
  const startInput = async (label: string, open: (c: AudioContext) => Promise<AudioInput> | AudioInput) => {
    msg.textContent = '';
    try {
      const c = ensureAudio();
      const next = await open(c);
      stopInput();
      input = next;
      analyser!.reset();
      input.source.connect(analyser!.node);
      cur.engine.resetPhase();
      cur.engine.phase.resetStats();
      shaper.reset();
    tracker.reset();
      shares?.reset();
      input.onEnded = (message) => {
        msg.textContent = message ?? `the ${label} input ended.`;
        const wasFile = input?.kind === 'file';
        stopInput();
        // eine Datei endet nur, wenn sie sich nicht abspielen laesst (sie laeuft in Schleife)
        if (wasFile) shell.notice(TEXTS.hints.badFile);
        else lost = true;
      };
      inputEl.textContent = `${label}, ${Object.values(input.info).slice(0, 2).join(', ').toLowerCase()}`;
      inputStarted();
      inputChanged();
      return true;
    } catch (e) {
      startError = e;
      msg.textContent = e instanceof InputError ? e.message : `could not start ${label} (${(e as Error).message})`;
      if (label === 'file') shell.notice(TEXTS.hints.badFile);
      return false;
    }
  };
  $('bSys').addEventListener('click', () => void startInput('system audio', (c) => openSystemAudio(c)));
  if (!systemAudioSupported()) {
    // Firefox, Safari and mobile browsers do not deliver system audio: switch the option off and say why
    ($('bSys') as HTMLButtonElement).disabled = true;
    $('bSys').title = 'system audio works in chrome and edge on desktop';
    $('sysNote').hidden = false;
  }
  const startMic = () => startInput('microphone', (c) => openMic(c));
  $('bMic').addEventListener('click', () => void startMic());
  $('bStop').addEventListener('click', () => stopInput());
  const audioIn = $<HTMLInputElement>('audioInput');
  // Auf Touch-Geraeten nur Ton anbieten, sonst oeffnet iOS die Fotomediathek
  const desktopAccept = audioIn.accept;
  const applyAccept = () => (audioIn.accept = coarse.matches ? TOUCH_ACCEPT : desktopAccept);
  applyAccept();
  coarse.addEventListener('change', applyAccept);
  const pickFile = () => audioIn.click();
  $('bFile').addEventListener('click', pickFile);
  let primed: HTMLMediaElement | undefined;
  audioIn.addEventListener('change', () => {
    const f = audioIn.files?.[0];
    audioIn.value = '';
    const el = primed;
    primed = undefined;
    if (f) void startInput('file', (c) => openFile(c, f, $('media'), el));
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    const file = e.dataTransfer?.files[0];
    if (file) void startInput('file', (c) => openFile(c, file, $('media')));
  });

  if (debugOn && q.get('input') === 'mic') void startInput('microphone', (c) => openMic(c)); // Debug (Headless-Test)

  // Layout: Canvas fuellt das Fenster; Platte nach Seitenverhaeltnis, nachgeladen bei Bedarf
  let pending = -1;
  let stage: Stage;
  // Versuche und Messanzeige, nur mit ?debug=1
  const switches = parseSwitches(q, debugOn);
  const fastParam = q.get('fast');
  view.dirty = switches.dirty;
  view.plain = switches.plain;
  const limiter = switches.fps !== null ? new FrameLimiter(switches.fps) : null;
  const physLimiter = switches.physhz !== null ? new FrameLimiter(switches.physhz) : null;
  /** Zeit seit dem letzten Physiklauf (nur mit ?physhz=). */
  let physDt = 0;
  /** Fenstergroesse, zu der die Platte gewaehlt wurde (Handy: Spielraum fuer die Browserleiste) */
  let plateSize = { w: window.innerWidth, h: window.innerHeight };
  const sideways = () => isSideways(shell.mobile, window.innerWidth, window.innerHeight);
  /** Wofuer das stehende Bild eingerichtet ist (Handy). */
  let laidOut = '';
  const layout = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, switches.dpr ?? Infinity);
    if (shell.mobile) {
      // Quer bleiben Buehne, Raster und Canvas stehen; zurueck im Hochformat wird bei gleicher Groesse nichts neu angelegt
      if (sideways() && laidOut) return;
      const key = `${window.innerWidth}x${window.innerHeight}@${dpr} ${cur.name}`;
      if (key === laidOut) return;
      laidOut = key;
    } else laidOut = '';
    view.resize(window.innerWidth, window.innerHeight, dpr);
    stage = makeStage(window.innerWidth, window.innerHeight, cur.plate);
    view.setStage(stage);
    exciter.pxPerM = stage.scale; // Fangradius in Bildschirmpixeln
    const r = visibleRect(stage, window.innerWidth, window.innerHeight);
    const w = shaper.wander; // Ziele nur im sichtbaren Ausschnitt (cover schneidet die Platte an)
    w.u0 = r.u0 + 0.08 * (r.u1 - r.u0);
    w.u1 = r.u1 - 0.08 * (r.u1 - r.u0);
    w.v0 = r.v0 + 0.08 * (r.v1 - r.v0);
    w.v1 = r.v1 - 0.08 * (r.v1 - r.v0);
  };
  const considerPlate = () => {
    if (sideways()) return;
    const forced = PLATE_NAMES.indexOf(params.forcePlate as (typeof PLATE_NAMES)[number]);
    const idx = forced >= 0 ? forced : pickPlate(window.innerWidth, window.innerHeight, store.infos, curIdx);
    if (idx === curIdx || idx === pending) return;
    pending = idx;
    store
      .load(idx)
      .then((rt) => {
        if (pending !== idx) return;
        pending = -1;
        if (sideways()) return; // nach dem Zurueckdrehen waehlt das resize-Ereignis neu
        cur = rt;
        curIdx = idx;
        exciter.setPlate(cur.plate);
            cur.engine.resetPhase();
        cur.engine.phase.resetStats();
        if (analyser) shares = new GroupShares(cur.plate, analyser.bands.centers);
        applyParams();
        layout();
        considerPlate(); // das Fenster kann sich waehrend des Ladens weiter geaendert haben
      })
      .catch((e) => {
        pending = -1;
        msg.textContent = `could not load the plate, ${(e as Error).message}`;
        if (shell.mobile) void shell.failed().then(considerPlate);
      });
  };
  layout();
  let resizeT: number | undefined;
  window.addEventListener('resize', () => {
    layout();
    clearTimeout(resizeT);
    resizeT = window.setTimeout(() => {
      if (sideways()) return;
      const now = { w: window.innerWidth, h: window.innerHeight };
      if (shell.mobile && !needsRebuild(plateSize, now)) return;
      plateSize = now;
      considerPlate();
    }, 100);
  });

  // Anregungspunkt: auto-Punkt des Shapers, Zeiger (Maus/Touch) ueber die Stage-Abbildung
  const autoPoint = (): [number, number] | null =>
    exciter.mode === 'auto' ? [shaper.wander.u * cur.plate.Lx, shaper.wander.v * cur.plate.Ly] : null;
  const canvas = view.canvas;
  const at = (e: PointerEvent) => pointerToPlate(stage, e.clientX, e.clientY);
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    exciter.press(e.pointerId, at(e), performance.now() / 1000);
  });
  canvas.addEventListener('pointermove', (e) => {
    const t = performance.now() / 1000;
    if (e.buttons || e.pointerType !== 'mouse') {
      if (canvas.hasPointerCapture(e.pointerId)) exciter.press(e.pointerId, at(e), t);
    } else exciter.hoverAt(at(e), t);
  });
  const up = (e: PointerEvent) => {
    const t = performance.now() / 1000;
    if (e.pointerType === 'mouse') exciter.hoverAt(at(e), t); // sonst stuende der Zeiger noch am Ort vor dem Ziehen
    exciter.release(e.pointerId, t);
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && !e.buttons) exciter.leave();
  });

  // Bedienung: Auswahl im Panel, Tasten e (Modi durchschalten) und m (Marker)
  const excSel = $<HTMLSelectElement>('exciter');
  const showEl = $<HTMLInputElement>('showPoint');
  excSel.replaceChildren(...EXCITER_MODES.map((m) => new Option(m, m)));
  // eine Zeile unter dem Schalter, passend zum Modus; auf Touch "tap" statt "click"
  const touch = window.matchMedia('(hover: none)').matches;
  const MODE_HELP: Record<Exclude<ExciterMode, 'touch'>, string> = {
    auto: 'the exciter jumps with the beat',
    hand: 'the exciter follows your cursor',
    fixed: `${touch ? 'tap' : 'click'} to place the exciter, double ${touch ? 'tap' : 'click'} to reset`,
  };
  // hand festgesetzt: der Schalter bleibt auf hand, Anzeige und Zeile zeigen pinned
  const pinHelp = `pinned (${touch ? 'tap' : 'press'} anywhere to release)`;
  const handOption = (): HTMLOptionElement => excSel.options[EXCITER_MODES.indexOf('hand')];
  let shownPinned = false;
  const showExciterUi = () => {
    const pinned = exciter.pinned;
    shownPinned = pinned;
    handOption().textContent = pinned ? 'hand (pinned)' : 'hand';
    $('excHelp').textContent = pinned || exciter.mode === 'touch' ? pinHelp : MODE_HELP[exciter.mode];
  };
  const setMode = (m: ExciterMode) => {
    exciter.mode = m;
    excSel.value = m;
    showExciterUi();
  };
  let pinNoted = false;
  store0(() => {
    pinNoted = localStorage.getItem(PIN_KEY) === '1';
  });
  // beim allerersten Festsetzen (gemerkt, sonst einmal pro Sitzung) kurz in der Tastenzeile
  const onPinChange = () => {
    showExciterUi();
    if (!exciter.pinned || pinNoted) return;
    if (showNote(`pinned · ${touch ? 'tap' : 'press'} to release`)) {
      pinNoted = true;
      store0(() => localStorage.setItem(PIN_KEY, '1'));
    }
  };
  excSel.addEventListener('change', () => setMode(excSel.value as ExciterMode));
  showEl.addEventListener('change', () => {
    exciter.showPoint = showEl.checked;
  });
  const q0 = q.get('exciter');
  if (q0 && (EXCITER_MODES as readonly string[]).includes(q0)) setMode(q0 as ExciterMode);
  setMode(exciter.mode);
  window.addEventListener('keydown', (e) => {
    if ((e.key !== 'e' && e.key !== 'm') || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || (t.tagName === 'INPUT' && ['text', 'search', 'number', 'url', 'email', 'password'].includes((t as HTMLInputElement).type)))) return;
    if (e.key === 'e') {
      setMode(exciter.cycle());
      flash(`exciter ${exciter.mode}`);
    }
    else {
      exciter.showPoint = !exciter.showPoint;
      showEl.checked = exciter.showPoint;
    }
  });

  // Zellgroesse (Debug: ?size=), auf dem Handy nach der gewaehlten Dichte
  let density: Density = DENSITIES.find((d) => d === read(KEYS.size)) ?? 'medium';
  const applyCell = () => (view.cell = cellSize(shell.mobile, density, q.get('size'), DEFAULT_CELL));
  applyCell();

  // Tooltip: title am Label; auf Touch zeigt ein Tipp auf das Label denselben Text kurz an
  const rowChar = $('rowChar');
  const tip = $('tip');
  let tipT: number | undefined;
  $('charLabel').addEventListener('click', () => {
    if (!window.matchMedia('(hover: none)').matches) return;
    tip.textContent = rowChar.title;
    tip.hidden = false;
    clearTimeout(tipT);
    tipT = window.setTimeout(() => (tip.hidden = true), 4000);
  });

  // character: texture (0) <-> figures (1)
  const charEl = $<HTMLInputElement>('character');
  const setChar = (v: number) => {
    params.character = Math.min(1, Math.max(0, v));
    charEl.value = String(params.character);
  };
  charEl.addEventListener('input', () => setChar(Number(charEl.value)));
  setChar(q.get('character') !== null ? Number(q.get('character')) : params.character);

  // Theme (dark ist Standard)
  const themeSel = $<HTMLSelectElement>('theme');
  const setTheme = (t: string, save = false) => {
    document.documentElement.dataset.theme = t === 'light' ? 'light' : 'dark';
    themeSel.value = t === 'light' ? 'light' : 'dark';
    shell.themeColor();
    if (save) store0(() => localStorage.setItem(THEME_KEY, themeSel.value));
  };
  let savedTheme = 'dark';
  store0(() => {
    savedTheme = localStorage.getItem(THEME_KEY) ?? 'dark';
  });
  setTheme(q.get('theme') ?? savedTheme);
  themeSel.addEventListener('change', () => setTheme(themeSel.value, true));

  // Aufnahme: Canvas plus Audio des Inputs
  const recBtn = $<HTMLButtonElement>('rec');
  let rec: Recorder | null = null;
  const recordingListeners: ((on: boolean) => void)[] = [];
  const videoListeners: ((file: File) => void)[] = [];
  /** Handy: Markierung neben dem Canvas, solange "only the figure" aufgenommen wird. */
  let spot: SpotLayer | null = null;
  const endSpot = () => {
    view.markerSink = null;
    spot?.remove();
    spot = null;
    exciter.showPoint = $<HTMLInputElement>('showPoint').checked;
  };
  const recordingChanged = () => {
    recBtn.textContent = rec ? 'stop and save' : 'record';
    recordingListeners.forEach((fn) => fn(rec !== null));
  };
  const beginRecording = (deliver: (file: File) => void) => {
    try {
      let audio: MediaStream | null = null;
      if (input && ctx) {
        const dest = ctx.createMediaStreamDestination();
        input.source.connect(dest);
        audio = dest.stream;
      }
      rec = startRecording(
        view.canvas,
        audio,
        (file) => {
          rec = null;
          endSpot();
          recordingChanged();
          if (file) deliver(file);
        },
        () => shell.notice(TEXTS.hints.recordFailed),
      );
      recordingChanged();
    } catch (e) {
      endSpot();
      msg.textContent = `could not record, ${(e as Error).message.toLowerCase()}`;
      shell.notice(TEXTS.hints.recordFailed);
    }
  };
  const toggleRecord = () => (rec ? rec.stop() : beginRecording(download));
  // Handy: die Datei wird erst ueber "save" gespeichert
  const startPhoneRecording = (withSpot: boolean) => {
    if (rec) return;
    if (withSpot) exciter.showPoint = true;
    else {
      spot = createSpotLayer();
      view.markerSink = spot.show;
      view.draw(cur.field, cur.plate.nx, cur.plate.ny); // die Markierung steht nicht mehr im ersten Videobild
    }
    beginRecording((file) => videoListeners.forEach((fn) => fn(file)));
  };
  recBtn.addEventListener('click', toggleRecord);

  // Handy: eigene Einstellungen. Am Desktop gelten wieder die dortigen Werte.
  const applyDevice = (mobile: boolean) => {
    applyCell();
    if (mobile) {
      exciter.mode = read(KEYS.moves) === 'auto' ? 'auto' : 'touch';
      // Am Handy ist der gezeichnete Look der Standard, Gespeichertes gewinnt
      setRender((q.get('view') ?? read(KEYS.look) ?? 'draw') === 'ascii' ? 'ascii' : 'draw');
      const ch = q.get('character') ?? read(KEYS.character);
      if (ch !== null) setChar(Number(ch));
      if (q0 && (EXCITER_MODES as readonly string[]).includes(q0)) setMode(q0 as ExciterMode);
    } else {
      setRender(q.get('view') === 'draw' ? 'draw' : 'ascii');
      if (exciter.mode === 'touch') setMode(defaultExciterMode(window.matchMedia('(hover: hover) and (pointer: fine)').matches));
    }
    plateSize = { w: window.innerWidth, h: window.innerHeight };
    shell.themeColor();
  };
  const api: AppApi = {
    async startMic() {
      if (await startMic()) return null;
      return micProblem({
        hasApi: typeof navigator.mediaDevices?.getUserMedia === 'function',
        secure: window.isSecureContext,
        userAgent: navigator.userAgent,
        errorName: startError instanceof InputError ? startError.info.name : undefined,
      });
    },
    pickFile() {
      ensureAudio(); // Audiokontext und Abspiel-Element noch im Tipp anlegen
      primed = primeMedia();
      pickFile();
    },
    inputKind: () => (input ? (input.kind === 'file' ? 'file' : 'mic') : null),
    onInput: (fn) => void inputListeners.push(fn),
    soundStopped: () => lost || (input !== null && (ctx!.state !== 'running' || input.broken())),
    restart() {
      if (lost || (input?.kind === 'mic' && input.broken()))
        void api.startMic().then((problem) => problem && shell.notice(micText(problem)));
      else {
        ensureAudio();
        input?.resume?.();
      }
    },
    stop: stopInput,
    level() {
      if (!input || !analyser) return 0;
      let max = -Infinity;
      for (const db of analyser.spectrum) max = Math.max(max, db);
      return Math.min(1, Math.max(0, (max + 90) / 70));
    },
    moves: () => (exciter.mode === 'auto' ? 'auto' : 'touch'),
    setMoves(v) {
      exciter.mode = v;
      write(KEYS.moves, v);
    },
    character: () => params.character,
    setCharacter(v) {
      setChar(v);
      write(KEYS.character, String(params.character));
    },
    look: () => view.mode,
    setLook(v) {
      setRender(v);
      write(KEYS.look, v);
    },
    density: () => density,
    setDensity(v) {
      density = v;
      applyCell();
      write(KEYS.size, v);
    },
    theme: () => (themeSel.value === 'light' ? 'light' : 'dark'),
    setTheme: (v) => setTheme(v, true),
    canRecord: () => canRecord(),
    recording: () => rec !== null,
    startRecording: startPhoneRecording,
    stopRecording: () => rec?.stop(),
    onRecording: (fn) => void recordingListeners.push(fn),
    onVideo: (fn) => void videoListeners.push(fn),
    canFullscreen: () => canFullscreen,
    toggleFullscreen,
  };
  // Nach einer Unterbrechung weitermachen: beim Zurueckkommen und beim naechsten Tippen
  const wakeAudio = () => {
    if (document.hidden) return;
    if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {});
    if (shell.mobile) input?.resume?.();
    wakeLock.update();
  };
  document.addEventListener('visibilitychange', wakeAudio);
  window.addEventListener('pageshow', wakeAudio);
  // iOS zaehlt das Loslassen als Geste, nicht das Aufsetzen
  for (const type of ['pointerdown', 'pointerup', 'click']) window.addEventListener(type, wakeAudio, true);
  // Auf Touch-Geraeten ohne Aufnahmeformat verschwindet die Zeile
  if (coarse.matches && !canRecord()) recBtn.parentElement!.hidden = true;

  if (shell.mobile) applyDevice(true);
  ui?.attach(api);
  shell.onChange((mobile) => {
    applyDevice(mobile);
    if (mobile && !ui) {
      ui = createMobileUi(q);
      ui.attach(api);
    }
  });
  let firstFrame = true;
  const meter = debugOn && coarse.matches ? { stats: new FrameStats(), show: createHud(switches), shownAt: 0, compute: 0, other: 0 } : null;
  const clock = meter ? new StageClock() : null;
  view.clock = clock;

  // Frame-Zeit (Arbeit pro Frame und Abstand der Frames), Mittel und p95 ueber die letzten 300 Frames
  const work: number[] = [];
  const gaps: number[] = [];
  let lastFrameText = 0;
  const stat = (a: number[]) => {
    if (!a.length) return 'n/a';
    const sorted = [...a].sort((x, y) => x - y);
    return `mean ${(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1)} ms, p95 ${sorted[Math.floor(sorted.length * 0.95)].toFixed(1)} ms`;
  };
  const frameText = () =>
    `frame time (last ${work.length})\n  work per frame ${stat(work)}\n  frame interval ${stat(gaps)}\n  canvas ${view.canvas.width}x${view.canvas.height} px (dpr ${(window.devicePixelRatio || 1).toFixed(1)}), ${view.mode === 'ascii' ? `${view.cols}x${view.rows} cells` : 'drawing'}\n  plate ${cur.name} ${cur.plate.nx}x${cur.plate.ny}, ${cur.plate.nModes} modes`;
  if (debugOn) (window as unknown as { __bench: () => unknown }).__bench = () => ({ fontMs: lastConfigMs, afterFont: fontFrames ? stat(fontFrames) : 'n/a', maxAfterFont: fontFrames ? Math.max(0, ...fontFrames).toFixed(1) : 'n/a', fontFramesN: fontFrames?.length ?? 0, apply: () => apply(), setFont: (id: string) => { fontSel.value = id; return apply(); }, work: stat(work), gaps: stat(gaps), cols: view.cols, rows: view.rows, plate: cur.name, w: view.canvas.width, h: view.canvas.height, frames: work.length });

  let last = performance.now();
  let lastStats = 0;
  let frameMs = 16;
  const loop = (now: number) => {
    requestAnimationFrame(loop);
    const now0 = performance.now();
    clock?.start();
    const dt = Math.min(0.25, Math.max(0.001, (now - last) / 1000));
    last = now;
    frameMs += 0.05 * (dt * 1000 - frameMs);
    if (exciter.pinned !== shownPinned) onPinChange();
    exciter.broadband = params.excSource === 'broadband';
    exciter.centerDebug = params.excSource === 'centre';
    const live = input && analyser ? analyser.update(dt) : false;
    clock?.lap('audio');
    cur.engine.clock = clock;
    if (switches.modes !== null) cur.engine.maxModes = switches.modes;
    cur.engine.reduced = useReducedField(shell.mobile, debugOn, fastParam) ? reducedFor(cur.plate) : null;
    // mit ?physhz= laeuft die Feldberechnung seltener und bekommt die ganze Zeit seit dem letzten Lauf
    // quer und ohne Aufnahme ist nichts zu sehen: weder rechnen noch zeichnen, der Ton laeuft weiter
    const paused = sideways() && !rec && !firstFrame;
    const physics = !paused && (!physLimiter || physLimiter.ready(now));
    if (physLimiter) physDt = Math.min(0.25, physDt + dt);
    const step = physLimiter ? physDt : dt;
    if (physics) physDt = 0;
    const level = gate.step(dt, !!input, !!analyser && !analyser.processor.silent); // Sweep haengt am absoluten Pegel (mit Hysterese), nicht am gewhiteten
    const t = now / 1000;
    if (live && analyser && input) {
      // Audio: Baender -> Modengewichte -> Feld; bei Stille bleibt das Muster stehen (Sand).
      const sh = shaper.step(analyser.amps, dt, cur.plate, shaperOpts());
      exciter.participation(cur.plate, t, autoPoint(), cur.part);
      // Zwei Pfade laufen parallel: Baender (gewhitet) und Peaks (staerkste Linien); der Regler "character" mischt die q-Vektoren
      const ch = params.character;
      let amps: ArrayLike<number> = shaper.amps;
      let hz: ArrayLike<number> = cur.plateHz;
      let alt: AltPath | null = null;
      if (ch > 0) {
        tracker.opts.tauAttack = params.attackMs / 1000;
        tracker.opts.tauRelease = params.releaseMs / 1000;
        tracker.opts.tauNorm = params.normS;
        tracker.opts.gamma = params.gamma;
        tracker.step(pickPeaks(analyser.spectrum, analyser.binWidthHz, { ...DEFAULT_PEAKS, k: params.peakK, floorDb: params.floorDb - 5 }), dt);
        tracker.plateHz(cur.plate.freqs, peakHz);
        alt = { hz: peakHz, amps: tracker.amps, tilt: params.peakTilt, mix: ch };
      }
      if (level > 0) {
        // Sweep blendet aus: der Sweep-Anteil wird in beide Pfade gemischt
        osc.startHz = params.sweepHz;
        osc.periodS = params.sweepPeriodS;
        const sf = osc.step(dt, cur.idleHi / 1.05);
        const m1 = blendSweep(hz, amps, level, sf, mixHz, mixAmp);
        hz = m1.hz;
        amps = m1.amps;
        if (alt) {
          const m2 = blendSweep(alt.hz, alt.amps, level, sf, mixHz2, mixAmp2);
          alt = { ...alt, hz: m2.hz, amps: m2.amps };
        }
      }
      clock?.lap('drive');
      if (physics) cur.engine.update(hz, amps, cur.part, params.eta, 1, step, cur.field, params.tilt, sh.slew, analyser.processor.fade, params.focus, params.qTauMs / 1000, alt);
      if (overlay.visible) shares?.add(cur.plateHz, shaper.amps, cur.part, params.eta, 1, params.tilt);
    } else if (!input || level > 0) {
      // Idle-Sweep (kein Input, oder Input still seit mehr als 5 s)
      osc.startHz = params.sweepHz;
      osc.periodS = params.sweepPeriodS;
      if (fixedF === null) osc.step(dt, cur.idleHi / 1.05);
      const f = fixedF ?? osc.startHz * Math.pow(2, osc.pos);
      idleBand[0] = f; // Plattenfrequenz direkt (scale 1)
      // Anregungspunkt wirkt auch im Idle; auto: alle 4 s ein neues Ziel
      if (exciter.mode === 'auto') {
        hopT += dt;
        if (hopT > 4) {
          hopT = 0;
          shaper.wander.glideS = AUTO_POINT.glideS;
          shaper.wander.retarget(cur.plate.Lx, cur.plate.Ly, 0.3 * Math.min(cur.plate.Lx, cur.plate.Ly));
        }
        shaper.wander.step(dt);
      }
      exciter.participation(cur.plate, t, autoPoint(), cur.part);
      // Einblenden (Start, nach Stille): Formverlauf auf ca. 1 s begrenzt
      clock?.lap('drive');
      if (physics) cur.engine.update(idleBand, idleAmp, cur.part, cur.plate.defaultEta, 1, step, cur.field, 0, gate.rising ? 1 / 1 : Infinity);
    }
    if (input && analyser && now - lastStats > 500) {
      lastStats = now;
      if (overlay.visible) {
        const c = ctx!;
        const win = analyser.windowSeconds * 1000;
        const base = (c.baseLatency ?? 0) * 1000;
        const atk = params.attackMs;
        const total = base + win / 2 + atk + frameMs;
        overlay.set(
          'latency',
          `latency estimate (onset to pixel)\n  audio context base ${base.toFixed(0)} ms\n  fft window ${win.toFixed(0)} ms, centre delay ${(win / 2).toFixed(0)} ms\n  attack ${atk} ms\n  one frame ${frameMs.toFixed(0)} ms\n  total about ${total.toFixed(0)} ms\n  (speaker output latency ${((c.outputLatency ?? 0) * 1000).toFixed(0)} ms not counted)`,
        );
        overlay.set('phase', `${statsText()}\nonsets ${shaper.onsets} (flux ${shaper.onset.flux.toFixed(3)}, mean ${shaper.onset.mean.toFixed(3)})\nsweep level ${level.toFixed(2)}`);
        overlay.set('shares', `band group shares since input start\n${shares ? formatReport(shares.report()) : ''}`);
      }
    }
    if (demoMarker) {
      view.markers = [demoMarker];
      view.markerAlpha = 1;
    } else {
      const m = exciter.marker(now / 1000);
      view.markers = m.points;
      view.markerAlpha = m.alpha;
    }
    const gd = exciter.guides(now / 1000);
    view.guides = gd.points;
    view.guideAlpha = gd.alpha;
    clock?.lap('drive');
    const computed = performance.now();
    // hinter den deckenden Startkarten ist nichts zu sehen (mit Messanzeige wird trotzdem gezeichnet); ?fps= laesst Bilder aus
    const drawn = firstFrame || (!paused && (meter !== null || !(shell.mobile && ui?.covering() && !rec)) && (!limiter || limiter.ready(now)));
    if (drawn) view.draw(cur.field, cur.plate.nx, cur.plate.ny);
    const painted = performance.now();
    if (meter) {
      // ausgelassene Bilder zaehlen ihre Rechenzeit zum naechsten gezeichneten
      meter.compute += computed - now0;
      meter.other += performance.now() - painted;
      if (drawn) {
        const { stages, runs } = clock!.take();
        const inDraw = stages.peak + stages.cells; // liegt in view.draw, zaehlt zur Berechnung
        meter.stats.push({ t: now, compute: meter.compute + inDraw, draw: painted - computed - inDraw, other: meter.other, stages, runs });
        meter.compute = meter.other = 0;
      }
    }
    if (firstFrame) {
      firstFrame = false;
      shell.loaded();
    }
    work.push(performance.now() - now0);
    if (fontFrames && fontFrames.length < 120) fontFrames.push(work[work.length - 1]);
    gaps.push(dt * 1000);
    if (work.length > 300) work.shift();
    if (gaps.length > 300) gaps.shift();
    if (meter) {
      if (now - meter.shownAt > 500) {
        meter.shownAt = now;
        const s = meter.stats.summary();
        const c = view.canvas;
        if (s) meter.show(s, { cssW: c.style.width, cssH: c.style.height, width: c.width, height: c.height, dpr: c.width / parseInt(c.style.width), cols: view.cols, rows: view.rows, mode: view.mode, plate: cur.name });
      }
      meter.other += performance.now() - painted;
    }
    if (overlay.visible && now - lastFrameText > 500) {
      lastFrameText = now;
      overlay.set('frame', frameText());
      overlay.set('pointer', pointerStatus());
    }
  };
  requestAnimationFrame(loop);
}

main().catch((e) => {
  $('msg').textContent = `startup failed, ${(e as Error).message}. reload the page to try again.`;
});
