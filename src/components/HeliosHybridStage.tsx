import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { MARKETS_BY_SYMBOL } from '../data/markets';
import { calculateBlackScholes } from '../engines/optionsGreeksEngine';
import {
  HeliosWebgl2HybridEngine,
  evaluateRegimeImpliedVol,
  mapUvToStrikeAndDte,
  type HybridCanvasMode,
  type HybridPickResult,
  type LightingPreset,
  type VolRegimeId,
} from '../graphics/heliosWebgl2HybridEngine';
import type {
  BookmapState,
  Candle,
  Locale,
  MarketSymbol,
  OrderBook,
  OrderSide,
  RestingOrder,
  Timeframe,
} from '../types/quant';

export interface HeliosHybridStageProps {
  symbol: MarketSymbol;
  candles: Candle[];
  book: OrderBook;
  bookmap: BookmapState;
  restingOrders: RestingOrder[];
  ofiPct: number;
  microPrice: number;
  baseVolatility: number;
  riskFreeRate: number;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  canvasMode: HybridCanvasMode;
  onCanvasModeChange: (mode: HybridCanvasMode) => void;
  lightingPreset: LightingPreset;
  onToggleLighting: () => void;
  volRegime: VolRegimeId;
  onVolRegimeChange: (regime: VolRegimeId) => void;
  selectedUv: [number, number];
  onSelectUv: (uv: [number, number]) => void;
  onSelectBookPrice: (price: number, side: OrderSide) => void;
  isLive: boolean;
  resetSeq: number;
  locale: Locale;
}

const TIMEFRAME_LIST: Timeframe[] = ['1m', '5m', '15m', '1H', '4H'];

