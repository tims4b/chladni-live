# Verification

Two questions are checked here: is the plate solver physically correct, and does the app follow the physics when it is fed a single frequency? The answers are different, and both are intended. The modes are physical. The assignment of a pitch to a mode is musical and deviates from resonance.

Last run of the app checks: 2026-12-23 on an earlier development state plus the tuning cleanup (the app has one tuning since then). Stage A result hash `2d4b85b43278082b` (reference for later runs; the earlier hash `36ec33c5586679cd` belonged to the removed tuning "new"). The solver benchmark was last run on 2026-12-21 on an earlier development state; the solver is unchanged.

## a) what is checked and why

1. **Solver against a published benchmark.** The finite element solver (chladnitype, `chladni/fem.py`) produces the 40 modes per plate. If its eigenvalues for a free square plate match published values, the mode shapes and frequencies in `public/data/` can be trusted as plate physics. Test: `tests/solver-benchmark.test.ts`, part of `npm test`.
2. **App against physics at single frequencies.** For a sine tone, the physical reference is the forced response of the plate at the real eigenfrequencies in Hz (damping 0.02, no tilt, same exciter point, same phase choice, same brightness mapping), computed with the code of the app itself (`src/physics`, brightness, plate data). The app output is the full audio pipeline run offline (FFT 4096, 64 bands, processor, shaper, peaks path, engine) after 6 s of settling. A second reference with 150 modes (exported by `tools/export_modes.py` into a temporary folder) measures the truncation error of the 40 modes. Metrics per frequency: Pearson correlation of the brightness fields, the three dominant modes, excited against resonant mode (in cents), white fraction.
3. **Browser against offline.** The built app runs in headless Chrome with a fake microphone playing a generated 12 s WAV (amplitude 0.3), window 1000 x 1000, `?ui=0`. The canvas after 6 s is compared with the offline result. This confirms that the offline numbers are representative of the real page.

**The exciter point is the same in all paths** (checked on 2026-12-21). Point A is the default fixed point of the app, `FIXED_DEFAULT = (u 0.32, v 0.59)`, which the script imports from `src/input/exciter.ts`, so it cannot drift away from the app. In both references and in stage A it is applied as the plate coordinates (0.32 Lx, 0.59 Ly) with u to the right and v upwards from the lower left corner (square plate x 0.096 m, y 0.177 m; 16x9 plate x 0.1536 m, y 0.1593 m); in the browser the app is started in `exciter=fixed` and uses its own default. The weights of the first modes of the 40 mode and the 150 mode export agree up to rounding (difference below 4e-4; the sign of some degenerate modes differs, which does not matter for the forced response). The self test compares the weights of the script (`participationAt`) with `Exciter.participation` of the app for both plates and both points (A and B), 40 modes, tolerance 1e-9, and aborts the run if they differ. Result of this run: maximum difference 0 for all four cases.

Everything is analysis only. It changes nothing in the app, the solver or the modes.

## b) how to run it

```
npm test                                  # includes the solver benchmark (needs the chladnitype .venv, otherwise skipped)
npx tsx scripts/tone-check.ts             # full run: stage A offline, stage B in headless Chrome, contact sheet, sweep sheet
STAGE_B=0 npx tsx scripts/tone-check.ts   # without the browser
QUICK=1 npx tsx scripts/tone-check.ts     # short pass
```

Results go to `reports/tone-check/<date>/` (git ignored): `results.json` (with `validRangeSummary`), `results.csv`, `contact-sheet.png`, `sweep-sheet.png` (60 log spaced frequencies, 64 Hz to 4 kHz), and `browser/` with the captured canvases. A summary table is printed at the end. A self test runs first and aborts the run on failure (exact eigenfrequency shows one mode, determinism of reference and pipeline, reference equals the idle sweep path and `Plate.forcedResponse`). Optional environment: `OUT`, `MODES150`, `SR`, `CHROME`, `NO_SHEETS=1`, `REUSE_B=1`. The 150 mode export needs the chladnitype checkout next to this repository (`../chladnitype`, with `.venv`).

If a folder `reference-photos/` exists, the contact sheet gets a photo column. There is none at the moment.

## c) results

### Solver against benchmark (free square plate, Poisson ratio 0.3)

Parameter: Omega = omega a^2 sqrt(rho h / D), with a the side length and D = E h^3 / (12 (1 - nu^2)). The caption of table 17 prints it without the square on a, which appears to be a typesetting slip; the values match the a^2 convention. It is dimensionless and independent of E, rho, h and a, and it is the same quantity as in the literature, so absolute values are compared. Solver: 6 mm elements.

| date | commit | eigenvalue | solver | Narita 2023, row Present | deviation | Ref.[2], as listed in the paper (cited there as Leissa) | deviation | verdict |
|---|---|---|---|---|---|---|---|---|
| 2026-12-21 | earlier state | 1 | 13.468 | 13.468 | +0.001 % | 13.489 | -0.15 % | pass (0.1 % / 1 %) |
| 2026-12-21 | earlier state | 2 | 19.596 | 19.596 | +0.001 % | 19.789 | -0.97 % | pass |
| 2026-12-21 | earlier state | 3 | 24.270 | 24.270 | +0.001 % | 24.432 | -0.66 % | pass |
| 2026-12-21 | earlier state | 4 | 34.801 | 34.801 | 0.000 % | 35.024 | -0.64 % | pass |
| 2026-12-21 | earlier state | 5 | 34.801 | 34.801 | 0.000 % | 35.024 | -0.64 % | pass |
| 2026-12-21 | earlier state | 6 | 61.093 | 61.093 | 0.000 % | 61.526 | -0.70 % | pass |

