import React, { useMemo, useState } from 'react';
import { MARKETS_BY_SYMBOL, MARKET_LIST } from '../data/markets';
import {
  computeOrderFlowImbalance,
  computePairwiseRollingSeries,
  computeRollingCorrelationMatrix,
} from '../engines/correlationEngine';
import type { Translations } from '../i18n/translations';
import type {
  Candle,
  DeskAccountState,
  DeskRiskSummary,
  MarketState,
  MarketSymbol,
  Position,
} from '../types/quant';
import { DepthChartSvg } from './DepthChartSvg';
import { RefreshIcon, ShieldRiskIcon } from './Icons';

interface RiskMatrixViewProps {
  account: DeskAccountState;
  risk: DeskRiskSummary;
  markets: Record<MarketSymbol, MarketState>;
  activeSymbol: MarketSymbol;
  t: Translations;
  onResetDesk: () => void;
}

const SHOCK_PCTS = [-15, -10, -5, 5, 10, 15];
const CORR_WINDOWS = [30, 60, 120, 240] as const;

export const RiskMatrixView: React.FC<RiskMatrixViewProps> = ({
  account,
  risk,
  markets,
  activeSymbol,
  t,
  onResetDesk,
}) => {
  const [corrWindow, setCorrWindow] = useState<number>(60);
  const [selectedPair, setSelectedPair] = useState<[MarketSymbol, MarketSymbol]>([
    'BTC/USDT',
    'ETH/USDT',
  ]);
  const [depthSymbol, setDepthSymbol] = useState<MarketSymbol>(activeSymbol);

  const positions = Object.values(account.positions).filter((p): p is Position => Boolean(p));

  const shockSimulations = SHOCK_PCTS.map((pct) => {
    let deltaPnl = 0;
    for (const pos of positions) {
      const cfg = MARKETS_BY_SYMBOL[pos.symbol];
      const shockedMark = pos.markPrice * (1 + pct / 100);
      const dir = pos.side === 'long' ? 1 : -1;
      deltaPnl += (shockedMark - pos.markPrice) * pos.qty * cfg.contractMultiplierUsd * dir;
    }
    const postEquity = Math.max(0, risk.equityUsd + deltaPnl);
    const postMarginRatio = postEquity > 0 ? (risk.usedMarginUsd / postEquity) * 100 : 100;
    return { pct, deltaPnl, postEquity, postMarginRatio };
  });

  // Compute real Pearson 6x6 rolling correlation matrix from live 15m OHLCV series across all 6 markets
  const candlesBySymbol = useMemo(() => {
    const map = {} as Record<MarketSymbol, Candle[]>;
    for (const m of MARKET_LIST) {
      map[m.symbol] = markets[m.symbol]?.candlesByTf['15m'] ?? [];
    }
    return map;
  }, [markets]);

  const corrResult = useMemo(
    () => computeRollingCorrelationMatrix(candlesBySymbol, corrWindow),
    [candlesBySymbol, corrWindow],
  );

  const pairRollingSeries = useMemo(
    () =>
      computePairwiseRollingSeries(
        candlesBySymbol[selectedPair[0]] ?? [],
        candlesBySymbol[selectedPair[1]] ?? [],
        Math.min(30, corrWindow),
      ),
    [candlesBySymbol, selectedPair, corrWindow],
  );

  const depthBook = markets[depthSymbol]?.book ?? markets[activeSymbol].book;
  const depthCfg = MARKETS_BY_SYMBOL[depthBook.symbol];
  const ofi = useMemo(() => computeOrderFlowImbalance(depthBook, 15), [depthBook]);

  const corrColor = (v: number): string => {
    if (v >= 0.6) return 'rgba(16, 185, 129, 0.38)';
    if (v >= 0.25) return 'rgba(34, 211, 238, 0.24)';
    if (v >= -0.1) return 'rgba(148, 163, 184, 0.12)';
    if (v >= -0.4) return 'rgba(245, 158, 11, 0.20)';
    return 'rgba(244, 63, 94, 0.34)';
  };

  return (
    <div className="flex flex-col gap-3 min-w-0" data-testid="risk-matrix-view">
      {/* Header */}
      <div className="panel-card rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--bid-soft)', color: 'var(--bid-color)' }}
          >
            <ShieldRiskIcon className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-base sm:text-lg font-bold tracking-tight">
              {t.riskTitle}
            </h1>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {t.riskSubtitle}
            </p>
          </div>
        </div>

        <button
          type="button"
          data-testid="reset-desk-btn"
          onClick={onResetDesk}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold border cursor-pointer"
          style={{
            borderColor: 'var(--ask-color)',
            backgroundColor: 'var(--ask-soft)',
            color: 'var(--ask-color)',
          }}
        >
          <RefreshIcon className="w-3.5 h-3.5" />
          {t.resetDesk}
        </button>
      </div>

      {/* Top Portfolio Risk Telemetry Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 font-mono-num">
        {[
          {
            label: t.equity,
            value: `$${risk.equityUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
            color: 'var(--text-primary)',
          },
          {
            label: t.marginUsed,
            value: `${risk.marginRatioPct.toFixed(2)}%`,
            color: risk.marginRatioPct > 60 ? 'var(--ask-color)' : 'var(--bid-color)',
          },
          {
            label: 'Gross / Net Exposure',
            value: `$${Math.round(risk.grossExposureUsd).toLocaleString('en-US')} / ${risk.netExposureUsd >= 0 ? '+' : ''}$${Math.round(risk.netExposureUsd).toLocaleString('en-US')}`,
            color: 'var(--accent-cyan)',
          },
          {
            label: t.diversificationLabel,
            value: `${corrResult.diversificationScore}/100 (avg r ${corrResult.avgOffDiagonalCorr.toFixed(2)})`,
            color: 'var(--accent-amber)',
          },
        ].map((card) => (
          <div key={card.label} className="panel-card rounded-lg p-3">
            <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              {card.label}
            </div>
            <div className="text-sm sm:text-base font-bold mt-1" style={{ color: card.color }}>
              {card.value}
            </div>
          </div>
        ))}
      </div>

      {/* Live 6-Asset Rolling Pearson Correlation Matrix + Live Order-Flow Depth Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Live 6x6 Rolling Pearson Correlation Matrix */}
        <div
          className="panel-card rounded-lg overflow-hidden flex flex-col"
          data-testid="rolling-correlation-card"
        >
          <div
            className="px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}
          >
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wide">
                {t.correlationMatrix}
              </span>
              <span
                className="px-1.5 py-0.5 rounded text-[10px] font-mono-num"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--accent-cyan)',
                }}
              >
                PEARSON {corrWindow}B
              </span>
            </div>

            <div
              className="inline-flex rounded border p-0.5 font-mono-num text-[10px]"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-canvas)',
              }}
            >
              {CORR_WINDOWS.map((w) => (
                <button
                  key={w}
                  type="button"
                  data-testid={`corr-window-${w}`}
                  onClick={() => setCorrWindow(w)}
                  className="px-2 py-0.5 rounded font-semibold cursor-pointer"
                  style={{
                    backgroundColor:
                      corrWindow === w ? 'var(--bg-elevated)' : 'transparent',
                    color:
                      corrWindow === w ? 'var(--accent-amber)' : 'var(--text-muted)',
                  }}
                >
                  {w}B
                </button>
              ))}
            </div>
          </div>

          <div className="p-3 overflow-x-auto terminal-scroll">
            <table className="w-full min-w-[420px] border-collapse text-[11px] font-mono-num text-center">
              <thead>
                <tr>
                  <th className="p-1.5 text-left text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    Asset
                  </th>
                  {corrResult.symbols.map((sym) => (
                    <th key={sym} className="p-1.5 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                      {sym.split('/')[0]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {corrResult.symbols.map((rowSym) => (
                  <tr key={rowSym}>
                    <td
                      className="p-1.5 text-left font-semibold text-[10px] whitespace-nowrap"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {rowSym.split('/')[0]}
                    </td>
                    {corrResult.symbols.map((colSym) => {
                      const val = corrResult.matrix[rowSym][colSym];
                      const isSelected =
                        (selectedPair[0] === rowSym && selectedPair[1] === colSym) ||
                        (selectedPair[0] === colSym && selectedPair[1] === rowSym);
                      return (
                        <td
                          key={colSym}
                          className="p-0.5"
                        >
                          <button
                            type="button"
                            data-testid={`corr-cell-${rowSym.split('/')[0]}-${colSym.split('/')[0]}`}
                            onClick={() => {
                              if (rowSym !== colSym) setSelectedPair([rowSym, colSym]);
                            }}
                            className="w-full py-1.5 px-1 rounded transition-all cursor-pointer"
                            style={{
                              border: isSelected
                                ? '1.5px solid var(--accent-cyan)'
                                : '1px solid var(--border-hairline)',
                              backgroundColor: corrColor(val),
                              color: 'var(--text-primary)',
                            }}
                            title={`${rowSym} vs ${colSym}: r = ${val.toFixed(3)}`}
                          >
                            {val.toFixed(2)}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pairwise Rolling Correlation Sparkline */}
          <div
            className="px-3 py-2.5 border-t flex flex-col gap-1.5 font-mono-num"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
              <span style={{ color: 'var(--accent-cyan)' }} className="font-bold">
                ROLLING PAIR: {selectedPair[0]} × {selectedPair[1]}
              </span>
              <span style={{ color: 'var(--text-secondary)' }}>
                Current r ={' '}
                <strong style={{ color: 'var(--text-primary)' }}>
                  {corrResult.matrix[selectedPair[0]][selectedPair[1]].toFixed(3)}
                </strong>
                {' | '}Max: {corrResult.highestPair.a.split('/')[0]}/{corrResult.highestPair.b.split('/')[0]} (
                {corrResult.highestPair.corr.toFixed(2)})
              </span>
            </div>
            <RollingCorrSparklineSvg series={pairRollingSeries} />
          </div>
        </div>

        {/* Live Cumulative Bid/Ask Market Depth SVG + Order-Flow Imbalance (OFI %) */}
        <div
          className="panel-card rounded-lg overflow-hidden flex flex-col"
          data-testid="risk-depth-ofi-panel"
        >
          <div
            className="px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}
          >
            <span className="text-xs font-bold uppercase tracking-wide">
              {t.depthFlowTitle}
            </span>
            <select
              value={depthSymbol}
              data-testid="risk-depth-symbol-select"
              onChange={(e) => setDepthSymbol(e.target.value as MarketSymbol)}
              className="px-2 py-1 rounded border text-[11px] font-mono-num"
              style={{
                borderColor: 'var(--border-strong)',
                backgroundColor: 'var(--bg-canvas)',
                color: 'var(--text-primary)',
              }}
            >
              {MARKET_LIST.map((m) => (
                <option key={m.symbol} value={m.symbol}>
                  {m.symbol}
                </option>
              ))}
            </select>
          </div>

          <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
            <DepthChartSvg book={depthBook} compact={false} />

            {/* Order-Flow Microstructure Telemetry Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono-num text-[11px] pt-1">
              <div
                className="p-2 rounded border"
                style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
              >
                <div className="text-[9px] uppercase" style={{ color: 'var(--text-muted)' }}>
                  L1 OFI %
                </div>
                <div
                  className="font-bold mt-0.5"
                  style={{ color: ofi.l1OfiPct >= 0 ? 'var(--bid-color)' : 'var(--ask-color)' }}
                >
                  {ofi.l1OfiPct >= 0 ? '+' : ''}
                  {ofi.l1OfiPct.toFixed(1)}%
                </div>
              </div>
              <div
                className="p-2 rounded border"
                style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
              >
                <div className="text-[9px] uppercase" style={{ color: 'var(--text-muted)' }}>
                  Depth OFI %
                </div>
                <div
                  className="font-bold mt-0.5"
                  style={{ color: ofi.depthOfiPct >= 0 ? 'var(--bid-color)' : 'var(--ask-color)' }}
                >
                  {ofi.depthOfiPct >= 0 ? '+' : ''}
                  {ofi.depthOfiPct.toFixed(1)}%
                </div>
              </div>
              <div
                className="p-2 rounded border"
                style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
              >
                <div className="text-[9px] uppercase" style={{ color: 'var(--text-muted)' }}>
                  {t.microPriceLabel}
                </div>
                <div className="font-bold mt-0.5" style={{ color: 'var(--accent-cyan)' }}>
                  {ofi.microPrice.toFixed(depthCfg.priceDecimals)}
                </div>
              </div>
              <div
                className="p-2 rounded border"
                style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
              >
                <div className="text-[9px] uppercase" style={{ color: 'var(--text-muted)' }}>
                  {t.spread}
                </div>
                <div className="font-bold mt-0.5" style={{ color: 'var(--accent-amber)' }}>
                  {ofi.spreadBps.toFixed(2)} bps
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Multi-Shock Stress Table */}
      <div className="panel-card rounded-lg overflow-hidden">
        <div
          className="px-3 py-2 border-b text-xs font-bold uppercase tracking-wide"
          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}
        >
          {t.stressMatrixTitle}
        </div>
        <div className="overflow-x-auto terminal-scroll">
          <table className="w-full text-left border-collapse text-xs font-mono-num">
            <thead>
              <tr className="border-b text-[10px] uppercase" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                <th className="py-2 px-3">Parallel Shock</th>
                <th className="py-2 px-2 text-right">Shock PnL Delta</th>
                <th className="py-2 px-2 text-right">Post-Shock Equity</th>
                <th className="py-2 px-3 text-right">Margin Ratio</th>
              </tr>
            </thead>
            <tbody>
              {shockSimulations.map((s) => (
                <tr key={s.pct} className="border-b" style={{ borderColor: 'var(--border-hairline)' }}>
                  <td
                    className="py-2 px-3 font-bold"
                    style={{ color: s.pct < 0 ? 'var(--ask-color)' : 'var(--bid-color)' }}
                  >
                    {s.pct > 0 ? `+${s.pct}%` : `${s.pct}%`}
                  </td>
                  <td
                    className="py-2 px-2 text-right font-semibold"
                    style={{
                      color:
                        s.deltaPnl > 0
                          ? 'var(--bid-color)'
                          : s.deltaPnl < 0
                            ? 'var(--ask-color)'
                            : 'var(--text-muted)',
                    }}
                  >
                    {s.deltaPnl >= 0 ? '+' : ''}${s.deltaPnl.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="py-2 px-2 text-right">
                    ${s.postEquity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td
                    className="py-2 px-3 text-right font-semibold"
                    style={{
                      color: s.postMarginRatio > 75 ? 'var(--ask-color)' : 'var(--text-primary)',
                    }}
                  >
                    {s.postMarginRatio.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

const RollingCorrSparklineSvg: React.FC<{ series: number[] }> = ({ series }) => {
  const W = 480;
  const H = 68;
  const padL = 32;
  const padR = 8;
  const padT = 8;
  const padB = 10;

  if (series.length < 2) {
    return (
      <div className="text-[10px] py-2" style={{ color: 'var(--text-muted)' }}>
        Insufficient bars for rolling series
      </div>
    );
  }

  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const xOf = (i: number) => padL + (i / (series.length - 1)) * plotW;
  const yOf = (r: number) => padT + ((1 - r) / 2) * plotH; // +1 at top, -1 at bottom
  const zeroY = yOf(0);

  const path = series
    .map((v, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`)
    .join(' ');

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-auto block"
      data-testid="rolling-corr-sparkline-svg"
    >
      <line x1={padL} y1={padT} x2={W - padR} y2={padT} stroke="var(--chart-grid)" strokeWidth="1" />
      <line x1={padL} y1={zeroY} x2={W - padR} y2={zeroY} stroke="var(--border-strong)" strokeDasharray="3 3" strokeWidth="1" />
      <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke="var(--chart-grid)" strokeWidth="1" />

      <text x={padL - 4} y={padT + 3} textAnchor="end" fontSize="8" fill="var(--text-muted)" fontFamily="JetBrains Mono, monospace">
        +1.0
      </text>
      <text x={padL - 4} y={zeroY + 3} textAnchor="end" fontSize="8" fill="var(--text-muted)" fontFamily="JetBrains Mono, monospace">
        0.0
      </text>
      <text x={padL - 4} y={padT + plotH + 3} textAnchor="end" fontSize="8" fill="var(--text-muted)" fontFamily="JetBrains Mono, monospace">
        -1.0
      </text>

      <path d={path} fill="none" stroke="var(--accent-cyan)" strokeWidth="1.6" />
    </svg>
  );
};

export default RiskMatrixView;
