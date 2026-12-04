export interface FpsTelemetrySample {
  fps: number;
  frameMs: number;
  paused: boolean;
}

export interface RafRunConditions {
  isVisible: boolean;
  isDocumentHidden: boolean;
  isPaused?: boolean;
}

export type StudioShortcutAction =
  | { type: 'select-view'; index: number }
  | { type: 'toggle-play' }
  | { type: 'reset-view' }
  | { type: 'toggle-lang' }
  | { type: 'toggle-shortcuts' }
  | { type: 'close-shortcuts' };

export interface ShortcutEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  target: EventTarget | null;
}

export interface ShortcutResolverOptions {
  viewCount: number;
  allowSpace?: boolean;
  shortcutsOpen?: boolean;
}

export function clampFrameDelta(nowMs: number, lastMs: number, maxDtSec = 0.05): number {
  if (!Number.isFinite(nowMs) || !Number.isFinite(lastMs) || lastMs <= 0) {
    return 0;
  }
  const rawSec = (nowMs - lastMs) / 1000;
  if (rawSec <= 0) return 0;
  return Math.min(maxDtSec, rawSec);
}

export function frameDamping(lambda: number, dtSec: number): number {
  if (lambda <= 0 || dtSec <= 0) return 0;
  return 1 - Math.exp(-lambda * dtSec);
}

export function shouldRunRafLoop(conditions: RafRunConditions): boolean {
  return conditions.isVisible && !conditions.isDocumentHidden && !conditions.isPaused;
}

export function formatFpsTelemetry(sample: FpsTelemetrySample): string {
  if (sample.paused) {
    return 'PAUSED';
  }
  const safeFps = Math.max(0, Math.round(sample.fps));
  const safeMs = Math.max(0, sample.frameMs);
  return `${safeFps} FPS · ${safeMs.toFixed(1)}ms`;
}

export function createFpsTelemetrySampler(sampleWindowMs = 500) {
  let frames = 0;
  let windowStartMs = -1;

  return {
    record(nowMs: number): FpsTelemetrySample | null {
      if (windowStartMs < 0) {
        windowStartMs = nowMs;
        frames = 0;
        return null;
      }
      frames += 1;
      const elapsedMs = nowMs - windowStartMs;
      if (elapsedMs < sampleWindowMs) {
        return null;
      }
      const fps = Math.min(240, Math.max(1, Math.round((frames * 1000) / elapsedMs)));
      const frameMs = elapsedMs / frames;
      windowStartMs = nowMs;
      frames = 0;
      return {
        fps,
        frameMs: Number(frameMs.toFixed(1)),
        paused: false,
      };
    },
    reset(): void {
      frames = 0;
      windowStartMs = -1;
    },
  };
}

export function getPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function subscribeReducedMotion(onChange: (reduced: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  let mql: MediaQueryList;
  try {
    mql = window.matchMedia('(prefers-reduced-motion: reduce)');
  } catch {
    return () => {};
  }
  onChange(mql.matches);
  const handler = (event: MediaQueryListEvent) => {
    onChange(event.matches);
  };
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }
  if (typeof mql.addListener === 'function') {
    mql.addListener(handler);
    return () => mql.removeListener(handler);
  }
  return () => {};
}

export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    getAttribute?: (name: string) => string | null;
    closest?: (selector: string) => unknown;
  };
  const tag = (el.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (el.isContentEditable) {
    return true;
  }
  const contentEditableAttr = el.getAttribute?.('contenteditable');
  if (contentEditableAttr === '' || contentEditableAttr === 'true' || contentEditableAttr === 'plaintext-only') {
    return true;
  }
  if (typeof el.closest === 'function' && el.closest('[contenteditable="true"], [contenteditable=""]')) {
    return true;
  }
  return false;
}

export function resolveStudioShortcutAction(
  event: ShortcutEventLike,
  options: ShortcutResolverOptions,
): StudioShortcutAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return null;
  }
  if (isEditableKeyboardTarget(event.target)) {
    return null;
  }

  const key = event.key;
  if (key === 'Escape' && options.shortcutsOpen) {
    return { type: 'close-shortcuts' };
  }
  if (key === '?' || (key === '/' && event.shiftKey)) {
    return { type: 'toggle-shortcuts' };
  }
  if (event.shiftKey) {
    return null;
  }

  if (key >= '1' && key <= '9') {
    const idx = Number(key) - 1;
    if (idx >= 0 && idx < options.viewCount) {
      return { type: 'select-view', index: idx };
    }
    return null;
  }

  if (key === ' ' || event.code === 'Space') {
    return options.allowSpace === false ? null : { type: 'toggle-play' };
  }

  const lower = key.toLowerCase();
  if (lower === 'r') {
    return { type: 'reset-view' };
  }
  if (lower === 'l') {
    return { type: 'toggle-lang' };
  }

  return null;
}
