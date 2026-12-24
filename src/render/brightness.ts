/** Helligkeit h in 0..1: dicht dort, wo |w| nahe null ist (Knotenlinien, Sand). */
export const NODE_WIDTH = 0.12;

export function brightness(w: number, wmax: number): number {
  if (wmax <= 0) return 0;
  const t = w / (NODE_WIDTH * wmax);
  return Math.exp(-t * t);
}

export function maxAbs(a: ArrayLike<number>): number {
  let m = 0;
  for (let i = 0; i < a.length; i++) {
    const v = Math.abs(a[i]);
    if (v > m) m = v;
  }
  return m;
}

/** Bilineares Sampling eines nx*ny-Rasters (Zeile 0 oben) bei u,v in 0..1 (v nach unten). */
export function sampleGrid(f: ArrayLike<number>, nx: number, ny: number, u: number, v: number): number {
  const gx = Math.min(Math.max(u, 0), 1) * (nx - 1);
  const gy = Math.min(Math.max(v, 0), 1) * (ny - 1);
  const c0 = Math.min(Math.floor(gx), nx - 2);
  const r0 = Math.min(Math.floor(gy), ny - 2);
  const tc = gx - c0;
  const tr = gy - r0;
  const i = r0 * nx + c0;
  return (
    f[i] * (1 - tc) * (1 - tr) + f[i + 1] * tc * (1 - tr) + f[i + nx] * (1 - tc) * tr + f[i + nx + 1] * tc * tr
  );
}
