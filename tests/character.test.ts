import { describe, expect, it } from 'vitest';
import { mixQ } from '../src/physics/engine';

const vec = (re: number[], im: number[]) => [Float64Array.from(re), Float64Array.from(im)] as const;
const norm = (re: Float64Array, im: Float64Array) => Math.sqrt(re.reduce((s, v, i) => s + v * v + im[i] * im[i], 0));

describe('mixQ (character crossfade)', () => {
  it('mix 0 leaves A, mix 1 gives unit-norm B', () => {
    const [ar, ai] = vec([3, 0, 0], [0, 4, 0]);
    const [br, bi] = vec([0, 0, 2], [0, 0, 0]);
    const a0 = Float64Array.from(ar);
    mixQ(ar, ai, br, bi, 0);
    expect(Array.from(ar)).toEqual(Array.from(a0));
    mixQ(ar, ai, br, bi, 1);
    expect(Array.from(ar)).toEqual([0, 0, 1]);
    expect(norm(ar, ai)).toBeCloseTo(1, 12);
  });
  it('aligns the global phase of B to A before mixing', () => {
    // B = A mal e^{i 1.1}: nach der Ausrichtung ist die Mischung gleich A (normiert), fuer jedes m
    const n = 5;
    const ar = Float64Array.from({ length: n }, (_, i) => Math.cos(i * 1.3));
    const ai = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 0.7));
    const br = Float64Array.from(ar, (v, i) => 2 * (v * Math.cos(1.1) - ai[i] * Math.sin(1.1)));
    const bi = Float64Array.from(ar, (v, i) => 2 * (v * Math.sin(1.1) + ai[i] * Math.cos(1.1)));
    const na = norm(ar, ai);
    const ref = [Array.from(ar, (v) => v / na), Array.from(ai, (v) => v / na)];
    mixQ(ar, ai, br, bi, 0.5);
    for (let i = 0; i < n; i++) {
      expect(ar[i]).toBeCloseTo(ref[0][i], 9);
      expect(ai[i]).toBeCloseTo(ref[1][i], 9);
    }
  });
  it('is continuous in the mix (no jumps)', () => {
    const [ar0, ai0] = vec([1, 0.5, -0.2, 0.1], [0.2, -0.4, 0.3, 0]);
    const [br, bi] = vec([-0.3, 0.9, 0.4, -0.7], [0.5, 0.1, -0.6, 0.2]);
    let prev: number[] | null = null;
    for (let m = 0.01; m <= 1.0001; m += 0.01) {
      const ar = Float64Array.from(ar0);
      const ai = Float64Array.from(ai0);
      mixQ(ar, ai, br, bi, Math.min(1, m));
      const cur = [...ar, ...ai];
      if (prev) expect(Math.max(...cur.map((v, i) => Math.abs(v - prev![i])))).toBeLessThan(0.08);
      prev = cur;
    }
  });
  it('uses the other path when one has no energy', () => {
    const [ar, ai] = vec([0, 0], [0, 0]);
    const [br, bi] = vec([3, 4], [0, 0]);
    mixQ(ar, ai, br, bi, 0.3);
    expect(norm(ar, ai)).toBeCloseTo(1, 12);
  });
});
