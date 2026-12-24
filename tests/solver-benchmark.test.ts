import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Benchmark of the FE solver (chladnitype/chladni/fem.py, only called here, not changed) against published
// eigenvalues of the free square plate, nu = 0.3.
//
// Definition: Omega = omega a^2 sqrt(rho h / D), a = side length, omega = 2 pi f, D = E h^3 / (12 (1 - nu^2)).
// This is the same quantity as in the literature and in the solver (D and rho h are defined identically), and it is
// dimensionless and independent of E, rho, h and a, so absolute values are compared directly (ratios to the first
// eigenvalue would be a weaker test). The caption of table 17 prints the quantity without the square on a, which
// appears to be a typesetting slip; the values match the a^2 convention.
//
// Source: checked by the author against the paper on 2026-12-21 (Narita 2023, Table 17, a/b = 1, rows Present and
// Ref.[2]): Narita, "Natural Frequencies of Isotropic Rectangular Plates in Improved Accuracy",
// EPI International Journal of Engineering 5(1), 2023, Table 17 (F-F-F-F plates).
// Row "Present", first six eigenvalues (rigid body modes not counted; modes 4 and 5 are a degenerate pair):
const NARITA = [13.468, 19.596, 24.27, 34.801, 34.801, 61.093];
// Row "Ref.[2]" of the same table, as listed in the paper (cited there as Leissa), used as a comparison:
const LEISSA = [13.489, 19.789, 24.432, 35.024, 35.024, 61.526];

const CHLADNITYPE = process.env.CHLADNITYPE ?? join(process.env.HOME ?? '', 'Desktop/Design/Apps/chladnitype');
const PY = join(CHLADNITYPE, '.venv/bin/python');
const available = existsSync(PY) && existsSync(join(CHLADNITYPE, 'chladni/fem.py'));

const solve = (nx: number): number[] =>
  JSON.parse(execFileSync(PY, ['tests/helpers/free-square-eigenvalues.py', CHLADNITYPE, '0.3', String(nx), '6'], { encoding: 'utf8' })) as number[];

describe.skipIf(!available)('solver benchmark, free square plate, nu = 0.3', () => {
  // 50 Elemente = 6 mm wie bei den App-Platten
  const omega = available ? solve(50) : [];

  it('matches Narita (2023, table 17, row Present) within 0.1 %', () => {
    expect(omega).toHaveLength(6);
    NARITA.forEach((ref, i) => expect(Math.abs(omega[i] / ref - 1), `eigenvalue ${i + 1}: ${omega[i]} vs ${ref}`).toBeLessThan(1e-3));
  });
  it('matches the older values of row Ref.[2] (cited in the paper as Leissa) within 1 %', () => {
    LEISSA.forEach((ref, i) => expect(Math.abs(omega[i] / ref - 1), `eigenvalue ${i + 1}: ${omega[i]} vs ${ref}`).toBeLessThan(1e-2));
  });
  it('the degenerate pair stays degenerate', () => {
    expect(Math.abs(omega[3] / omega[4] - 1)).toBeLessThan(1e-5);
  });
});
