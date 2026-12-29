// Steuerung der Handy-Oberflaeche: Startablauf, Ring, Hinweise.

import type { AppApi } from './api';
import { showIntro, type Intro } from './intro';
import { createRing } from './ring';
import { createSheets } from './sheets';
import { KEYS, read, write } from './storage';
import { TEXTS } from './texts';

/** So lange nach dem Erscheinen der Figur kommt der Hinweis zum Ring. */
const RING_HINT_DELAY_MS = 1500;
/** Alle so viele ms wird nach dem Ton geschaut; zweimal in Folge gestoert loest den Hinweis aus. */
const WATCH_MS = 500;

export interface MobileUi {
  /** true, solange die Figur verdeckt ist und nicht gezeichnet werden muss. */
  covering(): boolean;
  /** Die App ist bereit. */
  attach(api: AppApi): void;
}

export function createMobileUi(q: URLSearchParams): MobileUi {
  const bare = q.get('ui') === '0';
  let api: AppApi | null = null;
  let intro: Intro | null = null;
  let hintTimer: number | undefined;
  // Solange ein Blatt offen ist, liegt der Ring nicht darueber
  const ring = createRing(
    (target) => {
      ring.setVisible(false);
      sheets.open(target, ring.side);
    },
    () => api?.stopRecording(),
  );
  const sheets = createSheets(() => api!, {
    closed: () => ring.setVisible(true),
    intro: () => startIntro(),
  });

  // Einmalig: wer noch keinen Ton hat, erfaehrt, wo er ihn waehlt
  const offerRingHint = () => {
    clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => {
      if (intro || !api || api.inputKind() || read(KEYS.ringHint) === '1') return;
      write(KEYS.ringHint, '1');
      ring.hint(TEXTS.hints.tapRing);
    }, RING_HINT_DELAY_MS);
  };
  const showStage = () => {
    if (!api || intro || bare) return;
    ring.setVisible(true);
    offerRingHint();
  };
  const startIntro = () => {
    ring.setVisible(false);
    intro = showIntro(() => {
      write(KEYS.intro, '1');
      intro = null;
      showStage();
    });
    if (api) intro.attach(api);
  };
  if (!bare && read(KEYS.intro) !== '1') startIntro();

  let failing = 0;
  const watch = () => {
    if (!api) return;
    failing = api.soundStopped() ? failing + 1 : 0;
    ring.alert(failing >= 2 ? TEXTS.hints.soundStopped : null, () => api?.restart());
  };

  return {
    covering: () => intro?.covering() ?? false,
    attach(a) {
      api = a;
      a.onRecording((on) => ring.setRecording(on));
      a.onVideo((file) => {
        ring.setVisible(false);
        sheets.videoReady(file, ring.side);
      });
      a.onInput(() => a.inputKind() && ring.clearHint());
      window.setInterval(watch, WATCH_MS);
      intro?.attach(a);
      showStage();
    },
  };
}
