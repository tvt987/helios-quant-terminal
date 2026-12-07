import React, { startTransition, useDeferredValue, useMemo, useState } from 'react';
import { MARKETS_BY_SYMBOL, MARKET_LIST } from '../data/markets';
import { optimizeSmartOrderRoute } from '../engines/smartRouterEngine';
import type { Translations } from '../i18n/translations';
import type {
  MarketState,
  MarketSymbol,
  OrderSide,
  SorResult,
  SorUrgency,
} from '../types/quant';
import { SmartRouterIcon } from './Icons';

interface SmartOrderRouterPanelProps {
  activeSymbol: MarketSymbol;
  markets: Record<MarketSymbol, MarketState>;
  t: Translations;
}

const NOTIONAL_PRESETS = [
  { label: '$250K', value: 250_000 },
  { label: '$1M', value: 1_000_000 },
  { label: '$2.5M', value: 2_500_000 },
  { label: '$5M', value: 5_000_000 },
  { label: '$10M', value: 10_000_000 },
] as const;

const URGENCY_OPTIONS: { id: SorUrgency; label: string; desc: string }[] = [
  { id: 'passive', label: 'Passive', desc: '65% Maker / Low Impact' },
  { id: 'balanced', label: 'Balanced', desc: 'Optimal IS Minimization' },
  { id: 'aggressive', label: 'Aggressive', desc: '100% Taker Sweep' },
];

const VENUE_TYPE_LABELS: Record<string, string> = {
  'lit-cex': 'LIT CEX',
  'prime-ecn': 'PRIME ECN',
  'regulated-futures': 'REG FUTURES',
  'dark-pool': 'DARK POOL',
};

