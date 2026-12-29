import { describe, expect, it } from 'vitest';
import { TEXTS } from '../src/mobile/texts';

const KEYS: Record<string, string[]> = {
  onboarding: ['skip', 'next', 'start', 'welcomeTitle', 'welcomeText', 'listenTitle', 'listenText', 'microphone', 'file', 'later', 'micDenied', 'touchTitle', 'touchText', 'ringTitle', 'ringText'],
  ring: ['sound', 'tune', 'more', 'open', 'close', 'back'],
  sound: ['title', 'microphone', 'file', 'stop', 'none', 'listening', 'playing'],
  tune: ['title', 'moves', 'finger', 'music', 'character', 'texture', 'figures', 'look', 'ascii', 'drawn', 'letters', 'big', 'medium', 'small', 'theme', 'dark', 'light'],
  more: ['title', 'record', 'fullscreen', 'about', 'intro'],
  about: ['first', 'second', 'third'],
  record: ['inVideo', 'withSpot', 'onlyFigure', 'start', 'recording', 'ready', 'save', 'stop'],
  meter: ['fps', 'average', 'worst', 'frame', 'slow', 'compute', 'audio', 'drive', 'weights', 'sum', 'phase', 'peak', 'runs', 'jsTest', 'wasm', 'yes', 'no', 'draw', 'other', 'canvas', 'css', 'device', 'dpr', 'cells', 'switches', 'none', 'dirty', 'plain', 'physhz', 'modes', 'smooth', 'scriptBound', 'gpuBound'],
  hints: ['tapRing', 'soundStopped', 'ringBack', 'loading', 'badFile', 'micUnusable', 'micMissing', 'plateFailed', 'recordFailed', 'rotate'],
};

describe('mobile texts', () => {
  const texts = TEXTS as Record<string, Record<string, string>>;
  it('has every key', () => {
    const missing = Object.entries(KEYS).flatMap(([area, keys]) => keys.filter((k) => typeof texts[area]?.[k] !== 'string').map((k) => `${area}.${k}`));
    expect(missing, `missing texts: ${missing.join(', ')}`).toEqual([]);
  });
  it('has no empty text, colon, dash or capital letter', () => {
    const bad: string[] = [];
    for (const [area, entries] of Object.entries(texts)) {
      for (const [key, text] of Object.entries(entries)) {
        if (!text.trim()) bad.push(`${area}.${key} is empty`);
        if (text.includes(':')) bad.push(`${area}.${key} has a colon`);
        if (/[\u2012-\u2015]/.test(text)) bad.push(`${area}.${key} has a dash`);
        if (text !== text.toLowerCase()) bad.push(`${area}.${key} has a capital letter`);
      }
    }
    expect(bad, bad.join(', ')).toEqual([]);
  });
});
