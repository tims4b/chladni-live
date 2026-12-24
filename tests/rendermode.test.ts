import { describe, expect, it } from 'vitest';
import { nextRenderMode, panelRows, RENDER_MODES } from '../src/ui/renderMode';

describe('render mode', () => {
  it('toggles between ascii and drawn', () => {
    expect(RENDER_MODES[0]).toBe('ascii');
    expect(nextRenderMode('ascii')).toBe('draw');
    expect(nextRenderMode('draw')).toBe('ascii');
  });
  it('shows font, font file and charset only in ascii mode', () => {
    expect(panelRows('ascii')).toEqual({ font: true, fontFile: true, charset: true });
    expect(panelRows('draw')).toEqual({ font: false, fontFile: false, charset: false });
  });
});
