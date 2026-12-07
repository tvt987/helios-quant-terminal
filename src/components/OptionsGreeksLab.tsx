import React, { startTransition, useDeferredValue, useMemo, useState } from 'react';
import { MARKETS_BY_SYMBOL, MARKET_LIST } from '../data/markets';
import {
  SURFACE_MONEYNESS_PCTS,
  analyzeOptionStrategy,
  buildGreeksSurface,
  buildIvSmileSeries,
  calculateBlackScholes,
} from '../engines/optionsGreeksEngine';
import type { Translations } from '../i18n/translations';
import type {
  GreeksSurfaceMetric,
  Locale,
  MarketState,
  MarketSymbol,
  OptionStrategyId,
  PayoffCurvePoint,
} from '../types/quant';
import { OptionsSurfaceIcon } from './Icons';

interface OptionsGreeksLabProps {
  activeSymbol: MarketSymbol;
  markets: Record<MarketSymbol, MarketState>;
  locale: Locale;
  t: Translations;
}

interface StrategyMeta {
  id: OptionStrategyId;
  nameEn: string;
  nameVi: string;
  tag: string;
  descEn: string;
  descVi: string;
}

const OPTION_STRATEGIES: readonly StrategyMeta[] = [
  {
    id: 'long-call',
    nameEn: 'Long Call',
    nameVi: 'Mua Call (Long Call)',
    tag: 'DIRECTIONAL',
    descEn: 'Convex upside exposure with capped downside risk limited strictly to upfront call premium.',
    descVi: 'Lợi nhuận lồi không giới hạn chiều tăng, rủi ro lỗ tối đa giới hạn ở phí quyền chọn.',
  },
  {
    id: 'bull-call-spread',
    nameEn: 'Bull Call Spread',
    nameVi: 'Chênh Lệch Call Tăng',
    tag: 'VERTICAL DEBIT',
    descEn: 'Long lower-strike call financed by short higher-strike call; lowers Vega & Theta drag.',
    descVi: 'Mua Call giá thực hiện thấp và bán Call giá thực hiện cao giúp giảm chi phí Vega & Theta.',
  },
  {
    id: 'iron-condor',
    nameEn: 'Iron Condor',
    nameVi: 'Iron Condor (4 Chân)',
    tag: 'VOL HARVEST',
    descEn: 'Defined-risk 4-leg credit structure harvesting positive Theta decay inside range wings.',
    descVi: 'Cấu trúc thu phí 4 chân kiểm soát rủi ro, tối ưu lợi nhuận từ suy giảm thời gian Theta.',
  },
  {
    id: 'delta-neutral-straddle',
    nameEn: 'Delta-Neutral Straddle',
    nameVi: 'Straddle Trung Hòa Delta',
    tag: 'GAMMA / VOL',
    descEn: 'Long Call + Put at exact BSM d1=0 strike (Delta = 0.00), harvesting breakout Gamma & Vega.',
    descVi: 'Mua đồng thời Call + Put tại giá d1=0 (Delta = 0.00), hưởng lợi từ đột phá biến động Gamma.',
  },
];

const SURFACE_METRICS: readonly { id: GreeksSurfaceMetric; label: string }[] = [
  { id: 'iv', label: 'IV Smile %' },
  { id: 'delta', label: 'Delta Δ' },
  { id: 'gamma', label: 'Gamma Γ' },
  { id: 'vega', label: 'Vega ν' },
  { id: 'theta', label: 'Theta Θ' },
];

