import { describe, expect, it } from 'vitest';
import { LINE_PX, cellSize, fanPositions, isInAppBrowser, isMobile, isSideways, micProblem, needsRebuild, settleRing, FAN_BUTTON } from '../src/mobile/logic';
import { AUDIO_EXTENSIONS, TOUCH_ACCEPT, isAudioFile } from '../src/audio/files';
import { asciiGrid, LINE_HEIGHT } from '../src/render/ramp';
import { Exciter } from '../src/input/exciter';
import type { Point } from '../src/physics/plate';

describe('mobile detection', () => {
  it('needs a coarse pointer and a short side under 600 px', () => {
    expect(isMobile(true, 375, 812)).toBe(true);
    expect(isMobile(true, 812, 375)).toBe(true); // turned
    expect(isMobile(true, 820, 1180)).toBe(false); // tablet
    expect(isMobile(false, 500, 900)).toBe(false); // narrow desktop window
    expect(isMobile(true, 600, 900)).toBe(false);
  });
});

describe('character size', () => {
  it('follows the density on phones and stays at the desktop value elsewhere', () => {
    expect(cellSize(true, 'medium', null, 14)).toBe(18);
    expect(cellSize(true, 'big', null, 14)).toBe(22);
    expect(cellSize(true, 'small', null, 14)).toBe(15);
    expect(cellSize(false, 'big', null, 14)).toBe(14);
    expect(cellSize(true, 'medium', '28', 14)).toBe(28);
    expect(cellSize(false, 'medium', '99', 14)).toBe(40);
  });
  it('gives about 31, 38 and 46 columns on a 375x812 phone', () => {
    const font = { advance: 7 / 11, lineHeight: LINE_HEIGHT }; // departure mono
    const cols = (d: keyof typeof LINE_PX) => asciiGrid(375, 812, LINE_PX[d], font).cols;
    expect([cols('big'), cols('medium'), cols('small')]).toEqual([31, 38, 46]);
  });
});

describe('plate choice with room for the browser bar', () => {
  const full = { w: 375, h: 812 };
  const bar = { w: 375, h: 629 };
  it('ignores the bar sliding in and out', () => {
    expect(needsRebuild(full, bar)).toBe(false);
    expect(needsRebuild(bar, full)).toBe(false);
  });
  it('rebuilds after turning or a large change', () => {
    expect(needsRebuild(full, { w: 812, h: 375 })).toBe(true);
    expect(needsRebuild(full, { w: 375, h: 500 })).toBe(true);
    expect(needsRebuild(full, { w: 270, h: 812 })).toBe(true);
  });
});

describe('ring', () => {
  it('snaps to the nearer lower corner', () => {
    expect(settleRing(100, 700, 0, 375, 812)).toEqual({ side: 'left', row: 'bottom', docked: false });
    expect(settleRing(300, 100, 0, 375, 812)).toEqual({ side: 'right', row: 'top', docked: false });
  });
  it('docks when dragged over the edge or flicked at it', () => {
    expect(settleRing(370, 700, 0, 375, 812)).toEqual({ side: 'right', row: 'bottom', docked: true });
    expect(settleRing(-5, 80, 0, 375, 812)).toEqual({ side: 'left', row: 'top', docked: true });
    expect(settleRing(320, 700, 1.2, 375, 812)).toEqual({ side: 'right', row: 'bottom', docked: true });
    expect(settleRing(60, 700, -1.2, 375, 812)).toEqual({ side: 'left', row: 'bottom', docked: true });
    expect(settleRing(200, 700, 1.2, 375, 812).docked).toBe(false); // a flick across the screen only moves it
  });
  it('fans three buttons toward the middle, mirrored on the left, all on screen', () => {
    for (const [w, h] of [[375, 812], [812, 375], [360, 800], [667, 325]]) {
      const right = fanPositions('right', w - 44, h - 44);
      const left = fanPositions('left', 44, h - 44);
      right.forEach((p, i) => {
        expect(left[i].x).toBeCloseTo(w - p.x);
        expect(left[i].y).toBeCloseTo(p.y);
        expect(p.x - FAN_BUTTON / 2).toBeGreaterThanOrEqual(0);
        expect(p.x + FAN_BUTTON / 2).toBeLessThanOrEqual(w);
        expect(p.y - FAN_BUTTON / 2).toBeGreaterThanOrEqual(0);
        expect(p.y + FAN_BUTTON / 2).toBeLessThanOrEqual(h);
      });
      expect(right[0].y).toBeLessThan(right[1].y); // sound on top, more beside the ring
      expect(right[1].y).toBeLessThan(right[2].y);
      for (let i = 1; i < 3; i++) expect(Math.hypot(right[i].x - right[i - 1].x, right[i].y - right[i - 1].y)).toBeGreaterThan(FAN_BUTTON);
    }
  });
});

