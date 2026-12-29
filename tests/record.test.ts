import { describe, expect, it } from 'vitest';
import { pickMime, recordingName } from '../src/ui/record';

describe('record helpers', () => {
  it('prefers vp9 with opus and falls back', () => {
    expect(pickMime(() => true)).toBe('video/webm;codecs=vp9,opus');
    expect(pickMime((m) => m === 'video/webm')).toBe('video/webm');
    expect(pickMime(() => false)).toBe('');
  });
  it('builds a sortable file name', () => {
    expect(recordingName(new Date(2026, 10, 4, 9, 5, 7))).toBe('chladni-20261104-090507.webm');
  });
  it('takes the extension from the recorded format', () => {
    const d = new Date(2026, 10, 4, 9, 5, 7);
    expect(recordingName(d, 'video/mp4;codecs=avc1')).toBe('chladni-20261104-090507.mp4');
    expect(recordingName(d, 'video/webm;codecs=vp9,opus')).toBe('chladni-20261104-090507.webm');
    expect(pickMime((m) => m.startsWith('video/mp4'))).toContain('video/mp4');
  });
});