function fmtUsd(val: number): string {
  const sign = val > 0 ? '+' : val < 0 ? '-' : '';
  return `${sign}$${Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtPrice(val: number, decimals: number): string {
  return val.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function surfaceCellColor(metric: GreeksSurfaceMetric, value: number): string {
  if (metric === 'iv') {
    const norm = Math.max(0, Math.min(1, (value - 15) / 75));
    return `rgba(245, 158, 11, ${(0.1 + norm * 0.42).toFixed(2)})`;
  }
  if (metric === 'delta') {
    const norm = Math.max(0, Math.min(1, value));
    return `rgba(16, 185, 129, ${(0.08 + norm * 0.42).toFixed(2)})`;
  }
  if (metric === 'gamma') {
    const norm = Math.max(0, Math.min(1, value * 120));
    return `rgba(34, 211, 238, ${(0.08 + norm * 0.45).toFixed(2)})`;
  }
  if (metric === 'vega') {
    const norm = Math.max(0, Math.min(1, value / 250));
    return `rgba(129, 140, 248, ${(0.1 + norm * 0.44).toFixed(2)})`;
  }
  // theta (typically negative)
  const norm = Math.max(0, Math.min(1, Math.abs(value) / 80));
  return `rgba(244, 63, 94, ${(0.1 + norm * 0.42).toFixed(2)})`;
}

export const OptionsGreeksLab: React.FC<OptionsGreeksLabProps> = ({
  activeSymbol,
  markets,
  locale,
  t,
}) => {
  const [symbol, setSymbol] = useState<MarketSymbol>(activeSymbol);
  const [strategy, setStrategy] = useState<OptionStrategyId>('long-call');
  const [dteDays, setDteDays] = useState<number>(30);
  const [ivPct, setIvPct] = useState<number>(48);
  const [riskFreePct, setRiskFreePct] = useState<number>(4.5);
  const [contracts, setContracts] = useState<number>(1);
  const [surfaceMetric, setSurfaceMetric] = useState<GreeksSurfaceMetric>('iv');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const cfg = MARKETS_BY_SYMBOL[symbol];
  const liveSpot = markets[symbol]?.lastPrice ?? cfg.basePrice;
  const volDecimal = ivPct / 100;
  const rateDecimal = riskFreePct / 100;

  const deferredStrategy = useDeferredValue(strategy);
  const deferredSpot = useDeferredValue(liveSpot);
  const deferredDte = useDeferredValue(dteDays);
  const deferredVol = useDeferredValue(volDecimal);
  const deferredRate = useDeferredValue(rateDecimal);
  const deferredContracts = useDeferredValue(contracts);

  const analysis = useMemo(
    () =>
      analyzeOptionStrategy({
        strategy: deferredStrategy,
        spot: deferredSpot,
        dteDays: deferredDte,
        volatility: deferredVol,
        riskFreeRate: deferredRate,
        contracts: deferredContracts,
        gridPoints: 61,
      }),
    [deferredStrategy, deferredSpot, deferredDte, deferredVol, deferredRate, deferredContracts],
  );

  const atmReference = useMemo(
    () =>
      calculateBlackScholes({
        spot: deferredSpot,
        strike: deferredSpot,
        dteDays: deferredDte,
        volatility: deferredVol,
        riskFreeRate: deferredRate,
      }),
    [deferredSpot, deferredDte, deferredVol, deferredRate],
  );

  const ivSmile = useMemo(
    () => buildIvSmileSeries(deferredSpot, deferredDte, deferredVol, deferredRate),
    [deferredSpot, deferredDte, deferredVol, deferredRate],
  );

  const greeksSurface = useMemo(
    () => buildGreeksSurface(deferredSpot, deferredVol, deferredRate),
    [deferredSpot, deferredVol, deferredRate],
  );

  const activeMeta =
    OPTION_STRATEGIES.find((s) => s.id === strategy) ?? OPTION_STRATEGIES[0];

  const hoveredPoint: PayoffCurvePoint | null =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < analysis.payoffCurve.length
      ? analysis.payoffCurve[hoverIdx]
      : null;

  return (
    <div className="flex flex-col gap-3 min-w-0" data-testid="options-greeks-lab">
      {/* Top Institutional Header */}
      <div className="panel-card rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
            style={{
              backgroundColor: 'var(--accent-amber-soft)',
              color: 'var(--accent-amber)',
            }}
          >
            <OptionsSurfaceIcon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-base sm:text-lg font-bold tracking-tight">
              {t.optionsTitle}
            </h1>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {t.optionsSubtitle}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-[11px]">
          <span
            className="px-2 py-1 rounded border"
            data-testid="opt-parity-badge"
            style={{
              borderColor: 'var(--bid-color)',
              backgroundColor: 'var(--bid-soft)',
              color: 'var(--bid-color)',
            }}
          >
            PARITY ERR {atmReference.putCallParityResidual.toExponential(1)}
          </span>
          <span
            className="px-2 py-1 rounded border"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--accent-cyan)',
            }}
          >
            SPOT {fmtPrice(liveSpot, cfg.priceDecimals)}
          </span>
        </div>
      </div>

      {/* 4 Institutional Multi-Leg Strategy Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {OPTION_STRATEGIES.map((st) => {
          const active = st.id === strategy;
          return (
            <button
              key={st.id}
              type="button"
              data-testid={`opt-strategy-${st.id}`}
              onClick={() => {
                startTransition(() => {
                  setStrategy(st.id);
                  setHoverIdx(null);
                });
              }}
              className="panel-card rounded-lg p-3 text-left transition-all cursor-pointer"
              style={{
                borderColor: active ? 'var(--accent-amber)' : 'var(--border-hairline)',
                backgroundColor: active ? 'var(--bg-elevated)' : 'var(--bg-surface)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className="text-xs font-bold"
                  style={{ color: active ? 'var(--accent-amber)' : 'var(--text-primary)' }}
                >
                  {locale === 'vi' ? st.nameVi : st.nameEn}
                </span>
                <span
                  className="text-[9px] font-mono-num px-1.5 py-0.5 rounded font-bold"
                  style={{
                    backgroundColor: active ? 'var(--accent-amber-soft)' : 'var(--bg-canvas)',
                    color: active ? 'var(--accent-amber)' : 'var(--text-muted)',
                  }}
                >
                  {st.tag}
                </span>
              </div>
              <p
                className="text-[11px] mt-1 leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                {locale === 'vi' ? st.descVi : st.descEn}
              </p>
            </button>
          );
        })}
      </div>

      {/* Parameter Control Studio (Underlying, DTE 7-180d, IV 15-90%, Risk-Free Rate, Contracts) */}
      <div className="panel-card rounded-lg p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end font-mono-num">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Underlying Asset
          </span>
          <select
            value={symbol}
            data-testid="opt-symbol-select"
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
                {m.symbol} ({fmtPrice(markets[m.symbol]?.lastPrice ?? m.basePrice, m.priceDecimals)})
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <div className="flex justify-between text-[10px] uppercase">
            <span style={{ color: 'var(--text-muted)' }}>DTE (Days)</span>
            <strong style={{ color: 'var(--accent-cyan)' }} data-testid="opt-dte-value">
              {dteDays}d
            </strong>
          </div>
          <input
            type="range"
            data-testid="opt-dte-slider"
            min={7}
            max={180}
            step={1}
            value={dteDays}
            onChange={(e) => setDteDays(Number(e.target.value))}
            className="w-full accent-amber-500 cursor-pointer"
          />
          <div className="flex justify-between text-[9px]" style={{ color: 'var(--text-muted)' }}>
            <span>7d</span>
            <span>30d</span>
            <span>90d</span>
            <span>180d</span>
          </div>
        </label>

        <label className="flex flex-col gap-1">
          <div className="flex justify-between text-[10px] uppercase">
            <span style={{ color: 'var(--text-muted)' }}>ATM Volatility (σ)</span>
            <strong style={{ color: 'var(--accent-amber)' }} data-testid="opt-iv-value">
              {ivPct}%
            </strong>
          </div>
          <input
            type="range"
            data-testid="opt-iv-slider"
            min={15}
            max={90}
            step={1}
            value={ivPct}
            onChange={(e) => setIvPct(Number(e.target.value))}
            className="w-full accent-amber-500 cursor-pointer"
          />
          <div className="flex justify-between text-[9px]" style={{ color: 'var(--text-muted)' }}>
            <span>15%</span>
            <span>45%</span>
            <span>65%</span>
            <span>90%</span>
          </div>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Risk-Free Rate (%)
          </span>
          <input
            type="number"
            data-testid="opt-rate-input"
            min={0}
            max={12}
            step={0.25}
            value={riskFreePct}
            onChange={(e) => setRiskFreePct(Math.max(0, Math.min(12, Number(e.target.value) || 0)))}
            className="px-2 py-1.5 rounded border text-xs"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--bg-canvas)',
              color: 'var(--text-primary)',
            }}
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Position Size (Units)
          </span>
          <input
            type="number"
            data-testid="opt-contracts-input"
            min={1}
            max={100}
            step={1}
            value={contracts}
            onChange={(e) => setContracts(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
            className="px-2 py-1.5 rounded border text-xs"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--bg-canvas)',
              color: 'var(--text-primary)',
            }}
          />
        </label>
      </div>

      {/* Portfolio 5-Greek + Risk Summary KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-2 font-mono-num">
        {[
          {
            id: 'opt-net-delta',
            label: 'Delta (Δ)',
            value: `${analysis.netDelta >= 0 ? '+' : ''}${analysis.netDelta.toFixed(4)}`,
            color:
              Math.abs(analysis.netDelta) < 0.03
                ? 'var(--accent-cyan)'
                : analysis.netDelta > 0
                  ? 'var(--bid-color)'
                  : 'var(--ask-color)',
          },
          {
            id: 'opt-net-gamma',
            label: 'Gamma (Γ)',
            value: `${analysis.netGamma >= 0 ? '+' : ''}${analysis.netGamma.toFixed(6)}`,
            color: analysis.netGamma >= 0 ? 'var(--accent-cyan)' : 'var(--ask-color)',
          },
          {
            id: 'opt-net-vega',
            label: 'Vega (ν / 1%)',
            value: fmtUsd(analysis.netVega),
            color: analysis.netVega >= 0 ? 'var(--accent-indigo)' : 'var(--accent-amber)',
          },
          {
            id: 'opt-net-theta',
            label: 'Theta (Θ / day)',
            value: fmtUsd(analysis.netTheta),
            color: analysis.netTheta >= 0 ? 'var(--bid-color)' : 'var(--ask-color)',
          },
          {
            id: 'opt-net-rho',
            label: 'Rho (ρ / 1%)',
            value: fmtUsd(analysis.netRho),
            color: 'var(--text-primary)',
          },
          {
            id: 'opt-net-premium',
            label: analysis.netPremiumUsd >= 0 ? 'Net Debit' : 'Net Credit',
            value: `$${Math.abs(analysis.netPremiumUsd).toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`,
            color: analysis.netPremiumUsd >= 0 ? 'var(--accent-amber)' : 'var(--bid-color)',
          },
          {
            id: 'opt-max-profit',
            label: 'Max Profit',
            value:
              analysis.maxProfitUsd === null
                ? 'Unlimited'
                : fmtUsd(analysis.maxProfitUsd),
            color: 'var(--bid-color)',
          },
          {
            id: 'opt-max-loss',
            label: 'Max Loss',
            value:
              analysis.maxLossUsd === null ? 'Unlimited' : fmtUsd(analysis.maxLossUsd),
            color: 'var(--ask-color)',
          },
          {
            id: 'opt-pop',
            label: 'Prob. Profit',
            value: `${analysis.probabilityOfProfitPct.toFixed(1)}%`,
            color: 'var(--accent-cyan)',
          },
        ].map((kpi) => (
          <div key={kpi.id} className="panel-card rounded-lg p-2.5">
            <div className="text-[9px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              {kpi.label}
            </div>
            <div
              className="text-xs sm:text-sm font-bold mt-1 truncate"
              style={{ color: kpi.color }}
              data-testid={kpi.id}
            >
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Main Analytical Row: Interactive SVG Payoff Diagram (8) + IV Smile Curve (4) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Interactive SVG Payoff & P&L Diagram */}
        <section className="panel-card rounded-lg overflow-hidden lg:col-span-8 flex flex-col">
          <div
            className="px-3.5 py-2 border-b flex flex-wrap items-center justify-between gap-2"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-subtle)',
            }}
          >
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wide">
                Payoff &amp; P&amp;L Diagram — {activeMeta.nameEn}
              </span>
              <span
                className="text-[10px] font-mono-num px-1.5 py-0.5 rounded"
                data-testid="opt-breakevens"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--accent-amber)',
                }}
              >
                BE:{' '}
                {analysis.breakevens.length > 0
                  ? analysis.breakevens
                      .map((b) => fmtPrice(b, cfg.priceDecimals))
                      .join(' / ')
                  : 'N/A'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[10px] font-mono-num">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-0.5 inline-block" style={{ backgroundColor: 'var(--accent-amber)' }} />
                Expiration
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-0.5 inline-block" style={{ backgroundColor: 'var(--accent-cyan)' }} />
                T+0 Live BSM
              </span>
              <span className="inline-flex items-center gap-1">
                <span
                  className="w-2.5 h-0.5 inline-block border-t border-dashed"
                  style={{ borderColor: 'var(--accent-indigo)' }}
                />
                T/2 ({Math.round(dteDays / 2)}d)
              </span>
            </div>
          </div>

          <div className="p-3 flex-1 flex flex-col justify-between gap-2">
            <PayoffDiagramSvg
              curve={analysis.payoffCurve}
              spot={liveSpot}
              breakevens={analysis.breakevens}
              priceDecimals={cfg.priceDecimals}
              hoverIdx={hoverIdx}
              onHoverIdx={setHoverIdx}
            />

            {/* Hover / Live Inspect Footer */}
            <div
              className="px-2.5 py-1.5 rounded border flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-canvas)',
              }}
            >
              {hoveredPoint ? (
                <>
                  <span>
                    <span style={{ color: 'var(--text-muted)' }}>Sim Spot: </span>
                    <strong>{fmtPrice(hoveredPoint.spot, cfg.priceDecimals)}</strong>
                  </span>
                  <span>
                    <span style={{ color: 'var(--text-muted)' }}>Expiry P&amp;L: </span>
                    <strong
                      style={{
                        color:
                          hoveredPoint.expirationPnl >= 0
                            ? 'var(--bid-color)'
                            : 'var(--ask-color)',
                      }}
                    >
                      {fmtUsd(hoveredPoint.expirationPnl)}
                    </strong>
                  </span>
                  <span>
                    <span style={{ color: 'var(--text-muted)' }}>T+0 Live P&amp;L: </span>
                    <strong
                      style={{
                        color:
                          hoveredPoint.t0Pnl >= 0 ? 'var(--accent-cyan)' : 'var(--ask-color)',
                      }}
                    >
                      {fmtUsd(hoveredPoint.t0Pnl)}
                    </strong>
                  </span>
                </>
              ) : (
                <span style={{ color: 'var(--text-muted)' }}>
                  Hover over chart to inspect exact simulated Expiration vs T+0 Black-Scholes P&amp;L at any underlying price
                </span>
              )}
              <span style={{ color: 'var(--text-secondary)' }}>
                ATM Call: ${atmReference.callPrice.toFixed(2)} | Put: ${atmReference.putPrice.toFixed(2)}
              </span>
            </div>
          </div>
        </section>

        {/* Implied Volatility Smile SVG Panel */}
        <section className="panel-card rounded-lg overflow-hidden lg:col-span-4 flex flex-col">
          <div
            className="px-3 py-2 border-b flex items-center justify-between gap-2"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-subtle)',
            }}
          >
            <span className="text-xs font-bold uppercase tracking-wide">
              Implied Volatility Smile ({dteDays}d)
            </span>
            <span
              className="text-[10px] font-mono-num"
              style={{ color: 'var(--accent-amber)' }}
            >
              ATM {ivPct}%
            </span>
          </div>
          <div className="p-3 flex-1 flex flex-col justify-between gap-2">
            <IvSmileChartSvg points={ivSmile} />
            <div
              className="grid grid-cols-3 gap-1.5 font-mono-num text-[10px] text-center"
            >
              {[
                { label: '25Δ Put Skew', val: `${ivSmile[2].impliedVolPct.toFixed(1)}%` },
                { label: 'ATM Anchor', val: `${ivSmile[4].impliedVolPct.toFixed(1)}%` },
                { label: '25Δ Call Wing', val: `${ivSmile[6].impliedVolPct.toFixed(1)}%` },
              ].map((s) => (
                <div
                  key={s.label}
                  className="p-1.5 rounded border"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-canvas)',
                  }}
                >
                  <div className="text-[9px] uppercase" style={{ color: 'var(--text-muted)' }}>
                    {s.label}
                  </div>
                  <div className="font-bold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                    {s.val}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Multi-Leg Position Breakdown Table */}
      <section className="panel-card rounded-lg overflow-hidden">
        <div
          className="px-3.5 py-2 border-b flex items-center justify-between"
          style={{
            borderColor: 'var(--border-hairline)',
            backgroundColor: 'var(--bg-subtle)',
          }}
        >
          <span className="text-xs font-bold uppercase tracking-wide">
            Strategy Legs &amp; Black-Scholes Greeks Attribution ({analysis.legs.length} Legs)
          </span>
          <span className="text-[10px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
            Abramowitz-Stegun N(x) 7.5e-8 Precision
          </span>
        </div>
        <div className="overflow-x-auto terminal-scroll">
          <table className="w-full min-w-[640px] border-collapse text-xs font-mono-num">
            <thead>
              <tr
                className="border-b text-[10px] uppercase"
                style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}
              >
                <th className="py-2 px-3 text-left">Leg</th>
                <th className="py-2 px-2 text-left">Side / Type</th>
                <th className="py-2 px-2 text-right">Strike</th>
                <th className="py-2 px-2 text-right">IV %</th>
                <th className="py-2 px-2 text-right">Fair Price</th>
                <th className="py-2 px-2 text-right">Delta Δ</th>
                <th className="py-2 px-2 text-right">Gamma Γ</th>
                <th className="py-2 px-2 text-right">Vega ν</th>
                <th className="py-2 px-2 text-right">Theta Θ</th>
                <th className="py-2 px-3 text-right">Rho ρ</th>
              </tr>
            </thead>
            <tbody>
              {analysis.legs.map((leg) => (
                <tr
                  key={leg.id}
                  className="border-b"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <td className="py-2 px-3 font-semibold">{leg.label}</td>
                  <td className="py-2 px-2">
                    <span
                      className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase"
                      style={{
                        backgroundColor:
                          leg.side === 'long' ? 'var(--bid-soft)' : 'var(--ask-soft)',
                        color:
                          leg.side === 'long' ? 'var(--bid-color)' : 'var(--ask-color)',
                      }}
                    >
                      {leg.side} {leg.qty}x {leg.optionType}
                    </span>
                  </td>
                  <td className="py-2 px-2 text-right">{fmtPrice(leg.strike, cfg.priceDecimals)}</td>
                  <td className="py-2 px-2 text-right" style={{ color: 'var(--accent-amber)' }}>
                    {(leg.impliedVol * 100).toFixed(1)}%
                  </td>
                  <td className="py-2 px-2 text-right font-bold">
                    ${leg.entryPrice.toFixed(2)}
                  </td>
                  <td className="py-2 px-2 text-right">
                    {leg.delta >= 0 ? '+' : ''}
                    {leg.delta.toFixed(4)}
                  </td>
                  <td className="py-2 px-2 text-right">
                    {leg.gamma >= 0 ? '+' : ''}
                    {leg.gamma.toFixed(6)}
                  </td>
                  <td className="py-2 px-2 text-right">{fmtUsd(leg.vega)}</td>
                  <td
                    className="py-2 px-2 text-right"
                    style={{ color: leg.theta >= 0 ? 'var(--bid-color)' : 'var(--ask-color)' }}
                  >
                    {fmtUsd(leg.theta)}
                  </td>
                  <td className="py-2 px-3 text-right">{fmtUsd(leg.rho)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 6 x 9 Greeks & IV Surface Matrix */}
      <section className="panel-card rounded-lg overflow-hidden">
        <div
          className="px-3.5 py-2 border-b flex flex-wrap items-center justify-between gap-2"
          style={{
            borderColor: 'var(--border-hairline)',
            backgroundColor: 'var(--bg-subtle)',
          }}
        >
          <span className="text-xs font-bold uppercase tracking-wide">
            Term-Structure &amp; Strike Greeks Surface (6 DTEs × 9 Strikes)
          </span>
          <div
            className="inline-flex flex-wrap rounded border p-0.5 font-mono-num text-[10px]"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-canvas)',
            }}
          >
            {SURFACE_METRICS.map((m) => (
              <button
                key={m.id}
                type="button"
                data-testid={`opt-surface-metric-${m.id}`}
                onClick={() => startTransition(() => setSurfaceMetric(m.id))}
                className="px-2 py-0.5 rounded font-semibold cursor-pointer"
                style={{
                  backgroundColor:
                    surfaceMetric === m.id ? 'var(--bg-elevated)' : 'transparent',
                  color:
                    surfaceMetric === m.id ? 'var(--accent-amber)' : 'var(--text-muted)',
                }}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-3 overflow-x-auto terminal-scroll">
          <table
            className="w-full min-w-[660px] border-collapse font-mono-num text-center text-[11px]"
            data-testid="options-greeks-surface-table"
          >
            <thead>
              <tr>
                <th
                  className="p-1.5 text-left text-[10px] uppercase border-b"
                  style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}
                >
                  DTE \ Moneyness
                </th>
                {SURFACE_MONEYNESS_PCTS.map((mPct) => (
                  <th
                    key={mPct}
                    className="p-1.5 text-[10px] font-bold border-b"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      color: mPct === 100 ? 'var(--accent-amber)' : 'var(--text-secondary)',
                    }}
                  >
                    {mPct}%
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {greeksSurface.map((row) => (
                <tr key={row.dteDays}>
                  <td
                    className="p-1.5 text-left text-[10px] font-bold whitespace-nowrap"
                    style={{
                      color:
                        row.dteDays === dteDays
                          ? 'var(--accent-cyan)'
                          : 'var(--text-secondary)',
                    }}
                  >
                    {row.dteDays}d
                  </td>
                  {row.cells.map((cell) => {
                    const val =
                      surfaceMetric === 'iv'
                        ? cell.impliedVolPct
                        : surfaceMetric === 'delta'
                          ? cell.delta
                          : surfaceMetric === 'gamma'
                            ? cell.gamma
                            : surfaceMetric === 'vega'
                              ? cell.vega
                              : cell.theta;

                    const display =
                      surfaceMetric === 'iv'
                        ? `${val.toFixed(1)}%`
                        : surfaceMetric === 'delta'
                          ? val.toFixed(2)
                          : surfaceMetric === 'gamma'
                            ? val.toFixed(5)
                            : val.toFixed(1);

                    return (
                      <td key={`${row.dteDays}-${cell.moneynessPct}`} className="p-0.5">
                        <div
                          className="py-1.5 px-1 rounded text-[10px] font-semibold"
                          style={{
                            backgroundColor: surfaceCellColor(surfaceMetric, val),
                            border:
                              cell.moneynessPct === 100
                                ? '1px solid var(--accent-amber)'
                                : '1px solid var(--border-hairline)',
                          }}
                          title={`DTE ${row.dteDays}d | K=${fmtPrice(cell.strike, cfg.priceDecimals)} | Call=$${cell.callPrice.toFixed(2)} | IV=${cell.impliedVolPct.toFixed(1)}%`}
                        >
                          {display}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Interactive SVG Payoff & P&L Diagram (Expiration vs T+0 Live Black-Scholes)
// ---------------------------------------------------------------------------

interface PayoffDiagramSvgProps {
  curve: PayoffCurvePoint[];
  spot: number;
  breakevens: number[];
  priceDecimals: number;
  hoverIdx: number | null;
  onHoverIdx: (idx: number | null) => void;
}

const PayoffDiagramSvg: React.FC<PayoffDiagramSvgProps> = ({
  curve,
  spot,
  breakevens,
  priceDecimals,
  hoverIdx,
  onHoverIdx,
}) => {
  const W = 760;
  const H = 268;
  const padL = 68;
  const padR = 20;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  if (curve.length < 2) return null;

  const minSpot = curve[0].spot;
  const maxSpot = curve[curve.length - 1].spot;
  const allY = curve.flatMap((p) => [p.expirationPnl, p.t0Pnl, p.midLifePnl, 0]);
  const rawMinY = Math.min(...allY);
  const rawMaxY = Math.max(...allY);
  const spanY = Math.max(1, rawMaxY - rawMinY);
  const minY = rawMinY - spanY * 0.1;
  const maxY = rawMaxY + spanY * 0.1;

  const xOf = (s: number) => padL + ((s - minSpot) / Math.max(1e-9, maxSpot - minSpot)) * plotW;
  const yOf = (y: number) => padT + ((maxY - y) / Math.max(1e-9, maxY - minY)) * plotH;
  const zeroY = yOf(0);
  const spotX = xOf(spot);

  const expPath = curve
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(p.spot).toFixed(1)} ${yOf(p.expirationPnl).toFixed(1)}`)
    .join(' ');
  const t0Path = curve
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(p.spot).toFixed(1)} ${yOf(p.t0Pnl).toFixed(1)}`)
    .join(' ');
  const midPath = curve
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(p.spot).toFixed(1)} ${yOf(p.midLifePnl).toFixed(1)}`)
    .join(' ');

  // Area polygons clipped cleanly at zeroY via SVG clipPaths
  const expAreaPath = `${expPath} L ${xOf(maxSpot).toFixed(1)} ${zeroY.toFixed(1)} L ${xOf(minSpot).toFixed(1)} ${zeroY.toFixed(1)} Z`;

  const yTicks = [maxY, (maxY + 0) / 2, 0, (minY + 0) / 2, minY];
  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => minSpot + f * (maxSpot - minSpot));

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * W;
    const clamped = Math.max(padL, Math.min(W - padR, relX));
    const frac = (clamped - padL) / plotW;
    const idx = Math.round(frac * (curve.length - 1));
    onHoverIdx(Math.max(0, Math.min(curve.length - 1, idx)));
  };

  const activePt = hoverIdx !== null ? curve[hoverIdx] : null;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-auto block select-none"
      data-testid="options-payoff-svg"
      onMouseMove={handleMouseMove}
      onMouseLeave={() => onHoverIdx(null)}
    >
      <defs>
        <clipPath id="helios-profit-clip">
          <rect x={padL} y={padT} width={plotW} height={Math.max(0, zeroY - padT)} />
        </clipPath>
        <clipPath id="helios-loss-clip">
          <rect x={padL} y={zeroY} width={plotW} height={Math.max(0, padT + plotH - zeroY)} />
        </clipPath>
      </defs>

      {/* Horizontal Gridlines & Y Labels */}
      {yTicks.map((val, idx) => {
        const y = yOf(val);
        const isZero = Math.abs(val) < 1e-6;
        return (
          <g key={`yt-${idx}`}>
            <line
              x1={padL}
              y1={y}
              x2={W - padR}
              y2={y}
              stroke={isZero ? 'var(--border-strong)' : 'var(--chart-grid)'}
              strokeWidth={isZero ? '1.3' : '1'}
            />
            <text
              x={padL - 6}
              y={y + 3}
              textAnchor="end"
              fontSize="9"
              fill={isZero ? 'var(--text-primary)' : 'var(--text-muted)'}
              fontFamily="JetBrains Mono, monospace"
            >
              {val >= 0 ? '+' : '-'}${Math.abs(val) >= 1000 ? `${(Math.abs(val) / 1000).toFixed(1)}k` : Math.abs(val).toFixed(0)}
            </text>
          </g>
        );
      })}

      {/* Profit & Loss Shaded Zones under Expiration Payoff */}
      <path d={expAreaPath} fill="var(--bid-soft)" clipPath="url(#helios-profit-clip)" />
      <path d={expAreaPath} fill="var(--ask-soft)" clipPath="url(#helios-loss-clip)" />

      {/* Current Spot Reference Line */}
      <line
        x1={spotX}
        y1={padT}
        x2={spotX}
        y2={padT + plotH}
        stroke="var(--text-secondary)"
        strokeDasharray="3 3"
        strokeWidth="1"
      />
      <text
        x={spotX}
        y={padT - 5}
        textAnchor="middle"
        fontSize="9"
        fill="var(--text-secondary)"
        fontFamily="JetBrains Mono, monospace"
      >
        SPOT {fmtPrice(spot, priceDecimals)}
      </text>

      {/* Mid-life T/2 Curve */}
      <path
        d={midPath}
        fill="none"
        stroke="var(--accent-indigo)"
        strokeWidth="1.25"
        strokeDasharray="4 3"
        opacity="0.85"
      />

      {/* T+0 Live Black-Scholes Curve */}
      <path
        d={t0Path}
        fill="none"
        stroke="var(--accent-cyan)"
        strokeWidth="2.1"
        data-testid="options-t0-path"
      />

      {/* Expiration Payoff Hockey-Stick / Multi-Leg Curve */}
      <path
        d={expPath}
        fill="none"
        stroke="var(--accent-amber)"
        strokeWidth="2.3"
        data-testid="options-exp-path"
      />

      {/* Breakeven Diamond Markers */}
      {breakevens
        .filter((b) => b >= minSpot && b <= maxSpot)
        .map((be, idx) => {
          const bx = xOf(be);
          return (
            <g key={`be-${idx}`} data-testid={`opt-be-marker-${idx}`}>
              <polygon
                points={`${bx},${zeroY - 5} ${bx + 5},${zeroY} ${bx},${zeroY + 5} ${bx - 5},${zeroY}`}
                fill="var(--accent-amber)"
                stroke="var(--bg-canvas)"
                strokeWidth="1.2"
              />
              <text
                x={bx}
                y={zeroY - 9}
                textAnchor="middle"
                fontSize="8.5"
                fontWeight="700"
                fill="var(--accent-amber)"
                fontFamily="JetBrains Mono, monospace"
              >
                BE {fmtPrice(be, priceDecimals)}
              </text>
            </g>
          );
        })}

      {/* Interactive Crosshair */}
      {activePt && (
        <g>
          <line
            x1={xOf(activePt.spot)}
            y1={padT}
            x2={xOf(activePt.spot)}
            y2={padT + plotH}
            stroke="var(--chart-crosshair)"
            strokeWidth="1"
          />
          <circle
            cx={xOf(activePt.spot)}
            cy={yOf(activePt.expirationPnl)}
            r="4"
            fill="var(--accent-amber)"
          />
          <circle
            cx={xOf(activePt.spot)}
            cy={yOf(activePt.t0Pnl)}
            r="4"
            fill="var(--accent-cyan)"
          />
        </g>
      )}

      {/* X-Axis Price Labels */}
      {xTicks.map((val, idx) => (
        <text
          key={`xt-${idx}`}
          x={xOf(val)}
          y={H - 8}
          textAnchor="middle"
          fontSize="9"
          fill="var(--text-muted)"
          fontFamily="JetBrains Mono, monospace"
        >
          {fmtPrice(val, priceDecimals)}
        </text>
      ))}
    </svg>
  );
};

