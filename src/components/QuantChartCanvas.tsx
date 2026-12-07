import React, {
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { MARKETS_BY_SYMBOL, TIMEFRAMES, roundToTick } from '../data/markets';
import {
  DEFAULT_VISIBLE_BARS,
  clampViewport,
  createDefaultRiskRewardBox,
  getVisibleSliceRange,
  panViewportByBars,
  updateRiskRewardHandle,
  zoomViewportAtCursor,
} from '../engines/bookmapBattleEngine';
import { computeAllIndicators } from '../engines/indicators';
import type {
  BattleExecutionMarker,
  BookmapState,
  Candle,
  ChartDrawing,
  ChartLayerToggles,
  ChartViewport,
  DrawingTool,
  IndicatorToggles,
  MarketSymbol,
  OrderBook,
  Position,
  RestingOrder,
  RiskRewardDrawing,
  ThemeMode,
  Timeframe,
} from '../types/quant';
import {
  FibonacciToolIcon,
  HorizontalRayIcon,
  PointerToolIcon,
  ResetViewIcon,
  RiskRewardLongIcon,
  RiskRewardShortIcon,
  TrashClearIcon,
  TrendlineToolIcon,
} from './Icons';
import {
  renderQuantChart,
  type ChartGeometry,
  type OrderHitbox,
  type RiskRewardHitbox,
} from './chartRenderer';
import {
  clampFrameDelta,
  createFpsTelemetrySampler,
  formatFpsTelemetry,
  frameDamping,
  shouldRunRafLoop,
  subscribeReducedMotion,
  type FpsTelemetrySample,
} from '../utils/studioMotion';

interface QuantChartCanvasProps {
  symbol: MarketSymbol;
  candles: Candle[];
  book: OrderBook;
  bookmap: BookmapState;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  indicators: IndicatorToggles;
  onToggleIndicator: (key: keyof IndicatorToggles) => void;
  theme: ThemeMode;
  isLive?: boolean;
  resetViewSeq?: number;
  activePosition?: Position;
  restingOrders: RestingOrder[];
  battleMarkers: BattleExecutionMarker[];
  onModifyOrderPrice: (orderId: string, newPrice: number) => void;
  onCancelOrder: (orderId: string, symbol: MarketSymbol) => void;
  onExecuteRiskReward: (box: RiskRewardDrawing) => void;
}

type DragInteraction =
  | { kind: 'pan'; startX: number; initialViewport: ChartViewport }
  | { kind: 'order'; orderId: string; previewPrice: number }
  | { kind: 'rr-handle'; drawingId: string; handle: 'entry' | 'tp' | 'sl' };

export const QuantChartCanvas: React.FC<QuantChartCanvasProps> = ({
  symbol,
  candles,
  book,
  bookmap,
  timeframe,
  onTimeframeChange,
  indicators,
  onToggleIndicator,
  theme,
  isLive = true,
  resetViewSeq = 0,
  activePosition,
  restingOrders,
  battleMarkers,
  onModifyOrderPrice,
  onCancelOrder,
  onExecuteRiskReward,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [size, setSize] = useState({ width: 700, height: 470 });
  const [fpsTelemetry, setFpsTelemetry] = useState<FpsTelemetrySample>({
    fps: 60,
    frameMs: 16.7,
    paused: !isLive,
  });
  const [layers, setLayers] = useState<ChartLayerToggles>({
    heatmap: true,
    bubbles: true,
    candles: true,
  });
  const [viewport, setViewport] = useState<ChartViewport>({
    visibleBars: DEFAULT_VISIBLE_BARS,
    rightOffsetBars: 0,
  });
  const [activeTool, setActiveTool] = useState<DrawingTool>('pointer');
  const [drawingsBySymbol, setDrawingsBySymbol] = useState<
    Partial<Record<MarketSymbol, ChartDrawing[]>>
  >({});
  const [pendingAnchor, setPendingAnchor] = useState<{ bar: number; price: number } | null>(null);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number; localIdx: number } | null>(null);
  const [dragState, setDragState] = useState<DragInteraction | null>(null);
  const [hoveredOrderId, setHoveredOrderId] = useState<string | null>(null);
  const [cursorStyle, setCursorStyle] = useState<string>('crosshair');
  const [rrOverlayBoxes, setRrOverlayBoxes] = useState<RiskRewardHitbox[]>([]);

  const geometryRef = useRef<ChartGeometry | null>(null);
  const orderHitboxesRef = useRef<OrderHitbox[]>([]);
  const rrHitboxesRef = useRef<RiskRewardHitbox[]>([]);

  const cfg = MARKETS_BY_SYMBOL[symbol];
  const deferredCandles = useDeferredValue(candles);
  const bundle = useMemo(() => computeAllIndicators(deferredCandles), [deferredCandles]);
  const drawings = drawingsBySymbol[symbol] ?? [];

  const setSymbolDrawings = useCallback(
    (updater: (prev: ChartDrawing[]) => ChartDrawing[]) => {
      setDrawingsBySymbol((prev) => ({
        ...prev,
        [symbol]: updater(prev[symbol] ?? []),
      }));
    },
    [symbol],
  );

  // Reset pending draft when switching symbol or tool
  useEffect(() => {
    setPendingAnchor(null);
  }, [symbol, activeTool]);

  // Clamp viewport whenever candle count changes
  const clampedViewport = useMemo(
    () => clampViewport(viewport, candles.length),
    [viewport, candles.length],
  );
  const { startIdx, endIdx } = useMemo(
    () => getVisibleSliceRange(clampedViewport, candles.length),
    [clampedViewport, candles.length],
  );

  const isDefaultView =
    clampedViewport.visibleBars === DEFAULT_VISIBLE_BARS &&
    clampedViewport.rightOffsetBars === 0;

  const handleResetView = useCallback(() => {
    setViewport({ visibleBars: DEFAULT_VISIBLE_BARS, rightOffsetBars: 0 });
  }, []);

  useEffect(() => {
    if (resetViewSeq > 0) {
      handleResetView();
    }
  }, [resetViewSeq, handleResetView]);

  // ResizeObserver for crisp HiDPI canvas sizing
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 80) {
        setSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Non-passive native wheel listener for smooth cursor-anchored zoom
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const geom = geometryRef.current;
      const plotW = geom ? geom.plotW : rect.width;
      const cursorRatio = Math.max(0, Math.min(1, x / Math.max(1, plotW)));
      const zoomFactor = e.deltaY > 0 ? 1.14 : 0.87;
      setViewport((prev) => zoomViewportAtCursor(prev, candles.length, zoomFactor, cursorRatio));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [candles.length]);

  // Draft drawing preview while placing 2-point Trendline or Fibonacci
  const draftDrawing: ChartDrawing | null = useMemo(() => {
    if (!pendingAnchor || !hoverPos || !geometryRef.current) return null;
    const g = geometryRef.current;
    const endBar = g.xToAbsBar(hoverPos.x);
    const endPrice = roundToTick(g.yToPrice(hoverPos.y), cfg.tickSize);
    if (activeTool === 'trendline') {
      return {
        id: 'draft-tl',
        type: 'trendline',
        startBar: pendingAnchor.bar,
        startPrice: pendingAnchor.price,
        endBar,
        endPrice,
      };
    }
    if (activeTool === 'fibonacci') {
      return {
        id: 'draft-fib',
        type: 'fibonacci',
        startBar: pendingAnchor.bar,
        startPrice: pendingAnchor.price,
        endBar,
        endPrice,
      };
    }
    return null;
  }, [pendingAnchor, hoverPos, activeTool, cfg.tickSize]);

  // Reactive render snapshot ref so 60Hz/120Hz rAF renders cleanly without tearing down listeners
  const renderInputRef = useRef({
    size,
    theme,
    cfg,
    candles,
    startIdx,
    endIdx,
    bundle,
    indicators,
    layers,
    bookmap,
    book,
    activePosition,
    restingOrders,
    drawings,
    draftDrawing,
    battleMarkers,
    hoverPos,
    dragState,
    hoveredOrderId,
    isLive,
  });
  renderInputRef.current = {
    size,
    theme,
    cfg,
    candles,
    startIdx,
    endIdx,
    bundle,
    indicators,
    layers,
    bookmap,
    book,
    activePosition,
    restingOrders,
    drawings,
    draftDrawing,
    battleMarkers,
    hoverPos,
    dragState,
    hoveredOrderId,
    isLive,
  };

  const dirtyRef = useRef(true);
  const isLiveRef = useRef(isLive);
  const reducedMotionRef = useRef(false);
  const syncLoopRef = useRef<() => void>(() => {});
  const drawNowRef = useRef<() => void>(() => {});

  useEffect(() => {
    isLiveRef.current = isLive;
    dirtyRef.current = true;
    syncLoopRef.current();
  }, [isLive]);

  useEffect(() => {
    dirtyRef.current = true;
    if (!isLiveRef.current || reducedMotionRef.current) {
      drawNowRef.current();
    }
  }, [
    candles,
    startIdx,
    endIdx,
    bundle,
    indicators,
    layers,
    bookmap,
    book,
    activePosition,
    restingOrders,
    drawings,
    draftDrawing,
    battleMarkers,
    hoverPos,
    dragState,
    hoveredOrderId,
    size,
    theme,
    cfg,
  ]);

  // Primary HiDPI 60FPS / 120Hz Canvas rAF Lifecycle with visibilitychange + IntersectionObserver pause
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let rafId = 0;
    let isDisposed = false;
    let isVisible = true;
    let isBgPaused = false;
    let lastTime = performance.now();
    let smoothedHoverX: number | null = null;
    let smoothedHoverY: number | null = null;
    const fpsSampler = createFpsTelemetrySampler(500);

    const paintCanvas = (dtSec: number) => {
      const s = renderInputRef.current;
      if (s.candles.length === 0) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.floor(s.size.width * dpr);
      const targetH = Math.floor(s.size.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      let effectiveHover = s.hoverPos;
      if (s.hoverPos && dtSec > 0 && !reducedMotionRef.current) {
        const alpha = frameDamping(24, dtSec);
        smoothedHoverX =
          smoothedHoverX === null
            ? s.hoverPos.x
            : smoothedHoverX + (s.hoverPos.x - smoothedHoverX) * alpha;
        smoothedHoverY =
          smoothedHoverY === null
            ? s.hoverPos.y
            : smoothedHoverY + (s.hoverPos.y - smoothedHoverY) * alpha;
        effectiveHover = {
          x: smoothedHoverX,
          y: smoothedHoverY,
          localIdx: s.hoverPos.localIdx,
        };
      } else if (!s.hoverPos) {
        smoothedHoverX = null;
        smoothedHoverY = null;
      }

      const out = renderQuantChart({
        ctx,
        width: s.size.width,
        height: s.size.height,
        theme: s.theme,
        cfg: s.cfg,
        candles: s.candles,
        startIdx: s.startIdx,
        endIdx: s.endIdx,
        bundle: s.bundle,
        indicators: s.indicators,
        layers: s.layers,
        bookmap: s.bookmap,
        book: s.book,
        activePosition: s.activePosition,
        restingOrders: s.restingOrders,
        drawings: s.drawings,
        draftDrawing: s.draftDrawing,
        battleMarkers: s.battleMarkers,
        hoverPos: effectiveHover,
        draggingOrder:
          s.dragState?.kind === 'order'
            ? { orderId: s.dragState.orderId, previewPrice: s.dragState.previewPrice }
            : null,
        hoveredOrderId: s.hoveredOrderId,
      });

      geometryRef.current = out.geometry;
      orderHitboxesRef.current = out.orderHitboxes;
      rrHitboxesRef.current = out.rrHitboxes;
      dirtyRef.current = false;
      setRrOverlayBoxes((prev) => {
        if (
          prev.length === out.rrHitboxes.length &&
          prev.every(
            (p, i) =>
              p.drawingId === out.rrHitboxes[i].drawingId &&
              Math.abs(p.executeAnchor.x - out.rrHitboxes[i].executeAnchor.x) < 1 &&
              Math.abs(p.executeAnchor.y - out.rrHitboxes[i].executeAnchor.y) < 1,
          )
        ) {
          return prev;
        }
        return out.rrHitboxes;
      });
    };

    drawNowRef.current = () => {
      if (!isDisposed) {
        paintCanvas(0);
      }
    };

    const animate = (nowMs: number) => {
      rafId = 0;
      if (
        isDisposed ||
        !shouldRunRafLoop({
          isVisible,
          isDocumentHidden: document.hidden,
          isPaused: !isLiveRef.current || isBgPaused,
        })
      ) {
        fpsSampler.reset();
        setFpsTelemetry({ fps: 0, frameMs: 0, paused: true });
        return;
      }

      const dtSec = clampFrameDelta(nowMs, lastTime, 0.05);
      lastTime = nowMs;

      if (!reducedMotionRef.current || dirtyRef.current) {
        paintCanvas(dtSec);
      }

      const sample = fpsSampler.record(nowMs);
      if (sample) {
        setFpsTelemetry(sample);
      }

      if (
        !isDisposed &&
        shouldRunRafLoop({
          isVisible,
          isDocumentHidden: document.hidden,
          isPaused: !isLiveRef.current || isBgPaused,
        })
      ) {
        rafId = window.requestAnimationFrame(animate);
      }
    };

    const syncLoop = () => {
      if (isDisposed) return;
      if (
        shouldRunRafLoop({
          isVisible,
          isDocumentHidden: document.hidden,
          isPaused: !isLiveRef.current || isBgPaused,
        })
      ) {
        if (rafId === 0) {
          lastTime = performance.now();
          fpsSampler.reset();
          paintCanvas(0);
          rafId = window.requestAnimationFrame(animate);
        }
      } else {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        fpsSampler.reset();
        setFpsTelemetry({ fps: 0, frameMs: 0, paused: true });
        if (isVisible && !document.hidden && !isBgPaused) {
          paintCanvas(0);
        }
      }
    };
    syncLoopRef.current = syncLoop;

    const unsubReduced = subscribeReducedMotion((reduced) => {
      reducedMotionRef.current = reduced;
      dirtyRef.current = true;
      syncLoop();
    });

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
    io?.observe(container);

    const onVisibilityChange = () => {
      syncLoop();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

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
    syncLoop();

    return () => {
      isDisposed = true;
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('tvt:pause-bg-webgl', onPauseBg);
      io?.disconnect();
      unsubReduced();
    };
  }, []);

  // Hit-testing helpers
  const hitTestCancelOrder = (x: number, y: number): OrderHitbox | null => {
    for (const hb of orderHitboxesRef.current) {
      const r = hb.cancelRect;
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return hb;
    }
    return null;
  };

  const hitTestDragOrder = (x: number, y: number): OrderHitbox | null => {
    const geom = geometryRef.current;
    if (!geom || x > geom.plotW) return null;
    for (const hb of orderHitboxesRef.current) {
      const r = hb.tagRect;
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return hb;
      if (Math.abs(y - hb.y) <= 6) return hb;
    }
    return null;
  };

  const hitTestRrHandle = (
    x: number,
    y: number,
  ): { drawingId: string; handle: 'entry' | 'tp' | 'sl' } | null => {
    for (const hb of rrHitboxesRef.current) {
      if (x < hb.xLeft - 6 || x > hb.xRight + 6) continue;
      if (Math.abs(y - hb.tpY) <= 8) return { drawingId: hb.drawingId, handle: 'tp' };
      if (Math.abs(y - hb.slY) <= 8) return { drawingId: hb.drawingId, handle: 'sl' };
      if (Math.abs(y - hb.entryY) <= 8) return { drawingId: hb.drawingId, handle: 'entry' };
    }
    return null;
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const geom = geometryRef.current;
    if (!geom) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (x < 0 || x > geom.plotW || y < geom.mainTop || y > geom.mainBottom) return;

    // 1. Check resting order [x] Cancel button first
    const cancelHit = hitTestCancelOrder(x, y);
    if (cancelHit) {
      onCancelOrder(cancelHit.orderId, cancelHit.symbol);
      return;
    }

    // 2. Check R:R Box draggable handles (TP / Entry / SL)
    const rrHit = hitTestRrHandle(x, y);
    if (rrHit) {
      setDragState({ kind: 'rr-handle', drawingId: rrHit.drawingId, handle: rrHit.handle });
      setCursorStyle('ns-resize');
      return;
    }

    // 3. Check draggable Resting Limit Order line/tag
    const orderHit = hitTestDragOrder(x, y);
    if (orderHit && activeTool === 'pointer') {
      setDragState({ kind: 'order', orderId: orderHit.orderId, previewPrice: orderHit.price });
      setCursorStyle('ns-resize');
      return;
    }

    const bar = geom.xToAbsBar(x);
    const price = roundToTick(geom.yToPrice(y), cfg.tickSize);

    // 4. Drawing Tool Click Actions
    if (activeTool === 'hline') {
      setSymbolDrawings((prev) => [
        ...prev,
        { id: `HL-${Date.now()}-${prev.length}`, type: 'hline', price },
      ]);
      setActiveTool('pointer');
      return;
    }

    if (activeTool === 'rr-long' || activeTool === 'rr-short') {
      const box = createDefaultRiskRewardBox(
        activeTool === 'rr-long' ? 'long' : 'short',
        bar,
        price,
        cfg,
      );
      setSymbolDrawings((prev) => [...prev, box]);
      setActiveTool('pointer');
      return;
    }

    if (activeTool === 'trendline' || activeTool === 'fibonacci') {
      if (!pendingAnchor) {
        setPendingAnchor({ bar, price });
      } else {
        const newDrawing: ChartDrawing =
          activeTool === 'trendline'
            ? {
                id: `TL-${Date.now()}`,
                type: 'trendline',
                startBar: pendingAnchor.bar,
                startPrice: pendingAnchor.price,
                endBar: bar,
                endPrice: price,
              }
            : {
                id: `FIB-${Date.now()}`,
                type: 'fibonacci',
                startBar: pendingAnchor.bar,
                startPrice: pendingAnchor.price,
                endBar: bar,
                endPrice: price,
              };
        setSymbolDrawings((prev) => [...prev, newDrawing]);
        setPendingAnchor(null);
        setActiveTool('pointer');
      }
      return;
    }

    // 5. Default Pointer mode -> Horizontal Click-Drag Pan
    setDragState({ kind: 'pan', startX: x, initialViewport: clampedViewport });
    setCursorStyle('grabbing');
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const geom = geometryRef.current;
    if (!geom) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Active drag handling
    if (dragState) {
      if (dragState.kind === 'pan') {
        const dx = x - dragState.startX;
        const deltaBars = Math.round(dx / Math.max(3, geom.stepX));
        setViewport(panViewportByBars(dragState.initialViewport, candles.length, deltaBars));
        return;
      }
      if (dragState.kind === 'order') {
        const clampedY = Math.max(geom.mainTop + 4, Math.min(geom.mainBottom - 4, y));
        const nextPrice = roundToTick(geom.yToPrice(clampedY), cfg.tickSize);
        setDragState({ kind: 'order', orderId: dragState.orderId, previewPrice: nextPrice });
        return;
      }
      if (dragState.kind === 'rr-handle') {
        const clampedY = Math.max(geom.mainTop + 4, Math.min(geom.mainBottom - 4, y));
        const nextPrice = roundToTick(geom.yToPrice(clampedY), cfg.tickSize);
        setSymbolDrawings((prev) =>
          prev.map((d) =>
            d.id === dragState.drawingId && d.type === 'rr-box'
              ? updateRiskRewardHandle(d, dragState.handle, nextPrice, cfg.tickSize)
              : d,
          ),
        );
        return;
      }
    }

    if (x < 0 || x > geom.plotW) {
      setHoverPos(null);
      setHoveredOrderId(null);
      setCursorStyle('default');
      return;
    }

    const localIdx = Math.min(
      geom.viewCount - 1,
      Math.max(0, Math.floor(x / Math.max(1e-6, geom.stepX))),
    );
    setHoverPos({ x, y, localIdx });

    // Dynamic cursor feedback
    if (hitTestCancelOrder(x, y)) {
      setCursorStyle('pointer');
      setHoveredOrderId(hitTestCancelOrder(x, y)?.orderId ?? null);
    } else if (hitTestRrHandle(x, y)) {
      setCursorStyle('ns-resize');
      setHoveredOrderId(null);
    } else {
      const ordHit = activeTool === 'pointer' ? hitTestDragOrder(x, y) : null;
      if (ordHit) {
        setCursorStyle('ns-resize');
        setHoveredOrderId(ordHit.orderId);
      } else {
        setHoveredOrderId(null);
        setCursorStyle(activeTool === 'pointer' ? 'crosshair' : 'cell');
      }
    }
  };

  const finishDrag = useCallback(() => {
    if (!dragState) return;
    if (dragState.kind === 'order') {
      onModifyOrderPrice(dragState.orderId, dragState.previewPrice);
    }
    setDragState(null);
    setCursorStyle('crosshair');
  }, [dragState, onModifyOrderPrice]);

  const viewCandles = useMemo(() => candles.slice(startIdx, endIdx), [candles, startIdx, endIdx]);
  const activeLocalIdx =
    hoverPos !== null && hoverPos.localIdx < viewCandles.length
      ? hoverPos.localIdx
      : Math.max(0, viewCandles.length - 1);
  const activeCandle = viewCandles[activeLocalIdx];
  const activeAbsIdx = startIdx + activeLocalIdx;

  const toggleLayer = (key: keyof ChartLayerToggles) => {
    startTransition(() => {
      setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
    });
  };

  const layerChips: { key: keyof ChartLayerToggles; label: string; dotColor: string }[] = [
    { key: 'heatmap', label: 'Heatmap', dotColor: '#fbbf24' },
    { key: 'bubbles', label: 'Bubbles', dotColor: '#10b981' },
    { key: 'candles', label: 'Candles', dotColor: '#f1f5f9' },
  ];

  const indicatorChips: { key: keyof IndicatorToggles; label: string; dotColor: string }[] = [
    { key: 'ema9', label: 'EMA 9', dotColor: '#22d3ee' },
    { key: 'ema21', label: 'EMA 21', dotColor: '#f59e0b' },
    { key: 'bollinger', label: 'BB', dotColor: '#818cf8' },
    { key: 'vwap', label: 'VWAP', dotColor: '#e879f9' },
    { key: 'rsi', label: 'RSI', dotColor: '#38bdf8' },
    { key: 'macd', label: 'MACD', dotColor: '#10b981' },
  ];

  const drawingTools: { id: DrawingTool; title: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'pointer', title: 'Pointer / Pan & Drag Orders', icon: PointerToolIcon },
    { id: 'trendline', title: 'Trendline (Δ Price & %)', icon: TrendlineToolIcon },
    { id: 'hline', title: 'Horizontal S/R Level', icon: HorizontalRayIcon },
    { id: 'fibonacci', title: 'Fibonacci Retracement (7 Levels)', icon: FibonacciToolIcon },
    { id: 'rr-long', title: 'Long Risk-Reward Planner Box', icon: RiskRewardLongIcon },
    { id: 'rr-short', title: 'Short Risk-Reward Planner Box', icon: RiskRewardShortIcon },
  ];

  const toolHint =
    activeTool === 'trendline'
      ? pendingAnchor
        ? 'TRENDLINE: Click end point to lock Δ Price'
        : 'TRENDLINE: Click start point on chart'
      : activeTool === 'fibonacci'
        ? pendingAnchor
          ? 'FIBONACCI: Click swing end point (7 levels)'
          : 'FIBONACCI: Click swing high / low start point'
        : activeTool === 'hline'
          ? 'S/R RAY: Click any price level to place'
          : activeTool === 'rr-long'
            ? 'LONG R:R: Click entry price to drop interactive TP/SL box'
            : activeTool === 'rr-short'
              ? 'SHORT R:R: Click entry price to drop interactive TP/SL box'
              : null;

  return (
    <div className="panel-card rounded-lg flex flex-col min-w-0 overflow-hidden h-full">
      {/* Top Pro Toolbar: Timeframes + Bookmap Layer Toggles + Technical Indicators */}
      <div
        className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 border-b"
        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}
      >
        <div className="flex items-center gap-0.5">
          {TIMEFRAMES.map((tf) => {
            const active = tf === timeframe;
            return (
              <button
                key={tf}
                type="button"
                data-testid={`tf-btn-${tf}`}
                onClick={() => startTransition(() => onTimeframeChange(tf))}
                className="px-1.5 py-0.5 text-[10.5px] font-mono-num font-semibold rounded transition-colors cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--accent-amber)' : 'transparent',
                  color: active ? '#06080d' : 'var(--text-secondary)',
                }}
              >
                {tf}
              </button>
            );
          })}
        </div>

        {/* Bookmap Microstructure Layers + Technical Overlays */}
        <div className="flex flex-wrap items-center gap-1">
          {layerChips.map((chip) => {
            const on = layers[chip.key];
            return (
              <button
                key={chip.key}
                type="button"
                data-testid={`layer-toggle-${chip.key}`}
                onClick={() => toggleLayer(chip.key)}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono-num font-semibold rounded border transition-all cursor-pointer"
                style={{
                  borderColor: on ? chip.dotColor : 'var(--border-hairline)',
                  backgroundColor: on ? 'rgba(251, 191, 36, 0.1)' : 'transparent',
                  color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: chip.dotColor, opacity: on ? 1 : 0.35 }}
                />
                {chip.label}
              </button>
            );
          })}

          <span
            className="hidden sm:inline-block w-px h-3.5 mx-0.5"
            style={{ backgroundColor: 'var(--border-strong)' }}
          />

          {indicatorChips.map((chip) => {
            const on = indicators[chip.key];
            return (
              <button
                key={chip.key}
                type="button"
                data-testid={`ind-toggle-${chip.key}`}
                onClick={() => startTransition(() => onToggleIndicator(chip.key))}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono-num font-medium rounded border transition-all cursor-pointer"
                style={{
                  borderColor: on ? chip.dotColor : 'var(--border-hairline)',
                  backgroundColor: on ? 'var(--bg-elevated)' : 'transparent',
                  color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: chip.dotColor, opacity: on ? 1 : 0.35 }}
                />
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* OHLCV + Bookmap Liquidity Telemetry HUD */}
      {activeCandle && (
        <div
          className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-0.5 px-2.5 py-1 text-[10.5px] font-mono-num border-b"
          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
              {symbol}
            </span>
            <span style={{ color: 'var(--text-muted)' }}>
              O <strong style={{ color: 'var(--text-primary)' }}>{activeCandle.open.toFixed(cfg.priceDecimals)}</strong>
            </span>
            <span style={{ color: 'var(--text-muted)' }}>
              H <strong style={{ color: 'var(--bid-color)' }}>{activeCandle.high.toFixed(cfg.priceDecimals)}</strong>
            </span>
            <span style={{ color: 'var(--text-muted)' }}>
              L <strong style={{ color: 'var(--ask-color)' }}>{activeCandle.low.toFixed(cfg.priceDecimals)}</strong>
            </span>
            <span style={{ color: 'var(--text-muted)' }}>
              C{' '}
              <strong
                style={{
                  color: activeCandle.close >= activeCandle.open ? 'var(--bid-color)' : 'var(--ask-color)',
                }}
              >
                {activeCandle.close.toFixed(cfg.priceDecimals)}
              </strong>
            </span>
            {indicators.ema9 && bundle.ema9[activeAbsIdx] !== null && bundle.ema9[activeAbsIdx] !== undefined && (
              <span style={{ color: 'var(--accent-cyan)' }}>
                E9 {(bundle.ema9[activeAbsIdx] as number).toFixed(cfg.priceDecimals)}
              </span>
            )}
            {indicators.vwap && bundle.vwap[activeAbsIdx] !== undefined && (
              <span style={{ color: 'var(--accent-magenta)' }}>
                VWAP {bundle.vwap[activeAbsIdx].toFixed(cfg.priceDecimals)}
              </span>
            )}
          </div>

          {/* Bookmap Live Whale & Spoof Telemetry + Live FPS Pill + Viewport Zoom Status */}
          <div className="flex flex-wrap items-center gap-2 text-[10px]">
            <span
              data-testid="stage-fps-pill"
              className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded border font-semibold"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-canvas)',
                color: fpsTelemetry.paused ? 'var(--text-muted)' : 'var(--bid-color)',
              }}
              title="Live Canvas frame telemetry"
            >
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{
                  backgroundColor: fpsTelemetry.paused ? 'var(--text-muted)' : 'var(--bid-color)',
                }}
              />
              {formatFpsTelemetry(fpsTelemetry)}
            </span>
            <span
              className="px-1.5 py-0.5 rounded font-semibold"
              style={{ backgroundColor: 'rgba(251, 191, 36, 0.14)', color: '#fbbf24' }}
              data-testid="bookmap-whale-badge"
            >
              WALLS {bookmap.whaleWallCount}
            </span>
            {bookmap.spoofPulls.length > 0 && (
              <span
                className="px-1.5 py-0.5 rounded font-semibold"
                style={{ backgroundColor: 'rgba(244, 63, 94, 0.14)', color: '#fbbf24' }}
                data-testid="bookmap-spoof-badge"
              >
                SPOOF {bookmap.spoofPulls.length}
              </span>
            )}
            <span style={{ color: 'var(--text-muted)' }} data-testid="chart-zoom-status">
              {clampedViewport.visibleBars}b
              {clampedViewport.rightOffsetBars > 0 ? ` · -${clampedViewport.rightOffsetBars}b` : ' · LIVE'}
            </span>
            {!isDefaultView && (
              <button
                type="button"
                data-testid="reset-view-inline-btn"
                onClick={handleResetView}
                className="px-1.5 py-0.5 rounded border text-[9.5px] font-semibold cursor-pointer hover:brightness-125"
                style={{
                  borderColor: 'var(--accent-cyan)',
                  color: 'var(--accent-cyan)',
                  backgroundColor: 'var(--bg-canvas)',
                }}
              >
                Reset
              </button>
            )}
          </div>
        </div>
      )}

      {/* Stage Frame: Slim 36px Left Drawing Toolstrip + HiDPI Interactive Canvas */}
      <div className="relative flex flex-1 min-h-[360px] sm:min-h-[420px] lg:min-h-[495px] min-w-0">
        {/* Slim 36px Institutional Vertical Drawing Toolbar */}
        <div
          className="w-9 shrink-0 border-r flex flex-col items-center py-1.5 gap-1 z-10"
          style={{
            borderColor: 'var(--border-hairline)',
            backgroundColor: 'var(--bg-subtle)',
          }}
          aria-label="Chart Drawing Tools"
        >
          {drawingTools.map((tool) => {
            const Icon = tool.icon;
            const active = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                data-testid={`tool-${tool.id}`}
                title={tool.title}
                aria-label={tool.title}
                onClick={() => setActiveTool(tool.id)}
                className="w-7 h-7 rounded flex items-center justify-center transition-all cursor-pointer"
                style={{
                  backgroundColor: active ? 'rgba(34, 211, 238, 0.18)' : 'transparent',
                  color: active ? '#22d3ee' : 'var(--text-secondary)',
                  border: active ? '1px solid #22d3ee' : '1px solid transparent',
                }}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            );
          })}

          <div
            className="w-5 h-px my-0.5"
            style={{ backgroundColor: 'var(--border-strong)' }}
          />

          <button
            type="button"
            data-testid="chart-reset-view"
            title="Reset Zoom & Snap to Live Edge (Double-Click Canvas)"
            aria-label="Reset View"
            onClick={handleResetView}
            className="w-7 h-7 rounded flex items-center justify-center transition-all cursor-pointer hover:brightness-125"
            style={{
              color: isDefaultView ? 'var(--text-muted)' : 'var(--accent-cyan)',
              backgroundColor: 'transparent',
            }}
          >
            <ResetViewIcon className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            data-testid="tool-clear"
            title={`Clear Drawings (${drawings.length})`}
            aria-label="Clear Drawings"
            onClick={() => {
              setSymbolDrawings(() => []);
              setPendingAnchor(null);
            }}
            className="w-7 h-7 rounded flex items-center justify-center transition-all cursor-pointer hover:brightness-125"
            style={{
              color: drawings.length > 0 ? 'var(--ask-color)' : 'var(--text-muted)',
              backgroundColor: 'transparent',
            }}
          >
            <TrashClearIcon className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* HiDPI Canvas Host */}
        <div
          ref={containerRef}
          className="relative flex-1 min-w-0 select-none overflow-hidden"
        >
          <canvas
            ref={canvasRef}
            data-testid="quant-chart-canvas"
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={finishDrag}
            onMouseLeave={() => {
              finishDrag();
              setHoverPos(null);
              setHoveredOrderId(null);
            }}
            onDoubleClick={handleResetView}
            className="block w-full h-full"
            style={{ cursor: cursorStyle }}
          />

          {/* Compact Tool Guidance Pill */}
          {toolHint && (
            <div
              data-testid="drawing-tool-hint"
              className="pointer-events-none absolute top-2 left-2 px-2.5 py-1 rounded text-[10px] font-mono-num font-semibold border"
              style={{
                backgroundColor: 'rgba(6, 12, 24, 0.9)',
                borderColor: '#22d3ee',
                color: '#22d3ee',
              }}
            >
              {toolHint}
            </div>
          )}

          {/* 1-Click Floating "Execute R:R Order" Buttons anchored beside active Risk-Reward Boxes */}
          {rrOverlayBoxes.map((hb) => (
            <button
              key={`exec-${hb.drawingId}`}
              type="button"
              data-testid={`execute-rr-btn-${hb.box.side}`}
              onClick={() => onExecuteRiskReward(hb.box)}
              className="absolute z-10 px-2 py-1 rounded text-[10px] font-mono-num font-bold shadow-lg border cursor-pointer transition-all hover:brightness-115 active:scale-95"
              style={{
                left: `${Math.max(8, hb.executeAnchor.x)}px`,
                top: `${Math.max(8, hb.executeAnchor.y)}px`,
                backgroundColor: hb.box.side === 'long' ? '#059669' : '#e11d48',
                borderColor: hb.box.side === 'long' ? '#34d399' : '#fb7185',
                color: '#ffffff',
              }}
            >
              Execute R:R {hb.box.side === 'long' ? 'Long' : 'Short'}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
