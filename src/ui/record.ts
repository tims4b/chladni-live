// Aufnahme: Canvas-Stream plus Audio-Spur des Inputs, Download als webm.

export const MIME_CANDIDATES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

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

export function recordingName(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `chladni-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.webm`;
}

export interface Recorder {
  stop(): void;
}

export function startRecording(canvas: HTMLCanvasElement, audio: MediaStream | null, onDone: () => void): Recorder {
  if (typeof MediaRecorder === 'undefined') throw new Error('recording is not supported here');
  const stream = canvas.captureStream(60);
  audio?.getAudioTracks().forEach((t) => stream.addTrack(t));
  const mime = pickMime((m) => MediaRecorder.isTypeSupported(m));
  const mr = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 8_000_000 } : undefined);
  const chunks: Blob[] = [];
  mr.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  mr.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    const blob = new Blob(chunks, { type: mr.mimeType || 'video/webm' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = recordingName(new Date());
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    onDone();
  };
  mr.start(1000);
  return { stop: () => mr.state !== 'inactive' && mr.stop() };
}
