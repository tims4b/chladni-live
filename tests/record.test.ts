import { describe, expect, it, vi } from 'vitest';
import { pickMime, recordingName, saveVideo } from '../src/ui/record';

describe('record helpers', () => {
  it('prefers mp4 with h.264, then plain mp4, then webm', () => {
    expect(pickMime(() => true)).toBe('video/mp4;codecs=avc1.42E01E,mp4a.40.2');
    expect(pickMime((m) => !m.includes('avc1'))).toBe('video/mp4');
    expect(pickMime((m) => m.startsWith('video/webm'))).toBe('video/webm;codecs=vp9,opus');
    expect(pickMime((m) => m.startsWith('video/webm') && !m.includes('vp9'))).toBe('video/webm;codecs=vp8,opus');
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

describe('saving on a phone', () => {
  const file = new File(['x'], 'a.mp4', { type: 'video/mp4' });
  const run = async (nav: Parameters<typeof saveVideo>[1]) => {
    const fallback = vi.fn();
    return [await saveVideo(file, nav, fallback), fallback.mock.calls.length] as const;
  };
  const named = (name: string) => () => Promise.reject(Object.assign(new Error(), { name }));

  it('shares the file through the system sheet', async () => {
    const share = vi.fn(() => Promise.resolve());
    expect(await run({ share, canShare: () => true })).toEqual(['shared', 0]);
    expect(share).toHaveBeenCalledWith({ files: [file] });
  });
  it('keeps the file when the user cancels', async () => {
    expect(await run({ share: named('AbortError'), canShare: () => true })).toEqual(['kept', 0]);
  });
  it('downloads when sharing is not possible or fails', async () => {
    expect(await run({})).toEqual(['downloaded', 1]);
    expect(await run({ share: named('x'), canShare: () => false })).toEqual(['downloaded', 1]);
    expect(await run({ share: named('NotAllowedError'), canShare: () => true })).toEqual(['downloaded', 1]);
  });
});