function fmtNotional(usd: number): string {
  if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(2)}M`;
  return `$${(usd / 1_000).toFixed(0)}K`;
}

export const SmartOrderRouterPanel: React.FC<SmartOrderRouterPanelProps> = ({
  activeSymbol,
  markets,
  t,
}) => {
  const [symbol, setSymbol] = useState<MarketSymbol>(activeSymbol);
  const [side, setSide] = useState<OrderSide>('buy');
  const [orderNotionalUsd, setOrderNotionalUsd] = useState<number>(2_500_000);
  const [urgency, setUrgency] = useState<SorUrgency>('balanced');

  const cfg = MARKETS_BY_SYMBOL[symbol];
  const refPrice = markets[symbol]?.lastPrice ?? cfg.basePrice;

  const deferredSymbol = useDeferredValue(symbol);
  const deferredSide = useDeferredValue(side);
  const deferredOrderNotionalUsd = useDeferredValue(orderNotionalUsd);
  const deferredRefPrice = useDeferredValue(refPrice);
  const deferredUrgency = useDeferredValue(urgency);

  const result: SorResult = useMemo(
    () =>
      optimizeSmartOrderRoute({
        symbol: deferredSymbol,
        side: deferredSide,
        orderNotionalUsd: deferredOrderNotionalUsd,
        referencePrice: deferredRefPrice,
        urgency: deferredUrgency,
      }),
    [deferredSymbol, deferredSide, deferredOrderNotionalUsd, deferredRefPrice, deferredUrgency],
  );

  const priceDecimals = cfg.priceDecimals + 1;

  return (
    <div
      className="flex flex-col gap-3 min-w-0"
      data-testid="smart-order-router-panel"
    >
      {/* Institutional Header */}
      <div className="panel-card rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
            style={{
              backgroundColor: 'var(--bid-soft)',
              color: 'var(--bid-color)',
            }}
          >
            <SmartRouterIcon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-base sm:text-lg font-bold tracking-tight">
              {t.sorTitle}
            </h1>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {t.sorSubtitle}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-[11px]">
          <span
            className="px-2 py-1 rounded border"
            style={{
              borderColor: 'var(--bid-color)',
              backgroundColor: 'var(--bid-soft)',
              color: 'var(--bid-color)',
            }}
          >
            4 VENUES | KKT {result.executionTimeMs.toFixed(2)} ms
          </span>
          <span
            className="px-2 py-1 rounded border"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--accent-cyan)',
            }}
          >
            REF {refPrice.toFixed(cfg.priceDecimals)} {cfg.quoteCurrency}
          </span>
        </div>
      </div>

      {/* Institutional Order Parameters Control Studio */}
      <div className="panel-card rounded-lg p-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-end font-mono-num">
        {/* Market + Side */}
        <div className="lg:col-span-3 flex flex-col gap-2">
          <label className="flex flex-col gap-1">
            <span
              className="text-[10px] uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              Execution Instrument
            </span>
            <select
              value={symbol}
              data-testid="sor-symbol-select"
              onChange={(e) => setSymbol(e.target.value as MarketSymbol)}
              className="px-2 py-1.5 rounded border text-xs"
              style={{
                borderColor: 'var(--border-strong)',
                backgroundColor: 'var(--bg-canvas)',
                color: 'var(--text-primary)',
              }}
            >
              {MARKET_LIST.map((m) => (
                <option key={m.symbol} value={m.symbol}>
                  {m.symbol} — {m.exchange}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="sor-side-buy"
              onClick={() => setSide('buy')}
              className="py-1.5 rounded text-xs font-bold border cursor-pointer transition-colors"
              style={{
                borderColor: side === 'buy' ? 'var(--bid-color)' : 'var(--border-hairline)',
                backgroundColor: side === 'buy' ? 'var(--bid-soft)' : 'var(--bg-canvas)',
                color: side === 'buy' ? 'var(--bid-color)' : 'var(--text-muted)',
              }}
            >
              BUY / ACCUMULATE
            </button>
            <button
              type="button"
              data-testid="sor-side-sell"
              onClick={() => setSide('sell')}
              className="py-1.5 rounded text-xs font-bold border cursor-pointer transition-colors"
              style={{
                borderColor: side === 'sell' ? 'var(--ask-color)' : 'var(--border-hairline)',
                backgroundColor: side === 'sell' ? 'var(--ask-soft)' : 'var(--bg-canvas)',
                color: side === 'sell' ? 'var(--ask-color)' : 'var(--text-muted)',
              }}
            >
              SELL / LIQUIDATE
            </button>
          </div>
        </div>

        {/* Institutional Order Size Slider ($250K - $10M) */}
        <div className="lg:col-span-5 flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span
              className="text-[10px] uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              Parent Institutional Order Size ($250K – $10M)
            </span>
            <strong
              className="text-sm"
              style={{ color: 'var(--accent-amber)' }}
              data-testid="sor-notional-display"
            >
              ${orderNotionalUsd.toLocaleString('en-US')} ({result.totalQty.toFixed(cfg.qtyDecimals)} units)
            </strong>
          </div>

          <input
            type="range"
            data-testid="sor-notional-slider"
            min={250_000}
            max={10_000_000}
            step={50_000}
            value={orderNotionalUsd}
            onChange={(e) => setOrderNotionalUsd(Number(e.target.value))}
            className="w-full accent-amber-500 cursor-pointer"
          />

          <div className="flex flex-wrap items-center gap-1.5">
            {NOTIONAL_PRESETS.map((p) => {
              const active = orderNotionalUsd === p.value;
              return (
                <button
                  key={p.value}
                  type="button"
                  data-testid={`sor-preset-${p.value}`}
                  onClick={() => startTransition(() => setOrderNotionalUsd(p.value))}
                  className="px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer"
                  style={{
                    borderColor: active ? 'var(--accent-amber)' : 'var(--border-hairline)',
                    backgroundColor: active ? 'var(--accent-amber-soft)' : 'var(--bg-canvas)',
                    color: active ? 'var(--accent-amber)' : 'var(--text-secondary)',
                  }}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Execution Urgency Profile */}
        <div className="lg:col-span-4 flex flex-col gap-1">
          <span
            className="text-[10px] uppercase tracking-wider"
            style={{ color: 'var(--text-muted)' }}
          >
            Execution Urgency / Toxicity Profile
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {URGENCY_OPTIONS.map((opt) => {
              const active = urgency === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`sor-urgency-${opt.id}`}
                  onClick={() => startTransition(() => setUrgency(opt.id))}
                  className="p-2 rounded border text-left cursor-pointer transition-colors"
                  style={{
                    borderColor: active ? 'var(--accent-cyan)' : 'var(--border-hairline)',
                    backgroundColor: active ? 'var(--bg-elevated)' : 'var(--bg-canvas)',
                  }}
                >
                  <div
                    className="text-[11px] font-bold"
                    style={{ color: active ? 'var(--accent-cyan)' : 'var(--text-primary)' }}
                  >
                    {opt.label}
                  </div>
                  <div className="text-[9px] mt-0.5 leading-tight" style={{ color: 'var(--text-muted)' }}>
                    {opt.desc}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Hero Implementation Shortfall Savings & VWAP Telemetry Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 font-mono-num">
        <div className="panel-card rounded-lg p-3">
          <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Slippage Saved vs Single-Venue
          </div>
          <div
            className="text-lg sm:text-xl font-bold mt-1"
            style={{ color: 'var(--bid-color)' }}
            data-testid="sor-bps-saved"
          >
            +{result.slippageSavedBps.toFixed(2)} bps
          </div>
          <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            vs {result.singleVenueBaseline.venueName} ({result.singleVenueBaseline.totalCostBps.toFixed(2)} bps)
          </div>
        </div>

        <div className="panel-card rounded-lg p-3">
          <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Implementation Shortfall Saved ($)
          </div>
          <div
            className="text-lg sm:text-xl font-bold mt-1"
            style={{ color: 'var(--bid-color)' }}
            data-testid="sor-dollar-saved"
          >
            +${result.dollarSavedUsd.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            vs Best Single Venue: +${result.vsBestSingleSavedUsd.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })} ({result.vsBestSingleSavedBps.toFixed(2)} bps)
          </div>
        </div>

        <div className="panel-card rounded-lg p-3">
          <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            SOR Blended VWAP Execution
          </div>
          <div
            className="text-lg sm:text-xl font-bold mt-1"
            style={{ color: 'var(--accent-cyan)' }}
            data-testid="sor-vwap-price"
          >
            {result.sorVwapPrice.toFixed(priceDecimals)}
          </div>
          <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Sweep: {result.singleVenueBaseline.execPrice.toFixed(priceDecimals)} (Δ {result.vwapImprovementAbs.toFixed(priceDecimals)})
          </div>
        </div>

        <div className="panel-card rounded-lg p-3">
          <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Total SOR Execution Cost
          </div>
          <div
            className="text-lg sm:text-xl font-bold mt-1"
            style={{ color: 'var(--accent-amber)' }}
            data-testid="sor-total-cost-bps"
          >
            {result.sorTotalCostBps.toFixed(2)} bps
          </div>
          <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Impact {result.sorMarketImpactBps.toFixed(2)} + Fee {result.sorFeeBps.toFixed(2)} + Spd {result.sorSpreadCostBps.toFixed(2)}
          </div>
        </div>
      </div>

      {/* Main Analytics Split: Multi-Venue Fill Allocation Bars (7) + Implementation Shortfall SVG (5) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Multi-Venue Optimal Child-Order Fill Allocation Bars */}
        <section
          className="panel-card rounded-lg overflow-hidden lg:col-span-7 flex flex-col"
          data-testid="sor-venue-allocations"
        >
          <div
            className="px-3.5 py-2 border-b flex flex-wrap items-center justify-between gap-2"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-subtle)',
            }}
          >
            <span className="text-xs font-bold uppercase tracking-wide">
              Optimal Multi-Venue Child Order Allocation (KKT Equalized Marginal Cost)
            </span>
            <span className="text-[10px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
              Total Allocated: {fmtNotional(result.orderNotionalUsd)} (100.0%)
            </span>
          </div>

          <div className="p-3.5 flex flex-col gap-3 font-mono-num">
            {result.allocations.map((alloc) => (
              <div
                key={alloc.venueId}
                data-testid={`sor-venue-row-${alloc.venueId}`}
                className="p-2.5 rounded-lg border"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-canvas)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: alloc.accentColor }}
                    />
                    <span className="font-bold">{alloc.venueName}</span>
                    <span
                      className="text-[9px] px-1.5 py-0.5 rounded font-semibold"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {VENUE_TYPE_LABELS[alloc.venueType]}
                    </span>
                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {alloc.latencyMs}ms
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-bold" style={{ color: alloc.accentColor }}>
                      {alloc.allocationPct.toFixed(1)}%
                    </span>
                    <span className="font-semibold">
                      ${alloc.allocatedNotionalUsd.toLocaleString('en-US', {
                        maximumFractionDigits: 0,
                      })}
                    </span>
                  </div>
                </div>

                {/* Allocation Fill Bar */}
                <div
                  className="w-full h-2.5 rounded-full overflow-hidden mt-2"
                  style={{ backgroundColor: 'var(--bg-elevated)' }}
                >
                  <div
                    className="h-full rounded-full transition-all duration-200"
                    style={{
                      width: `${Math.max(1.5, Math.min(100, alloc.allocationPct))}%`,
                      backgroundColor: alloc.accentColor,
                    }}
                  />
                </div>

                {/* Child Slice Microstructure Breakdown */}
                <div
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[10px] mt-2"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span>Child Qty: {alloc.childQty.toFixed(cfg.qtyDecimals)}</span>
                  <span>Impact: {alloc.marketImpactBps.toFixed(2)} bps</span>
                  <span>Fee: {alloc.effectiveFeeBps.toFixed(2)} bps</span>
                  <span>Spread: {alloc.spreadCostBps.toFixed(2)} bps</span>
                  <span style={{ color: 'var(--text-primary)' }} className="font-semibold">
                    All-In: {alloc.totalVenueCostBps.toFixed(2)} bps @ {alloc.venueExecPrice.toFixed(priceDecimals)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Implementation Shortfall Cost Comparison SVG (SOR vs Single-Venue Sweeps) */}
        <section className="panel-card rounded-lg overflow-hidden lg:col-span-5 flex flex-col">
          <div
            className="px-3.5 py-2 border-b flex flex-wrap items-center justify-between gap-2"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-subtle)',
            }}
          >
            <span className="text-xs font-bold uppercase tracking-wide">
              Implementation Shortfall Breakdown (bps)
            </span>
            <div className="flex items-center gap-2 text-[9px] font-mono-num">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs inline-block" style={{ backgroundColor: 'var(--accent-cyan)' }} />
                Spread
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs inline-block" style={{ backgroundColor: 'var(--accent-amber)' }} />
                Impact
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs inline-block" style={{ backgroundColor: 'var(--accent-indigo)' }} />
                Fees
              </span>
            </div>
          </div>

          <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
            <ShortfallComparisonSvg result={result} />

            {/* Cost Comparison Table */}
            <div className="overflow-x-auto terminal-scroll">
              <table className="w-full border-collapse text-[11px] font-mono-num">
                <thead>
                  <tr
                    className="border-b text-[9px] uppercase"
                    style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}
                  >
                    <th className="py-1.5 text-left">Execution Path</th>
                    <th className="py-1.5 text-right">All-In bps</th>
                    <th className="py-1.5 text-right">Total Cost ($)</th>
                    <th className="py-1.5 text-right">Delta vs SOR</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    className="border-b font-bold"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bid-soft)',
                    }}
                  >
                    <td className="py-1.5 px-1.5" style={{ color: 'var(--bid-color)' }}>
                      HELIOS MULTI-VENUE SOR
                    </td>
                    <td className="py-1.5 text-right" style={{ color: 'var(--bid-color)' }}>
                      {result.sorTotalCostBps.toFixed(2)}
                    </td>
                    <td className="py-1.5 text-right">
                      ${result.sorTotalCostUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                    </td>
                    <td className="py-1.5 text-right" style={{ color: 'var(--bid-color)' }}>
                      OPTIMAL
                    </td>
                  </tr>
                  {result.allSingleVenueBenchmarks.map((b) => {
                    const extraBps = Math.max(0, b.totalCostBps - result.sorTotalCostBps);
                    return (
                      <tr
                        key={b.venueId}
                        className="border-b"
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        <td className="py-1.5 px-1.5 truncate max-w-[155px]">{b.venueName}</td>
                        <td className="py-1.5 text-right">{b.totalCostBps.toFixed(2)}</td>
                        <td className="py-1.5 text-right">
                          ${b.totalCostUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                        </td>
                        <td className="py-1.5 text-right" style={{ color: 'var(--ask-color)' }}>
                          +{extraBps.toFixed(2)} bps
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

const ShortfallComparisonSvg: React.FC<{ result: SorResult }> = ({ result }) => {
  const rows = [
    {
      label: 'HELIOS SOR',
      spread: result.sorSpreadCostBps,
      impact: result.sorMarketImpactBps,
      fee: result.sorFeeBps,
      total: result.sorTotalCostBps,
      isOptimal: true,
    },
    ...result.allSingleVenueBenchmarks.map((b) => ({
      label: b.venueName
        .replace('Binance Institutional', 'Binance Sweep')
        .replace('Coinbase Prime', 'Coinbase Sweep')
        .replace('CME Globex', 'CME Sweep')
        .replace('VN30F1M HOSE Dark Pool', 'HOSE Dark Only'),
      spread: b.spreadCostBps,
      impact: b.marketImpactBps,
      fee: b.feeBps,
      total: b.totalCostBps,
      isOptimal: false,
    })),
  ];

  const maxBps = Math.max(4, ...rows.map((r) => r.total)) * 1.15;
  const W = 440;
  const rowH = 38;
  const padL = 112;
  const padR = 54;
  const padT = 10;
  const H = padT + rows.length * rowH + 8;
  const barMaxW = W - padL - padR;

  const wOf = (bps: number) => Math.max(0, (bps / maxBps) * barMaxW);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-auto block"
      data-testid="sor-cost-comparison-svg"
    >
      {rows.map((r, idx) => {
        const y = padT + idx * rowH;
        const barY = y + 9;
        const barH = 16;
        const wSpread = wOf(r.spread);
        const wImpact = wOf(r.impact);
        const wFee = wOf(r.fee);
        const totalW = wSpread + wImpact + wFee;

        return (
          <g key={r.label}>
            <text
              x={padL - 8}
              y={barY + 11}
              textAnchor="end"
              fontSize="10"
              fontWeight={r.isOptimal ? '700' : '500'}
              fill={r.isOptimal ? 'var(--bid-color)' : 'var(--text-secondary)'}
              fontFamily="JetBrains Mono, monospace"
            >
              {r.label}
            </text>

            {/* Background track */}
            <rect
              x={padL}
              y={barY}
              width={barMaxW}
              height={barH}
              rx="3"
              fill="var(--bg-canvas)"
              stroke={r.isOptimal ? 'var(--bid-color)' : 'var(--border-hairline)'}
              strokeWidth={r.isOptimal ? '1.2' : '0.8'}
            />

            {/* Stacked segments: Spread + Impact + Fee */}
            <rect
              x={padL}
              y={barY}
              width={wSpread}
              height={barH}
              fill="var(--accent-cyan)"
              rx="2"
            />
            <rect
              x={padL + wSpread}
              y={barY}
              width={wImpact}
              height={barH}
              fill="var(--accent-amber)"
            />
            <rect
              x={padL + wSpread + wImpact}
              y={barY}
              width={wFee}
              height={barH}
              fill="var(--accent-indigo)"
              rx="2"
            />

            <text
              x={padL + Math.min(barMaxW + 6, totalW + 6)}
              y={barY + 11.5}
              fontSize="10"
              fontWeight="700"
              fill={r.isOptimal ? 'var(--bid-color)' : 'var(--text-primary)'}
              fontFamily="JetBrains Mono, monospace"
            >
              {r.total.toFixed(1)}b
            </text>
          </g>
        );
      })}
    </svg>
  );
};

export default SmartOrderRouterPanel;
