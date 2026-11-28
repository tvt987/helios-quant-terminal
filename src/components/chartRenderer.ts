import {
  computeFibonacciLevels,
  computeRiskRewardMetrics,
  computeTrendlineDelta,
} from '../engines/bookmapBattleEngine';
import type {
  BattleExecutionMarker,
  BookmapState,
  Candle,
  ChartDrawing,
  ChartLayerToggles,
  IndicatorBundle,
  IndicatorToggles,
  MarketConfig,
  OrderBook,
  Position,
  RestingOrder,
  RiskRewardDrawing,
  ThemeMode,
} from '../types/quant';

export interface ChartGeometry {
  W: number;
  H: number;
  plotW: number;
  rightAxisW: number;
  mainTop: number;
  mainBottom: number;
  priceAreaH: number;
  bottomAxisH: number;
  pMin: number;
  pMax: number;
  pRange: number;
  stepX: number;
  startIdx: number;
  viewCount: number;
  priceToY: (p: number) => number;
  yToPrice: (y: number) => number;
  idxToX: (localIdx: number) => number;
  xToAbsBar: (x: number) => number;
}

export interface OrderHitbox {
  orderId: string;
  symbol: RestingOrder['symbol'];
  side: RestingOrder['side'];
  price: number;
  y: number;
  tagRect: { x: number; y: number; w: number; h: number };
  cancelRect: { x: number; y: number; w: number; h: number };
}

export interface RiskRewardHitbox {
  drawingId: string;
  box: RiskRewardDrawing;
  xLeft: number;
  xRight: number;
  entryY: number;
  tpY: number;
  slY: number;
  topY: number;
  bottomY: number;
  executeAnchor: { x: number; y: number };
}

export interface RenderChartParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  theme: ThemeMode;
  cfg: MarketConfig;
  candles: Candle[];
  startIdx: number;
  endIdx: number;
  bundle: IndicatorBundle;
  indicators: IndicatorToggles;
  layers: ChartLayerToggles;
  bookmap: BookmapState;
  book: OrderBook;
  activePosition?: Position;
  restingOrders: RestingOrder[];
  drawings: ChartDrawing[];
  draftDrawing: ChartDrawing | null;
  battleMarkers: BattleExecutionMarker[];
  hoverPos: { x: number; y: number; localIdx: number } | null;
  draggingOrder: { orderId: string; previewPrice: number } | null;
  hoveredOrderId: string | null;
}

export interface RenderChartOutput {
  geometry: ChartGeometry;
  orderHitboxes: OrderHitbox[];
  rrHitboxes: RiskRewardHitbox[];
}

