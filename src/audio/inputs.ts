// Audio-Eingaenge: System-Audio, Mikrofon/Interface, Datei.
// Jeder Eingang liefert einen AudioNode (Quelle), einen MediaStream-Audiotrack
// (fuer spaeteres Recording) und eine stop()-Funktion.

import { isAudioFile } from './files';

export type InputKind = 'system' | 'mic' | 'file';

export interface AudioInput {
  kind: InputKind;
  source: AudioNode;
  /** Audiotrack fuer MediaRecorder. */
  stream: MediaStream;
  /** Menschenlesbare Beschreibung der tatsaechlichen Quelle. */
  info: Record<string, string>;
  stop(): void;
  /** Wird aufgerufen, wenn der Eingang von aussen endet (Freigabe beendet), optional mit einer Meldung fuer die Anzeige. */
  onEnded?: (message?: string) => void;
  /** true, wenn gerade nichts ankommt, obwohl der Eingang laufen sollte (Anruf, App-Wechsel). */
  broken(): boolean;
  /** Nach einer Unterbrechung weiterspielen; aus einem Tipp heraus aufrufen. */
  resume?(): void;
}

export class InputError extends Error {
  constructor(public code: string, message: string, public info: Record<string, string> = {}) {
    super(message);
  }
}

/** System audio (getDisplayMedia with audio) works in Chrome and Edge on desktop; Firefox, Safari and mobile browsers do not deliver it. */
export function systemAudioSupported(): boolean {
  const ua = navigator.userAgent;
  const md = navigator.mediaDevices;
  if (!md || typeof md.getDisplayMedia !== 'function') return false;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
  return /Chrome\/|Edg\//.test(ua) && !/Firefox\//.test(ua);
}

export function chromeVersion(): number | null {
  const m = /Chrome\/(\d+)/.exec(navigator.userAgent);
  return m ? Number(m[1]) : null;
}

function describeTrack(t: MediaStreamTrack): Record<string, string> {
  const s = t.getSettings() as MediaTrackSettings & { displaySurface?: string };
  const out: Record<string, string> = { label: t.label || '(no label)' };
  if (s.displaySurface) out.displaySurface = s.displaySurface;
  if (s.sampleRate) out.sampleRate = `${s.sampleRate} hz`;
  if (s.channelCount) out.channels = String(s.channelCount);
  if (s.echoCancellation !== undefined) out.echoCancellation = String(s.echoCancellation);
  if (s.noiseSuppression !== undefined) out.noiseSuppression = String(s.noiseSuppression);
  if (s.autoGainControl !== undefined) out.autoGainControl = String(s.autoGainControl);
  return out;
}

export async function openSystemAudio(ctx: AudioContext): Promise<AudioInput> {
  const md = navigator.mediaDevices;
  if (!md || typeof md.getDisplayMedia !== 'function') {
    throw new InputError(
      'unsupported',
      'system audio is not available in this browser. it works in chrome and edge on desktop. use the microphone or load an audio file instead.',
    );
  }
  let stream: MediaStream;
  try {
    // systemAudio ist (noch) nicht in den TS-DOM-Typen.
    const opts = {
      video: true,
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      systemAudio: 'include',
      monitorTypeSurfaces: 'include',
      // Unbekannte Dictionary-Member ignoriert Chrome; ob windowAudio ab Chrome 157 wirkt, zeigt der Report.
      windowAudio: 'system',
    } as DisplayMediaStreamOptions;
    // bewusst KEIN displaySurface, preferCurrentTab, selfBrowserSurface usw.
    stream = await md.getDisplayMedia(opts);
  } catch (e) {
    const name = (e as DOMException).name;
    if (name === 'NotAllowedError') {
      throw new InputError('denied', 'sharing was declined or the dialog was closed. try again and confirm the share.');
    }
    if (name === 'NotFoundError') {
      throw new InputError('notfound', 'no shareable source was found. try again, or use the microphone or a file.');
    }
    throw new InputError('error', `could not start screen capture (${name}). use the microphone or a file instead.`);
  }
  // Video sofort verwerfen.
  const videoInfo: Record<string, string> = {};
  for (const v of stream.getVideoTracks()) {
    const s = v.getSettings() as MediaTrackSettings & { displaySurface?: string };
    if (s.displaySurface) videoInfo.displaySurface = s.displaySurface;
    videoInfo.sharedSource = v.label;
    v.stop();
    stream.removeTrack(v);
  }
  const audio = stream.getAudioTracks();
  if (audio.length === 0) {
    stream.getTracks().forEach((t) => t.stop());
    throw new InputError(
      'noaudio',
      'no audio was shared. tick share system audio in the dialog, and choose entire screen for sound from all apps. ' +
        'if that is not possible, use the microphone or load a file.',
      { ...videoInfo, 'getAudioTracks().length': '0' },
    );
  }
  const src = ctx.createMediaStreamSource(new MediaStream(audio));
  const info: Record<string, string> = { ...describeTrack(audio[0]), ...videoInfo, 'getAudioTracks().length': String(audio.length) };
  // Hat Chrome die angeforderten Werte uebernommen? (getSettings)
  const s0 = audio[0].getSettings();
  const applied = (v: unknown) => (v === false ? 'applied (false)' : v === undefined ? 'not reported' : 'IGNORED (true)');
  info.echoCancellation = applied(s0.echoCancellation);
  info.noiseSuppression = applied(s0.noiseSuppression);
  info.autoGainControl = applied(s0.autoGainControl);
  const input: AudioInput = {
    kind: 'system',
    source: src,
    stream: new MediaStream(audio),
    info,
    broken: () => audio[0].readyState === 'ended',
    stop() {
      audio.forEach((t) => t.stop());
      src.disconnect();
    },
  };
  audio[0].addEventListener('ended', () => input.onEnded?.());
  return input;
}

