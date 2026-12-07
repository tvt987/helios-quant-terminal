import React, { startTransition, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { MARKETS_BY_SYMBOL, roundToLot } from '../data/markets';
import { previewOrderExecution } from '../engines/matchingEngine';
import { calculateBlackScholes } from '../engines/optionsGreeksEngine';
import { evaluateRegimeImpliedVol, mapUvToStrikeAndDte, type VolRegimeId } from '../graphics/heliosWebgl2HybridEngine';
import type {
  DeskRiskSummary,
  Locale,
  MarketState,
  OrderRequest,
  OrderSide,
  OrderType,
} from '../types/quant';

interface DeskRightRailProps {
  market: MarketState;
  risk: DeskRiskSummary;
  locale: Locale;
  quotedPrice: { price: number; side: OrderSide; seq: number } | null;
  selectedUv: [number, number];
  onSelectUv: (uv: [number, number]) => void;
  baseVolatility: number;
  onBaseVolatilityChange: (vol: number) => void;
  riskFreeRate: number;
  volRegime: VolRegimeId;
  onSubmitOrder: (request: OrderRequest, customReason?: string) => void;
  onSelectBookPrice: (price: number, side: OrderSide) => void;
  lastFeedback: { text: string; tone: 'ok' | 'err' | 'info' } | null;
}

type RailTab = 'ticket' | 'greeks' | 'ladder';

export const DeskRightRail: React.FC<DeskRightRailProps> = ({
  market,
  risk,
  locale,
  quotedPrice,
  selectedUv,
  onSelectUv,
  baseVolatility,
  onBaseVolatilityChange,
  riskFreeRate,
  volRegime,
  onSubmitOrder,
  onSelectBookPrice,
  lastFeedback,
}) => {
  const cfg = MARKETS_BY_SYMBOL[market.symbol];
  const [tab, setTab] = useState<RailTab>('ticket');
  const [side, setSide] = useState<OrderSide>('buy');
  const [orderType, setOrderType] = useState<OrderType>('market');
  const [priceStr, setPriceStr] = useState<string>(market.book.midPrice.toFixed(cfg.priceDecimals));
  const [qtyStr, setQtyStr] = useState<string>(() => {
    const raw = 35_000 / Math.max(1, market.book.midPrice * cfg.contractMultiplierUsd);
    return Math.max(cfg.lotSize, roundToLot(raw, cfg.lotSize)).toFixed(cfg.qtyDecimals);
  });
  const [leverage, setLeverage] = useState<number>(Math.min(5, cfg.maxLeverage));

  useEffect(() => {
    const c = MARKETS_BY_SYMBOL[market.symbol];
    const raw = 35_000 / Math.max(1, market.book.midPrice * c.contractMultiplierUsd);
    const cleanQty = Math.max(c.lotSize, roundToLot(raw, c.lotSize));
    setPriceStr(market.book.midPrice.toFixed(c.priceDecimals));
    setQtyStr(cleanQty.toFixed(c.qtyDecimals));
    setLeverage((prev) => Math.min(prev, c.maxLeverage));
  }, [market.symbol]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!quotedPrice) return;
    setSide(quotedPrice.side);
    setOrderType('limit');
    setPriceStr(quotedPrice.price.toFixed(cfg.priceDecimals));
    setTab('ticket');
  }, [quotedPrice, cfg.priceDecimals]);

  const parsedQty = Math.max(cfg.lotSize, Number(qtyStr) || cfg.lotSize);
  const parsedPrice = Math.max(cfg.tickSize, Number(priceStr) || market.book.midPrice);

  const requestDraft: OrderRequest = useMemo(
    () => ({
      symbol: market.symbol,
      side,
      type: orderType,
      qty: parsedQty,
      price: orderType === 'market' ? undefined : parsedPrice,
      leverage,
      icebergDisplayQty: orderType === 'iceberg' ? Math.max(cfg.lotSize, roundToLot(parsedQty * 0.25, cfg.lotSize)) : undefined,
      twapSlices: orderType === 'twap' ? 4 : undefined,
    }),
    [market.symbol, side, orderType, parsedQty, parsedPrice, leverage, cfg.lotSize],
  );

  const deferredRequestDraft = useDeferredValue(requestDraft);
  const deferredBook = useDeferredValue(market.book);
  const deferredSelectedUv = useDeferredValue(selectedUv);
  const deferredBaseVol = useDeferredValue(baseVolatility);
  const deferredVolRegime = useDeferredValue(volRegime);

  const estimate = useMemo(
    () => previewOrderExecution(deferredBook, deferredRequestDraft),
    [deferredBook, deferredRequestDraft],
  );

  const nodeAnalytics = useMemo(() => {
    const mapped = mapUvToStrikeAndDte(
      deferredSelectedUv[0],
      deferredSelectedUv[1],
      deferredBook.midPrice,
      cfg.tickSize,
    );
    const iv = evaluateRegimeImpliedVol(
      deferredBaseVol,
      mapped.strike,
      deferredBook.midPrice,
      mapped.dteDays,
      deferredVolRegime,
    );
    const g = calculateBlackScholes({
      spot: deferredBook.midPrice,
      strike: mapped.strike,
      dteDays: mapped.dteDays,
      volatility: iv,
      riskFreeRate,
    });
    return { ...mapped, iv, g };
  }, [deferredSelectedUv, deferredBook.midPrice, cfg.tickSize, deferredBaseVol, deferredVolRegime, riskFreeRate]);

  const handleQuickSweep = (sweepSide: OrderSide) => {
    const sweepQty = Math.max(
      cfg.lotSize * 2,
      roundToLot((cfg.baseDepthUsd * 0.085) / Math.max(1, market.book.midPrice * cfg.contractMultiplierUsd), cfg.lotSize),
    );
    onSubmitOrder(
      {
        symbol: market.symbol,
        side: sweepSide,
        type: 'market',
        qty: sweepQty,
        leverage: Math.min(5, cfg.maxLeverage),
      },
      `L2 Sweep ${sweepSide.toUpperCase()}`,
    );
  };

  const topAsks = useMemo(() => [...market.book.asks.slice(0, 6)].reverse(), [market.book.asks]);
  const topBids = useMemo(() => market.book.bids.slice(0, 6), [market.book.bids]);
  const maxCum = Math.max(
    1e-6,
    topAsks[0]?.cumulativeQty ?? 1,
    topBids[topBids.length - 1]?.cumulativeQty ?? 1,
  );

  return (
    <aside
      className="panel-card rounded-lg flex flex-col min-w-0 overflow-hidden h-full"
      data-testid="desk-right-rail"
    >
      {/* Rail Segmented Header */}
      <div
        className="grid grid-cols-3 gap-1 p-1.5 border-b"
        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}
      >
        {(
          [
            { id: 'ticket', en: 'Order Ticket', vi: 'Phiếu Lệnh' },
            { id: 'greeks', en: '3D Greeks', vi: '3D Greeks' },
            { id: 'ladder', en: 'BBO Ladder', vi: 'Sổ BBO' },
          ] as const
        ).map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`rail-tab-${item.id}`}
              onClick={() => startTransition(() => setTab(item.id))}
              className="py-1.5 px-1.5 rounded text-[11px] font-semibold cursor-pointer whitespace-nowrap text-center"
              style={{
                backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                border: active ? '1px solid var(--border-strong)' : '1px solid transparent',
              }}
            >
              {locale === 'vi' ? item.vi : item.en}
            </button>
          );
        })}
      </div>

      {tab === 'ticket' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitOrder(requestDraft);
          }}
          className="p-3 flex flex-col gap-2.5 flex-1 justify-between"
          data-testid="order-ticket-form"
        >
          <div className="flex flex-col gap-2.5">
            {/* Side Toggle */}
            <div
              className="grid grid-cols-2 gap-1 p-1 rounded border"
              style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
            >
              <button
                type="button"
                data-testid="side-buy-btn"
                onClick={() => setSide('buy')}
                className="py-1.5 rounded text-[11px] font-bold cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: side === 'buy' ? 'var(--bid-color)' : 'transparent',
                  color: side === 'buy' ? '#04120c' : 'var(--text-secondary)',
                }}
              >
                {locale === 'vi' ? 'MUA / LONG' : 'BUY / LONG'}
              </button>
              <button
                type="button"
                data-testid="side-sell-btn"
                onClick={() => setSide('sell')}
                className="py-1.5 rounded text-[11px] font-bold cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: side === 'sell' ? 'var(--ask-color)' : 'transparent',
                  color: side === 'sell' ? '#ffffff' : 'var(--text-secondary)',
                }}
              >
                {locale === 'vi' ? 'BÁN / SHORT' : 'SELL / SHORT'}
              </button>
            </div>

            {/* Order Type Pills */}
            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  { id: 'market', en: 'Market', vi: 'Thị Trường' },
                  { id: 'limit', en: 'Limit', vi: 'Giới Hạn' },
                  { id: 'iceberg', en: 'Iceberg', vi: 'Tảng Băng' },
                  { id: 'twap', en: 'TWAP', vi: 'TWAP' },
                ] as const
              ).map((ot) => {
                const active = orderType === ot.id;
                return (
                  <button
                    key={ot.id}
                    type="button"
                    data-testid={`ordertype-${ot.id}`}
                    onClick={() => setOrderType(ot.id)}
                    className="py-1 px-1 rounded border text-[10px] font-semibold cursor-pointer whitespace-nowrap text-center"
                    style={{
                      borderColor: active ? 'var(--accent-amber)' : 'var(--border-hairline)',
                      backgroundColor: active ? 'var(--accent-amber-soft)' : 'transparent',
                      color: active ? 'var(--accent-amber)' : 'var(--text-secondary)',
                    }}
                  >
                    {locale === 'vi' ? ot.vi : ot.en}
                  </button>
                );
              })}
            </div>

            {/* Price + Qty Inputs */}
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-mono-num uppercase" style={{ color: 'var(--text-muted)' }}>
                  {locale === 'vi' ? 'Giá Đặt' : 'Price'} ({cfg.quoteCurrency})
                </span>
                <input
                  type="number"
                  step={cfg.tickSize}
                  disabled={orderType === 'market' || orderType === 'twap'}
                  value={orderType === 'market' || orderType === 'twap' ? market.book.midPrice.toFixed(cfg.priceDecimals) : priceStr}
                  data-testid="input-limit-price"
                  onChange={(e) => setPriceStr(e.target.value)}
                  className="w-full px-2 py-1.5 rounded border text-xs font-mono-num focus:outline-none disabled:opacity-60"
                  style={{
                    borderColor: 'var(--border-strong)',
                    backgroundColor: 'var(--bg-canvas)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-mono-num uppercase" style={{ color: 'var(--text-muted)' }}>
                  {locale === 'vi' ? 'Khối Lượng' : 'Qty'} ({market.symbol.split('/')[0]})
                </span>
                <input
                  type="number"
                  min={cfg.lotSize}
                  step={cfg.lotSize}
                  value={qtyStr}
                  data-testid="input-order-qty"
                  onChange={(e) => setQtyStr(e.target.value)}
                  className="w-full px-2 py-1.5 rounded border text-xs font-mono-num focus:outline-none"
                  style={{
                    borderColor: 'var(--border-strong)',
                    backgroundColor: 'var(--bg-canvas)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>
            </div>

            {/* Leverage Slider */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[10px] font-mono-num">
                <span style={{ color: 'var(--text-muted)' }}>
                  {locale === 'vi' ? 'Đòn Bẩy Ký Quỹ' : 'Margin Leverage'}
                </span>
                <strong style={{ color: 'var(--accent-amber)' }}>
                  {leverage}x / {cfg.maxLeverage}x
                </strong>
              </div>
              <input
                type="range"
                min={1}
                max={cfg.maxLeverage}
                step={1}
                value={leverage}
                onChange={(e) => setLeverage(Number(e.target.value))}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            {/* Pre-Trade FIFO VWAP & Slippage Telemetry Box */}
            <div
              className="rounded-md border p-2.5 font-mono-num text-[11px] space-y-1"
              style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
            >
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>
                  {locale === 'vi' ? 'Giá Khớp VWAP' : 'Est. FIFO VWAP'}
                </span>
                <strong>{estimate.estVwap.toFixed(cfg.priceDecimals)}</strong>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>
                  {locale === 'vi' ? 'Trượt Giá BBO' : 'Est. Slippage'}
                </span>
                <strong style={{ color: estimate.slippageBps > 3 ? 'var(--accent-amber)' : 'var(--bid-color)' }}>
                  {estimate.slippageBps.toFixed(2)} bps
                </strong>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>
                  {locale === 'vi' ? 'Ký Quỹ / Phí' : 'Margin / Fee'}
                </span>
                <span>
                  ${Math.round(estimate.requiredMarginUsd).toLocaleString('en-US')} · ${estimate.feeUsd.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>
                  {locale === 'vi' ? 'Giá Thanh Lý' : 'Est. Liq. Price'}
                </span>
                <strong style={{ color: 'var(--ask-color)' }}>
                  {estimate.estLiquidationPrice.toFixed(cfg.priceDecimals)}
                </strong>
              </div>
            </div>

            {/* 1-Click Market Sweep Injection Buttons */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-testid="quick-sweep-buy-btn"
                onClick={() => handleQuickSweep('buy')}
                className="py-1.5 px-2 rounded border text-[10.5px] font-mono-num font-bold cursor-pointer whitespace-nowrap"
                style={{
                  borderColor: 'var(--bid-color)',
                  backgroundColor: 'var(--bid-soft)',
                  color: 'var(--bid-color)',
                }}
              >
                {locale === 'vi' ? 'Quét Mua L2' : 'Sweep Ask L2'}
              </button>
              <button
                type="button"
                data-testid="quick-sweep-sell-btn"
                onClick={() => handleQuickSweep('sell')}
                className="py-1.5 px-2 rounded border text-[10.5px] font-mono-num font-bold cursor-pointer whitespace-nowrap"
                style={{
                  borderColor: 'var(--ask-color)',
                  backgroundColor: 'var(--ask-soft)',
                  color: 'var(--ask-color)',
                }}
              >
                {locale === 'vi' ? 'Quét Bán L2' : 'Sweep Bid L2'}
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="submit"
              data-testid="submit-order-btn"
              className="w-full py-2 px-3 rounded-md text-xs font-bold cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: side === 'buy' ? 'var(--bid-color)' : 'var(--ask-color)',
                color: side === 'buy' ? '#04120c' : '#ffffff',
              }}
            >
              {side === 'buy'
                ? locale === 'vi'
                  ? 'THỰC THI LỆNH MUA'
                  : 'SUBMIT BUY ORDER'
                : locale === 'vi'
                  ? 'THỰC THI LỆNH BÁN'
                  : 'SUBMIT SELL ORDER'}
            </button>

            {lastFeedback && (
              <div
                data-testid="order-feedback-banner"
                className="px-2.5 py-1.5 rounded border text-[10px] font-mono-num leading-snug"
                style={{
                  borderColor:
                    lastFeedback.tone === 'err'
                      ? 'var(--ask-color)'
                      : lastFeedback.tone === 'ok'
                        ? 'var(--bid-color)'
                        : 'var(--accent-cyan)',
                  backgroundColor: 'var(--bg-canvas)',
                  color: 'var(--text-primary)',
                }}
              >
                {lastFeedback.text}
              </div>
            )}

            {/* Mini BBO Snapshot Footer */}
            <div
              className="pt-1.5 border-t flex items-center justify-between text-[10px] font-mono-num"
              style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}
            >
              <span>
                {locale === 'vi' ? 'Khả Dụng' : 'Free Margin'}:{' '}
                <strong style={{ color: 'var(--text-primary)' }}>
                  ${Math.round(risk.freeMarginUsd).toLocaleString('en-US')}
                </strong>
              </span>
              <span>
                BBO {market.book.bestBid.toFixed(cfg.priceDecimals)} /{' '}
                {market.book.bestAsk.toFixed(cfg.priceDecimals)}
              </span>
            </div>
          </div>
        </form>
      )}

      {tab === 'greeks' && (
        <div className="p-3 flex flex-col gap-3 flex-1 justify-between font-mono-num" data-testid="rail-greeks-panel">
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span style={{ color: 'var(--text-muted)' }}>
                {locale === 'vi' ? 'Nút Bề Mặt 3D' : 'Selected 3D Surface Node'}
              </span>
              <strong style={{ color: 'var(--accent-cyan)' }}>
                K={nodeAnalytics.strike.toFixed(cfg.priceDecimals)} · {nodeAnalytics.dteDays}D
              </strong>
            </div>

            {/* Quick Strike/Tenor Pin Presets */}
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { label: '25Δ Put 14D', uv: [0.22, 0.08] as [number, number] },
                  { label: 'ATM 30D', uv: [0.5, 0.22] as [number, number] },
                  { label: '25Δ Call 90D', uv: [0.78, 0.56] as [number, number] },
                ] as const
              ).map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => startTransition(() => onSelectUv(p.uv))}
                  className="py-1 px-1.5 rounded border text-[10px] font-semibold cursor-pointer whitespace-nowrap"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-canvas)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* ATM Base Volatility Control */}
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[10px]">
                <span style={{ color: 'var(--text-muted)' }}>
                  {locale === 'vi' ? 'Biến Động Cơ Sở ATM' : 'ATM Base Implied Vol'}
                </span>
                <strong style={{ color: 'var(--accent-amber)' }}>
                  {(baseVolatility * 100).toFixed(1)}%
                </strong>
              </div>
              <input
                type="range"
                min={15}
                max={110}
                step={1}
                value={Math.round(baseVolatility * 100)}
                onChange={(e) => onBaseVolatilityChange(Number(e.target.value) / 100)}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>

            {/* Exact Closed-Form Black-Scholes Greeks Card */}
            <div
              className="rounded-md border p-2.5 text-[11px] space-y-1.5"
              style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
            >
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Call / Put Fair</span>
                <strong>
                  ${nodeAnalytics.g.callPrice.toFixed(2)} / ${nodeAnalytics.g.putPrice.toFixed(2)}
                </strong>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Call Δ / Put Δ</span>
                <strong style={{ color: 'var(--bid-color)' }}>
                  {nodeAnalytics.g.callDelta.toFixed(4)} / {nodeAnalytics.g.putDelta.toFixed(4)}
                </strong>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Gamma (Γ)</span>
                <strong>{nodeAnalytics.g.gamma.toFixed(6)}</strong>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Vega (+1% IV)</span>
                <strong style={{ color: 'var(--accent-amber)' }}>{nodeAnalytics.g.vega.toFixed(3)}</strong>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Theta (/day)</span>
                <strong style={{ color: 'var(--ask-color)' }}>{nodeAnalytics.g.callTheta.toFixed(3)}</strong>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Rho (+1% r)</span>
                <strong>{nodeAnalytics.g.callRho.toFixed(3)}</strong>
              </div>
              <div className="flex justify-between pt-1 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
                <span style={{ color: 'var(--text-muted)' }}>Put-Call Parity |ε|</span>
                <strong style={{ color: 'var(--bid-color)' }}>
                  {nodeAnalytics.g.putCallParityResidual.toExponential(2)}
                </strong>
              </div>
            </div>
          </div>

          <p className="text-[10px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {locale === 'vi'
              ? 'Nhấp trực tiếp lên lưới 3D 64×48 để dò tia Strike & Kỳ hạn theo công thức Abramowitz-Stegun (<1e-8).'
              : 'Click directly on the 64×48 3D surface to raycast exact Strike & Expiry Greeks (<1e-8 parity).'}
          </p>
        </div>
      )}

      {tab === 'ladder' && (
        <div className="p-2.5 flex flex-col gap-1.5 flex-1 justify-between font-mono-num text-[11px]" data-testid="rail-ladder-panel">
          <div className="grid grid-cols-3 px-2 py-1 text-[9.5px] uppercase" style={{ color: 'var(--text-muted)' }}>
            <span>{locale === 'vi' ? 'Giá' : 'Price'}</span>
            <span className="text-right">{locale === 'vi' ? 'KL' : 'Size'}</span>
            <span className="text-right">{locale === 'vi' ? 'Tích Lũy' : 'Cum'}</span>
          </div>

          <div className="flex flex-col gap-0.5">
            {topAsks.map((lvl, idx) => (
              <button
                key={`ra-${lvl.price}-${idx}`}
                type="button"
                onClick={() => onSelectBookPrice(lvl.price, 'buy')}
                className="relative grid grid-cols-3 px-2 py-0.5 rounded text-left cursor-pointer overflow-hidden"
              >
                <span
                  className="absolute inset-y-0 right-0 pointer-events-none"
                  style={{
                    width: `${Math.min(100, (lvl.cumulativeQty / maxCum) * 100)}%`,
                    backgroundColor: 'var(--ask-bar)',
                  }}
                />
                <span className="relative z-10 font-semibold" style={{ color: 'var(--ask-color)' }}>
                  {lvl.price.toFixed(cfg.priceDecimals)}
                </span>
                <span className="relative z-10 text-right">{lvl.qty.toFixed(cfg.qtyDecimals)}</span>
                <span className="relative z-10 text-right" style={{ color: 'var(--text-secondary)' }}>
                  {lvl.cumulativeQty.toFixed(cfg.qtyDecimals)}
                </span>
              </button>
            ))}
          </div>

          <div
            className="px-2 py-1.5 rounded border flex items-center justify-between"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
          >
            <strong>{market.book.midPrice.toFixed(cfg.priceDecimals)}</strong>
            <span className="text-[10px]" style={{ color: 'var(--accent-amber)' }}>
              Spread {market.book.spreadBps.toFixed(2)} bps
            </span>
          </div>

          <div className="flex flex-col gap-0.5">
            {topBids.map((lvl, idx) => (
              <button
                key={`rb-${lvl.price}-${idx}`}
                type="button"
                onClick={() => onSelectBookPrice(lvl.price, 'sell')}
                className="relative grid grid-cols-3 px-2 py-0.5 rounded text-left cursor-pointer overflow-hidden"
              >
                <span
                  className="absolute inset-y-0 right-0 pointer-events-none"
                  style={{
                    width: `${Math.min(100, (lvl.cumulativeQty / maxCum) * 100)}%`,
                    backgroundColor: 'var(--bid-bar)',
                  }}
                />
                <span className="relative z-10 font-semibold" style={{ color: 'var(--bid-color)' }}>
                  {lvl.price.toFixed(cfg.priceDecimals)}
                </span>
                <span className="relative z-10 text-right">{lvl.qty.toFixed(cfg.qtyDecimals)}</span>
                <span className="relative z-10 text-right" style={{ color: 'var(--text-secondary)' }}>
                  {lvl.cumulativeQty.toFixed(cfg.qtyDecimals)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
};
