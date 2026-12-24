// Chrome ueber das DevTools-Protokoll (ohne zusaetzliche Abhaengigkeiten): Messseite mit gefaelschtem Audio-Eingang
// und Rendern der Uebersichtsbilder (HTML -> PNG). Teil von scripts/tone-check.ts, aendert nichts an der App.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class Cdp {
  private id = 0;
  private pending = new Map<number, (v: { result?: unknown; error?: { message: string } }) => void>();
  readonly errors: string[] = [];
  private constructor(
    private readonly ws: WebSocket,
    private readonly proc: ChildProcess,
    private readonly dir: string,
  ) {
    ws.onmessage = (m) => {
      const d = JSON.parse(String(m.data));
      if (d.method === 'Runtime.exceptionThrown') this.errors.push(d.params.exceptionDetails.exception?.description ?? 'exception');
      if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') this.errors.push(JSON.stringify(d.params.args).slice(0, 300));
      if (d.id && this.pending.has(d.id)) {
        this.pending.get(d.id)!(d);
        this.pending.delete(d.id);
      }
    };
  }

  /** Start mit bis zu drei Versuchen (Chrome startet auf manchen Laeufen nicht rechtzeitig), jeweils anderer Port. */
  static async launch(port: number, extra: string[] = []): Promise<Cdp> {
    let last: unknown;
    for (let i = 0; i < 3; i++) {
      try {
        return await Cdp.launchOnce(port + 100 * i, extra);
      } catch (e) {
        last = e;
        await sleep(1500);
      }
    }
    throw last;
  }

  private static async launchOnce(port: number, extra: string[]): Promise<Cdp> {
    const dir = mkdtempSync(join(tmpdir(), 'chladni-tone-check-'));
    const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', '--autoplay-policy=no-user-gesture-required', ...extra, 'about:blank'], { stdio: 'ignore' });
    let target: { type: string; webSocketDebuggerUrl: string } | undefined;
    for (let i = 0; i < 80 && !target; i++) {
      try {
        const list = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
        target = list.find((t) => t.type === 'page');
      } catch {
        /* Chrome startet noch */
      }
      if (!target) await sleep(150);
    }
    if (!target) {
      proc.kill();
      rmSync(dir, { recursive: true, force: true });
      throw new Error('chrome did not start');
    }
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise<void>((r, j) => {
      ws.onopen = () => r();
      ws.onerror = () => j(new Error('devtools connection failed'));
    });
    const c = new Cdp(ws, proc, dir);
    await c.send('Runtime.enable');
    await c.send('Page.enable');
    return c;
  }

  send(method: string, params: object = {}, timeoutMs = 120000): Promise<{ result?: unknown; error?: { message: string } }> {
    return new Promise((res, rej) => {
      const i = ++this.id;
      const t = setTimeout(() => {
        this.pending.delete(i);
        rej(new Error(`devtools call ${method} timed out after ${timeoutMs / 1000} s`));
      }, timeoutMs);
      this.pending.set(i, (v) => {
        clearTimeout(t);
        res(v);
      });
      this.ws.send(JSON.stringify({ id: i, method, params }));
    });
  }

  async eval<T>(expression: string): Promise<T> {
    const r = (await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })) as { result: { result: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } } } };
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
    return r.result.result.value;
  }

  async viewport(w: number, h: number): Promise<void> {
    await this.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  }

  async goto(url: string, waitMs: number): Promise<void> {
    await this.send('Page.navigate', { url });
    await sleep(waitMs);
  }

  async png(): Promise<Buffer> {
    const s = (await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })) as { result: { data: string } };
    return Buffer.from(s.result.data, 'base64');
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      /* schon zu */
    }
    this.proc.kill();
    setTimeout(() => rmSync(this.dir, { recursive: true, force: true }), 500);
  }
}

export { sleep };

export interface ToneShot {
  /** Das ganze Canvas als PNG. */
  png: Buffer;
  /** Rote Kanalwerte des Canvas, auf size x size gemittelt (0..255). */
  gray: Uint8Array;
  size: number;
  canvasW: number;
  sampleRate: number;
  errors: string[];
}

/**
 * Frische Seite pro Ton: eigener Chrome mit gefaelschtem Mikrofon (WAV-Datei), Mikro-Eingang der App,
 * nach settleMs das Canvas lesen. Fenster win x win, ?ui=0.
 */
export async function captureTone(base: string, wav: string, port: number, opts: { win: number; settleMs: number; size: number; query: string }): Promise<ToneShot> {
  // AudioServiceSandbox aus: der Audio-Dienst in seiner Sandbox kann die WAV-Datei nicht lesen und liefert Stille
  const c = await Cdp.launch(port, ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--disable-features=AudioServiceSandbox', `--use-file-for-fake-audio-capture=${wav}`]);
  try {
    await c.viewport(opts.win, opts.win);
    await c.goto(`${base}?ui=0&${opts.query}`, 2500);
    const sampleRate = await c.eval<number>('new AudioContext().sampleRate');
    await c.eval(`document.getElementById('bMic').click()`);
    for (let i = 0; i < 40; i++) {
      if (await c.eval<boolean>(`document.getElementById('input').textContent !== 'no input'`)) break;
      await sleep(100);
    }
    await sleep(opts.settleMs);
    const out = await c.eval<{ png: string; gray: string; w: number }>(`(() => {
      const cv = document.getElementById('plate');
      const g = cv.getContext('2d');
      const d = g.getImageData(0, 0, cv.width, cv.height).data;
      const S = ${opts.size}, k = cv.width / S;
      const gray = new Uint8Array(S * S);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        let s = 0;
        for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) s += d[(((y * k + j) * cv.width) + (x * k + i)) * 4];
        gray[y * S + x] = Math.round(s / (k * k));
      }
      let bin = '';
      for (let i = 0; i < gray.length; i += 8192) bin += String.fromCharCode(...gray.subarray(i, i + 8192));
      return { png: cv.toDataURL('image/png').split(',')[1], gray: btoa(bin), w: cv.width };
    })()`);
    return { png: Buffer.from(out.png, 'base64'), gray: Uint8Array.from(Buffer.from(out.gray, 'base64')), size: opts.size, canvasW: out.w, sampleRate, errors: [...c.errors] };
  } finally {
    c.close();
  }
}

/**
 * HTML-Datei rendern und als PNG speichern. Die Seitenhoehe wird per DevTools gemessen (kleine Nachricht), das Bild schreibt
 * Chrome selbst (--screenshot): grosse DevTools-Nachrichten (mehrere MB) kommen im Node-WebSocket nicht an.
 */
export async function renderHtml(html: string, width: number, outPng: string, port: number): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'chladni-sheet-'));
  const file = join(dir, 'sheet.html');
  writeFileSync(file, html);
  const c = await Cdp.launch(port);
  let h: number;
  try {
    await c.viewport(width, 900);
    await c.goto(`file://${file}`, 2000);
    h = await c.eval<number>('document.documentElement.scrollHeight');
  } finally {
    c.close();
  }
  try {
    execFileSync(CHROME, ['--headless=new', '--no-first-run', `--user-data-dir=${join(dir, 'profile')}`, '--hide-scrollbars', `--window-size=${width},${h}`, '--virtual-time-budget=8000', `--screenshot=${outPng}`, `file://${file}`], { stdio: 'ignore', timeout: 180000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
