import React, { useState } from 'react';
import { MARKETS_BY_SYMBOL } from '../data/markets';
import type { Translations } from '../i18n/translations';
import type { OrderBook, OrderSide, TapePrint } from '../types/quant';
import { DepthChartSvg } from './DepthChartSvg';

interface OrderBookPanelProps {
  book: OrderBook;
  tape: TapePrint[];
  t: Translations;
  onSelectPrice: (price: number, suggestedSide: OrderSide) => void;
}

type BookViewMode = 'split' | 'book' | 'depth';

export const OrderBookPanel: React.FC<OrderBookPanelProps> = ({
  book,
  tape,
  t,
  onSelectPrice,
}) => {
  const [viewMode, setViewMode] = useState<BookViewMode>('split');
  const cfg = MARKETS_BY_SYMBOL[book.symbol];

  // Show all 15 asks & 15 bids in 'book' mode, or compact 8+8 in 'split' mode so depth mountain is also visible above the fold
  const visibleCount = viewMode === 'book' ? 15 : 8;
  const visibleAsks = [...book.asks.slice(0, visibleCount)].reverse();
  const visibleBids = book.bids.slice(0, visibleCount);

  const maxAskCum = Math.max(1e-9, visibleAsks[0]?.cumulativeQty ?? 1);
  const maxBidCum = Math.max(1e-9, visibleBids[visibleBids.length - 1]?.cumulativeQty ?? 1);
  const maxDepthRef = Math.max(maxAskCum, maxBidCum);

  return (
    <div className="panel-card rounded-lg flex flex-col min-w-0 overflow-hidden h-full">
      {/* Header & View Switcher */}
      <div
        className="flex items-center justify-between gap-2 px-3 py-2 border-b"
        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold tracking-wide uppercase truncate">
            {t.orderBook}
          </span>
          <span
            className="text-[10px] font-mono-num px-1.5 py-0.5 rounded"
            style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
          >
            15×15
          </span>
        </div>

        <div
          className="inline-flex rounded p-0.5 border"
          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
        >
          {(
            [
              { id: 'split', label: t.splitView },
              { id: 'book', label: t.orderBook },
              { id: 'depth', label: t.depthChart },
            ] as const
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              data-testid={`ob-view-${mode.id}`}
              onClick={() => setViewMode(mode.id)}
              className="px-2 py-0.5 text-[10px] font-medium rounded transition-colors cursor-pointer"
              style={{
                backgroundColor: viewMode === mode.id ? 'var(--bg-elevated)' : 'transparent',
                color: viewMode === mode.id ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      {/* Depth Mountain Panel when Split or Depth */}
      {(viewMode === 'depth' || viewMode === 'split') && (
        <div
          className="border-b"
          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
        >
          <DepthChartSvg
            book={book}
            compact={viewMode === 'split'}
            onSelectPrice={(p) => onSelectPrice(p, p >= book.midPrice ? 'sell' : 'buy')}
          />
        </div>
      )}

      {/* L2 Orderbook Heatmap Rows */}
      {(viewMode === 'book' || viewMode === 'split') && (
        <div className="flex flex-col flex-1 min-h-0">
          {/* Column Labels */}
          <div
            className="grid grid-cols-3 px-3 py-1 text-[10px] font-mono-num uppercase tracking-wider border-b"
            style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}
          >
            <span>{t.price}</span>
            <span className="text-right">{t.size}</span>
            <span className="text-right">{t.cumTotal}</span>
          </div>

          {/* Ask Ladder (crimson) */}
          <div className="flex flex-col py-0.5">
            {visibleAsks.map((lvl, idx) => {
              const widthPct = Math.min(100, (lvl.cumulativeQty / maxDepthRef) * 100);
              return (
                <button
                  key={`ask-${lvl.price}-${idx}`}
                  type="button"
                  data-testid={`ob-ask-row-${idx}`}
                  onClick={() => onSelectPrice(lvl.price, 'buy')}
                  className="relative grid grid-cols-3 items-center px-3 py-[2.5px] text-[11px] font-mono-num text-left hover:brightness-125 transition-all cursor-pointer"
                  title={t.clickToQuote}
                >
                  <div
                    className="absolute inset-y-0 right-0 pointer-events-none"
                    style={{ width: `${widthPct}%`, backgroundColor: 'var(--ask-bar)' }}
                  />
                  <span className="relative z-10 font-semibold flex items-center gap-1" style={{ color: 'var(--ask-color)' }}>
                    {lvl.hasUserOrder && (
                      <span
                        className="w-1.5 h-1.5 rounded-full inline-block"
                        style={{ backgroundColor: 'var(--accent-amber)' }}
                      />
                    )}
                    {lvl.price.toFixed(cfg.priceDecimals)}
                  </span>
                  <span className="relative z-10 text-right" style={{ color: 'var(--text-primary)' }}>
                    {lvl.qty.toFixed(cfg.qtyDecimals)}
                  </span>
                  <span className="relative z-10 text-right" style={{ color: 'var(--text-secondary)' }}>
                    {lvl.cumulativeQty.toFixed(cfg.qtyDecimals)}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Mid-Price & Spread Strip */}
          <div
            className="flex items-center justify-between px-3 py-1.5 border-y font-mono-num"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-elevated)',
            }}
          >
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                {book.midPrice.toFixed(cfg.priceDecimals)}
              </span>
              <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {cfg.quoteCurrency}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[10px]">
              <span style={{ color: 'var(--text-muted)' }}>{t.spread}:</span>
              <span
                className="px-1.5 py-0.5 rounded font-semibold"
                style={{
                  backgroundColor: book.spreadBps > 8 ? 'var(--ask-soft)' : 'var(--accent-amber-soft)',
                  color: book.spreadBps > 8 ? 'var(--ask-color)' : 'var(--accent-amber)',
                }}
              >
                {book.spreadBps.toFixed(2)} bps
              </span>
            </div>
          </div>

          {/* Bid Ladder (emerald) */}
          <div className="flex flex-col py-0.5">
            {visibleBids.map((lvl, idx) => {
              const widthPct = Math.min(100, (lvl.cumulativeQty / maxDepthRef) * 100);
              return (
                <button
                  key={`bid-${lvl.price}-${idx}`}
                  type="button"
                  data-testid={`ob-bid-row-${idx}`}
                  onClick={() => onSelectPrice(lvl.price, 'sell')}
                  className="relative grid grid-cols-3 items-center px-3 py-[2.5px] text-[11px] font-mono-num text-left hover:brightness-125 transition-all cursor-pointer"
                  title={t.clickToQuote}
                >
                  <div
                    className="absolute inset-y-0 right-0 pointer-events-none"
                    style={{ width: `${widthPct}%`, backgroundColor: 'var(--bid-bar)' }}
                  />
                  <span className="relative z-10 font-semibold flex items-center gap-1" style={{ color: 'var(--bid-color)' }}>
                    {lvl.hasUserOrder && (
                      <span
                        className="w-1.5 h-1.5 rounded-full inline-block"
                        style={{ backgroundColor: 'var(--accent-amber)' }}
                      />
                    )}
                    {lvl.price.toFixed(cfg.priceDecimals)}
                  </span>
                  <span className="relative z-10 text-right" style={{ color: 'var(--text-primary)' }}>
                    {lvl.qty.toFixed(cfg.qtyDecimals)}
                  </span>
                  <span className="relative z-10 text-right" style={{ color: 'var(--text-secondary)' }}>
                    {lvl.cumulativeQty.toFixed(cfg.qtyDecimals)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Compact Recent Institutional Tape */}
      {viewMode === 'depth' && (
        <div className="border-t flex-1 min-h-0 flex flex-col" style={{ borderColor: 'var(--border-hairline)' }}>
          <div
            className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider border-b"
            style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}
          >
            {t.recentTape}
          </div>
          <div className="overflow-y-auto terminal-scroll max-h-[180px] px-3 py-1 space-y-0.5">
            {tape.slice(0, 12).map((p) => (
              <div
                key={p.id}
                className="grid grid-cols-3 text-[10px] font-mono-num py-0.5"
                style={{
                  backgroundColor: p.isWhale ? 'var(--accent-amber-soft)' : 'transparent',
                }}
              >
                <span style={{ color: p.side === 'buy' ? 'var(--bid-color)' : 'var(--ask-color)' }}>
                  {p.price.toFixed(cfg.priceDecimals)}
                </span>
                <span className="text-right" style={{ color: 'var(--text-primary)' }}>
                  {p.qty.toFixed(cfg.qtyDecimals)}
                </span>
                <span className="text-right" style={{ color: 'var(--text-muted)' }}>
                  {new Date(p.timestamp).toISOString().slice(11, 19)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
