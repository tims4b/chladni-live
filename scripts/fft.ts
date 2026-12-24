// AnalyserNode-aehnliche FFT (Blackman alpha 0.16, |X|/N in dB)
export function makeFft(N: number) {
  const win = new Float64Array(N);
  for (let n = 0; n < N; n++) win[n] = 0.42 - 0.5 * Math.cos((2 * Math.PI * n) / N) + 0.08 * Math.cos((4 * Math.PI * n) / N);
  const rev = new Uint32Array(N);
  const bits = Math.log2(N);
  for (let i = 0; i < N; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
    rev[i] = r;
  }
  const cos = new Float64Array(N / 2);
  const sin = new Float64Array(N / 2);
  for (let i = 0; i < N / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / N);
    sin[i] = -Math.sin((2 * Math.PI * i) / N);
  }
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  return (x: Float32Array, end: number, db: Float32Array) => {
    for (let n = 0; n < N; n++) {
      const j = end - N + n;
      re[rev[n]] = j >= 0 ? x[j] * win[n] : 0;
      im[rev[n]] = 0;
    }
    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1;
      const step = N / size;
      for (let i = 0; i < N; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j;
          const b = a + half;
          const tr = re[b] * cos[k] - im[b] * sin[k];
          const ti = re[b] * sin[k] + im[b] * cos[k];
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
    for (let k = 0; k < N / 2; k++) db[k] = 20 * Math.log10(Math.max(Math.hypot(re[k], im[k]) / N, 1e-6));
  };
}

