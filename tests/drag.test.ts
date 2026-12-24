import { describe, expect, it } from 'vitest';
import { WindowStack, clampPosition, clearPosition, readPosition, writePosition } from '../src/ui/drag';

const fake = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};

describe('clamp to the window', () => {
  it('keeps a panel inside on all four sides', () => {
    expect(clampPosition(-30, -5, 300, 200, 1000, 800)).toEqual({ left: 0, top: 0 });
    expect(clampPosition(900, 790, 300, 200, 1000, 800)).toEqual({ left: 700, top: 600 });
    expect(clampPosition(120, 80, 300, 200, 1000, 800)).toEqual({ left: 120, top: 80 });
  });
  it('a panel larger than the window sticks to the top left', () => {
    expect(clampPosition(50, 50, 1200, 900, 1000, 800)).toEqual({ left: 0, top: 0 });
  });
  it('a smaller window after a resize pulls the panel back in', () => {
    const p = clampPosition(700, 600, 300, 200, 800, 500);
    expect(p).toEqual({ left: 500, top: 300 });
  });
});

describe('remembered position', () => {
  it('is restored per panel and can be reset', () => {
    const s = fake();
    writePosition('panel', { left: 40, top: 60 }, () => s);
    writePosition('about', { left: 700, top: 90 }, () => s);
    expect(readPosition('panel', () => s)).toEqual({ left: 40, top: 60 });
    expect(readPosition('about', () => s)).toEqual({ left: 700, top: 90 });
    clearPosition('panel', () => s);
    expect(readPosition('panel', () => s)).toBeNull();
    expect(readPosition('about', () => s)).toEqual({ left: 700, top: 90 });
  });
  it('ignores broken or missing storage', () => {
    const s = fake();
    s.setItem('chladni.pos.panel', '{not json');
    expect(readPosition('panel', () => s)).toBeNull();
    s.setItem('chladni.pos.panel', JSON.stringify({ left: 'x', top: 3 }));
    expect(readPosition('panel', () => s)).toBeNull();
    expect(readPosition('panel', () => null)).toBeNull();
    const throwing = () => {
      throw new Error('blocked');
    };
    expect(readPosition('panel', throwing)).toBeNull();
    expect(() => writePosition('panel', { left: 1, top: 1 }, throwing)).not.toThrow();
    expect(() => clearPosition('panel', throwing)).not.toThrow();
  });
});

describe('stacking order', () => {
  it('the panel used last is on top', () => {
    const z = new Map<string, number>();
    const st = new WindowStack<string>((e, n) => z.set(e, n));
    st.add('about');
    st.add('panel');
    expect(st.zOf('panel')).toBeGreaterThan(st.zOf('about'));
    st.raise('about');
    expect(st.zOf('about')).toBeGreaterThan(st.zOf('panel'));
    expect(z.get('about')).toBe(st.zOf('about'));
    st.raise('about');
    expect(st.zOf('about')).toBe(6);
  });
});
