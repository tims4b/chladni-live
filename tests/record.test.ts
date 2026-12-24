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
});
