import { describe, expect, it } from 'vitest';
import { Chrome, ICON_LEAVE_S, ICON_NEAR_PX, ICON_TAP_S, chromeKey, distanceToIcon } from '../src/ui/chrome';

const later = 10; // weit nach allen Nachlaufzeiten
const W = 1440;
const H = 900;
const at = (x: number, y: number, type = 'mouse') => ({ x, y, winW: W, winH: H, type });
const middle = at(700, 400);
const corner = at(W - 60, H - 60); // nah am Icon

describe('visibility in a window', () => {
  it('panel bar is always there, collapsed at start; h and the bar open and close it', () => {
    const c = new Chrome(false, true);
    expect(c.view(0)).toEqual({ panel: true, panelOpen: false, icon: false, cursor: true, extras: true });
    c.keyPanel();
    expect(c.view(0)).toMatchObject({ panel: true, panelOpen: true });
    c.clickBar();
    expect(c.view(0)).toMatchObject({ panel: true, panelOpen: false });
  });
  it('the pointer is always visible, wherever it is', () => {
    const c = new Chrome(false, true);
    for (const s of [middle, corner, at(20, 20)]) {
      c.move(s, 1);
      expect(c.view(60).cursor).toBe(true);
    }
    expect(c.nextChange(60)).toBe(Infinity);
  });
});

describe('start state of the panel', () => {
  it('starts open when told so (first visit) and reports changes for saving', () => {
    const c = new Chrome(false, true, true);
    expect(c.view(0).panelOpen).toBe(true);
    expect(c.open).toBe(true);
    c.keyPanel();
    expect(c.open).toBe(false);
    c.clickBar();
    expect(c.open).toBe(true);
  });
  it('fullscreen does not change the remembered window state', () => {
    const c = new Chrome(false, true, true);
    c.setFullscreen(true);
    c.keyPanel();
    c.clickBar();
    expect(c.open).toBe(true);
    c.setFullscreen(false);
    expect(c.view(0)).toMatchObject({ panel: true, panelOpen: true });
  });
});

describe('fullscreen icon: only near the corner', () => {
  it('measures the distance to the icon itself', () => {
    expect(distanceToIcon(W - 26, H - 26, W, H)).toBe(0);
    expect(distanceToIcon(W - 40 - ICON_NEAR_PX, H - 26, W, H)).toBeCloseTo(ICON_NEAR_PX);
    expect(distanceToIcon(W, H, W, H)).toBeCloseTo(Math.hypot(12, 12));
  });
  it('movement anywhere else never shows it, not even at start or after a fullscreen change', () => {
    const c = new Chrome(false, true);
    const elsewhere = [middle, at(5, 5), at(W - 10, 10), at(10, H - 10), at(W - 40 - ICON_NEAR_PX - 1, H - 20)];
    elsewhere.forEach((s, i) => {
      c.move(s, i);
      expect(c.view(i).icon).toBe(false);
    });
    c.setFullscreen(true);
    expect(c.view(10).icon).toBe(false);
  });
  it('shows near the icon and stays as long as the pointer rests there or on it', () => {
    const c = new Chrome(false, true);
    c.move(at(W - 40 - ICON_NEAR_PX + 1, H - 20), 1);
    expect(c.view(1).icon).toBe(true);
    expect(c.view(100).icon).toBe(true);
    c.move(at(W - 26, H - 26), 101);
    expect(c.view(200).icon).toBe(true);
  });
  it('goes about 500 ms after the pointer leaves the corner or the window, returning keeps it', () => {
    for (const leave of [(c: Chrome, t: number) => void c.move(middle, t), (c: Chrome, t: number) => c.leave(t)]) {
      const c = new Chrome(false, true);
      c.move(corner, 1);
      leave(c, 2);
      expect(c.view(2 + ICON_LEAVE_S - 0.05).icon).toBe(true);
      expect(c.nextChange(2)).toBeCloseTo(ICON_LEAVE_S);
      expect(c.view(2 + ICON_LEAVE_S + 0.05).icon).toBe(false);
      c.move(corner, 4);
      leave(c, 5);
      c.move(corner, 5.2);
      expect(c.view(10).icon).toBe(true);
    }
  });
  it('leaving again does not restart the 500 ms while already away', () => {
    const c = new Chrome(false, true);
    c.move(corner, 1);
    c.move(middle, 2);
    c.move(at(600, 300), 2.4);
    expect(c.view(2 + ICON_LEAVE_S + 0.05).icon).toBe(false);
  });
  it('touch: a tap in the corner shows it for about 3 s; taps and drags elsewhere do not', () => {
    const c = new Chrome(false, true);
    c.down(at(700, 400, 'touch'), 1);
    c.move(at(W - 30, H - 30, 'touch'), 1.1);
    expect(c.view(1.1).icon).toBe(false);
    c.down(at(W - 30, H - 30, 'touch'), 2);
    expect(c.view(2 + ICON_TAP_S - 0.05).icon).toBe(true);
    expect(c.view(2 + ICON_TAP_S + 0.05).icon).toBe(false);
  });
  it('without the fullscreen api there is no icon', () => {
    const c = new Chrome(false, false);
    c.move(corner, 1);
    c.down(at(W - 30, H - 30, 'touch'), 1);
    expect(c.view(1).icon).toBe(false);
  });
});

