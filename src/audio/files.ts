// Welche Dateien als Ton angenommen werden.

export const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.aif', '.aiff'];

/**
 * Auswahlfeld auf Touch-Geraeten: ausdruecklich nur Ton. Steht dort video, bietet iOS die Fotomediathek
 * statt der Dateien-App an.
 */
export const TOUCH_ACCEPT = ['audio/*', ...AUDIO_EXTENSIONS].join(',');

/** Ton nach MIME-Typ oder Endung; iOS nennt bei manchen Formaten keinen Typ. */
export function isAudioFile(name: string, type: string): boolean {
  return type.startsWith('audio/') || AUDIO_EXTENSIONS.some((e) => name.toLowerCase().endsWith(e));
}