Tolerances in the test: 0.1 % against Narita (row Present), 1 % against row Ref.[2], whose values are given as listed in the paper (cited there as Leissa; the reference list of the paper was not checked by the maintainer). Eigenvalues 4 and 5 are a degenerate pair and stay degenerate (relative difference below 1e-5). Element size 3 mm and 6 mm agree to three decimals.

### App against physics (single frequencies up to the last mode)

Reference: 40 modes. Range: frequencies up to the last mode of the 40 mode plate, quadrat 1077 Hz and 16x9 727 Hz. Exciter points: A = (0.32, 0.59), B = (0.7, 0.3). Tuning: the one tuning of the app (whitening 1, tilt 1, character 0.25). n is the number of assessed frequencies (fixed list, the first 8 distinct eigenfrequencies and the midpoints between them). "same dominant mode" counts frequencies where the app excites the same strongest mode as the physical reference.

| date | commit | plate | point | n | mean correlation | correlation above 0.9 | same dominant mode |
|---|---|---|---|---|---|---|---|
| 2026-12-23 | earlier state plus the tuning cleanup | quadrat | A | 22 | 0.12 | 0 of 22 | 2 of 22 |
| 2026-12-23 | earlier state plus the tuning cleanup | quadrat | B | 22 | 0.14 | 0 of 22 | 4 of 22 |
| 2026-12-23 | earlier state plus the tuning cleanup | 16x9 | A | 21 | 0.07 | 0 of 21 | 10 of 21 |
| 2026-12-23 | earlier state plus the tuning cleanup | 16x9 | B | 21 | 0.05 | 0 of 21 | 8 of 21 |

The correlation of the app with the physical single frequency response is low in every configuration, by design (musical mapping, see the finding below).

Evaluated candidate, **not adopted** (tuning "new": whitening 0, tilt 0.8; measured 2026-12-21 on an earlier development state with the same method): quadrat A 0.10 (0 of 22 above 0.9, 2 of 22 same mode), quadrat B 0.15 (1 of 22, 5 of 22), 16x9 A 0.32 (0 of 21, 11 of 21), 16x9 B 0.20 (0 of 21, 8 of 21). These values are not reproduced by the current code.

Frequencies above the last mode, tested but **not assessable, reference is not physical there** (no figures are given for them):

- quadrat: 1320, 1760, 2640, 3520 Hz
- 16x9: 880, 1320, 1760, 2640, 3520 Hz

Truncation of the reference: the 40 mode and 150 mode references correlate at 1.00 up to about 660 Hz (quadrat) and 440 Hz (16x9). Between these values and the last mode the 40 mode reference loses accuracy slowly; above the last mode it is not physical.

### Browser against offline

| date | commit | configuration | frequencies | correlation offline / browser | console errors |
|---|---|---|---|---|---|
| 2026-12-23 | earlier state plus the tuning cleanup | quadrat, point A | 26 | 0.969 to 0.999 (mean 0.996, worst 220 Hz) | 0 |

### Contact sheet (excerpt)

Quadrat plate, exciter A, the adopted tuning, first 14 frequencies (36.3 to 180.5 Hz). Columns: reference 40 modes, reference 150 modes, app offline, app in browser, difference (red: app brighter, blue: reference brighter). The full sheets are produced locally by the script.

![contact sheet, quadrat plate, excerpt](img/tone-check-contact-sheet.png)

*excerpt: square plate, exciter point A = (u 0.32, v 0.59) (x 0.096 m, y 0.177 m from the lower left corner, u to the right, v upwards), the same point in all columns (marked by a small cross, not in the difference column), the adopted tuning, first 14 frequencies (36.3 to 180.5 Hz). columns: reference (40 modes), reference (150 modes), app offline, app in browser, difference. the full sheet is generated by the script into reports/tone-check/ and is not committed.*

## d) finding

The modes are physical: the solver reproduces the published eigenvalues, and the plate fields are true free edge plate modes. The assignment of a pitch to a mode is musical and deviates from the resonance: the app maps a frequency by its position on a log axis (40 Hz to 12 kHz) to a fractional mode index, so in the valid range its pictures correlate only weakly with the physical response (means 0.05 to 0.14, none of 86 above 0.9). The reason is the design choice documented in `DECISIONS.md`: a physical mapping hits most music badly, because 40 modes end at about 1 kHz (727 Hz on 16x9) and most of the spectrum would drive nothing or a single mode. Where the mapped index happens to meet the resonant mode (16x9 below about 125 Hz) the pictures agree better.

## e) known limits

- The solver benchmark is for Poisson ratio 0.3. The app plates use 0.33 and are therefore not directly covered by this test (the solver code is the same, but the numbers differ).
- The plates are free (all edges free). Real experimental plates are often clamped at the centre.
- Above the last mode the 40 mode reference is not physical, so no figures are given there.
- The browser confirmation covers one configuration only: quadrat, exciter A. Exciter B and the 16x9 plate are checked offline only. The browser run is headless with a fake microphone. Not tested: real audio from a player, a real GPU, a visible window, a touch device.
- The frequency list is a fixed set (22 or 21 assessed frequencies per plate), not a dense sweep. Eigenfrequency pairs of the quadrat plate (degenerate) are tested once.

## f) source status

The benchmark values are checked by the author against the paper on 2026-12-21 (Narita 2023, Table 17, a/b = 1, rows Present and Ref.[2]): Narita, "Natural Frequencies of Isotropic Rectangular Plates in Improved Accuracy", EPI International Journal of Engineering 5(1), 2023, F-F-F-F plates. Row Present: 13.468, 19.596, 24.270, 34.801, 34.801, 61.093. Row Ref.[2], as listed in the paper (cited there as Leissa): 13.489, 19.789, 24.432, 35.024, 35.024, 61.526.