describe('mouse pointer', () => {
  const panelRect = { left: 10, top: 10, right: 320, bottom: 420 };
  const onPanel = at(100, 100);
  const cursor = (c: Chrome, t = 0) => c.view(t, panelRect).cursor;
  const full = () => {
    const c = new Chrome(false, true);
    c.setFullscreen(true);
    return c;
  };
  it('in fullscreen it is invisible at once, moving or resting, with no timer', () => {
    const c = full();
    expect(cursor(c)).toBe(false);
    for (let i = 0; i < 200; i++) {
      c.move(at(300 + i * 4, 450), i / 60);
      expect(cursor(c, i / 60)).toBe(false);
    }
    expect(cursor(c, 100)).toBe(false);
    c.down(middle, 101);
    expect(cursor(c, 101)).toBe(false);
    expect(c.nextChange(101)).toBe(Infinity);
  });
  it('follows fullscreen on and off', () => {
    const c = new Chrome(false, true);
    c.move(middle, 0);
    expect(cursor(c)).toBe(true);
    c.setFullscreen(true);
    expect(cursor(c)).toBe(false);
    c.setFullscreen(false);
    expect(cursor(c)).toBe(true);
  });
  it('shows over the shown panel only, and hides again on leaving it', () => {
    const c = full();
    c.move(onPanel, 1);
    expect(cursor(c, 1)).toBe(false); // Panel nicht eingeblendet
    c.keyPanel(); // erscheint unter dem ruhenden Zeiger
    expect(cursor(c, 1)).toBe(true);
    expect(cursor(c, 100)).toBe(true);
    c.move(at(panelRect.right + 1, 100), 101);
    expect(cursor(c, 101)).toBe(false);
    c.move(onPanel, 102);
    expect(cursor(c, 102)).toBe(true);
    c.keyPanel();
    expect(cursor(c, 102)).toBe(false);
  });
  it('shows near the icon and hides as soon as it leaves, while the icon lingers', () => {
    const c = full();
    c.move(corner, 1);
    expect(cursor(c, 1)).toBe(true);
    expect(cursor(c, 100)).toBe(true);
    c.move(at(W - 40 - ICON_NEAR_PX - 1, H - 20), 101);
    expect(c.view(101.1, panelRect)).toMatchObject({ cursor: false, icon: true });
  });
  it('forgets the position when the window changes or the pointer leaves it', () => {
    const c = full();
    c.keyPanel();
    c.move(onPanel, 1);
    c.leave(2);
    expect(cursor(c, 2)).toBe(false);
    c.move(corner, 3);
    c.setFullscreen(false);
    c.setFullscreen(true);
    expect(cursor(c, 3)).toBe(false);
  });
  it('touch does not count as a pointer', () => {
    const c = full();
    c.keyPanel();
    c.down(at(100, 100, 'touch'), 1);
    c.down(at(W - 30, H - 30, 'touch'), 1);
    c.move(at(100, 100, 'touch'), 1);
    expect(cursor(c, 1)).toBe(false);
  });
  it('with ?ui=0 there is no icon, so only the shown panel is an exception', () => {
    const c = new Chrome(true, true);
    c.setFullscreen(true);
    c.move(corner, 1);
    expect(cursor(c, 1)).toBe(false);
    c.keyPanel();
    c.move(onPanel, 2);
    expect(cursor(c, 2)).toBe(true);
  });
});

