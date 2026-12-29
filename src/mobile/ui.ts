// Steuerung der Handy-Oberflaeche.

import type { AppApi } from './api';
import { showIntro, type Intro } from './intro';
import { KEYS, read, write } from './storage';

export interface MobileUi {
  /** Die App ist bereit. */
  attach(api: AppApi): void;
}

export function createMobileUi(q: URLSearchParams): MobileUi {
  const bare = q.get('ui') === '0';
  let api: AppApi | null = null;
  let intro: Intro | null = null;

  const startIntro = () => {
    intro = showIntro(() => {
      write(KEYS.intro, '1');
      intro = null;
    });
    if (api) intro.attach(api);
  };
  if (!bare && read(KEYS.intro) !== '1') startIntro();

  return {
    attach(a) {
      api = a;
      intro?.attach(a);
    },
  };
}
