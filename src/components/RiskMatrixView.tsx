import React from 'react';
import { CROSS_ASSET_CORRELATIONS, MARKETS_BY_SYMBOL, MARKET_LIST } from '../data/markets';
import type { Translations } from '../i18n/translations';
import type { DeskAccountState, DeskRiskSummary, Position } from '../types/quant';
import { RefreshIcon, ShieldRiskIcon } from './Icons';

interface RiskMatrixViewProps {
  account: DeskAccountState;
  risk: DeskRiskSummary;
  t: Translations;
  onResetDesk: () => void;
}

const SHOCK_PCTS = [-15, -10, -5, 5, 10, 15];

export const RiskMatrixView: React.FC<RiskMatrixViewProps> = ({
  account,
  risk,
  t,
  onResetDesk,
}) => {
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

  const corrColor = (v: number): string => {
    if (v >= 0.75) return 'rgba(16, 185, 129, 0.34)';
    if (v >= 0.4) return 'rgba(34, 211, 238, 0.24)';
    if (v >= 0.1) return 'rgba(245, 158, 11, 0.16)';
    return 'rgba(244, 63, 94, 0.24)';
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
          { label: t.equity, value: `$${risk.equityUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, color: 'var(--text-primary)' },
          { label: t.marginUsed, value: `${risk.marginRatioPct.toFixed(2)}%`, color: risk.marginRatioPct > 60 ? 'var(--ask-color)' : 'var(--bid-color)' },
          { label: 'Gross / Net Exposure', value: `$${Math.round(risk.grossExposureUsd).toLocaleString('en-US')} / ${risk.netExposureUsd >= 0 ? '+' : ''}$${Math.round(risk.netExposureUsd).toLocaleString('en-US')}`, color: 'var(--accent-cyan)' },
          { label: 'Effective Leverage', value: `${risk.effectiveLeverage.toFixed(2)}x`, color: 'var(--accent-amber)' },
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

      {/* 2-Column Risk Matrix + Correlation Heatmap */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Multi-Shock Stress Table */}
        <div className="panel-card rounded-lg overflow-hidden">
          <div
            className="px-3 py-2 border-b text-xs font-bold uppercase tracking-wide"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}
          >
            {t.stressMatrixTitle}
          </div>
          <div className="overflow-x-auto">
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

        {/* 6x6 Cross-Asset Correlation Heatmap */}
        <div className="panel-card rounded-lg overflow-hidden">
          <div
            className="px-3 py-2 border-b text-xs font-bold uppercase tracking-wide"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}
          >
            {t.correlationMatrix}
          </div>
          <div className="p-3 overflow-x-auto">
            <table className="w-full border-collapse text-[11px] font-mono-num text-center">
              <thead>
                <tr>
                  <th className="p-1.5 text-left text-[10px]" style={{ color: 'var(--text-muted)' }}>Asset</th>
                  {MARKET_LIST.map((m) => (
                    <th key={m.symbol} className="p-1.5 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                      {m.symbol.split('/')[0]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MARKET_LIST.map((rowM) => (
                  <tr key={rowM.symbol}>
                    <td className="p-1.5 text-left font-semibold text-[10px]" style={{ color: 'var(--text-primary)' }}>
                      {rowM.symbol.split('/')[0]}
                    </td>
                    {MARKET_LIST.map((colM) => {
                      const val = CROSS_ASSET_CORRELATIONS[rowM.symbol][colM.symbol];
                      return (
                        <td
                          key={colM.symbol}
                          className="p-1.5 border"
                          style={{
                            borderColor: 'var(--border-hairline)',
                            backgroundColor: corrColor(val),
                            color: 'var(--text-primary)',
                          }}
                        >
                          {val.toFixed(2)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
