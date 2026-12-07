import React, { useEffect, useRef } from 'react';
import {
  QuantActivityDirector,
  type QuantActivityPhaseId,
} from '../engines/quantActivityDirector';
import type {
  HybridCanvasMode,
  LightingPreset,
} from '../graphics/heliosWebgl2HybridEngine';
import { renderQuantLivingWorld } from '../graphics/quantLivingRenderer';
import type { Locale } from '../types/quant';
import { clampFrameDelta, subscribeReducedMotion } from '../utils/studioMotion';

export interface QuantLivingOverlayProps {
  phaseId: QuantActivityPhaseId;
  autoCycle: boolean;
  onAutoPhaseAdvance: (nextPhase: QuantActivityPhaseId) => void;
  lightingPreset: LightingPreset;
  canvasMode: HybridCanvasMode;
  isLive: boolean;
  locale: Locale;
}

export const QuantLivingOverlay: React.FC<QuantLivingOverlayProps> = ({
  phaseId,
  autoCycle,
  onAutoPhaseAdvance,
  lightingPreset,
  canvasMode,
  isLive,
  locale,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const directorRef = useRef<QuantActivityDirector | null>(null);
  if (!directorRef.current) {
    directorRef.current = new QuantActivityDirector({
      initialPhase: phaseId,
      autoCycle,
      cycleDurationSec: 9.0,
    });
  }

  const renderPropsRef = useRef({
    lightingPreset,
    canvasMode,
    isLive,
    locale,
    onAutoPhaseAdvance,
  });
  renderPropsRef.current = {
    lightingPreset,
    canvasMode,
    isLive,
    locale,
    onAutoPhaseAdvance,
  };

  const drawSingleFrameRef = useRef<() => void>(() => {});
  const syncLoopRef = useRef<() => void>(() => {});

  // Sync manual phase clicks into director without remounting canvas
  useEffect(() => {
    const dir = directorRef.current;
    if (!dir) return;
    if (dir.getPhaseId() !== phaseId) {
      dir.selectPhase(phaseId);
    }
    drawSingleFrameRef.current();
  }, [phaseId]);

  useEffect(() => {
    const dir = directorRef.current;
    if (!dir) return;
    dir.setAutoCycle(autoCycle);
  }, [autoCycle]);

  // Repaint cleanly when lighting, mode, locale, or live state changes
  useEffect(() => {
    syncLoopRef.current();
    drawSingleFrameRef.current();
  }, [lightingPreset, canvasMode, isLive, locale]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const dir = directorRef.current;
    if (!canvas || !dir) return;

    let rafId = 0;
    let isDisposed = false;
    let isVisible = true;
    let isBgPaused = false;
    let isReducedMotion = false;
    let lastMs = performance.now();
    let cssW = Math.max(300, Math.floor(canvas.clientWidth || 960));
    let cssH = Math.max(220, Math.floor(canvas.clientHeight || 540));

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const syncCanvasSize = () => {
      const rect = canvas.getBoundingClientRect();
      const nextW = Math.max(280, Math.floor(rect.width || canvas.clientWidth || 960));
      const nextH = Math.max(200, Math.floor(rect.height || canvas.clientHeight || 540));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const fbW = Math.floor(nextW * dpr);
      const fbH = Math.floor(nextH * dpr);
      cssW = nextW;
      cssH = nextH;
      if (canvas.width !== fbW || canvas.height !== fbH) {
        canvas.width = fbW;
        canvas.height = fbH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const paint = () => {
      if (isDisposed) return;
      const p = renderPropsRef.current;
      renderQuantLivingWorld({
        ctx,
        width: cssW,
        height: cssH,
        snapshot: dir.getSnapshot(),
        lightingPreset: p.lightingPreset,
        canvasMode: p.canvasMode,
        locale: p.locale,
      });
    };

    const shouldRun = () =>
      !isDisposed &&
      isVisible &&
      !document.hidden &&
      !isBgPaused &&
      !isReducedMotion &&
      renderPropsRef.current.isLive;

    const tick = (nowMs: number) => {
      rafId = 0;
      if (!shouldRun()) return;
      const dt = clampFrameDelta(nowMs, lastMs, 0.05);
      lastMs = nowMs;
      const autoChanged = dir.step(dt);
      paint();
      if (autoChanged) {
        renderPropsRef.current.onAutoPhaseAdvance(dir.getPhaseId());
      }
      if (shouldRun()) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const syncLoop = () => {
      if (isDisposed) return;
      if (shouldRun()) {
        if (rafId === 0) {
          lastMs = performance.now();
          rafId = window.requestAnimationFrame(tick);
        }
      } else {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        if (isVisible && !document.hidden && !isBgPaused) {
          paint();
        }
      }
    };

    drawSingleFrameRef.current = () => {
      if (!isDisposed) {
        syncCanvasSize();
        paint();
      }
    };
    syncLoopRef.current = syncLoop;

    const unsubReduced = subscribeReducedMotion((reduced) => {
      isReducedMotion = reduced;
      syncLoop();
    });

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            syncCanvasSize();
            paint();
          })
        : null;
    ro?.observe(canvas);

    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              isVisible = entries[0]?.isIntersecting ?? true;
              syncLoop();
            },
            { threshold: 0.05 },
          )
        : null;
    io?.observe(canvas);

    const onVisChange = () => {
      syncLoop();
    };
    document.addEventListener('visibilitychange', onVisChange);

    const onPauseBg = (ev: Event) => {
      const detail = (ev as CustomEvent<{ paused?: boolean } | boolean>).detail;
      if (typeof detail === 'boolean') {
        isBgPaused = detail;
      } else if (detail && typeof detail.paused === 'boolean') {
        isBgPaused = detail.paused;
      } else {
        isBgPaused = true;
      }
      syncLoop();
    };
    window.addEventListener('tvt:pause-bg-webgl', onPauseBg);

    syncCanvasSize();
    // Advance one subtle initial frame so actors have clean orientations before first paint
    dir.step(0.016);
    paint();
    syncLoop();

    return () => {
      isDisposed = true;
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      ro?.disconnect();
      io?.disconnect();
      unsubReduced();
      document.removeEventListener('visibilitychange', onVisChange);
      window.removeEventListener('tvt:pause-bg-webgl', onPauseBg);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      data-testid="quant-living-world-overlay"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 block w-full h-full"
    />
  );
};