function getThermalColor(
  intensity: number,
  side: 'bid' | 'ask' | 'neutral',
  isWhaleWall: boolean,
  isDark: boolean,
): { fill: string; filament?: string } {
  const t = Math.max(0, Math.min(1, intensity));
  if (isDark) {
    if (isWhaleWall) {
      // Silky Bookmap luminous amber/gold whale wall halo + hot-gold filament
      const alpha = Math.min(0.66, 0.28 + t * 0.34);
      return {
        fill: `rgba(245, 158, 11, ${alpha.toFixed(3)})`,
        filament: `rgba(254, 240, 138, ${Math.min(0.92, 0.58 + t * 0.34).toFixed(3)})`,
      };
    }
    if (t < 0.24) {
      return { fill: `rgba(15, 34, 78, ${(0.16 + t * 1.05).toFixed(3)})` };
    }
    if (t < 0.56) {
      const k = (t - 0.24) / 0.32;
      if (side === 'bid') {
        return {
          fill: `rgba(${Math.round(14 + k * 20)}, ${Math.round(92 + k * 102)}, ${Math.round(168 + k * 64)}, ${(0.24 + k * 0.14).toFixed(3)})`,
        };
      }
      return {
        fill: `rgba(${Math.round(58 + k * 64)}, ${Math.round(52 + k * 40)}, ${Math.round(176 + k * 54)}, ${(0.24 + k * 0.14).toFixed(3)})`,
      };
    }
    const k = (t - 0.56) / 0.44;
    if (side === 'bid') {
      return {
        fill: `rgba(${Math.round(34 + k * 95)}, ${Math.round(194 - k * 35)}, ${Math.round(232 - k * 55)}, ${(0.34 + k * 0.14).toFixed(3)})`,
      };
    }
    return {
      fill: `rgba(${Math.round(126 + k * 88)}, ${Math.round(92 + k * 48)}, ${Math.round(236 - k * 120)}, ${(0.34 + k * 0.14).toFixed(3)})`,
    };
  }

  // Light Mode thermal palette
  if (isWhaleWall) {
    return {
      fill: `rgba(217, 119, 6, ${(0.24 + t * 0.28).toFixed(3)})`,
      filament: `rgba(180, 83, 9, 0.68)`,
    };
  }
  if (t < 0.35) {
    return { fill: `rgba(59, 130, 246, ${(0.05 + t * 0.16).toFixed(3)})` };
  }
  return {
    fill:
      side === 'bid'
        ? `rgba(8, 145, 178, ${(0.12 + t * 0.16).toFixed(3)})`
        : `rgba(124, 58, 237, ${(0.12 + t * 0.16).toFixed(3)})`,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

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
    if (val === null || val === undefined || !Number.isFinite(val)) {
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

export function renderQuantChart(params: RenderChartParams): RenderChartOutput {
  const {
    ctx,
    width: W,
    height: H,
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
    draggingOrder,
    hoveredOrderId,
  } = params;

  const isDark = theme === 'dark';
  const viewCandles = candles.slice(startIdx, endIdx);
  const viewCount = Math.max(1, viewCandles.length);

  const palette = {
    bg: isDark ? '#050811' : '#f8fafc',
    grid: isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.07)',
    divider: isDark ? '#1e293b' : '#cbd5e1',
    axisText: isDark ? '#94a3b8' : '#475569',
    up: isDark ? '#10b981' : '#059669',
    down: isDark ? '#f43f5e' : '#e11d48',
    upVol: isDark ? 'rgba(16, 185, 129, 0.25)' : 'rgba(5, 150, 105, 0.22)',
    downVol: isDark ? 'rgba(244, 63, 94, 0.25)' : 'rgba(225, 29, 72, 0.22)',
    candleOutline: isDark ? 'rgba(5, 8, 17, 0.85)' : 'rgba(255, 255, 255, 0.75)',
    ema9: isDark ? '#22d3ee' : '#0891b2',
    ema21: isDark ? '#f59e0b' : '#d97706',
    bbStroke: isDark ? 'rgba(129, 140, 248, 0.68)' : 'rgba(79, 70, 229, 0.65)',
    bbFill: isDark ? 'rgba(129, 140, 248, 0.07)' : 'rgba(79, 70, 229, 0.06)',
    vwap: isDark ? '#e879f9' : '#c026d3',
    rsiLine: isDark ? '#38bdf8' : '#0284c7',
    rsiZone: isDark ? 'rgba(56, 189, 248, 0.07)' : 'rgba(2, 132, 199, 0.06)',
    macdLine: isDark ? '#22d3ee' : '#0891b2',
    macdSig: isDark ? '#f59e0b' : '#d97706',
    crosshair: isDark ? 'rgba(241, 245, 249, 0.36)' : 'rgba(15, 23, 42, 0.34)',
    tagBg: isDark ? '#1e293b' : '#0f172a',
    tagText: '#f8fafc',
  };

  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, W, H);

  const rightAxisW = Math.min(82, Math.max(62, Math.floor(W * 0.105)));
  const plotW = Math.max(80, W - rightAxisW);
  const topPad = 14;
  const bottomAxisH = 22;
  const usableH = Math.max(120, H - topPad - bottomAxisH);

  const subPaneCount = (indicators.rsi ? 1 : 0) + (indicators.macd ? 1 : 0);
  const subPaneH =
    subPaneCount > 0 ? Math.max(54, Math.floor(usableH * (subPaneCount === 2 ? 0.17 : 0.2))) : 0;
  const mainH = Math.max(150, usableH - subPaneCount * subPaneH);
  const mainTop = topPad;
  const mainBottom = mainTop + mainH;
  const priceAreaH = mainH * 0.85;

  // Compute price bounds cleanly across visible candles, indicators, active orders & drawings
  let minPrice = Infinity;
  let maxPrice = -Infinity;
  let maxVol = 0;

  for (let i = 0; i < viewCandles.length; i++) {
    const c = viewCandles[i];
    const absIdx = startIdx + i;
    minPrice = Math.min(minPrice, c.low);
    maxPrice = Math.max(maxPrice, c.high);
    maxVol = Math.max(maxVol, c.volume);
    if (indicators.bollinger) {
      const up = bundle.bollinger.upper[absIdx];
      const lo = bundle.bollinger.lower[absIdx];
      if (up !== null && up !== undefined) maxPrice = Math.max(maxPrice, up);
      if (lo !== null && lo !== undefined) minPrice = Math.min(minPrice, lo);
    }
    if (indicators.vwap && bundle.vwap[absIdx] !== undefined) {
      minPrice = Math.min(minPrice, bundle.vwap[absIdx]);
      maxPrice = Math.max(maxPrice, bundle.vwap[absIdx]);
    }
  }

  // Include active resting orders & position entry inside visible frame if nearby (±4% of range)
  const rawSpan = Math.max(cfg.tickSize * 10, maxPrice - minPrice);
  const expandIfNear = (p: number) => {
    if (p >= minPrice - rawSpan * 0.65 && p <= maxPrice + rawSpan * 0.65) {
      minPrice = Math.min(minPrice, p);
      maxPrice = Math.max(maxPrice, p);
    }
  };
  if (activePosition) expandIfNear(activePosition.entryPrice);
  for (const ro of restingOrders) expandIfNear(ro.price);
  for (const d of drawings) {
    if (d.type === 'rr-box') {
      expandIfNear(d.takeProfitPrice);
      expandIfNear(d.stopLossPrice);
    }
  }

  if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice) || maxPrice <= minPrice) {
    minPrice = cfg.basePrice * 0.98;
    maxPrice = cfg.basePrice * 1.02;
  }

  const padSpan = (maxPrice - minPrice) * 0.11;
  const pMin = minPrice - padSpan;
  const pMax = maxPrice + padSpan;
  const pRange = Math.max(1e-9, pMax - pMin);

  // Reserve subtle 24px live DOM depth strip inside right edge of plot
  const domStripW = layers.heatmap ? 26 : 0;
  const candlePlotW = Math.max(60, plotW - domStripW - 4);
  const stepX = candlePlotW / viewCount;

  const priceToY = (p: number) => mainTop + ((pMax - p) / pRange) * priceAreaH;
  const yToPrice = (y: number) => pMax - ((y - mainTop) / priceAreaH) * pRange;
  const idxToX = (localIdx: number) => (localIdx + 0.5) * stepX;
  const xToAbsBar = (x: number) => {
    const local = Math.floor(x / Math.max(1e-6, stepX));
    return Math.max(0, Math.min(candles.length - 1, startIdx + local));
  };

  const geometry: ChartGeometry = {
    W,
    H,
    plotW,
    rightAxisW,
    mainTop,
    mainBottom,
    priceAreaH,
    bottomAxisH,
    pMin,
    pMax,
    pRange,
    stepX,
    startIdx,
    viewCount,
    priceToY,
    yToPrice,
    idxToX,
    xToAbsBar,
  };

  // =========================================================================
  // LAYER 1: BOOKMAP L2 REAL-TIME LIQUIDITY HEATMAP + WHALE WALLS + SPOOF PULLS
  // =========================================================================
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, mainTop, plotW, mainH);
  ctx.clip();

  if (layers.heatmap && bookmap.columns.length > 0) {
    const halfBucketPx = Math.max(
      2.2,
      Math.abs(priceToY(pMax - bookmap.bucketStep) - priceToY(pMax)) * 0.54,
    );

    for (let i = 0; i < viewCount; i++) {
      const absIdx = startIdx + i;
      const col = bookmap.columns[absIdx];
      if (!col) continue;
      const xLeft = Math.floor(i * stepX);
      const colW = Math.ceil(stepX) + 1;

      for (const cell of col.cells) {
        if (cell.intensity < 0.04) continue;
        const cy = priceToY(cell.priceBucket);
        if (cy + halfBucketPx < mainTop || cy - halfBucketPx > mainBottom) continue;

        const thermal = getThermalColor(cell.intensity, cell.side, cell.isWhaleWall, isDark);
        const yTop = Math.floor(cy - halfBucketPx);
        const hBox = Math.max(2, Math.ceil(halfBucketPx * 2));
        ctx.fillStyle = thermal.fill;
        ctx.fillRect(xLeft, yTop, colW, hBox);

        if (thermal.filament) {
          ctx.fillStyle = thermal.filament;
          ctx.fillRect(xLeft, Math.round(cy) - 0.8, colW, 1.8);
        }
      }
    }

    // Right-Edge Live L2 Orderbook Liquidity Bars feeding the heatmap
    if (domStripW > 0) {
      const maxLevelNotional = Math.max(
        1,
        ...book.bids.map((l) => l.notionalUsd),
        ...book.asks.map((l) => l.notionalUsd),
      );
      const drawDomBar = (price: number, notional: number, side: 'bid' | 'ask') => {
        const y = priceToY(price);
        if (y < mainTop || y > mainBottom) return;
        const ratio = Math.min(1, notional / maxLevelNotional);
        const bw = Math.max(3, ratio * (domStripW - 2));
        const isWall = ratio >= 0.72;
        ctx.fillStyle = isWall
          ? 'rgba(251, 191, 36, 0.85)'
          : side === 'bid'
            ? 'rgba(16, 185, 129, 0.55)'
            : 'rgba(244, 63, 94, 0.55)';
        ctx.fillRect(plotW - bw - 1, y - 1.5, bw, 3);
      };
      for (const lvl of book.bids) drawDomBar(lvl.price, lvl.notionalUsd, 'bid');
      for (const lvl of book.asks) drawDomBar(lvl.price, lvl.notionalUsd, 'ask');
    }

    // Live Spoofing / Liquidity Pull Detector Overlays (top 3 most recent visible, generous spacing)
    const placedSpoofs: { x: number; y: number }[] = [];
    const visibleSpoofs = [...bookmap.spoofPulls].reverse();
    for (const sp of visibleSpoofs) {
      if (placedSpoofs.length >= 3) break;
      const localIdx = sp.barIndex - startIdx;
      if (localIdx < 0 || localIdx >= viewCount) continue;
      const sx = idxToX(localIdx);
      const sy = priceToY(sp.priceBucket);
      if (sy < mainTop + 16 || sy > mainBottom - 18) continue;

      // Prevent overlapping spoof badges
      let labelY = sy - Math.max(10, halfBucketPx * 2.1) / 2 - 11;
      if (labelY < mainTop + 14) labelY = sy + Math.max(10, halfBucketPx * 2.1) / 2 + 11;
      if (placedSpoofs.some((pt) => Math.abs(pt.y - labelY) < 30 && Math.abs(pt.x - sx) < 120)) continue;
      placedSpoofs.push({ x: sx, y: labelY });

      // Dashed amber outline marking vanished whale wall
      const boxW = Math.max(28, stepX * 3.6);
      const boxH = Math.max(10, halfBucketPx * 2.1);
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.3;
      ctx.fillStyle = 'rgba(251, 191, 36, 0.08)';
      ctx.fillRect(sx - boxW * 0.2, sy - boxH / 2, boxW, boxH);
      ctx.strokeRect(sx - boxW * 0.2, sy - boxH / 2, boxW, boxH);
      ctx.restore();

      const labelText = `SPOOF PULL -${Math.round(sp.dropPct * 100)}%`;
      ctx.font = 'bold 9px "JetBrains Mono", monospace';
      const tw = ctx.measureText(labelText).width;
      const badgeW = tw + 10;
      const badgeH = 15;
      const bx = Math.max(6, Math.min(candlePlotW - badgeW - 6, sx - badgeW / 2));
      const by = labelY - badgeH / 2;

      ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 251, 235, 0.96)';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1;
      drawRoundedRect(ctx, bx, by, badgeW, badgeH, 3);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isDark ? '#fde68a' : '#b45309';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, bx + 5, labelY + 0.5);
    }
  }

  // =========================================================================
  // LAYER 2: GRIDLINES & VOLUME HISTOGRAM
  // =========================================================================
  const gridRows = 5;
  for (let r = 0; r <= gridRows; r++) {
    const y = mainTop + (r / gridRows) * priceAreaH;
    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(plotW, Math.round(y) + 0.5);
    ctx.stroke();
  }

  const vSteps = Math.min(6, Math.max(3, Math.floor(candlePlotW / 115)));
  const stride = Math.max(1, Math.floor(viewCount / vSteps));
  const startI = Math.max(2, Math.floor(stride / 2));
  for (let i = startI; i < viewCount; i += stride) {
    const x = Math.round(idxToX(i)) + 0.5;
    if (x < 28 || x > candlePlotW - 22) continue;
    ctx.strokeStyle = palette.grid;
    ctx.beginPath();
    ctx.moveTo(x, mainTop);
    ctx.lineTo(x, mainBottom);
    ctx.stroke();
  }

  // Bottom Volume Histogram
  const volH = mainH * 0.14;
  const barW = Math.max(2, Math.min(11, stepX * 0.66));
  for (let i = 0; i < viewCandles.length; i++) {
    const c = viewCandles[i];
    const h = maxVol > 0 ? (c.volume / maxVol) * volH : 0;
    const x = idxToX(i) - barW / 2;
    ctx.fillStyle = c.close >= c.open ? palette.upVol : palette.downVol;
    ctx.fillRect(x, mainBottom - h, barW, h);
  }

  // =========================================================================
  // LAYER 3: BOLLINGER BANDS & OVERLAY INDICATORS
  // =========================================================================
  if (indicators.bollinger) {
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < viewCandles.length; i++) {
      const up = bundle.bollinger.upper[startIdx + i];
      if (up !== null && up !== undefined) {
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
      const lo = bundle.bollinger.lower[startIdx + i];
      if (lo !== null && lo !== undefined) {
        ctx.lineTo(idxToX(i), priceToY(lo));
      }
    }
    if (started) {
      ctx.closePath();
      ctx.fillStyle = palette.bbFill;
      ctx.fill();
    }
    drawSeriesLine(ctx, bundle.bollinger.upper, startIdx, viewCandles.length, idxToX, priceToY, palette.bbStroke, 1);
    drawSeriesLine(ctx, bundle.bollinger.lower, startIdx, viewCandles.length, idxToX, priceToY, palette.bbStroke, 1);
    drawSeriesLine(ctx, bundle.bollinger.middle, startIdx, viewCandles.length, idxToX, priceToY, palette.bbStroke, 0.85, [3, 3]);
  }

  // =========================================================================
  // LAYER 4: CANDLESTICKS (High-Contrast Casing Over Heatmap)
  // =========================================================================
  if (layers.candles) {
    for (let i = 0; i < viewCandles.length; i++) {
      const c = viewCandles[i];
      const x = idxToX(i);
      const isUp = c.close >= c.open;
      const color = isUp ? palette.up : palette.down;

      const yHigh = priceToY(c.high);
      const yLow = priceToY(c.low);
      const yOpen = priceToY(c.open);
      const yClose = priceToY(c.close);

      // Wick with subtle dark halo for legibility over bright whale walls
      ctx.strokeStyle = palette.candleOutline;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, yHigh);
      ctx.lineTo(Math.round(x) + 0.5, yLow);
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, yHigh);
      ctx.lineTo(Math.round(x) + 0.5, yLow);
      ctx.stroke();

      // Candle body
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.8, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(x - barW / 2, bodyTop, barW, bodyH);
      ctx.strokeStyle = palette.candleOutline;
      ctx.lineWidth = 0.7;
      ctx.strokeRect(x - barW / 2, bodyTop, barW, bodyH);
    }
  }

  if (indicators.ema9) {
    drawSeriesLine(ctx, bundle.ema9, startIdx, viewCandles.length, idxToX, priceToY, palette.ema9, 1.5);
  }
  if (indicators.ema21) {
    drawSeriesLine(ctx, bundle.ema21, startIdx, viewCandles.length, idxToX, priceToY, palette.ema21, 1.5);
  }
  if (indicators.vwap) {
    drawSeriesLine(ctx, bundle.vwap, startIdx, viewCandles.length, idxToX, priceToY, palette.vwap, 1.35, [5, 3]);
  }

  // =========================================================================
  // LAYER 5: VOLUME FOOTPRINT TRADE BUBBLES (Emerald Buy / Crimson Sell / Gold Whale Halo)
  // =========================================================================
  if (layers.bubbles && bookmap.bubbles.length > 0) {
    for (const b of bookmap.bubbles) {
      const localIdx = b.barIndex - startIdx;
      if (localIdx < 0 || localIdx >= viewCount) continue;
      const bx = idxToX(localIdx);
      const by = priceToY(b.price);
      if (by < mainTop + 4 || by > mainBottom - 8) continue;

      const r = b.radiusPx * Math.min(1.15, Math.max(0.72, stepX / 9.5));

      // Whale Print golden outer bloom & ring
      if (b.isWhale) {
        const bloom = ctx.createRadialGradient(bx, by, r * 0.5, bx, by, r + 5.5);
        bloom.addColorStop(0, 'rgba(251, 191, 36, 0.36)');
        bloom.addColorStop(1, 'rgba(251, 191, 36, 0)');
        ctx.fillStyle = bloom;
        ctx.beginPath();
        ctx.arc(bx, by, r + 5.5, 0, Math.PI * 2);
        ctx.fill();
      }

      const grad = ctx.createRadialGradient(bx - r * 0.25, by - r * 0.25, r * 0.1, bx, by, r);
      if (b.side === 'buy') {
        grad.addColorStop(0, 'rgba(52, 211, 153, 0.72)');
        grad.addColorStop(1, 'rgba(16, 185, 129, 0.18)');
      } else {
        grad.addColorStop(0, 'rgba(251, 113, 133, 0.72)');
        grad.addColorStop(1, 'rgba(244, 63, 94, 0.18)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = b.isWhale
        ? '#fbbf24'
        : b.side === 'buy'
          ? 'rgba(52, 211, 153, 0.9)'
          : 'rgba(251, 113, 133, 0.9)';
      ctx.lineWidth = b.isWhale ? 1.8 : 1.1;
      ctx.stroke();

      if (b.isWhale && r >= 8.5) {
        ctx.fillStyle = '#fefce8';
        ctx.font = 'bold 8.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const shortVol =
          b.notionalUsd >= 1_000_000
            ? `${(b.notionalUsd / 1_000_000).toFixed(1)}M`
            : `${Math.round(b.notionalUsd / 1000)}K`;
        ctx.fillText(shortVol, bx, by + 0.5);
      }
    }
    ctx.textAlign = 'left';
  }

  // =========================================================================
  // LAYER 6: LIVE ALGO BATTLE EXECUTION MARKERS ON CANDLESTICKS
  // =========================================================================
  if (battleMarkers.length > 0) {
    const timeToLocal = new Map<number, number>();
    for (let i = 0; i < viewCandles.length; i++) {
      timeToLocal.set(viewCandles[i].time, i);
    }
    const countPerBarSide = new Map<string, number>();

    for (const m of battleMarkers) {
      const matchedLocal = timeToLocal.get(m.time);
      const localIdx = matchedLocal !== undefined ? matchedLocal : m.barIndex - startIdx;
      if (localIdx < 0 || localIdx >= viewCount) continue;

      const candle = viewCandles[localIdx];
      const slotKey = `${localIdx}-${m.side}`;
      const seen = countPerBarSide.get(slotKey) ?? 0;
      countPerBarSide.set(slotKey, seen + 1);
      if (seen >= 3) continue; // avoid clutter on ultra-fast multi-fill ticks

      const mx = idxToX(localIdx) + (seen === 0 ? 0 : seen === 1 ? -6 : 6);
      const anchorPrice = m.side === 'buy' ? Math.min(m.price, candle.low) : Math.max(m.price, candle.high);
      const baseY = priceToY(anchorPrice);
      const yOffset = (m.side === 'buy' ? 1 : -1) * (12 + seen * 14);
      const my = Math.max(mainTop + 16, Math.min(mainBottom - 16, baseY + yOffset));

      const color =
        m.actor === 'human'
          ? '#22d3ee'
          : m.actor === 'mm-alpha'
            ? '#a78bfa'
            : '#fbbf24';
      const tag = m.actor === 'human' ? 'YOU' : m.actor === 'mm-alpha' ? 'MM' : 'APX';

      // Crisp directional triangle
      ctx.save();
      ctx.fillStyle = color;
      ctx.strokeStyle = '#050811';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (m.side === 'buy') {
        ctx.moveTo(mx, my - 6.5);
        ctx.lineTo(mx - 6, my + 4.5);
        ctx.lineTo(mx + 6, my + 4.5);
      } else {
        ctx.moveTo(mx, my + 6.5);
        ctx.lineTo(mx - 6, my - 4.5);
        ctx.lineTo(mx + 6, my - 4.5);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Dark-backed crisp actor tag so it never blends into heatmap
      ctx.font = 'bold 8px "JetBrains Mono", monospace';
      const tw = ctx.measureText(tag).width + 6;
      const ty = m.side === 'buy' ? my + 12 : my - 12;
      ctx.fillStyle = 'rgba(5, 8, 17, 0.88)';
      drawRoundedRect(ctx, mx - tw / 2, ty - 5.5, tw, 11, 2.5);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      ctx.fillText(tag, mx, ty + 0.5);
      ctx.restore();
    }
    ctx.textAlign = 'left';
  }

  // =========================================================================
  // LAYER 7: INTERACTIVE DRAWINGS (Trendline, H-Line, Fibonacci, Risk-Reward)
  // =========================================================================
  const rrHitboxes: RiskRewardHitbox[] = [];
  const allDrawings = draftDrawing ? [...drawings, draftDrawing] : drawings;

  for (const d of allDrawings) {
    if (d.type === 'trendline') {
      const x1 = idxToX(d.startBar - startIdx);
      const y1 = priceToY(d.startPrice);
      const x2 = idxToX(d.endBar - startIdx);
      const y2 = priceToY(d.endPrice);

      ctx.save();
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Endpoint circles
      for (const [px, py] of [
        [x1, y1],
        [x2, y2],
      ]) {
        ctx.fillStyle = '#050811';
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(px, py, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Live Δ Price & % Change pill at endpoint
      const delta = computeTrendlineDelta(d.startPrice, d.endPrice);
      const sign = delta.isUp ? '+' : '';
      const pill = `Δ ${sign}${delta.deltaPrice.toFixed(cfg.priceDecimals)} (${sign}${delta.deltaPct.toFixed(2)}%)`;
      ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
      const tw = ctx.measureText(pill).width + 12;
      const pillX = Math.max(6, Math.min(candlePlotW - tw - 6, x2 + 8));
      const pillY = Math.max(mainTop + 6, Math.min(mainBottom - 22, y2 - 18));

      ctx.fillStyle = isDark ? 'rgba(6, 12, 24, 0.94)' : 'rgba(255, 255, 255, 0.95)';
      ctx.strokeStyle = delta.isUp ? '#10b981' : '#f43f5e';
      ctx.lineWidth = 1.1;
      drawRoundedRect(ctx, pillX, pillY, tw, 17, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = delta.isUp ? '#34d399' : '#fb7185';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(pill, pillX + 6, pillY + 9);
      ctx.restore();
    } else if (d.type === 'hline') {
      const y = priceToY(d.price);
      if (y >= mainTop && y <= mainBottom) {
        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(0, Math.round(y) + 0.5);
        ctx.lineTo(plotW, Math.round(y) + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);

        const tag = `S/R ${d.price.toFixed(cfg.priceDecimals)}`;
        ctx.font = 'bold 9px "JetBrains Mono", monospace';
        const tw = ctx.measureText(tag).width + 10;
        ctx.fillStyle = 'rgba(14, 116, 144, 0.92)';
        drawRoundedRect(ctx, 8, y - 8, tw, 16, 3);
        ctx.fill();
        ctx.fillStyle = '#f0f9ff';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, 13, y + 0.5);
        ctx.restore();
      }
    } else if (d.type === 'fibonacci') {
      const xA = idxToX(d.startBar - startIdx);
      const xB = idxToX(d.endBar - startIdx);
      const leftX = Math.max(4, Math.min(xA, xB));
      const rightX = Math.min(candlePlotW - 4, Math.max(xA, xB, leftX + 130));
      const levels = computeFibonacciLevels(d.startPrice, d.endPrice);

      ctx.save();
      // Shaded bands between adjacent Fib levels
      for (let k = 0; k < levels.length - 1; k++) {
        const yTop = Math.min(priceToY(levels[k].price), priceToY(levels[k + 1].price));
        const yBot = Math.max(priceToY(levels[k].price), priceToY(levels[k + 1].price));
        ctx.fillStyle = levels[k + 1].fillColor;
        ctx.fillRect(leftX, yTop, rightX - leftX, yBot - yTop);
      }

      // Diagonal anchor guide
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(xA, priceToY(d.startPrice));
      ctx.lineTo(xB, priceToY(d.endPrice));
      ctx.stroke();
      ctx.setLineDash([]);

      // Horizontal level lines + exact price labels
      ctx.font = 'bold 9px "JetBrains Mono", monospace';
      ctx.textBaseline = 'middle';
      for (const lvl of levels) {
        const ly = priceToY(lvl.price);
        if (ly < mainTop - 4 || ly > mainBottom + 4) continue;
        ctx.strokeStyle = lvl.strokeColor;
        ctx.lineWidth = lvl.ratio === 0.618 || lvl.ratio === 0.5 ? 1.5 : 1.1;
        ctx.beginPath();
        ctx.moveTo(leftX, Math.round(ly) + 0.5);
        ctx.lineTo(rightX, Math.round(ly) + 0.5);
        ctx.stroke();

        const lbl = `${lvl.label} · ${lvl.price.toFixed(cfg.priceDecimals)}`;
        const lw = ctx.measureText(lbl).width + 8;
        ctx.fillStyle = isDark ? 'rgba(5, 8, 17, 0.86)' : 'rgba(255, 255, 255, 0.9)';
        ctx.fillRect(rightX - lw - 2, ly - 6.5, lw, 13);
        ctx.fillStyle = lvl.strokeColor;
        ctx.textAlign = 'right';
        ctx.fillText(lbl, rightX - 6, ly + 0.5);
      }
      ctx.textAlign = 'left';
      ctx.restore();
    } else if (d.type === 'rr-box') {
      const rawLeft = idxToX(d.startBar - startIdx);
      const rawRight = idxToX(d.endBar - startIdx);
      const xLeft = Math.max(10, Math.min(candlePlotW - 140, rawLeft));
      const xRight = Math.min(candlePlotW - 8, Math.max(xLeft + 148, rawRight));

      const entryY = priceToY(d.entryPrice);
      const tpY = priceToY(d.takeProfitPrice);
      const slY = priceToY(d.stopLossPrice);
      const metrics = computeRiskRewardMetrics(d, cfg.contractMultiplierUsd);

      ctx.save();
      // Take-Profit Zone (Emerald)
      const tpTop = Math.min(entryY, tpY);
      const tpH = Math.max(2, Math.abs(entryY - tpY));
      ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
      ctx.fillRect(xLeft, tpTop, xRight - xLeft, tpH);
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(xLeft, tpTop, xRight - xLeft, tpH);

      // Stop-Loss Zone (Crimson)
      const slTop = Math.min(entryY, slY);
      const slH = Math.max(2, Math.abs(entryY - slY));
      ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
      ctx.fillRect(xLeft, slTop, xRight - xLeft, slH);
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(xLeft, slTop, xRight - xLeft, slH);

      // Entry Centerline
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(xLeft, entryY);
      ctx.lineTo(xRight, entryY);
      ctx.stroke();

      // 3 Draggable Circular Handles (TP, Entry, SL)
      const handleX = xLeft + 14;
      for (const [hy, col] of [
        [tpY, '#10b981'],
        [entryY, '#22d3ee'],
        [slY, '#f43f5e'],
      ] as const) {
        ctx.fillStyle = col;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(handleX, hy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Live R:R Banner Pill above box
      const topY = Math.min(tpY, slY, entryY);
      const bottomY = Math.max(tpY, slY, entryY);
      const bannerText = `${d.side.toUpperCase()} ${d.qty.toFixed(cfg.qtyDecimals)} · ${metrics.summaryLabel}`;
      ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
      const bw = Math.max(xRight - xLeft, ctx.measureText(bannerText).width + 14);
      const bx = Math.min(candlePlotW - bw - 6, xLeft);
      const by = Math.max(mainTop + 4, topY - 20);

      ctx.fillStyle = 'rgba(6, 11, 22, 0.94)';
      ctx.strokeStyle = d.side === 'long' ? '#10b981' : '#f43f5e';
      ctx.lineWidth = 1.1;
      drawRoundedRect(ctx, bx, by, bw, 18, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(bannerText, bx + 7, by + 9.5);

      // Compact TP / SL price readouts inside box
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.fillStyle = '#6ee7b7';
      ctx.fillText(`TP ${d.takeProfitPrice.toFixed(cfg.priceDecimals)}`, xLeft + 24, tpY + (d.side === 'long' ? 9 : -9));
      ctx.fillStyle = '#fda4af';
      ctx.fillText(`SL ${d.stopLossPrice.toFixed(cfg.priceDecimals)}`, xLeft + 24, slY + (d.side === 'long' ? -9 : 9));
      ctx.restore();

      rrHitboxes.push({
        drawingId: d.id,
        box: d,
        xLeft,
        xRight,
        entryY,
        tpY,
        slY,
        topY,
        bottomY,
        executeAnchor: {
          x: Math.min(plotW - 148, xLeft),
          y: Math.min(mainBottom - 28, bottomY + 6),
        },
      });
    }
  }

  // =========================================================================
  // LAYER 8: LIVE LAST PRICE LINE, ACTIVE POSITION ENTRY & DRAGGABLE ORDERS
  // =========================================================================
  const orderHitboxes: OrderHitbox[] = [];

  // Draw Live Last Price horizontal dashed line FIRST so position & order pills always sit cleanly on top
  const lastC = viewCandles[viewCandles.length - 1];
  if (lastC) {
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
  }

  // Active Position Entry Line
  if (activePosition) {
    const py = priceToY(activePosition.entryPrice);
    if (py >= mainTop && py <= mainBottom) {
      const isProfit = activePosition.unrealizedPnlUsd >= 0;
      const posColor = isProfit ? '#10b981' : '#f43f5e';
      ctx.save();
      ctx.setLineDash([5, 3]);
      ctx.strokeStyle = posColor;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(py) + 0.5);
      ctx.lineTo(plotW, Math.round(py) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);

      const pnlFormatted = `${isProfit ? '+$' : '-$'}${Math.abs(activePosition.unrealizedPnlUsd).toFixed(0)}`;
      const posLabel = `${activePosition.side.toUpperCase()} ${activePosition.qty.toFixed(cfg.qtyDecimals)} · ENTRY ${activePosition.entryPrice.toFixed(cfg.priceDecimals)} · ${pnlFormatted}`;
      ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
      const pw = ctx.measureText(posLabel).width + 14;
      const px = 8;
      const tagY = Math.max(mainTop + 4, Math.min(mainBottom - 20, py - 9));

      ctx.fillStyle = isDark ? 'rgba(6, 12, 24, 0.94)' : 'rgba(255, 255, 255, 0.96)';
      ctx.strokeStyle = posColor;
      ctx.lineWidth = 1.2;
      drawRoundedRect(ctx, px, tagY, pw, 18, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = posColor;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(posLabel, px + 7, tagY + 9.5);
      ctx.restore();
    }
  }

  // Draggable Resting Limit Orders ON THE CHART
  const usedOrderYs: number[] = [];
  for (const ord of restingOrders) {
    if (ord.status !== 'resting' && ord.status !== 'pending-trigger') continue;
    const isDragging = draggingOrder?.orderId === ord.orderId;
    const isHovered = hoveredOrderId === ord.orderId;
    const displayPrice = isDragging ? draggingOrder.previewPrice : ord.price;
    const oy = priceToY(displayPrice);
    if (oy < mainTop - 6 || oy > mainBottom + 6) continue;

    const ordColor = ord.side === 'buy' ? '#10b981' : '#f43f5e';
    ctx.save();
    ctx.setLineDash(isDragging ? [] : [4, 3]);
    ctx.strokeStyle = isDragging ? '#fbbf24' : ordColor;
    ctx.lineWidth = isDragging || isHovered ? 2.1 : 1.4;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(oy) + 0.5);
    ctx.lineTo(plotW, Math.round(oy) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);

    const prefix = isDragging ? 'MOVE' : `${ord.side.toUpperCase()} ${ord.type === 'limit' ? 'LIMIT' : ord.type.toUpperCase()}`;
    const text = `${prefix} ${ord.remainingQty.toFixed(cfg.qtyDecimals)} @ ${displayPrice.toFixed(cfg.priceDecimals)}`;
    ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
    const textW = ctx.measureText(text).width;
    const gripW = 14;
    const cancelW = 18;
    const tagW = gripW + textW + 12 + cancelW;
    const tagH = 19;

    // Slight horizontal offset if vertically close to another order tag
    let shiftLeft = 0;
    for (const uy of usedOrderYs) {
      if (Math.abs(uy - oy) < 20) shiftLeft += 24;
    }
    usedOrderYs.push(oy);

    const tagX = Math.max(8, plotW - domStripW - tagW - 10 - shiftLeft);
    const tagY = Math.max(mainTop + 3, Math.min(mainBottom - tagH - 3, oy - tagH / 2));

    // Tag pill background
    ctx.fillStyle = isDragging
      ? 'rgba(120, 53, 15, 0.96)'
      : isDark
        ? 'rgba(9, 14, 26, 0.94)'
        : 'rgba(255, 255, 255, 0.97)';
    ctx.strokeStyle = isDragging ? '#fbbf24' : ordColor;
    ctx.lineWidth = isDragging || isHovered ? 1.6 : 1.1;
    drawRoundedRect(ctx, tagX, tagY, tagW, tagH, 4);
    ctx.fill();
    ctx.stroke();

    // Drag grip bars on left
    ctx.strokeStyle = isDragging ? '#fde68a' : '#94a3b8';
    ctx.lineWidth = 1.2;
    for (let g = 0; g < 3; g++) {
      const gy = tagY + 6 + g * 3.5;
      ctx.beginPath();
      ctx.moveTo(tagX + 5, gy);
      ctx.lineTo(tagX + 11, gy);
      ctx.stroke();
    }

    // Order text
    ctx.fillStyle = isDragging ? '#fef3c7' : ordColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, tagX + gripW + 2, tagY + tagH / 2 + 0.5);

    // Cancel [×] box on right
    const cancelX = tagX + tagW - cancelW;
    ctx.strokeStyle = isDragging ? '#fbbf24' : 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cancelX, tagY + 2);
    ctx.lineTo(cancelX, tagY + tagH - 2);
    ctx.stroke();

    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cancelX + 5.5, tagY + 6);
    ctx.lineTo(cancelX + 12.5, tagY + 13);
    ctx.moveTo(cancelX + 12.5, tagY + 6);
    ctx.lineTo(cancelX + 5.5, tagY + 13);
    ctx.stroke();
    ctx.restore();

    orderHitboxes.push({
      orderId: ord.orderId,
      symbol: ord.symbol,
      side: ord.side,
      price: displayPrice,
      y: oy,
      tagRect: { x: tagX, y: tagY, w: tagW - cancelW, h: tagH },
      cancelRect: { x: cancelX, y: tagY, w: cancelW, h: tagH },
    });
  }

  ctx.restore(); // End main plot clip

  // =========================================================================
  // RIGHT AXIS LABELS, LIVE PRICE BADGE & BOTTOM TIME AXIS
  // =========================================================================
  ctx.strokeStyle = palette.divider;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(Math.round(plotW) + 0.5, 0);
  ctx.lineTo(Math.round(plotW) + 0.5, H - bottomAxisH);
  ctx.stroke();

  ctx.font = '10px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let r = 0; r <= gridRows; r++) {
    const y = mainTop + (r / gridRows) * priceAreaH;
    const pVal = pMax - (r / gridRows) * pRange;
    ctx.fillStyle = palette.axisText;
    ctx.fillText(pVal.toFixed(cfg.priceDecimals), plotW + 6, y);
  }

  for (let i = startI; i < viewCount; i += stride) {
    const x = Math.round(idxToX(i)) + 0.5;
    if (x < 28 || x > candlePlotW - 22) continue;
    const d = new Date(viewCandles[i].time * 1000);
    const label = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
    ctx.fillStyle = palette.axisText;
    ctx.textAlign = 'center';
    ctx.fillText(label, x, H - 10);
  }
  ctx.textAlign = 'left';

  // Right-axis price badges for horizontal S/R drawings & dragging order
  for (const d of allDrawings) {
    if (d.type !== 'hline') continue;
    const hy = priceToY(d.price);
    if (hy >= mainTop && hy <= mainBottom) {
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(plotW + 1, hy - 8, rightAxisW - 2, 16);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
      ctx.fillText(d.price.toFixed(cfg.priceDecimals), plotW + 5, hy + 0.5);
    }
  }

  // Live Last Price right-axis badge (dashed line already drawn cleanly underneath Layer 8 pills)
  if (lastC) {
    const lastY = priceToY(lastC.close);
    const lastColor = lastC.close >= lastC.open ? palette.up : palette.down;
    ctx.fillStyle = lastColor;
    ctx.fillRect(plotW + 1, lastY - 9, rightAxisW - 2, 18);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.fillText(lastC.close.toFixed(cfg.priceDecimals), plotW + 5, lastY + 0.5);
  }

  if (draggingOrder) {
    const dy = priceToY(draggingOrder.previewPrice);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(plotW + 1, dy - 9, rightAxisW - 2, 18);
    ctx.fillStyle = '#050811';
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.fillText(draggingOrder.previewPrice.toFixed(cfg.priceDecimals), plotW + 5, dy + 0.5);
  }

  // =========================================================================
  // SUB-PANES (RSI 14 & MACD 12,26,9)
  // =========================================================================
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

    drawSeriesLine(ctx, bundle.rsi, startIdx, viewCandles.length, idxToX, rsiToY, palette.rsiLine, 1.35);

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
      const idx = startIdx + i;
      const m = bundle.macd.macdLine[idx];
      const s = bundle.macd.signalLine[idx];
      const h = bundle.macd.histogram[idx];
      if (m !== null && m !== undefined) maxAbs = Math.max(maxAbs, Math.abs(m));
      if (s !== null && s !== undefined) maxAbs = Math.max(maxAbs, Math.abs(s));
      if (h !== null && h !== undefined) maxAbs = Math.max(maxAbs, Math.abs(h));
    }
    const midY = pTop + subPaneH / 2;
    const halfSpan = (subPaneH - 18) / 2;
    const macdToY = (v: number) => midY - (v / (maxAbs * 1.15)) * halfSpan;

    ctx.strokeStyle = palette.grid;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(plotW, midY);
    ctx.stroke();

    for (let i = 0; i < viewCandles.length; i++) {
      const h = bundle.macd.histogram[startIdx + i];
      if (h === null || h === undefined) continue;
      const x = idxToX(i) - barW / 2;
      const y = macdToY(h);
      ctx.fillStyle = h >= 0 ? palette.upVol : palette.downVol;
      ctx.fillRect(x, Math.min(midY, y), barW, Math.max(1, Math.abs(y - midY)));
    }

    drawSeriesLine(ctx, bundle.macd.macdLine, startIdx, viewCandles.length, idxToX, macdToY, palette.macdLine, 1.25);
    drawSeriesLine(ctx, bundle.macd.signalLine, startIdx, viewCandles.length, idxToX, macdToY, palette.macdSig, 1.2);

    ctx.fillStyle = palette.macdLine;
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.fillText('MACD(12,26,9)', 8, pTop + 10);
    ctx.fillStyle = palette.axisText;
    ctx.fillText('0.0', plotW + 6, midY);

    cursorTop = pBot;
  }

  // =========================================================================
  // INTERACTIVE CROSSHAIR
  // =========================================================================
  if (hoverPos && hoverPos.localIdx >= 0 && hoverPos.localIdx < viewCandles.length) {
    const cx = Math.round(idxToX(hoverPos.localIdx)) + 0.5;
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = palette.crosshair;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, mainTop);
    ctx.lineTo(cx, H - bottomAxisH);
    if (hoverPos.y >= mainTop && hoverPos.y <= mainBottom) {
      ctx.moveTo(0, Math.round(hoverPos.y) + 0.5);
      ctx.lineTo(plotW, Math.round(hoverPos.y) + 0.5);
    }
    ctx.stroke();
    ctx.restore();

    if (hoverPos.y >= mainTop && hoverPos.y <= mainTop + priceAreaH && !draggingOrder) {
      const hoverPrice = yToPrice(hoverPos.y);
      ctx.fillStyle = palette.tagBg;
      ctx.fillRect(plotW + 1, hoverPos.y - 9, rightAxisW - 2, 18);
      ctx.fillStyle = palette.tagText;
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillText(hoverPrice.toFixed(cfg.priceDecimals), plotW + 5, hoverPos.y + 0.5);
    }
  }

  return { geometry, orderHitboxes, rrHitboxes };
}