describe('visibility in fullscreen', () => {
  it('nothing but the pattern once idle: no panel, no bar, no hint, no icon, no cursor', () => {
    const c = new Chrome(false, true);
    c.keyPanel(); // im Fenster offen
    c.setFullscreen(true);
    expect(c.view(1)).toEqual({ panel: false, panelOpen: false, icon: false, cursor: false, extras: false });
    c.move(middle, 20);
    expect(c.view(20)).toMatchObject({ panel: false, icon: false, cursor: false });
    c.move(corner, 21);
    expect(c.view(21)).toMatchObject({ panel: false, icon: true, cursor: true });
    expect(c.view(21 + later)).toMatchObject({ icon: true, cursor: true }); // Zeiger ruht im Eck
  });
  it('h shows the panel opened and removes it again completely', () => {
    const c = new Chrome(false, true);
    c.setFullscreen(true);
    c.keyPanel();
    expect(c.view(0)).toEqual({ panel: true, panelOpen: true, icon: false, cursor: false, extras: false });
    c.clickBar();
    expect(c.view(0)).toMatchObject({ panel: true, panelOpen: false });
    c.keyPanel();
    expect(c.view(0)).toMatchObject({ panel: false, panelOpen: false });
    c.keyPanel(); // nach dem Zuklappen kommt es wieder aufgeklappt
    expect(c.view(0)).toMatchObject({ panel: true, panelOpen: true });
  });
  it('leaving restores the window state, entering again starts without the panel', () => {
    for (const windowOpen of [false, true]) {
      const c = new Chrome(false, true);
      if (windowOpen) c.keyPanel();
      c.setFullscreen(true);
      c.keyPanel();
      c.setFullscreen(false); // Esc
      expect(c.view(5)).toEqual({ panel: true, panelOpen: windowOpen, icon: false, cursor: true, extras: true });
      c.setFullscreen(true);
      expect(c.view(6).panel).toBe(false);
    }
  });
});

describe('?ui=0', () => {
  it('starts with visuals only: no panel, no icon, even with the pointer in the corner', () => {
    const c = new Chrome(true, true);
    c.move(corner, 1);
    expect(c.view(1)).toEqual({ panel: false, panelOpen: false, icon: false, cursor: true, extras: false });
    expect(c.view(1 + later).cursor).toBe(true); // Fenster: Zeiger bleibt
  });
  it('h still works, fullscreen hides the panel and the cursor, never an icon', () => {
    const c = new Chrome(true, true);
    c.keyPanel();
    expect(c.view(0)).toMatchObject({ panel: true, panelOpen: true, icon: false });
    c.setFullscreen(true);
    expect(c.view(later)).toEqual({ panel: false, panelOpen: false, icon: false, cursor: false, extras: false });
    c.keyPanel();
    expect(c.view(0)).toMatchObject({ panel: true, panelOpen: true, icon: false });
    c.setFullscreen(false);
    expect(c.view(8)).toMatchObject({ panel: false, icon: false, cursor: true, extras: false });
  });
});

describe('keys f and h', () => {
  it('map to fullscreen and panel', () => {
    expect(chromeKey({ key: 'f', target: { tagName: 'BODY' } })).toBe('fullscreen');
    expect(chromeKey({ key: 'h', target: null })).toBe('panel');
    expect(chromeKey({ key: 'x' })).toBeNull();
  });
  it('do nothing while typing in a text field', () => {
    const fields = [{ tagName: 'INPUT', type: 'text' }, { tagName: 'INPUT', type: 'number' }, { tagName: 'TEXTAREA' }, { tagName: 'DIV', isContentEditable: true }];
    for (const target of fields) for (const key of ['f', 'h']) expect(chromeKey({ key, target })).toBeNull();
  });
  it('still work after using a slider, checkbox or select', () => {
    for (const target of [{ tagName: 'INPUT', type: 'range' }, { tagName: 'INPUT', type: 'checkbox' }, { tagName: 'SELECT' }]) {
      expect(chromeKey({ key: 'f', target })).toBe('fullscreen');
    }
  });
  it('leave browser shortcuts and key repeat alone', () => {
    for (const mod of ['metaKey', 'ctrlKey', 'altKey', 'repeat'] as const) expect(chromeKey({ key: 'f', [mod]: true })).toBeNull();
  });
});
