import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MARKETS_BY_SYMBOL, TIMEFRAMES } from '../data/markets';
import { computeAllIndicators } from '../engines/indicators';
import type {
  Candle,
  IndicatorToggles,
  MarketSymbol,
  ThemeMode,
  Timeframe,
} from '../types/quant';

interface QuantChartCanvasProps {
  symbol: MarketSymbol;
  candles: Candle[];
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  indicators: IndicatorToggles;
  onToggleIndicator: (key: keyof IndicatorToggles) => void;
  theme: ThemeMode;
  visibleBars?: number;
}

export const QuantChartCanvas: React.FC<QuantChartCanvasProps> = ({
  symbol,
  candles,
  timeframe,
  onTimeframeChange,
  indicators,
  onToggleIndicator,
  theme,
  visibleBars = 88,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 760, height: 420 });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);

  const cfg = MARKETS_BY_SYMBOL[symbol];

  const bundle = useMemo(() => computeAllIndicators(candles), [candles]);

  const sliceStart = Math.max(0, candles.length - visibleBars);
  const viewCandles = useMemo(() => candles.slice(sliceStart), [candles, sliceStart]);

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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || viewCandles.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const W = size.width;
    const H = size.height;
    const isDark = theme === 'dark';

    const palette = {
      bg: isDark ? '#080c14' : '#ffffff',
      grid: isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.07)',
      divider: isDark ? '#1c2638' : '#d4dde9',
      axisText: isDark ? '#94a3b8' : '#475569',
      up: isDark ? '#10b981' : '#059669',
      down: isDark ? '#f43f5e' : '#e11d48',
      upVol: isDark ? 'rgba(16, 185, 129, 0.24)' : 'rgba(5, 150, 105, 0.22)',
      downVol: isDark ? 'rgba(244, 63, 94, 0.24)' : 'rgba(225, 29, 72, 0.22)',
      ema9: isDark ? '#22d3ee' : '#0891b2',
      ema21: isDark ? '#f59e0b' : '#d97706',
      bbStroke: isDark ? 'rgba(129, 140, 248, 0.72)' : 'rgba(79, 70, 229, 0.65)',
      bbFill: isDark ? 'rgba(129, 140, 248, 0.09)' : 'rgba(79, 70, 229, 0.08)',
      vwap: isDark ? '#e879f9' : '#c026d3',
      rsiLine: isDark ? '#38bdf8' : '#0284c7',
      rsiZone: isDark ? 'rgba(56, 189, 248, 0.07)' : 'rgba(2, 132, 199, 0.06)',
      macdLine: isDark ? '#22d3ee' : '#0891b2',
      macdSig: isDark ? '#f59e0b' : '#d97706',
      crosshair: isDark ? 'rgba(241, 245, 249, 0.32)' : 'rgba(15, 23, 42, 0.3)',
      tagBg: isDark ? '#1e293b' : '#0f172a',
      tagText: '#f8fafc',
    };

    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, W, H);

    const rightAxisW = Math.min(76, Math.max(58, W * 0.1));
    const plotW = Math.max(60, W - rightAxisW);
    const topPad = 14;
    const bottomAxisH = 22;
    const usableH = H - topPad - bottomAxisH;

    const subPaneCount = (indicators.rsi ? 1 : 0) + (indicators.macd ? 1 : 0);
    const subPaneH = subPaneCount > 0 ? Math.max(58, Math.floor(usableH * (subPaneCount === 2 ? 0.19 : 0.23))) : 0;
    const mainH = Math.max(120, usableH - subPaneCount * subPaneH);
    const mainTop = topPad;
    const mainBottom = mainTop + mainH;

    // Determine price range across visible candles & active overlays
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    let maxVol = 0;

    for (let i = 0; i < viewCandles.length; i++) {
      const c = viewCandles[i];
      const absIdx = sliceStart + i;
      minPrice = Math.min(minPrice, c.low);
      maxPrice = Math.max(maxPrice, c.high);
      maxVol = Math.max(maxVol, c.volume);
      if (indicators.bollinger) {
        const up = bundle.bollinger.upper[absIdx];
        const lo = bundle.bollinger.lower[absIdx];
        if (up !== null) maxPrice = Math.max(maxPrice, up);
        if (lo !== null) minPrice = Math.min(minPrice, lo);
      }
      if (indicators.vwap) {
        const v = bundle.vwap[absIdx];
        minPrice = Math.min(minPrice, v);
        maxPrice = Math.max(maxPrice, v);
      }
    }

    if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice) || maxPrice <= minPrice) {
      minPrice = cfg.basePrice * 0.98;
      maxPrice = cfg.basePrice * 1.02;
    }

    const padSpan = (maxPrice - minPrice) * 0.08;
    const pMin = minPrice - padSpan;
    const pMax = maxPrice + padSpan;
    const pRange = Math.max(1e-9, pMax - pMin);

    const priceAreaH = mainH * 0.82;
    const priceToY = (p: number) => mainTop + ((pMax - p) / pRange) * priceAreaH;
    const stepX = plotW / viewCandles.length;
    const idxToX = (i: number) => (i + 0.5) * stepX;

    // 1. Horizontal price gridlines & right-axis labels
    const gridRows = 5;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    for (let r = 0; r <= gridRows; r++) {
      const y = mainTop + (r / gridRows) * priceAreaH;
      const pVal = pMax - (r / gridRows) * pRange;
      ctx.strokeStyle = palette.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(plotW, Math.round(y) + 0.5);
      ctx.stroke();

      ctx.fillStyle = palette.axisText;
      ctx.fillText(pVal.toFixed(cfg.priceDecimals), plotW + 6, y);
    }

    // Vertical time gridlines (avoid left/right edge text clipping)
    const vSteps = Math.min(6, Math.max(3, Math.floor(plotW / 115)));
    const stride = Math.max(1, Math.floor(viewCandles.length / vSteps));
    const startI = Math.max(2, Math.floor(stride / 2));
    for (let i = startI; i < viewCandles.length; i += stride) {
      const x = Math.round(idxToX(i)) + 0.5;
      if (x < 26 || x > plotW - 26) continue;
      ctx.strokeStyle = palette.grid;
      ctx.beginPath();
      ctx.moveTo(x, mainTop);
      ctx.lineTo(x, H - bottomAxisH);
      ctx.stroke();

      const d = new Date(viewCandles[i].time * 1000);
      const label = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
      ctx.fillStyle = palette.axisText;
      ctx.textAlign = 'center';
      ctx.fillText(label, x, H - 10);
    }
    ctx.textAlign = 'left';

    // Right axis vertical divider
    ctx.strokeStyle = palette.divider;
    ctx.beginPath();
    ctx.moveTo(Math.round(plotW) + 0.5, 0);
    ctx.lineTo(Math.round(plotW) + 0.5, H - bottomAxisH);
    ctx.stroke();

    // 2. Volume Histogram along bottom 18% of main pane
    const volH = mainH * 0.16;
    const barW = Math.max(1.5, Math.min(9, stepX * 0.68));
    for (let i = 0; i < viewCandles.length; i++) {
      const c = viewCandles[i];
      const h = maxVol > 0 ? (c.volume / maxVol) * volH : 0;
      const x = idxToX(i) - barW / 2;
      ctx.fillStyle = c.close >= c.open ? palette.upVol : palette.downVol;
      ctx.fillRect(x, mainBottom - h, barW, h);
    }

    // 3. Bollinger Bands shaded envelope + lines
    if (indicators.bollinger) {
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < viewCandles.length; i++) {
        const up = bundle.bollinger.upper[sliceStart + i];
        if (up !== null) {
          const x = idxToX(i);
          const y = priceToY(up);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
      }
      for (let i = viewCandles.length - 1; i >= 0; i--) {
        const lo = bundle.bollinger.lower[sliceStart + i];
        if (lo !== null) {
          ctx.lineTo(idxToX(i), priceToY(lo));
        }
      }
      if (started) {
        ctx.closePath();
        ctx.fillStyle = palette.bbFill;
        ctx.fill();
      }
      drawSeriesLine(ctx, bundle.bollinger.upper, sliceStart, viewCandles.length, idxToX, priceToY, palette.bbStroke, 1);
      drawSeriesLine(ctx, bundle.bollinger.lower, sliceStart, viewCandles.length, idxToX, priceToY, palette.bbStroke, 1);
      drawSeriesLine(ctx, bundle.bollinger.middle, sliceStart, viewCandles.length, idxToX, priceToY, palette.bbStroke, 0.9, [3, 3]);
    }

    // 4. Candlesticks
    for (let i = 0; i < viewCandles.length; i++) {
      const c = viewCandles[i];
      const x = idxToX(i);
      const isUp = c.close >= c.open;
      const color = isUp ? palette.up : palette.down;

      const yHigh = priceToY(c.high);
      const yLow = priceToY(c.low);
      const yOpen = priceToY(c.open);
      const yClose = priceToY(c.close);

      // Wick
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, yHigh);
      ctx.lineTo(Math.round(x) + 0.5, yLow);
      ctx.stroke();

      // Body
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(x - barW / 2, bodyTop, barW, bodyH);
    }

    // 5. Overlay lines: EMA 9, EMA 21, Session VWAP
    if (indicators.ema9) {
      drawSeriesLine(ctx, bundle.ema9, sliceStart, viewCandles.length, idxToX, priceToY, palette.ema9, 1.4);
    }
    if (indicators.ema21) {
      drawSeriesLine(ctx, bundle.ema21, sliceStart, viewCandles.length, idxToX, priceToY, palette.ema21, 1.4);
    }
    if (indicators.vwap) {
      drawSeriesLine(ctx, bundle.vwap, sliceStart, viewCandles.length, idxToX, priceToY, palette.vwap, 1.35, [5, 3]);
    }

    // Live Last Price line + right-axis badge
    const lastC = viewCandles[viewCandles.length - 1];
    const lastY = priceToY(lastC.close);
    const lastColor = lastC.close >= lastC.open ? palette.up : palette.down;
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = lastColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, lastY);
    ctx.lineTo(plotW, lastY);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = lastColor;
    ctx.fillRect(plotW + 1, lastY - 9, rightAxisW - 2, 18);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.fillText(lastC.close.toFixed(cfg.priceDecimals), plotW + 5, lastY);

    // 6. Sub-Panes (RSI 14 & MACD 12,26,9)
    let cursorTop = mainBottom;

    if (indicators.rsi) {
      const pTop = cursorTop;
      const pBot = pTop + subPaneH;
      const rsiToY = (v: number) => pTop + 10 + ((100 - v) / 100) * (subPaneH - 18);

      ctx.strokeStyle = palette.divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, pTop + 0.5);
      ctx.lineTo(W, pTop + 0.5);
      ctx.stroke();

      // 70 / 30 shaded band
      const y70 = rsiToY(70);
      const y30 = rsiToY(30);
      ctx.fillStyle = palette.rsiZone;
      ctx.fillRect(0, y70, plotW, y30 - y70);

      ctx.save();
      ctx.setLineDash([2, 3]);
      ctx.strokeStyle = palette.divider;
      ctx.beginPath();
      ctx.moveTo(0, y70);
      ctx.lineTo(plotW, y70);
      ctx.moveTo(0, y30);
      ctx.lineTo(plotW, y30);
      ctx.stroke();
      ctx.restore();

      drawSeriesLine(ctx, bundle.rsi, sliceStart, viewCandles.length, idxToX, rsiToY, palette.rsiLine, 1.35);

      ctx.fillStyle = palette.axisText;
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.fillText('70', plotW + 6, y70);
      ctx.fillText('30', plotW + 6, y30);
      ctx.fillStyle = palette.rsiLine;
      ctx.fillText('RSI(14)', 8, pTop + 10);

      cursorTop = pBot;
    }

    if (indicators.macd) {
      const pTop = cursorTop;
      const pBot = pTop + subPaneH;

      ctx.strokeStyle = palette.divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, pTop + 0.5);
      ctx.lineTo(W, pTop + 0.5);
      ctx.stroke();

      let maxAbs = 1e-6;
      for (let i = 0; i < viewCandles.length; i++) {
        const idx = sliceStart + i;
        const m = bundle.macd.macdLine[idx];
        const s = bundle.macd.signalLine[idx];
        const h = bundle.macd.histogram[idx];
        if (m !== null) maxAbs = Math.max(maxAbs, Math.abs(m));
        if (s !== null) maxAbs = Math.max(maxAbs, Math.abs(s));
        if (h !== null) maxAbs = Math.max(maxAbs, Math.abs(h));
      }
      const midY = pTop + subPaneH / 2;
      const halfSpan = (subPaneH - 18) / 2;
      const macdToY = (v: number) => midY - (v / (maxAbs * 1.15)) * halfSpan;

      // Zero line
      ctx.strokeStyle = palette.grid;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(plotW, midY);
      ctx.stroke();

      // Histogram bars
      for (let i = 0; i < viewCandles.length; i++) {
        const h = bundle.macd.histogram[sliceStart + i];
        if (h === null) continue;
        const x = idxToX(i) - barW / 2;
        const y = macdToY(h);
        ctx.fillStyle = h >= 0 ? palette.upVol : palette.downVol;
        ctx.fillRect(x, Math.min(midY, y), barW, Math.max(1, Math.abs(y - midY)));
      }

      drawSeriesLine(ctx, bundle.macd.macdLine, sliceStart, viewCandles.length, idxToX, macdToY, palette.macdLine, 1.25);
      drawSeriesLine(ctx, bundle.macd.signalLine, sliceStart, viewCandles.length, idxToX, macdToY, palette.macdSig, 1.2);

      ctx.fillStyle = palette.macdLine;
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.fillText('MACD(12,26,9)', 8, pTop + 10);
      ctx.fillStyle = palette.axisText;
      ctx.fillText('0.0', plotW + 6, midY);

      cursorTop = pBot;
    }

    // 7. Interactive Crosshair
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < viewCandles.length) {
      const cx = Math.round(idxToX(hoverIdx)) + 0.5;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = palette.crosshair;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, mainTop);
      ctx.lineTo(cx, H - bottomAxisH);
      if (hoverY !== null && hoverY >= mainTop && hoverY <= mainBottom) {
        ctx.moveTo(0, Math.round(hoverY) + 0.5);
        ctx.lineTo(plotW, Math.round(hoverY) + 0.5);
      }
      ctx.stroke();
      ctx.restore();

      if (hoverY !== null && hoverY >= mainTop && hoverY <= mainTop + priceAreaH) {
        const hoverPrice = pMax - ((hoverY - mainTop) / priceAreaH) * pRange;
        ctx.fillStyle = palette.tagBg;
        ctx.fillRect(plotW + 1, hoverY - 9, rightAxisW - 2, 18);
        ctx.fillStyle = palette.tagText;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(hoverPrice.toFixed(cfg.priceDecimals), plotW + 5, hoverY);
      }
    }
  }, [viewCandles, sliceStart, bundle, indicators, size, theme, hoverIdx, hoverY, cfg]);

  const activeLocalIdx = hoverIdx !== null && hoverIdx < viewCandles.length ? hoverIdx : viewCandles.length - 1;
  const activeCandle = viewCandles[activeLocalIdx];
  const activeAbsIdx = sliceStart + activeLocalIdx;

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const rightAxisW = Math.min(76, Math.max(58, size.width * 0.1));
    const plotW = Math.max(60, size.width - rightAxisW);
    if (x < 0 || x > plotW) {
      setHoverIdx(null);
      setHoverY(null);
      return;
    }
    const idx = Math.min(viewCandles.length - 1, Math.max(0, Math.floor((x / plotW) * viewCandles.length)));
    setHoverIdx(idx);
    setHoverY(y);
  };

  const indicatorChips: { key: keyof IndicatorToggles; label: string; dotColor: string }[] = [
    { key: 'ema9', label: 'EMA 9', dotColor: '#22d3ee' },
    { key: 'ema21', label: 'EMA 21', dotColor: '#f59e0b' },
    { key: 'bollinger', label: 'BB(20,2)', dotColor: '#818cf8' },
    { key: 'vwap', label: 'VWAP', dotColor: '#e879f9' },
    { key: 'rsi', label: 'RSI(14)', dotColor: '#38bdf8' },
    { key: 'macd', label: 'MACD', dotColor: '#10b981' },
  ];

  return (
    <div className="panel-card rounded-lg flex flex-col min-w-0 overflow-hidden h-full">
      {/* Toolbar: Timeframes + Indicator Toggles */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b"
        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}
      >
        <div className="flex items-center gap-1">
          {TIMEFRAMES.map((tf) => {
            const active = tf === timeframe;
            return (
              <button
                key={tf}
                type="button"
                data-testid={`tf-btn-${tf}`}
                onClick={() => onTimeframeChange(tf)}
                className="px-2 py-0.5 text-[11px] font-mono-num font-semibold rounded transition-colors cursor-pointer"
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

        <div className="flex flex-wrap items-center gap-1">
          {indicatorChips.map((chip) => {
            const on = indicators[chip.key];
            return (
              <button
                key={chip.key}
                type="button"
                data-testid={`ind-toggle-${chip.key}`}
                onClick={() => onToggleIndicator(chip.key)}
                className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono-num font-medium rounded border transition-all cursor-pointer"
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

      {/* OHLCV + Indicator Live HUD */}
      {activeCandle && (
        <div
          className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1 text-[11px] font-mono-num border-b"
          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
        >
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
          <span style={{ color: 'var(--text-muted)' }}>
            V <strong style={{ color: 'var(--text-secondary)' }}>{activeCandle.volume.toFixed(cfg.qtyDecimals)}</strong>
          </span>
          {indicators.ema9 && bundle.ema9[activeAbsIdx] !== null && (
            <span style={{ color: 'var(--accent-cyan)' }}>
              E9 {(bundle.ema9[activeAbsIdx] as number).toFixed(cfg.priceDecimals)}
            </span>
          )}
          {indicators.ema21 && bundle.ema21[activeAbsIdx] !== null && (
            <span style={{ color: 'var(--accent-amber)' }}>
              E21 {(bundle.ema21[activeAbsIdx] as number).toFixed(cfg.priceDecimals)}
            </span>
          )}
          {indicators.vwap && (
            <span style={{ color: 'var(--accent-magenta)' }}>
              VWAP {bundle.vwap[activeAbsIdx].toFixed(cfg.priceDecimals)}
            </span>
          )}
          {indicators.rsi && bundle.rsi[activeAbsIdx] !== null && (
            <span style={{ color: 'var(--accent-cyan)' }}>
              RSI {(bundle.rsi[activeAbsIdx] as number).toFixed(1)}
            </span>
          )}
        </div>
      )}

      {/* HiDPI Canvas Host */}
      <div
        ref={containerRef}
        className="relative w-full flex-1 min-h-[320px] sm:min-h-[380px] lg:min-h-[470px] select-none"
      >
        <canvas
          ref={canvasRef}
          data-testid="quant-chart-canvas"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => {
            setHoverIdx(null);
            setHoverY(null);
          }}
          className="block w-full h-full cursor-crosshair"
        />
      </div>
    </div>
  );
};

function drawSeriesLine(
  ctx: CanvasRenderingContext2D,
  series: (number | null)[],
  sliceStart: number,
  count: number,
  idxToX: (i: number) => number,
  valToY: (v: number) => number,
  strokeStyle: string,
  lineWidth: number,
  dash?: number[],
): void {
  ctx.save();
  if (dash) ctx.setLineDash(dash);
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  let started = false;
  for (let i = 0; i < count; i++) {
    const val = series[sliceStart + i];
    if (val === null || !Number.isFinite(val)) {
      started = false;
      continue;
    }
    const x = idxToX(i);
    const y = valToY(val);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
  ctx.restore();
}