export async function openMic(ctx: AudioContext, deviceId?: string): Promise<AudioInput> {
  const md = navigator.mediaDevices;
  if (!md || typeof md.getUserMedia !== 'function') {
    throw new InputError('unsupported', 'the microphone is not available on this page. it needs a secure connection (https). load an audio file instead.');
  }
  let stream: MediaStream;
  try {
    stream = await md.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      },
      video: false,
    });
  } catch (e) {
    const name = (e as DOMException).name;
    if (name === 'NotAllowedError') {
      throw new InputError('denied', 'microphone access was declined. allow it in the address bar and try again, or load an audio file.', { name });
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      throw new InputError('notfound', 'no microphone was found. connect one or load an audio file instead.', { name });
    }
    throw new InputError('error', `could not open the microphone (${name}). load an audio file instead.`, { name });
  }
  const track = stream.getAudioTracks()[0];
  const src = ctx.createMediaStreamSource(stream);
  const input: AudioInput = {
    kind: 'mic',
    source: src,
    stream,
    info: describeTrack(track),
    broken: () => track.readyState === 'ended' || track.muted,
    stop() {
      stream.getTracks().forEach((t) => t.stop());
      src.disconnect();
    },
  };
  track.addEventListener('ended', () => input.onEnded?.());
  return input;
}

/** Ein paar Abtastwerte Stille als WAV. */
const SILENCE = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQQAAACAgICA';

/**
 * iOS erlaubt das Abspielen nur aus einem Tipp heraus, die Dateiauswahl meldet sich aber spaeter.
 * Deshalb wird das Abspiel-Element schon beim Tippen angelegt und einmal gestartet.
 */
export function primeMedia(): HTMLVideoElement {
  const el = document.createElement('video');
  el.setAttribute('playsinline', '');
  el.src = SILENCE;
  void el.play()?.catch(() => {});
  return el;
}

export function openFile(ctx: AudioContext, file: File, host: HTMLElement, primed?: HTMLMediaElement): AudioInput {
  const isVideo = file.type.startsWith('video/');
  if (!isVideo && !isAudioFile(file.name, file.type)) {
    throw new InputError('badfile', `"${file.name}" is not an audio or video file.`);
  }
  const url = URL.createObjectURL(file);
  const el = primed ?? document.createElement(isVideo ? 'video' : 'audio');
  el.setAttribute('playsinline', '');
  el.src = url;
  el.controls = true;
  el.loop = true;
  host.replaceChildren(el);
  const src = ctx.createMediaElementSource(el);
  const dest = ctx.createMediaStreamDestination();
  src.connect(dest);
  src.connect(ctx.destination); // hoerbar machen
  const input: AudioInput = {
    kind: 'file',
    source: src,
    stream: dest.stream,
    info: { file: file.name, type: file.type || '(unknown)', size: `${Math.round(file.size / 1024)} kb` },
    broken: () => el.paused,
    resume() {
      if (el.paused) void el.play().catch(() => {});
    },
    stop() {
      el.pause();
      src.disconnect();
      // Mit vorbereitetem Element (Touch) nur das eigene entfernen, sonst haelt der Browser die neue Datei an
      if (primed) el.remove();
      else host.replaceChildren();
      URL.revokeObjectURL(url);
    },
  };
  const unplayable = () => input.onEnded?.('that file could not be played. try another audio or video file.');
  el.addEventListener('error', unplayable);
  // play() kann von Autoplay-Regeln blockiert werden; Drop ist eine Geste, daher meist ok.
  void el.play().catch((e: DOMException) => {
    // sonst blockiert: Nutzer kann ueber die Controls starten
    if (e.name === 'NotSupportedError') unplayable();
  });
  return input;
}
