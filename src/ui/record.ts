// Aufnahme: Canvas-Stream plus Audio-Spur des Inputs, als mp4 oder, wo das nicht geht, als webm.

/** Reihenfolge der Formate: mp4 mit H.264, mp4 nach Wahl des Browsers, dann webm. */
export const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

export function pickMime(supported: (m: string) => boolean): string {
  return MIME_CANDIDATES.find(supported) ?? '';
}

/** true, wenn der Browser die Figur in einem der Formate aufnehmen kann. */
export function canRecord(): boolean {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    'captureStream' in HTMLCanvasElement.prototype &&
    pickMime((m) => MediaRecorder.isTypeSupported(m)) !== ''
  );
}

/** Dateiname mit der Endung zum tatsaechlichen Format. */
export function recordingName(d: Date, type = 'video/webm'): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `chladni-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${type.startsWith('video/mp4') ? 'mp4' : 'webm'}`;
}

export interface Recorder {
  stop(): void;
}

/**
 * Startet im ersten Format, mit dem es wirklich geht (isTypeSupported sagt nicht immer die Wahrheit).
 * onDone bekommt die fertige Datei, oder null, wenn nichts aufgenommen wurde.
 */
export function startRecording(canvas: HTMLCanvasElement, audio: MediaStream | null, onDone: (file: File | null) => void, onError: () => void = () => {}): Recorder {
  if (typeof MediaRecorder === 'undefined') throw new Error('recording is not supported here');
  const stream = canvas.captureStream(60);
  audio?.getAudioTracks().forEach((t) => stream.addTrack(t));
  const chunks: Blob[] = [];
  let mr: MediaRecorder | null = null;
  let failure: unknown = new Error('recording is not supported here');
  for (const mimeType of MIME_CANDIDATES.filter((m) => MediaRecorder.isTypeSupported(m))) {
    try {
      const next = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
      next.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      next.start(1000);
      mr = next;
      break;
    } catch (e) {
      failure = e;
    }
  }
  if (!mr) {
    stream.getTracks().forEach((t) => t.stop());
    throw failure;
  }
  const active = mr;
  active.onerror = onError;
  active.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    if (!chunks.length) {
      onError(); // nichts aufgenommen
      onDone(null);
      return;
    }
    // ohne Codec-Angabe: das Teilen-Fenster erwartet den reinen Typ
    const type = (active.mimeType || 'video/webm').split(';')[0];
    onDone(new File(chunks, recordingName(new Date(), type), { type }));
  };
  return { stop: () => active.state !== 'inactive' && active.stop() };
}

export function download(file: File): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export type Saved = 'shared' | 'kept' | 'downloaded';

/**
 * Ueber das Teilen-Fenster des Systems, sonst als Download. Aus einem Tipp heraus aufrufen.
 * 'kept': der Nutzer hat abgebrochen, die Datei bleibt zum erneuten Speichern.
 */
export async function saveVideo(
  file: File,
  nav: Partial<Pick<Navigator, 'share' | 'canShare'>>,
  fallback: (file: File) => void = download,
): Promise<Saved> {
  const data = { files: [file] };
  if (nav.share && nav.canShare?.(data)) {
    try {
      await nav.share(data);
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'kept';
    }
  }
  fallback(file);
  return 'downloaded';
}
