import React, { useEffect, useMemo, useState } from 'react';
import { MARKETS_BY_SYMBOL, roundToLot, roundToTick } from '../data/markets';
import { previewOrderExecution } from '../engines/matchingEngine';
import type { Translations } from '../i18n/translations';
import type {
  DeskRiskSummary,
  MarketState,
  OrderRequest,
  OrderSide,
  OrderType,
} from '../types/quant';

interface OrderTicketPanelProps {
  market: MarketState;
  risk: DeskRiskSummary;
  t: Translations;
  quotedPrice: { price: number; side: OrderSide; seq: number } | null;
  onSubmitOrder: (request: OrderRequest) => void;
  lastFeedback: { text: string; tone: 'ok' | 'err' | 'info' } | null;
}

const ORDER_TYPES: OrderType[] = ['market', 'limit', 'stop-limit', 'twap', 'iceberg'];

export const OrderTicketPanel: React.FC<OrderTicketPanelProps> = ({
  market,
  risk,
  t,
  quotedPrice,
  onSubmitOrder,
  lastFeedback,
}) => {
  const cfg = MARKETS_BY_SYMBOL[market.symbol];

  const [side, setSide] = useState<OrderSide>('buy');
  const [orderType, setOrderType] = useState<OrderType>('market');
  const [priceStr, setPriceStr] = useState<string>(market.book.midPrice.toFixed(cfg.priceDecimals));
  const [triggerStr, setTriggerStr] = useState<string>(
    roundToTick(market.book.midPrice * 1.005, cfg.tickSize).toFixed(cfg.priceDecimals),
  );
  const [qtyStr, setQtyStr] = useState<string>(() => {
    const defaultNotional = 25_000;
    const raw = defaultNotional / Math.max(1, market.book.midPrice * cfg.contractMultiplierUsd);
    return Math.max(cfg.lotSize, roundToLot(raw, cfg.lotSize)).toFixed(cfg.qtyDecimals);
  });
  const [leverage, setLeverage] = useState<number>(Math.min(5, cfg.maxLeverage));
  const [twapSlices, setTwapSlices] = useState<number>(5);
  const [icebergPeakStr, setIcebergPeakStr] = useState<string>('');

  // Reset sensible price/qty defaults when active market switches
  useEffect(() => {
    const c = MARKETS_BY_SYMBOL[market.symbol];
    const defaultNotional = 25_000;
    const rawQty = defaultNotional / Math.max(1, market.book.midPrice * c.contractMultiplierUsd);
    const cleanQty = Math.max(c.lotSize, roundToLot(rawQty, c.lotSize));
    setPriceStr(market.book.midPrice.toFixed(c.priceDecimals));
    setTriggerStr(roundToTick(market.book.midPrice * 1.004, c.tickSize).toFixed(c.priceDecimals));
    setQtyStr(cleanQty.toFixed(c.qtyDecimals));
    setIcebergPeakStr(Math.max(c.lotSize, roundToLot(cleanQty * 0.25, c.lotSize)).toFixed(c.qtyDecimals));
    setLeverage((prev) => Math.min(prev, c.maxLeverage));
  }, [market.symbol]); // eslint-disable-line react-hooks/exhaustive-deps

  // Populate Limit price instantly when user clicks any Bid/Ask row on the L2 Orderbook
  useEffect(() => {
    if (!quotedPrice) return;
    setSide(quotedPrice.side);
    setOrderType('limit');
    setPriceStr(quotedPrice.price.toFixed(cfg.priceDecimals));
  }, [quotedPrice, cfg.priceDecimals]);

  const parsedQty = Math.max(0, Number(qtyStr) || 0);
  const parsedPrice = Number(priceStr) || market.book.midPrice;
  const parsedTrigger = Number(triggerStr) || market.book.midPrice;
  const parsedIcebergPeak = Number(icebergPeakStr) || Math.max(cfg.lotSize, parsedQty * 0.25);

  const requestDraft: OrderRequest = useMemo(
    () => ({
      symbol: market.symbol,
      side,
      type: orderType,
      qty: parsedQty,
      price: orderType === 'market' || orderType === 'twap' ? undefined : parsedPrice,
      triggerPrice: orderType === 'stop-limit' ? parsedTrigger : undefined,
      leverage,
      twapSlices: orderType === 'twap' ? twapSlices : undefined,
      icebergDisplayQty: orderType === 'iceberg' ? parsedIcebergPeak : undefined,
    }),
    [market.symbol, side, orderType, parsedQty, parsedPrice, parsedTrigger, leverage, twapSlices, parsedIcebergPeak],
  );

  const estimate = useMemo(
    () => previewOrderExecution(market.book, requestDraft),
    [market.book, requestDraft],
  );

  const applyMarginPercent = (pct: number) => {
    const budgetMargin = risk.freeMarginUsd * pct * 0.96;
    const targetNotional = budgetMargin * leverage;
    const refPrice = orderType === 'market' || orderType === 'twap' ? market.book.midPrice : Math.max(cfg.tickSize, parsedPrice);
    const rawQty = targetNotional / Math.max(1, refPrice * cfg.contractMultiplierUsd);
    const rounded = Math.max(cfg.lotSize, roundToLot(rawQty, cfg.lotSize));
    setQtyStr(rounded.toFixed(cfg.qtyDecimals));
    setIcebergPeakStr(Math.max(cfg.lotSize, roundToLot(rounded * 0.25, cfg.lotSize)).toFixed(cfg.qtyDecimals));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmitOrder(requestDraft);
  };

  const typeLabel = (ot: OrderType): string => {
    switch (ot) {
      case 'market':
        return t.market;
      case 'limit':
        return t.limit;
      case 'stop-limit':
        return t.stopLimit;
      case 'twap':
        return t.twap;
      case 'iceberg':
        return t.iceberg;
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="panel-card rounded-lg flex flex-col min-w-0 overflow-hidden h-full"
      data-testid="order-ticket-form"
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-3 py-2 border-b"
        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}
      >
        <span className="text-xs font-semibold uppercase tracking-wide">{t.orderTicket}</span>
        <span className="text-[10px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
          {cfg.exchange}
        </span>
      </div>

      <div className="p-3 flex flex-col gap-3 flex-1">
        {/* Buy / Sell Segmented Toggle */}
        <div
          className="grid grid-cols-2 gap-1 p-1 rounded-md border"
          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
        >
          <button
            type="button"
            data-testid="side-buy-btn"
            onClick={() => setSide('buy')}
            className="py-1.5 text-xs font-bold rounded transition-all cursor-pointer"
            style={{
              backgroundColor: side === 'buy' ? 'var(--bid-color)' : 'transparent',
              color: side === 'buy' ? '#ffffff' : 'var(--text-secondary)',
            }}
          >
            {t.buyLong}
          </button>
          <button
            type="button"
            data-testid="side-sell-btn"
            onClick={() => setSide('sell')}
            className="py-1.5 text-xs font-bold rounded transition-all cursor-pointer"
            style={{
              backgroundColor: side === 'sell' ? 'var(--ask-color)' : 'transparent',
              color: side === 'sell' ? '#ffffff' : 'var(--text-secondary)',
            }}
          >
            {t.sellShort}
          </button>
        </div>

        {/* Order Type Tabs */}
        <div className="grid grid-cols-5 gap-1">
          {ORDER_TYPES.map((ot) => {
            const active = ot === orderType;
            return (
              <button
                key={ot}
                type="button"
                data-testid={`ordertype-${ot}`}
                onClick={() => setOrderType(ot)}
                className="py-1 px-1 text-[10px] font-semibold rounded border text-center transition-colors cursor-pointer truncate"
                style={{
                  borderColor: active ? 'var(--accent-amber)' : 'var(--border-hairline)',
                  backgroundColor: active ? 'var(--accent-amber-soft)' : 'transparent',
                  color: active ? 'var(--accent-amber)' : 'var(--text-secondary)',
                }}
              >
                {typeLabel(ot)}
              </button>
            );
          })}
        </div>

        {/* Conditional Stop Trigger Price */}
        {orderType === 'stop-limit' && (
          <label className="flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              {t.triggerPrice} ({cfg.quoteCurrency})
            </span>
            <input
              type="number"
              step={cfg.tickSize}
              value={triggerStr}
              data-testid="input-trigger-price"
              onChange={(e) => setTriggerStr(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded border text-xs font-mono-num focus:outline-none"
              style={{
                borderColor: 'var(--border-strong)',
                backgroundColor: 'var(--bg-canvas)',
                color: 'var(--text-primary)',
              }}
            />
          </label>
        )}

        {/* Limit / Stop-Limit / Iceberg Price */}
        {(orderType === 'limit' || orderType === 'stop-limit' || orderType === 'iceberg') && (
          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              <span>{t.limitPrice} ({cfg.quoteCurrency})</span>
              <button
                type="button"
                onClick={() =>
                  setPriceStr(
                    (side === 'buy' ? market.book.bestBid : market.book.bestAsk).toFixed(cfg.priceDecimals),
                  )
                }
                className="underline cursor-pointer"
                style={{ color: 'var(--accent-cyan)' }}
              >
                BBO
              </button>
            </div>
            <input
              type="number"
              step={cfg.tickSize}
              value={priceStr}
              data-testid="input-limit-price"
              onChange={(e) => setPriceStr(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded border text-xs font-mono-num focus:outline-none"
              style={{
                borderColor: 'var(--border-strong)',
                backgroundColor: 'var(--bg-canvas)',
                color: 'var(--text-primary)',
              }}
            />
          </label>
        )}

        {/* Quantity + Quick Margin Sizing */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            <span>{t.quantity} ({market.symbol.split('/')[0]})</span>
            <span className="font-mono-num">
              Notional: ${Math.round(estimate.notionalUsd).toLocaleString('en-US')}
            </span>
          </div>
          <input
            type="number"
            min={cfg.lotSize}
            step={cfg.lotSize}
            value={qtyStr}
            data-testid="input-order-qty"
            onChange={(e) => setQtyStr(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded border text-xs font-mono-num focus:outline-none"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--bg-canvas)',
              color: 'var(--text-primary)',
            }}
          />
          <div className="grid grid-cols-4 gap-1">
            {[0.1, 0.25, 0.5, 0.85].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => applyMarginPercent(pct)}
                className="py-0.5 text-[10px] font-mono-num rounded border cursor-pointer transition-colors"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-secondary)',
                }}
              >
                {Math.round(pct * 100)}%
              </button>
            ))}
          </div>
        </div>

        {/* TWAP Slices or Iceberg Peak Config */}
        {orderType === 'twap' && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              {t.twapSlices}
            </span>
            <div className="flex items-center gap-1">
              {[3, 5, 8].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setTwapSlices(n)}
                  className="px-2 py-0.5 text-[10px] font-mono-num rounded border cursor-pointer"
                  style={{
                    borderColor: twapSlices === n ? 'var(--accent-cyan)' : 'var(--border-hairline)',
                    backgroundColor: twapSlices === n ? 'var(--bg-elevated)' : 'transparent',
                    color: twapSlices === n ? 'var(--accent-cyan)' : 'var(--text-secondary)',
                  }}
                >
                  {n}×
                </button>
              ))}
            </div>
          </div>
        )}

        {orderType === 'iceberg' && (
          <label className="flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              {t.icebergPeak}
            </span>
            <input
              type="number"
              min={cfg.lotSize}
              step={cfg.lotSize}
              value={icebergPeakStr}
              onChange={(e) => setIcebergPeakStr(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded border text-xs font-mono-num focus:outline-none"
              style={{
                borderColor: 'var(--border-strong)',
                backgroundColor: 'var(--bg-canvas)',
                color: 'var(--text-primary)',
              }}
            />
          </label>
        )}

        {/* Leverage Slider (1x - maxLeverage) */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[10px]">
            <span className="uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              {t.leverage}
            </span>
            <span className="font-mono-num font-bold" style={{ color: 'var(--accent-amber)' }}>
              {leverage}x / {cfg.maxLeverage}x
            </span>
          </div>
          <input
            type="range"
            min={1}
            max={cfg.maxLeverage}
            step={1}
            value={leverage}
            data-testid="input-leverage"
            onChange={(e) => setLeverage(Number(e.target.value))}
            className="w-full accent-amber-500 cursor-pointer"
          />
        </div>

        {/* Pre-Trade Execution Telemetry Box */}
        <div
          className="rounded-md p-2.5 border text-[11px] font-mono-num space-y-1.5"
          style={{
            borderColor: 'var(--border-hairline)',
            backgroundColor: 'var(--bg-canvas)',
          }}
        >
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--text-muted)' }}>{t.estVwap}</span>
            <span style={{ color: 'var(--text-primary)' }}>
              {estimate.estVwap.toFixed(cfg.priceDecimals)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--text-muted)' }}>{t.estSlippage}</span>
            <span style={{ color: estimate.slippageBps > 5 ? 'var(--ask-color)' : 'var(--bid-color)' }}>
              {estimate.slippageBps.toFixed(2)} bps
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--text-muted)' }}>{t.estFee}</span>
            <span className="flex items-center gap-1.5">
              <span
                className="text-[9px] px-1 py-0.5 rounded font-semibold"
                style={{
                  backgroundColor: estimate.liquidity === 'maker' ? 'var(--bid-soft)' : 'var(--accent-amber-soft)',
                  color: estimate.liquidity === 'maker' ? 'var(--bid-color)' : 'var(--accent-amber)',
                }}
              >
                {estimate.liquidity === 'maker' ? t.makerLabel : t.takerLabel}
              </span>
              <span style={{ color: 'var(--text-primary)' }}>${estimate.feeUsd.toFixed(2)}</span>
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--text-muted)' }}>{t.reqMargin}</span>
            <span style={{ color: 'var(--text-primary)' }}>
              ${estimate.requiredMarginUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--text-muted)' }}>{t.estLiq}</span>
            <span style={{ color: 'var(--ask-color)' }}>
              {estimate.estLiquidationPrice.toFixed(cfg.priceDecimals)}
            </span>
          </div>
        </div>

        {/* Submit CTA */}
        <button
          type="submit"
          data-testid="submit-order-btn"
          className="w-full py-2.5 rounded-md text-xs font-bold tracking-wider uppercase transition-all cursor-pointer hover:brightness-110 active:scale-[0.99]"
          style={{
            backgroundColor: side === 'buy' ? 'var(--bid-color)' : 'var(--ask-color)',
            color: '#ffffff',
          }}
        >
          {side === 'buy' ? t.executeBuy : t.executeSell}
        </button>

        {/* Live Execution Feedback Banner */}
        {lastFeedback && (
          <div
            data-testid="order-feedback"
            className="px-2.5 py-1.5 rounded text-[11px] font-mono-num border"
            style={{
              borderColor:
                lastFeedback.tone === 'err'
                  ? 'var(--ask-color)'
                  : lastFeedback.tone === 'ok'
                    ? 'var(--bid-color)'
                    : 'var(--accent-amber)',
              backgroundColor:
                lastFeedback.tone === 'err'
                  ? 'var(--ask-soft)'
                  : lastFeedback.tone === 'ok'
                    ? 'var(--bid-soft)'
                    : 'var(--accent-amber-soft)',
              color: 'var(--text-primary)',
            }}
          >
            {lastFeedback.text}
          </div>
        )}

        {/* Compact Institutional Fill Tape */}
        <div
          className="mt-auto pt-2 border-t flex flex-col gap-1"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center justify-between text-[10px] font-mono-num uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            <span>{t.recentTape}</span>
            <span>{market.symbol}</span>
          </div>
          <div className="space-y-0.5 font-mono-num text-[10.5px]">
            {market.tape.slice(0, 4).map((p) => (
              <div
                key={p.id}
                className="grid grid-cols-3 items-center px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: p.isWhale ? 'var(--accent-amber-soft)' : 'transparent',
                }}
              >
                <span
                  className="font-semibold"
                  style={{ color: p.side === 'buy' ? 'var(--bid-color)' : 'var(--ask-color)' }}
                >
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
      </div>
    </form>
  );
};
