import React, {
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { MARKETS_BY_SYMBOL } from '../data/markets';
import { calculateBlackScholes } from '../engines/optionsGreeksEngine';
import {
  QUANT_ACTIVITY_PHASES,
  QUANT_ACTIVITY_PHASE_MAP,
  type QuantActivityPhaseId,
} from '../engines/quantActivityDirector';
import type { VolAlertKind } from '../engines/quantAudioFoley';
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
import { QuantLivingOverlay } from './QuantLivingOverlay';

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
  soundEnabled: boolean;
  onToggleSound: () => void;
  onPhaseTransitionSound?: (phaseId: QuantActivityPhaseId) => void;
  onVolAlertSound?: (kind: VolAlertKind) => void;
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
  soundEnabled,
  onToggleSound,
  onPhaseTransitionSound,
  onVolAlertSound,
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
  const [activityPhase, setActivityPhase] = useState<QuantActivityPhaseId>('delta-hedge');
  const [autoCycle, setAutoCycle] = useState<boolean>(true);

  const activePhaseSpec = QUANT_ACTIVITY_PHASE_MAP[activityPhase];

  const handleSelectLivingPhase = useCallback(
    (phaseId: QuantActivityPhaseId) => {
      const spec = QUANT_ACTIVITY_PHASE_MAP[phaseId];
      onPhaseTransitionSound?.(phaseId);
      startTransition(() => {
        setActivityPhase(phaseId);
        setAutoCycle(false);
        onVolRegimeChange(spec.linkedVolRegime);
        onSelectUv([spec.targetUv[0], spec.targetUv[1]]);
      });
    },
    [onVolRegimeChange, onSelectUv, onPhaseTransitionSound],
  );

  const handleAutoPhaseAdvance = useCallback(
    (nextPhase: QuantActivityPhaseId) => {
      const spec = QUANT_ACTIVITY_PHASE_MAP[nextPhase];
      onPhaseTransitionSound?.(nextPhase);
      startTransition(() => {
        setActivityPhase(nextPhase);
        onVolRegimeChange(spec.linkedVolRegime);
        onSelectUv([spec.targetUv[0], spec.targetUv[1]]);
      });
    },
    [onVolRegimeChange, onSelectUv, onPhaseTransitionSound],
  );

  const handleSelectVolRegime = useCallback(
    (nextRegime: VolRegimeId) => {
      if (nextRegime === 'vol-spike') {
        onVolAlertSound?.('gamma-squeeze');
      } else if (nextRegime === 'flash-crash') {
        onVolAlertSound?.('vol-shock');
      } else if (nextRegime === 'opex-pin') {
        onPhaseTransitionSound?.('alpha-locked');
      } else {
        onPhaseTransitionSound?.('delta-hedge');
      }
      startTransition(() => {
        onVolRegimeChange(nextRegime);
      });
    },
    [onVolRegimeChange, onVolAlertSound, onPhaseTransitionSound],
  );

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

  // Rule 7 + Wave 19H INP Hardening: Deferred Black-Scholes Greeks recalculation on raycast/slider
  const deferredSelectedUv = useDeferredValue(selectedUv);
  const deferredMidPrice = useDeferredValue(book.midPrice);
  const deferredBaseVol = useDeferredValue(baseVolatility);
  const deferredVolRegime = useDeferredValue(volRegime);

  const selectedNodeTelemetry = useMemo(() => {
    const mapped = mapUvToStrikeAndDte(
      deferredSelectedUv[0],
      deferredSelectedUv[1],
      deferredMidPrice,
      cfg.tickSize,
    );
    const iv = evaluateRegimeImpliedVol(
      deferredBaseVol,
      mapped.strike,
      deferredMidPrice,
      mapped.dteDays,
      deferredVolRegime,
    );
    const greeks = calculateBlackScholes({
      spot: deferredMidPrice,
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
  }, [
    deferredSelectedUv,
    deferredMidPrice,
    cfg.tickSize,
    deferredBaseVol,
    deferredVolRegime,
    riskFreeRate,
  ]);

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
                  onClick={() => startTransition(() => onCanvasModeChange(m.id))}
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
                  onClick={() => handleSelectVolRegime(reg.id)}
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
                onClick={() => startTransition(() => onTimeframeChange(tf))}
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

      {/* Quant Desk Living Regime Bar (Wave 18 Choreography Director — 4 clickable phases + Auto-Cycle, zero emojis) */}
      <div
        data-testid="quant-living-regime-bar"
        className="px-2.5 py-1.5 border-b flex flex-wrap items-center justify-between gap-1.5"
        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
      >
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span
            className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded border text-[9.5px] font-mono-num font-bold tracking-wider uppercase whitespace-nowrap"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--bg-canvas)',
              color: 'var(--text-secondary)',
            }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full live-dot"
              style={{ backgroundColor: activePhaseSpec.accentHex }}
            />
            {locale === 'vi' ? 'ĐẠO DIỄN SÀN SỐNG' : 'LIVING DESK'}
          </span>

          <div
            className="inline-flex flex-wrap items-center gap-1"
            role="group"
            aria-label={locale === 'vi' ? 'Chế độ biên đạo sàn định lượng' : 'Quant Desk Living Regimes'}
          >
            {QUANT_ACTIVITY_PHASES.map((phase) => {
              const active = phase.id === activityPhase;
              return (
                <button
                  key={phase.id}
                  type="button"
                  data-testid={`living-phase-${phase.id}`}
                  aria-pressed={active}
                  onClick={() => handleSelectLivingPhase(phase.id)}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10.5px] font-mono-num font-semibold cursor-pointer whitespace-nowrap transition-colors"
                  style={{
                    borderColor: active ? phase.accentHex : 'var(--border-hairline)',
                    backgroundColor: active ? 'var(--bg-elevated)' : 'var(--bg-canvas)',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: phase.accentHex,
                      opacity: active ? 1 : 0.55,
                    }}
                  />
                  <span>{locale === 'vi' ? phase.labelVi : phase.labelEn}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="living-autocycle-btn"
            aria-pressed={autoCycle}
            onClick={() => setAutoCycle((prev) => !prev)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono-num font-bold cursor-pointer whitespace-nowrap transition-colors"
            style={{
              borderColor: autoCycle ? 'var(--bid-color)' : 'var(--border-hairline)',
              backgroundColor: autoCycle ? 'var(--bid-soft)' : 'var(--bg-canvas)',
              color: autoCycle ? 'var(--bid-color)' : 'var(--text-muted)',
            }}
          >
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-3 h-3" aria-hidden="true">
              <path d="M13 8a5 5 0 1 1-1.46-3.54" strokeLinecap="round" />
              <path d="M13 2.5v3h-3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>
              {locale === 'vi'
                ? autoCycle
                  ? 'Tự Động: BẬT'
                  : 'Tự Động: TẮT'
                : autoCycle
                  ? 'Auto-Cycle: ON'
                  : 'Auto-Cycle: OFF'}
            </span>
          </button>

          {/* Wave 19H Opt-In Procedural Web Audio Institutional Desk Foley Toggle (Muted by default, zero emojis) */}
          <button
            type="button"
            data-testid="quant-sound-toggle-btn"
            aria-pressed={soundEnabled}
            aria-label={
              locale === 'vi'
                ? soundEnabled
                  ? 'Tắt âm thanh mô phỏng sàn giao dịch'
                  : 'Bật âm thanh mô phỏng sàn giao dịch'
                : soundEnabled
                  ? 'Mute procedural institutional quant desk audio'
                  : 'Enable procedural institutional quant desk audio'
            }
            onClick={onToggleSound}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono-num font-bold cursor-pointer whitespace-nowrap transition-colors"
            style={{
              borderColor: soundEnabled ? 'var(--accent-cyan)' : 'var(--border-hairline)',
              backgroundColor: soundEnabled ? 'var(--bg-elevated)' : 'var(--bg-canvas)',
              color: soundEnabled ? 'var(--accent-cyan)' : 'var(--text-muted)',
            }}
          >
            {soundEnabled ? (
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-3 h-3 shrink-0" aria-hidden="true">
                <path d="M2.5 6.2h2.7L8.5 3.4v9.2L5.2 9.8H2.5V6.2Z" strokeLinejoin="round" />
                <path d="M10.8 5.6a3.4 3.4 0 0 1 0 4.8M12.7 3.9a5.8 5.8 0 0 1 0 8.2" strokeLinecap="round" />
              </svg>
            ) : (
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-3 h-3 shrink-0" aria-hidden="true">
                <path d="M2.5 6.2h2.7L8.5 3.4v9.2L5.2 9.8H2.5V6.2Z" strokeLinejoin="round" />
                <path d="M11 6l3 4M14 6l-3 4" strokeLinecap="round" />
              </svg>
            )}
            <span>
              {locale === 'vi'
                ? soundEnabled
                  ? 'Âm Thanh: BẬT'
                  : 'Âm Thanh: TẮT'
                : soundEnabled
                  ? 'Sound: ON'
                  : 'Sound: OFF'}
            </span>
          </button>
        </div>

        <span
          data-testid="living-phase-headline"
          className="hidden xl:inline-flex items-center gap-1.5 text-[10px] font-mono-num whitespace-nowrap"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span
            className="px-1.5 py-0.5 rounded text-[9px] font-bold"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              color: activePhaseSpec.accentHex,
              border: `1px solid ${activePhaseSpec.accentHex}`,
            }}
          >
            {locale === 'vi' ? activePhaseSpec.badgeVi : activePhaseSpec.badgeEn}
          </span>
          <span className="hidden 2xl:inline">
            {locale === 'vi' ? activePhaseSpec.headlineVi : activePhaseSpec.headlineEn}
          </span>
        </span>
      </div>

      {/* THE SINGLE CONTINUOUS WEBGL2 HYBRID <canvas> + ZERO-LAG LIVING WORLD ACTOR OVERLAY (>=62% width, >=540px height on desktop) */}
      <div className="relative w-full h-[350px] sm:h-[450px] lg:h-[540px] select-none overflow-hidden">
        <canvas
          ref={canvasRef}
          data-testid="helios-webgl2-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="block w-full h-full cursor-crosshair touch-pan-y"
        />
        <QuantLivingOverlay
          phaseId={activityPhase}
          autoCycle={autoCycle}
          onAutoPhaseAdvance={handleAutoPhaseAdvance}
          lightingPreset={lightingPreset}
          canvasMode={canvasMode}
          isLive={isLive}
          locale={locale}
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