export const HeliosHybridStage: React.FC<HeliosHybridStageProps> = ({
  symbol,
  candles,
  book,
  bookmap,
  restingOrders,
  ofiPct,
  microPrice,
  baseVolatility,
  riskFreeRate,
  timeframe,
  onTimeframeChange,
  canvasMode,
  onCanvasModeChange,
  lightingPreset,
  onToggleLighting,
  volRegime,
  onVolRegimeChange,
  selectedUv,
  onSelectUv,
  onSelectBookPrice,
  isLive,
  resetSeq,
  locale,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fpsSpanRef = useRef<HTMLSpanElement | null>(null);
  const engineRef = useRef<HeliosWebgl2HybridEngine | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  }>({ active: false, startX: 0, startY: 0, lastX: 0, lastY: 0, moved: false });

  const cfg = MARKETS_BY_SYMBOL[symbol];

  // Mount single continuous WebGL2 <canvas> once and keep it mounted across all mode/theme/tab switches!
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new HeliosWebgl2HybridEngine(canvas, fpsSpanRef.current);
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Sync props to WebGL2 runtime without remounting or synchronous forceRender stalls
  useEffect(() => {
    engineRef.current?.syncState({
      symbol,
      candles,
      book,
      bookmap,
      restingOrders,
      ofiPct,
      baseVolatility,
      riskFreeRate,
      canvasMode,
      lightingPreset,
      volRegime,
      selectedUv,
      isPaused: !isLive,
    });
  }, [
    symbol,
    candles,
    book,
    bookmap,
    restingOrders,
    ofiPct,
    baseVolatility,
    riskFreeRate,
    canvasMode,
    lightingPreset,
    volRegime,
    selectedUv,
    isLive,
  ]);

  useEffect(() => {
    if (resetSeq > 0) {
      engineRef.current?.resetCamera();
    }
  }, [resetSeq]);

  // Rule 12: Modifier-gated wheel zoom ONLY when Ctrl/Meta/Alt is pressed; bare wheel scrolls page natively!
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        e.preventDefault();
        engineRef.current?.zoomBy(e.deltaY > 0 ? 1.12 : 0.89);
      }
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d.active) return;
    const dx = e.clientX - d.lastX;
    const dy = e.clientY - d.lastY;
    d.lastX = e.clientX;
    d.lastY = e.clientY;
    if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 5) {
      d.moved = true;
      engineRef.current?.orbitBy(-dx * 0.0065, dy * 0.0055);
    }
  }, []);

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const d = dragRef.current;
      if (!d.active) return;
      d.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if already released
      }
      if (!d.moved) {
        const hit: HybridPickResult | null =
          engineRef.current?.pickAtClientPoint(e.clientX, e.clientY) ?? null;
        if (hit) {
          if (hit.kind === 'iv-node') {
            onSelectUv([hit.u01, hit.v01]);
          } else {
            onSelectBookPrice(hit.price, hit.side);
          }
        }
      }
    },
    [onSelectBookPrice, onSelectUv],
  );

  // Rule 7: Dynamic Selected Strike/Tenor Callout Subtitle refreshed on every state mutation
  const selectedNodeTelemetry = useMemo(() => {
    const mapped = mapUvToStrikeAndDte(selectedUv[0], selectedUv[1], book.midPrice, cfg.tickSize);
    const iv = evaluateRegimeImpliedVol(
      baseVolatility,
      mapped.strike,
      book.midPrice,
      mapped.dteDays,
      volRegime,
    );
    const greeks = calculateBlackScholes({
      spot: book.midPrice,
      strike: mapped.strike,
      dteDays: mapped.dteDays,
      volatility: iv,
      riskFreeRate,
    });
    return {
      strike: mapped.strike,
      dteDays: mapped.dteDays,
      moneynessPct: mapped.moneynessPct,
      ivPct: iv * 100,
      greeks,
    };
  }, [selectedUv, book.midPrice, cfg.tickSize, baseVolatility, volRegime, riskFreeRate]);

  const modeBadgeLabel =
    canvasMode === 'split'
      ? locale === 'vi'
        ? 'SONG SONG L2 + 3D IV'
        : 'SPLIT L2 + 3D IV'
      : canvasMode === 'iv3d'
        ? locale === 'vi'
          ? 'BỀ MẶT 3D IV'
          : '3D IV SURFACE'
        : locale === 'vi'
          ? 'NHIỆT L2 BOOKMAP'
          : 'L2 BOOKMAP GPU';

  const lightBadgeLabel =
    lightingPreset === 'daylight'
      ? locale === 'vi'
        ? 'SÁNG GIẤY'
        : 'DAYLIGHT PAPER'
      : locale === 'vi'
        ? 'OBSIDIAN TỐI'
        : 'OBSIDIAN DESK';

  const regimeBadgeLabel =
    volRegime === 'vol-spike'
      ? 'VOL +15%'
      : volRegime === 'flash-crash'
        ? 'CRASH -8%'
        : volRegime === 'opex-pin'
          ? 'OPEX PIN'
          : 'NORMAL';

  return (
    <section
      className="panel-card rounded-lg flex flex-col min-w-0 overflow-hidden"
      data-testid="helios-hybrid-stage"
      aria-label={
        locale === 'vi'
          ? 'Sân khấu WebGL2 Lai: Sổ lệnh L2 Bookmap & Bề mặt Biến động 3D Black-Scholes'
          : 'WebGL2 Hybrid Stage: L2 Bookmap Liquidity Heatmap & 3D Black-Scholes IV Smile Surface'
      }
    >
      {/* Top Stage Command Bar (Zero CSS filter blur, zero ellipsis in EN/VI) */}
      <div
        className="px-2.5 py-1.5 border-b flex flex-wrap items-center justify-between gap-1.5"
        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}
      >
        {/* Canvas Mode Switcher: Split | 3D IV Macro | Bookmap */}
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <div
            className="inline-flex items-center rounded-md p-0.5 border"
            style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-canvas)' }}
            role="group"
            aria-label="Hybrid Canvas View Mode"
          >
            {(
              [
                {
                  id: 'split',
                  labelEn: 'Split',
                  labelVi: 'Song Song',
                },
                {
                  id: 'iv3d',
                  labelEn: '3D IV Macro',
                  labelVi: '3D IV Vĩ Mô',
                },
                {
                  id: 'bookmap',
                  labelEn: 'Bookmap',
                  labelVi: 'Bookmap L2',
                },
              ] as const
            ).map((m) => {
              const active = canvasMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  data-testid={`stage-mode-${m.id}`}
                  onClick={() => onCanvasModeChange(m.id)}
                  className="px-2 py-1 rounded text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: active ? 'var(--accent-cyan)' : 'transparent',
                    color: active ? '#041019' : 'var(--text-secondary)',
                  }}
                >
                  {locale === 'vi' ? m.labelVi : m.labelEn}
                </button>
              );
            })}
          </div>

          {/* Volatility Smile Regime Switcher */}
          <div
            className="inline-flex flex-wrap items-center gap-0.5 rounded-md p-0.5 border"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
          >
            {(
              [
                { id: 'normal', en: 'Normal', vi: 'Chuẩn' },
                { id: 'vol-spike', en: 'Vol +15%', vi: 'Biến Động +15%' },
                { id: 'flash-crash', en: 'Crash -8%', vi: 'Sập -8%' },
                { id: 'opex-pin', en: 'OpEx Pin', vi: 'Ghim Đáo Hạn' },
              ] as const
            ).map((reg) => {
              const active = volRegime === reg.id;
              return (
                <button
                  key={reg.id}
                  type="button"
                  data-testid={`vol-regime-${reg.id}`}
                  onClick={() => onVolRegimeChange(reg.id)}
                  className="px-1.5 py-0.5 rounded text-[10px] font-mono-num font-semibold cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: active ? 'var(--accent-amber-soft)' : 'transparent',
                    color: active ? 'var(--accent-amber)' : 'var(--text-secondary)',
                    border: active ? '1px solid var(--accent-amber)' : '1px solid transparent',
                  }}
                >
                  {locale === 'vi' ? reg.vi : reg.en}
                </button>
              );
            })}
          </div>

          {/* Timeframe Selector */}
          <div
            className="hidden xl:inline-flex items-center rounded-md p-0.5 border"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
          >
            {TIMEFRAME_LIST.map((tf) => (
              <button
                key={tf}
                type="button"
                data-testid={`tf-btn-${tf}`}
                onClick={() => onTimeframeChange(tf)}
                className="px-1.5 py-0.5 rounded text-[10px] font-mono-num font-semibold cursor-pointer"
                style={{
                  backgroundColor: timeframe === tf ? 'var(--bg-elevated)' : 'transparent',
                  color: timeframe === tf ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>

        {/* Right Stage HUD Status Pill + Explicit +/- Zoom + Single FPS Telemetry Pill */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Dynamic DOM-Mutating Status Pill (Rule 7) */}
          <span
            data-testid="stage-hud-status-pill"
            className="px-2 py-0.5 rounded border text-[10px] font-mono-num font-bold whitespace-nowrap"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--bg-canvas)',
              color: 'var(--accent-cyan)',
            }}
          >
            {lightBadgeLabel} · {modeBadgeLabel} · {regimeBadgeLabel}
          </span>

          {/* Lighting Toggle Button (Auto-discovered cleanly in Phase 1 altLighting) */}
          <button
            type="button"
            data-testid="stage-lighting-toggle-btn"
            onClick={onToggleLighting}
            className="px-2 py-0.5 rounded border text-[10px] font-mono-num font-bold cursor-pointer whitespace-nowrap"
            style={{
              borderColor: 'var(--accent-amber)',
              backgroundColor: 'var(--accent-amber-soft)',
              color: 'var(--accent-amber)',
            }}
          >
            {lightingPreset === 'obsidian'
              ? locale === 'vi'
                ? 'Sáng · Light Mode'
                : 'Daylight · Light Mode'
              : locale === 'vi'
                ? 'Obsidian · Tối'
                : 'Obsidian · Institutional'}
          </button>

          {/* Explicit +/- Zoom Controls (Rule 12) */}
          <div
            className="inline-flex items-center rounded border overflow-hidden font-mono-num text-[10px]"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
          >
            <button
              type="button"
              data-testid="stage-zoom-in-btn"
              aria-label={locale === 'vi' ? 'Phóng to 3D' : 'Zoom in 3D'}
              onClick={() => engineRef.current?.zoomBy(0.86)}
              className="px-1.5 py-0.5 font-bold cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              +
            </button>
            <button
              type="button"
              data-testid="stage-zoom-out-btn"
              aria-label={locale === 'vi' ? 'Thu nhỏ 3D' : 'Zoom out 3D'}
              onClick={() => engineRef.current?.zoomBy(1.16)}
              className="px-1.5 py-0.5 font-bold border-x cursor-pointer"
              style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-primary)' }}
            >
              -
            </button>
            <button
              type="button"
              data-testid="stage-zoom-reset-btn"
              onClick={() => engineRef.current?.resetCamera()}
              className="px-1.5 py-0.5 font-semibold cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              1:1
            </button>
          </div>

          {/* Single Unified FPS Telemetry Pill (Rule 3 + Rule 14) */}
          <span
            ref={fpsSpanRef}
            data-testid="stage-fps-telemetry-pill"
            className="px-2 py-0.5 rounded border text-[10px] font-mono-num font-bold whitespace-nowrap"
            style={{
              borderColor: 'var(--bid-color)',
              backgroundColor: 'var(--bid-soft)',
              color: 'var(--bid-color)',
            }}
          >
            WARMUP | SW
          </span>
        </div>
      </div>

      {/* THE SINGLE CONTINUOUS WEBGL2 HYBRID <canvas> (>=62% width, >=540px height on desktop) */}
      <div className="relative w-full h-[350px] sm:h-[460px] lg:h-[568px] select-none">
        <canvas
          ref={canvasRef}
          data-testid="helios-webgl2-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="block w-full h-full cursor-crosshair touch-pan-y"
        />
      </div>

      {/* Bottom Perimeter Telemetry Callout Strip (Zero canvas occlusion, dynamic Rule 7 refresh) */}
      <div
        className="px-3 py-1.5 border-t flex flex-wrap items-center justify-between gap-2 font-mono-num text-[10.5px]"
        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
          <span>
            <strong style={{ color: 'var(--accent-cyan)' }}>
              {locale === 'vi' ? 'Nút 3D Đang Chọn' : '3D Raycast Node'}:
            </strong>{' '}
            K={selectedNodeTelemetry.strike.toFixed(cfg.priceDecimals)} ({selectedNodeTelemetry.moneynessPct}% ·{' '}
            {selectedNodeTelemetry.dteDays}D)
          </span>
          <span>
            IV <strong>{selectedNodeTelemetry.ivPct.toFixed(2)}%</strong>
          </span>
          <span style={{ color: 'var(--bid-color)' }}>
            Δ {selectedNodeTelemetry.greeks.callDelta.toFixed(4)}
          </span>
          <span>Γ {selectedNodeTelemetry.greeks.gamma.toFixed(6)}</span>
          <span style={{ color: 'var(--accent-amber)' }}>
            V {selectedNodeTelemetry.greeks.vega.toFixed(2)}
          </span>
          <span style={{ color: 'var(--ask-color)' }}>
            Θ {selectedNodeTelemetry.greeks.callTheta.toFixed(2)}
          </span>
          <span>ρ {selectedNodeTelemetry.greeks.callRho.toFixed(2)}</span>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5" style={{ color: 'var(--text-secondary)' }}>
          <span>
            OFI{' '}
            <strong
              style={{
                color:
                  ofiPct > 2
                    ? 'var(--bid-color)'
                    : ofiPct < -2
                      ? 'var(--ask-color)'
                      : 'var(--text-primary)',
              }}
            >
              {ofiPct >= 0 ? '+' : ''}
              {ofiPct.toFixed(1)}%
            </strong>
          </span>
          <span>
            {locale === 'vi' ? 'Giá Vi Mô' : 'Micro'}{' '}
            <strong style={{ color: 'var(--text-primary)' }}>
              {microPrice.toFixed(cfg.priceDecimals)}
            </strong>
          </span>
          <span className="hidden sm:inline" style={{ color: 'var(--text-muted)' }}>
            {locale === 'vi'
              ? 'Kéo xoay 3D · Nhấp chọn K/DTE · Ctrl+Lăn thu phóng'
              : 'Drag 3D orbit · Click K/DTE or L2 · Ctrl+Wheel zoom'}
          </span>
        </div>
      </div>
    </section>
  );
};