// ---------------------------------------------------------------------------
// Implied Volatility Smile SVG Chart
// ---------------------------------------------------------------------------

const IvSmileChartSvg: React.FC<{
  points: { moneynessPct: number; impliedVolPct: number }[];
}> = ({ points }) => {
  const W = 360;
  const H = 195;
  const padL = 40;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const vols = points.map((p) => p.impliedVolPct);
  const minV = Math.floor(Math.min(...vols) - 3);
  const maxV = Math.ceil(Math.max(...vols) + 3);

  const xOf = (i: number) => padL + (i / Math.max(1, points.length - 1)) * plotW;
  const yOf = (v: number) => padT + ((maxV - v) / Math.max(1, maxV - minV)) * plotH;

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(p.impliedVolPct).toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${xOf(points.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${padL} ${(padT + plotH).toFixed(1)} Z`;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-auto block"
      data-testid="options-iv-smile-svg"
    >
      {[minV, (minV + maxV) / 2, maxV].map((v, idx) => (
        <g key={`ivg-${idx}`}>
          <line
            x1={padL}
            y1={yOf(v)}
            x2={W - padR}
            y2={yOf(v)}
            stroke="var(--chart-grid)"
            strokeWidth="1"
          />
          <text
            x={padL - 5}
            y={yOf(v) + 3}
            textAnchor="end"
            fontSize="8.5"
            fill="var(--text-muted)"
            fontFamily="JetBrains Mono, monospace"
          >
            {v.toFixed(0)}%
          </text>
        </g>
      ))}

      <path d={areaPath} fill="var(--accent-amber-soft)" />
      <path d={linePath} fill="none" stroke="var(--accent-amber)" strokeWidth="2.1" />

      {points.map((p, i) => (
        <g key={p.moneynessPct}>
          <circle
            cx={xOf(i)}
            cy={yOf(p.impliedVolPct)}
            r={p.moneynessPct === 100 ? '4' : '2.8'}
            fill={p.moneynessPct === 100 ? 'var(--accent-cyan)' : 'var(--accent-amber)'}
          />
          {i % 2 === 0 && (
            <text
              x={xOf(i)}
              y={H - 7}
              textAnchor="middle"
              fontSize="8.5"
              fill={p.moneynessPct === 100 ? 'var(--accent-cyan)' : 'var(--text-muted)'}
              fontFamily="JetBrains Mono, monospace"
            >
              {p.moneynessPct}%
            </text>
          )}
        </g>
      ))}
    </svg>
  );
};

export default OptionsGreeksLab;
