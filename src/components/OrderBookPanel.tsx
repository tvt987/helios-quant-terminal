import React, { useMemo, useState } from 'react';
import { MARKETS_BY_SYMBOL } from '../data/markets';
import { computePercentile, getQuickScalpQty } from '../engines/bookmapBattleEngine';
import type { Translations } from '../i18n/translations';
import type { OrderBook, OrderSide, TapePrint } from '../types/quant';
import { DepthChartSvg } from './DepthChartSvg';
import { BoltIcon } from './Icons';

interface OrderBookPanelProps {
  book: OrderBook;
  tape: TapePrint[];
  t: Translations;
  onSelectPrice: (price: number, suggestedSide: OrderSide) => void;
  onInstantLimitOrder: (price: number, side: OrderSide, qty: number) => void;
}

type BookViewMode = 'split' | 'book' | 'depth';

export const OrderBookPanel: React.FC<OrderBookPanelProps> = ({
  book,
  tape,
  t,
  onSelectPrice,
  onInstantLimitOrder,
}) => {
  const [viewMode, setViewMode] = useState<BookViewMode>('split');
  const [oneClickMode, setOneClickMode] = useState<boolean>(false);
  const cfg = MARKETS_BY_SYMBOL[book.symbol];
  const instantQty = getQuickScalpQty(book.symbol);

  // Show all 15 asks & 15 bids in 'book' mode, or compact 8+8 in 'split' mode so depth mountain is also visible above the fold
  const visibleCount = viewMode === 'book' ? 15 : 8;
  const visibleAsks = [...book.asks.slice(0, visibleCount)].reverse();
  const visibleBids = book.bids.slice(0, visibleCount);

  const maxAskCum = Math.max(1e-9, visibleAsks[0]?.cumulativeQty ?? 1);
  const maxBidCum = Math.max(1e-9, visibleBids[visibleBids.length - 1]?.cumulativeQty ?? 1);
  const maxDepthRef = Math.max(maxAskCum, maxBidCum);

  const whaleNotionalCutoff = useMemo(() => {
    const allNotionals = [...book.bids, ...book.asks].map((l) => l.notionalUsd);
    return computePercentile(allNotionals, 0.8);
  }, [book.bids, book.asks]);

  const handleRowClick = (price: number, rowBookSide: 'bid' | 'ask') => {
    if (oneClickMode) {
      // Resting maker limit on that side of the book: click Bid -> Buy Limit, click Ask -> Sell Limit
      const orderSide: OrderSide = rowBookSide === 'bid' ? 'buy' : 'sell';
      onInstantLimitOrder(price, orderSide, instantQty);
    } else {
      // Classic quote-to-ticket mode
      onSelectPrice(price, rowBookSide === 'ask' ? 'buy' : 'sell');
    }
  };

  return (
    <div className="panel-card rounded-lg flex flex-col min-w-0 overflow-hidden h-full">
      {/* Header & View Switcher + 1-Click Instant Limit Toggle */}
      <div
        className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 border-b"
        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-semibold tracking-wide uppercase truncate">
            {t.orderBook}
          </span>
          <button
            type="button"
            data-testid="ob-oneclick-toggle"
            onClick={() => setOneClickMode((v) => !v)}
            title={
              oneClickMode
                ? `1-Click Limit ON: Click Bid=Buy Limit / Ask=Sell Limit (${instantQty})`
                : 'Enable 1-Click Instant Resting Limit Orders on DOM Ladder'
            }
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-mono-num font-bold border transition-all cursor-pointer"
            style={{
              borderColor: oneClickMode ? '#fbbf24' : 'var(--border-strong)',
              backgroundColor: oneClickMode ? 'rgba(251, 191, 36, 0.16)' : 'var(--bg-canvas)',
              color: oneClickMode ? '#fbbf24' : 'var(--text-secondary)',
            }}
          >
            <BoltIcon className="w-2.5 h-2.5" />
            <span>{oneClickMode ? `1-CLICK ${instantQty}` : '1-Click'}</span>
          </button>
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
              className="px-1.5 py-0.5 text-[9.5px] font-medium rounded transition-colors cursor-pointer"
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

      {/* 1-Click Mode Active Notice */}
      {oneClickMode && (
        <div
          data-testid="ob-oneclick-banner"
          className="px-2.5 py-1 text-[9.5px] font-mono-num border-b flex items-center justify-between"
          style={{
            borderColor: 'rgba(251, 191, 36, 0.35)',
            backgroundColor: 'rgba(251, 191, 36, 0.09)',
            color: '#fde68a',
          }}
        >
          <span>DOM 1-CLICK ACTIVE: Bid=Buy Lmt · Ask=Sell Lmt</span>
          <span className="font-bold">Qty {instantQty}</span>
        </div>
      )}

      {/* Depth Mountain Panel when Split or Depth */}
      {(viewMode === 'depth' || viewMode === 'split') && (
        <div
          className="border-b"
          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
        >
          <DepthChartSvg
            book={book}
            compact={viewMode === 'split'}
            onSelectPrice={(p) =>
              handleRowClick(p, p >= book.midPrice ? 'ask' : 'bid')
            }
          />
        </div>
      )}

      {/* L2 Orderbook Heatmap Rows */}
      {(viewMode === 'book' || viewMode === 'split') && (
        <div className="flex flex-col flex-1 min-h-0">
          {/* Column Labels */}
          <div
            className="grid grid-cols-3 px-2.5 py-1 text-[10px] font-mono-num uppercase tracking-wider border-b"
            style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}
          >
            <span>{t.price}</span>
            <span className="text-right">{t.size}</span>
            <span className="text-right">{t.cumTotal}</span>
          </div>

          {/* Ask Ladder (crimson + whale amber accent) */}
          <div className="flex flex-col py-0.5">
            {visibleAsks.map((lvl, idx) => {
              const widthPct = Math.min(100, (lvl.cumulativeQty / maxDepthRef) * 100);
              const isWhale = lvl.notionalUsd >= whaleNotionalCutoff && whaleNotionalCutoff > 0;
              return (
                <button
                  key={`ask-${lvl.price}-${idx}`}
                  type="button"
                  data-testid={`ob-ask-row-${idx}`}
                  onClick={() => handleRowClick(lvl.price, 'ask')}
                  className="relative grid grid-cols-3 items-center px-2.5 py-[2.5px] text-[11px] font-mono-num text-left hover:brightness-125 transition-all cursor-pointer"
                  title={
                    oneClickMode
                      ? `1-Click SELL LIMIT ${instantQty} @ ${lvl.price.toFixed(cfg.priceDecimals)}`
                      : t.clickToQuote
                  }
                >
                  <div
                    className="absolute inset-y-0 right-0 pointer-events-none"
                    style={{
                      width: `${widthPct}%`,
                      backgroundColor: isWhale ? 'rgba(245, 158, 11, 0.22)' : 'var(--ask-bar)',
                    }}
                  />
                  <span
                    className="relative z-10 font-semibold flex items-center gap-1"
                    style={{ color: 'var(--ask-color)' }}
                  >
                    {lvl.hasUserOrder && (
                      <span
                        className="w-1.5 h-1.5 rounded-full inline-block"
                        style={{ backgroundColor: 'var(--accent-cyan)' }}
                      />
                    )}
                    {isWhale && !lvl.hasUserOrder && (
                      <span
                        className="w-1 h-2.5 rounded-xs inline-block"
                        style={{ backgroundColor: '#fbbf24' }}
                      />
                    )}
                    {lvl.price.toFixed(cfg.priceDecimals)}
                  </span>
                  <span
                    className="relative z-10 text-right"
                    style={{ color: isWhale ? '#fde68a' : 'var(--text-primary)' }}
                  >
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
            className="flex items-center justify-between px-2.5 py-1.5 border-y font-mono-num"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-elevated)',
            }}
          >
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                {book.midPrice.toFixed(cfg.priceDecimals)}
              </span>
              <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {cfg.quoteCurrency}
              </span>
            </div>
            <div className="flex items-center gap-1 text-[10px]">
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

          {/* Bid Ladder (emerald + whale amber accent) */}
          <div className="flex flex-col py-0.5">
            {visibleBids.map((lvl, idx) => {
              const widthPct = Math.min(100, (lvl.cumulativeQty / maxDepthRef) * 100);
              const isWhale = lvl.notionalUsd >= whaleNotionalCutoff && whaleNotionalCutoff > 0;
              return (
                <button
                  key={`bid-${lvl.price}-${idx}`}
                  type="button"
                  data-testid={`ob-bid-row-${idx}`}
                  onClick={() => handleRowClick(lvl.price, 'bid')}
                  className="relative grid grid-cols-3 items-center px-2.5 py-[2.5px] text-[11px] font-mono-num text-left hover:brightness-125 transition-all cursor-pointer"
                  title={
                    oneClickMode
                      ? `1-Click BUY LIMIT ${instantQty} @ ${lvl.price.toFixed(cfg.priceDecimals)}`
                      : t.clickToQuote
                  }
                >
                  <div
                    className="absolute inset-y-0 right-0 pointer-events-none"
                    style={{
                      width: `${widthPct}%`,
                      backgroundColor: isWhale ? 'rgba(245, 158, 11, 0.22)' : 'var(--bid-bar)',
                    }}
                  />
                  <span
                    className="relative z-10 font-semibold flex items-center gap-1"
                    style={{ color: 'var(--bid-color)' }}
                  >
                    {lvl.hasUserOrder && (
                      <span
                        className="w-1.5 h-1.5 rounded-full inline-block"
                        style={{ backgroundColor: 'var(--accent-cyan)' }}
                      />
                    )}
                    {isWhale && !lvl.hasUserOrder && (
                      <span
                        className="w-1 h-2.5 rounded-xs inline-block"
                        style={{ backgroundColor: '#fbbf24' }}
                      />
                    )}
                    {lvl.price.toFixed(cfg.priceDecimals)}
                  </span>
                  <span
                    className="relative z-10 text-right"
                    style={{ color: isWhale ? '#fde68a' : 'var(--text-primary)' }}
                  >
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
            className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider border-b"
            style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}
          >
            {t.recentTape}
          </div>
          <div className="overflow-y-auto terminal-scroll max-h-[180px] px-2.5 py-1 space-y-0.5">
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
