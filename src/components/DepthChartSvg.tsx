import React, { useMemo, useState } from 'react';
import { MARKETS_BY_SYMBOL } from '../data/markets';
import { computeOrderFlowImbalance } from '../engines/correlationEngine';
import type { OrderBook } from '../types/quant';

interface DepthChartSvgProps {
  book: OrderBook;
  compact?: boolean;
  onSelectPrice?: (price: number) => void;
}

export const DepthChartSvg: React.FC<DepthChartSvgProps> = ({
  book,
  compact = false,
  onSelectPrice,
}) => {
  const [hovered, setHovered] = useState<{
    side: 'bid' | 'ask';
    price: number;
    cumQty: number;
    x: number;
    y: number;
  } | null>(null);

  const cfg = MARKETS_BY_SYMBOL[book.symbol];
  const ofi = useMemo(() => computeOrderFlowImbalance(book, 15), [book]);

  const W = 360;
  const H = compact ? 132 : 250;
  const padL = 6;
  const padR = 6;
  const padT = 14;
  const padB = 20;

  const geometry = useMemo(() => {
    const bidsAsc = [...book.bids].reverse(); // lowest bid -> best bid
    const asksAsc = [...book.asks]; // best ask -> highest ask

    if (bidsAsc.length === 0 || asksAsc.length === 0) {
      return null;
    }

    const minP = bidsAsc[0].price;
    const maxP = asksAsc[asksAsc.length - 1].price;
    const spanP = Math.max(cfg.tickSize * 2, maxP - minP);

    const maxCum = Math.max(
      bidsAsc[0]?.cumulativeQty ?? 1,
      asksAsc[asksAsc.length - 1]?.cumulativeQty ?? 1,
      1e-6,
    );

    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const xOf = (p: number) => padL + ((p - minP) / spanP) * plotW;
    const yOf = (cum: number) => padT + plotH - (cum / (maxCum * 1.08)) * plotH;
    const baseY = padT + plotH;

    // Step-area paths for authentic institutional orderbook depth
    const bidPts = bidsAsc.map((b) => ({
      price: b.price,
      cum: b.cumulativeQty,
      x: xOf(b.price),
      y: yOf(b.cumulativeQty),
    }));
    const askPts = asksAsc.map((a) => ({
      price: a.price,
      cum: a.cumulativeQty,
      x: xOf(a.price),
      y: yOf(a.cumulativeQty),
    }));

    const buildStepLine = (pts: { x: number; y: number }[]) => {
      if (pts.length === 0) return '';
      let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
      for (let i = 1; i < pts.length; i++) {
        d += ` L ${pts[i].x.toFixed(1)} ${pts[i - 1].y.toFixed(1)} L ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)}`;
      }
      return d;
    };

    const bidLine = buildStepLine(bidPts);
    const bidArea = `${bidLine} L ${bidPts[bidPts.length - 1].x.toFixed(1)} ${baseY} L ${bidPts[0].x.toFixed(1)} ${baseY} Z`;

    const askLine = buildStepLine(askPts);
    const askArea = `${askLine} L ${askPts[askPts.length - 1].x.toFixed(1)} ${baseY} L ${askPts[0].x.toFixed(1)} ${baseY} Z`;

    const midX = xOf(book.midPrice);
    return { bidPts, askPts, bidLine, bidArea, askLine, askArea, midX, baseY, minP, maxP };
  }, [book, cfg.tickSize, H]);

  if (!geometry) return null;

  const bidRatioPct = Math.round(ofi.bidSharePct);
  const ofiColor =
    ofi.depthOfiPct >= 5
      ? 'var(--bid-color)'
      : ofi.depthOfiPct <= -5
        ? 'var(--ask-color)'
        : 'var(--accent-amber)';

  return (
    <div className="w-full flex flex-col gap-1.5 min-w-0">
      {/* Live Mid-Price Spread & Order-Flow Imbalance (OFI %) Readout Strip */}
      <div
        className="px-2 pt-1.5 flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono-num"
        data-testid="ofi-readout"
      >
        <div className="flex items-center gap-1.5">
          <span style={{ color: 'var(--text-muted)' }}>MID</span>
          <strong style={{ color: 'var(--text-primary)' }}>
            {ofi.midPrice.toFixed(cfg.priceDecimals)}
          </strong>
          <span
            className="px-1 py-0.5 rounded text-[9px] font-semibold"
            style={{
              backgroundColor: 'var(--accent-amber-soft)',
              color: 'var(--accent-amber)',
            }}
          >
            {ofi.spreadBps.toFixed(2)} bps
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <span style={{ color: 'var(--text-muted)' }}>OFI</span>
          <strong style={{ color: ofiColor }}>
            {ofi.depthOfiPct >= 0 ? '+' : ''}
            {ofi.depthOfiPct.toFixed(1)}%
          </strong>
          {!compact && (
            <span style={{ color: 'var(--text-muted)' }}>
              | μP {ofi.microPrice.toFixed(cfg.priceDecimals)}
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto block select-none"
        data-testid="depth-mountain-svg"
        onMouseLeave={() => setHovered(null)}
      >
        <defs>
          <linearGradient id={`heliosBidFill-${book.symbol.replace('/', '-')}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--bid-color)" stopOpacity="0.42" />
            <stop offset="100%" stopColor="var(--bid-color)" stopOpacity="0.04" />
          </linearGradient>
          <linearGradient id={`heliosAskFill-${book.symbol.replace('/', '-')}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--ask-color)" stopOpacity="0.42" />
            <stop offset="100%" stopColor="var(--ask-color)" stopOpacity="0.04" />
          </linearGradient>
        </defs>

        {/* Horizontal reference hairlines */}
        {[0.25, 0.5, 0.75].map((f) => {
          const y = padT + (H - padT - padB) * f;
          return (
            <line
              key={f}
              x1={padL}
              y1={y}
              x2={W - padR}
              y2={y}
              stroke="var(--chart-grid)"
              strokeWidth="1"
            />
          );
        })}

        {/* Bid & Ask Mountain Areas */}
        <path d={geometry.bidArea} fill={`url(#heliosBidFill-${book.symbol.replace('/', '-')})`} />
        <path d={geometry.bidLine} fill="none" stroke="var(--bid-color)" strokeWidth="1.8" />

        <path d={geometry.askArea} fill={`url(#heliosAskFill-${book.symbol.replace('/', '-')})`} />
        <path d={geometry.askLine} fill="none" stroke="var(--ask-color)" strokeWidth="1.8" />

        {/* Mid-price vertical line */}
        <line
          x1={geometry.midX}
          y1={padT}
          x2={geometry.midX}
          y2={geometry.baseY}
          stroke="var(--accent-amber)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />

        {/* Interactive hit targets */}
        {geometry.bidPts.map((pt) => (
          <circle
            key={`b-${pt.price}`}
            cx={pt.x}
            cy={pt.y}
            r="5"
            fill="transparent"
            className="cursor-pointer"
            onMouseEnter={() => setHovered({ side: 'bid', price: pt.price, cumQty: pt.cum, x: pt.x, y: pt.y })}
            onClick={() => onSelectPrice?.(pt.price)}
          />
        ))}
        {geometry.askPts.map((pt) => (
          <circle
            key={`a-${pt.price}`}
            cx={pt.x}
            cy={pt.y}
            r="5"
            fill="transparent"
            className="cursor-pointer"
            onMouseEnter={() => setHovered({ side: 'ask', price: pt.price, cumQty: pt.cum, x: pt.x, y: pt.y })}
            onClick={() => onSelectPrice?.(pt.price)}
          />
        ))}

        {hovered && (
          <g>
            <circle
              cx={hovered.x}
              cy={hovered.y}
              r="3.5"
              fill={hovered.side === 'bid' ? 'var(--bid-color)' : 'var(--ask-color)'}
              stroke="var(--bg-surface)"
              strokeWidth="1.5"
            />
          </g>
        )}

        {/* X-axis price ticks */}
        <text
          x={padL + 2}
          y={H - 5}
          fontSize="9"
          fill="var(--text-muted)"
          fontFamily="JetBrains Mono, monospace"
        >
          {geometry.minP.toFixed(cfg.priceDecimals)}
        </text>
        <text
          x={geometry.midX}
          y={H - 5}
          textAnchor="middle"
          fontSize="9"
          fontWeight="600"
          fill="var(--accent-amber)"
          fontFamily="JetBrains Mono, monospace"
        >
          {book.midPrice.toFixed(cfg.priceDecimals)} ({book.spreadBps.toFixed(1)}bps)
        </text>
        <text
          x={W - padR - 2}
          y={H - 5}
          textAnchor="end"
          fontSize="9"
          fill="var(--text-muted)"
          fontFamily="JetBrains Mono, monospace"
        >
          {geometry.maxP.toFixed(cfg.priceDecimals)}
        </text>
      </svg>

      {/* Bid vs Ask Imbalance Bar + Hover readout */}
      <div className="px-2 pb-1.5 flex flex-col gap-1">
        <div className="flex items-center justify-between text-[10px] font-mono-num">
          <span style={{ color: 'var(--bid-color)' }}>BID {bidRatioPct}%</span>
          {hovered ? (
            <span style={{ color: 'var(--text-primary)' }}>
              {hovered.side.toUpperCase()} {hovered.price.toFixed(cfg.priceDecimals)} | Cum {hovered.cumQty.toFixed(cfg.qtyDecimals)}
            </span>
          ) : (
            <span style={{ color: 'var(--text-muted)' }}>
              ${(book.bidDepthUsd / 1e6).toFixed(2)}M / ${(book.askDepthUsd / 1e6).toFixed(2)}M
            </span>
          )}
          <span style={{ color: 'var(--ask-color)' }}>ASK {100 - bidRatioPct}%</span>
        </div>
        <div className="h-1.5 w-full rounded-full overflow-hidden flex" style={{ backgroundColor: 'var(--bg-elevated)' }}>
          <div style={{ width: `${bidRatioPct}%`, backgroundColor: 'var(--bid-color)' }} />
          <div style={{ width: `${100 - bidRatioPct}%`, backgroundColor: 'var(--ask-color)' }} />
        </div>
      </div>
    </div>
  );
};
