// Kleine Messanzeige oben links fuer Touch-Geraete (?debug=1).

import { TEXTS } from '../mobile/texts';
import { verdict, type Summary, type Switches } from './meter';
import { jsTest, type StageTimes } from './stages';

export interface Scene {
  cssW: string;
  cssH: string;
  width: number;
  height: number;
  dpr: number;
  cols: number;
  rows: number;
  mode: 'ascii' | 'draw';
  plate: string;
}

export function createHud(switches: Switches): (s: Summary, scene: Scene) => void {
  const T = TEXTS.meter;
  const box = document.createElement('div');
  box.className = 'meter';
  document.body.append(box);
  const active = [
    switches.dpr !== null ? `${T.dpr} ${switches.dpr}` : '',
    switches.fps !== null ? `${T.fps} ${switches.fps}` : '',
    switches.dirty ? T.dirty : '',
    switches.plain ? T.plain : '',
    switches.physhz !== null ? `${T.physhz} ${switches.physhz}` : '',
    switches.modes !== null ? `${T.modes} ${switches.modes}` : '',
  ].filter(Boolean);
  const f = (v: number) => v.toFixed(1);
  // einmal nach dem Start; der Test selbst kostet ein Bild
  let test: number | null = null;
  setTimeout(() => (test = jsTest()), 1500);
  const wasm = typeof WebAssembly === 'object' ? T.yes : T.no;
  return (s, c) => {
    const st = (k: keyof StageTimes) => f(s.stages[k]);
    const v = verdict(s.compute + s.draw + s.other, s.gapMs, switches.fps);
    box.textContent = [
      `${T.fps} ${f(s.fps)} ${T.average}, ${f(s.worstFps)} ${T.worst}`,
      `${T.frame} ${f(s.gapMs)} ms, ${s.slow} ${T.slow}`,
      `${T.compute} ${f(s.compute)} ms`,
      ` ${T.audio} ${st('audio')}, ${T.drive} ${st('drive')}`,
      ` ${T.weights} ${st('weights')}, ${T.sum} ${st('sum')}`,
      ` ${T.phase} ${st('phase')}, ${T.peak} ${st('peak')}`,
      ` ${T.cells} ${st('cells')}`,
      `${T.runs} ${f(s.runs)}`,
      `${T.jsTest} ${test === null ? '...' : `${test.toFixed(0)} ms`}, ${T.wasm} ${wasm}`,
      `${T.draw} ${f(s.draw)} ms`,
      `${T.other} ${f(s.other)} ms`,
      `${T.canvas} ${parseInt(c.cssW)}x${parseInt(c.cssH)} ${T.css}`,
      `${c.width}x${c.height} ${T.device}, ${T.dpr} ${+c.dpr.toFixed(2)}`,
      `${c.mode === 'ascii' && !switches.plain ? `${c.cols}x${c.rows} ${T.cells}, ` : ''}${c.mode === 'ascii' ? TEXTS.tune.ascii : TEXTS.tune.drawn}, ${c.plate}`,
      `${T.switches} ${active.length ? active.join(', ') : T.none}`,
      v === 'script' ? T.scriptBound : v === 'gpu' ? T.gpuBound : T.smooth,
    ].join('\n');
  };
}