describe('touch mode of the exciter', () => {
  const size = { Lx: 1, Ly: 0.5 };
  const make = () => {
    const e = new Exciter();
    e.setPlate(size);
    e.mode = 'touch';
    e.pxPerM = 800;
    return e;
  };
  const at = (e: Exciter, t: number): Point => e.points(t, null, e.fixedPoint())[0];

  it('follows the finger without snapping and stays there', () => {
    const e = make();
    at(e, 0);
    const spot: Point = [0.501, 0.251]; // next to the centre, where fixed mode would snap
    e.press(1, [0.2, 0.1], 1);
    at(e, 1);
    e.press(1, spot, 1.3);
    at(e, 1.3);
    e.release(1, 2);
    expect(at(e, 4)).toEqual(spot);
    expect(e.pinned).toBe(false);
    expect(e.guides(4).points).toEqual([]);
  });
  it('a tap places it', () => {
    const e = make();
    at(e, 0);
    e.press(1, [0.8, 0.4], 1);
    e.release(1, 1.05);
    for (let t = 1; t < 2; t += 0.05) at(e, t);
    expect(at(e, 2)[0]).toBeCloseTo(0.8);
    expect(at(e, 2)[1]).toBeCloseTo(0.4);
  });
  it('cycling from it continues with the desktop modes', () => {
    const e = make();
    expect(e.cycle()).toBe('auto');
  });
});

describe('in app browsers', () => {
  const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  it('are recognised by the user agent', () => {
    for (const tag of ['[FBAN/FBIOS]', '[FBAV/1.0]', 'Instagram 300.0', 'Line/13.1.0', 'MicroMessenger/8.0', 'WhatsApp/2.24']) expect(isInAppBrowser(`${safari} ${tag}`), tag).toBe(true);
    expect(isInAppBrowser(safari)).toBe(false);
    expect(isInAppBrowser(`${safari} Online/1.0`)).toBe(false);
  });
  it('choose the error text', () => {
    const env = { hasApi: true, secure: true, userAgent: safari };
    expect(micProblem({ ...env, errorName: 'NotAllowedError' })).toBe('denied');
    expect(micProblem({ ...env, errorName: 'SecurityError' })).toBe('denied');
    expect(micProblem({ ...env, userAgent: `${safari} Instagram 1`, errorName: 'NotAllowedError' })).toBe('unusable');
    expect(micProblem({ ...env, errorName: 'NotFoundError' })).toBe('missing');
    expect(micProblem({ ...env, errorName: 'NotReadableError' })).toBe('unusable');
    expect(micProblem({ ...env, hasApi: false })).toBe('unusable');
    expect(micProblem({ ...env, secure: false, errorName: 'NotAllowedError' })).toBe('unusable');
  });
});

describe('audio file picker', () => {
  it('names audio only on touch devices', () => {
    expect(TOUCH_ACCEPT.split(',')).toEqual(['audio/*', '.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.aif', '.aiff']);
    expect(TOUCH_ACCEPT).not.toContain('video');
  });
  it('accepts a listed extension even without a type', () => {
    for (const e of AUDIO_EXTENSIONS) expect(isAudioFile(`Song${e.toUpperCase()}`, '')).toBe(true);
    expect(isAudioFile('x.bin', 'audio/x-m4a')).toBe(true);
    expect(isAudioFile('notes.txt', 'text/plain')).toBe(false);
  });
});

describe('portrait only on phones', () => {
  it('counts only a phone held sideways', () => {
    expect(isSideways(true, 812, 375)).toBe(true);
    expect(isSideways(true, 375, 812)).toBe(false);
    expect(isSideways(false, 1440, 900)).toBe(false);
  });
});

describe('fan in the upper corners', () => {
  it('opens downward and stays on screen', () => {
    for (const [side, x] of [['left', 42], ['right', 333]] as const) {
      const spots = fanPositions(side, x, 90, 'top');
      for (const p of spots) {
        expect(p.y).toBeGreaterThanOrEqual(90 - 1e-9);
        expect(p.x - FAN_BUTTON / 2).toBeGreaterThanOrEqual(0);
        expect(p.x + FAN_BUTTON / 2).toBeLessThanOrEqual(375);
      }
    }
  });
});
