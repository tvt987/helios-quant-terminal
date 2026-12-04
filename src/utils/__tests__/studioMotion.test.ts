import { describe, expect, it, vi } from 'vitest';
import {
  clampFrameDelta,
  createFpsTelemetrySampler,
  formatFpsTelemetry,
  frameDamping,
  isEditableKeyboardTarget,
  resolveStudioShortcutAction,
  shouldRunRafLoop,
  subscribeReducedMotion,
} from '../studioMotion';

describe('Wave 9 Helios Quant studioMotion smoothness & shortcut helpers', () => {
  it('clamps frame delta safely on resume and high-refresh monitors', () => {
    expect(clampFrameDelta(1016.6, 1000)).toBeCloseTo(0.0166, 4);
    expect(clampFrameDelta(1008.3, 1000)).toBeCloseTo(0.0083, 4);
    expect(clampFrameDelta(12000, 1000, 0.05)).toBe(0.05);
    expect(clampFrameDelta(1000, 1000)).toBe(0);
    expect(clampFrameDelta(1000, 0)).toBe(0);
  });

  it('computes identical damping decay across 60Hz and 120Hz', () => {
    const lambda = 12;
    const step60 = 1 - frameDamping(lambda, 1 / 60);
    const twoSteps120 = Math.pow(1 - frameDamping(lambda, 1 / 120), 2);
    expect(step60).toBeCloseTo(twoSteps120, 6);
  });

  it('halts rAF loop when hidden, off-screen, or live feed is paused', () => {
    expect(shouldRunRafLoop({ isVisible: true, isDocumentHidden: false, isPaused: false })).toBe(
      true,
    );
    expect(shouldRunRafLoop({ isVisible: false, isDocumentHidden: false, isPaused: false })).toBe(
      false,
    );
    expect(shouldRunRafLoop({ isVisible: true, isDocumentHidden: true, isPaused: false })).toBe(
      false,
    );
    expect(shouldRunRafLoop({ isVisible: true, isDocumentHidden: false, isPaused: true })).toBe(
      false,
    );
  });

  it('throttles FPS telemetry to 500ms windows and formats cleanly', () => {
    const sampler = createFpsTelemetrySampler(500);
    expect(sampler.record(0)).toBeNull();
    for (let i = 1; i < 30; i += 1) {
      expect(sampler.record(i * 16.66)).toBeNull();
    }
    const sample = sampler.record(500);
    expect(sample).not.toBeNull();
    expect(sample?.fps).toBeGreaterThanOrEqual(58);
    expect(formatFpsTelemetry(sample!)).toMatch(/^\d+ FPS · \d+\.\dms$/);
    expect(formatFpsTelemetry({ fps: 0, frameMs: 0, paused: true })).toBe('PAUSED');
  });

  it('guards editable inputs and resolves 1-6, Space, R, L, ? terminal shortcuts', () => {
    expect(isEditableKeyboardTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyboardTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyboardTarget({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true);
    expect(
      isEditableKeyboardTarget({
        tagName: 'DIV',
        isContentEditable: true,
      } as unknown as EventTarget),
    ).toBe(true);

    const target = { tagName: 'BODY', isContentEditable: false } as unknown as EventTarget;
    expect(resolveStudioShortcutAction({ key: '1', target }, { viewCount: 6 })).toEqual({
      type: 'select-view',
      index: 0,
    });
    expect(resolveStudioShortcutAction({ key: '6', target }, { viewCount: 6 })).toEqual({
      type: 'select-view',
      index: 5,
    });
    expect(resolveStudioShortcutAction({ key: '7', target }, { viewCount: 6 })).toBeNull();
    expect(resolveStudioShortcutAction({ key: ' ', target }, { viewCount: 6 })).toEqual({
      type: 'toggle-play',
    });
    expect(resolveStudioShortcutAction({ key: 'r', target }, { viewCount: 6 })).toEqual({
      type: 'reset-view',
    });
    expect(resolveStudioShortcutAction({ key: 'l', target }, { viewCount: 6 })).toEqual({
      type: 'toggle-lang',
    });
    expect(
      resolveStudioShortcutAction({ key: '?', shiftKey: true, target }, { viewCount: 6 }),
    ).toEqual({ type: 'toggle-shortcuts' });
  });

  it('subscribes to prefers-reduced-motion media query safely', () => {
    const listeners: Array<(e: MediaQueryListEvent) => void> = [];
    const mockMql = {
      matches: true,
      addEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
        listeners.push(cb);
      },
      removeEventListener: vi.fn(),
    };
    const origWindow = globalThis.window;
    vi.stubGlobal('window', {
      matchMedia: vi.fn(() => mockMql),
    });

    const spy = vi.fn();
    const unsub = subscribeReducedMotion(spy);
    expect(spy).toHaveBeenCalledWith(true);
    listeners[0]?.({ matches: false } as MediaQueryListEvent);
    expect(spy).toHaveBeenLastCalledWith(false);
    unsub();
    expect(mockMql.removeEventListener).toHaveBeenCalledTimes(1);

    vi.stubGlobal('window', origWindow);
  });
});
