// The tuning of the audio path: whitening 1 (every band against its own running mean) and tilt 1 (the low mode balance
// is fully applied). character stays 0.25 and is the slider in the panel. The pure idle sweep is not affected by this
// (damping 0.02, tilt 0). Part of the musical mapping by design, see docs/VERIFICATION.md and DECISIONS.md.
export const TUNING = { whiten: 1, tilt: 1 } as const;
