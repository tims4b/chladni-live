import type { MicProblem } from './logic';
import { TEXTS } from './texts';

export const micText = (p: MicProblem): string =>
  p === 'denied' ? TEXTS.onboarding.micDenied : p === 'missing' ? TEXTS.hints.micMissing : TEXTS.hints.micUnusable;
