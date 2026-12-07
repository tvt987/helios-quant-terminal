import React, { startTransition, useDeferredValue, useMemo, useState } from 'react';
import { runStrategyGridSearch } from '../engines/gridSearchEngine';
import type { Translations } from '../i18n/translations';
import type {
  BacktestConfig,
  GridSearchCell,
  GridSearchMode,
} from '../types/quant';
import { GridHeatmapIcon, TargetOptimalIcon } from './Icons';

interface GridSearchHeatmapPanelProps {
  config: BacktestConfig;
  t: Translations;
  onApplyCell: (cell: GridSearchCell, mode: GridSearchMode) => void;
}

type HeatmapMetric = 'sharpe' | 'drawdown';

function getSharpeCellBg(val: number, minVal: number, maxVal: number): string {
  const span = Math.max(0.01, maxVal - minVal);
  const norm = Math.max(0, Math.min(1, (val - minVal) / span));
  if (val >= 0) {
    // Institutional emerald/cyan intensity scale
    const alpha = 0.12 + norm * 0.44;
    return val >= maxVal * 0.75 && val > 0.25
      ? `rgba(16, 185, 129, ${alpha.toFixed(2)})`
      : `rgba(34, 211, 238, ${(0.08 + norm * 0.26).toFixed(2)})`;
  }
  const negNorm = Math.min(1, Math.abs(val) / Math.max(0.5, Math.abs(minVal)));
  const alpha = 0.12 + negNorm * 0.36;
  return `rgba(244, 63, 94, ${alpha.toFixed(2)})`;
}

function getDrawdownCellBg(ddPct: number, minDd: number, maxDd: number): string {
  const span = Math.max(0.01, maxDd - minDd);
  const norm = Math.max(0, Math.min(1, (ddPct - minDd) / span));
  if (norm < 0.35) {
    return `rgba(16, 185, 129, ${(0.34 - norm * 0.4).toFixed(2)})`;
  }
  if (norm < 0.7) {
    return `rgba(245, 158, 11, ${(0.14 + (norm - 0.35) * 0.35).toFixed(2)})`;
  }
  return `rgba(244, 63, 94, ${(0.18 + (norm - 0.7) * 0.85).toFixed(2)})`;
}

export const GridSearchHeatmapPanel: React.FC<GridSearchHeatmapPanelProps> = ({
  config,
  t,
  onApplyCell,
}) => {
  const [modeOverride, setModeOverride] = useState<GridSearchMode | null>(null);
  const [metric, setMetric] = useState<HeatmapMetric>('sharpe');
  const [hoveredCell, setHoveredCell] = useState<GridSearchCell | null>(null);

  const activeMode: GridSearchMode =
    modeOverride ?? (config.strategy === 'bb-reversion' ? 'bb-sweep' : 'ema-sweep');

  const deferredConfig = useDeferredValue(config);
  const deferredMode = useDeferredValue(activeMode);

  const grid = useMemo(
    () => runStrategyGridSearch(deferredConfig, deferredMode),
    [
      deferredConfig.symbol,
      deferredConfig.strategy,
      deferredConfig.stopLossPct,
      deferredConfig.takeProfitPct,
      deferredConfig.leverage,
      deferredConfig.initialCapital,
      deferredConfig.feeBps,
      deferredConfig.slippageBps,
      deferredConfig.barCount,
      deferredMode,
    ],
  );

  const inspected = hoveredCell ?? grid.optimalCell;

  const isCellActive = (cell: GridSearchCell): boolean => {
    if (activeMode === 'bb-sweep') {
      return (
        config.strategy === 'bb-reversion' &&
        config.slowPeriod === cell.slowPeriod &&
        Math.abs((config.bbStdDev ?? 2.0) - cell.bbStdDev) < 0.05
      );
    }
    return (
      config.fastPeriod === cell.fastPeriod &&
      config.slowPeriod === cell.slowPeriod
    );
  };

  return (
    <section
      className="panel-card rounded-lg overflow-hidden"
      data-testid="grid-search-heatmap-panel"
    >
      {/* Header Bar */}
      <div
        className="px-3.5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2.5"
        style={{
          borderColor: 'var(--border-hairline)',
          backgroundColor: 'var(--bg-subtle)',
        }}
      >
        <div className="flex items-start gap-2 min-w-0">
          <div
            className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 mt-0.5"
            style={{
              backgroundColor: 'var(--accent-amber-soft)',
              color: 'var(--accent-amber)',
            }}
          >
            <GridHeatmapIcon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wide">
                {t.gridSearchTitle}
              </h2>
              <span
                className="px-1.5 py-0.5 rounded text-[10px] font-mono-num border"
                data-testid="gs-latency-badge"
                style={{
                  borderColor: 'var(--bid-color)',
                  backgroundColor: 'var(--bid-soft)',
                  color: 'var(--bid-color)',
                }}
              >
                36 CELLS | {grid.executionTimeMs.toFixed(2)} ms
              </span>
            </div>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              {t.gridSearchSubtitle}
            </p>
          </div>
        </div>

        {/* Controls: Sweep Axis Mode + Metric Toggle + Apply Optimal */}
        <div className="flex flex-wrap items-center gap-1.5 no-print">
          <div
            className="inline-flex rounded border p-0.5 font-mono-num text-[10px]"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-canvas)',
            }}
          >
            <button
              type="button"
              data-testid="gs-mode-ema"
              onClick={() => startTransition(() => setModeOverride('ema-sweep'))}
              className="px-2 py-1 rounded font-semibold cursor-pointer"
              style={{
                backgroundColor:
                  activeMode === 'ema-sweep' ? 'var(--bg-elevated)' : 'transparent',
                color:
                  activeMode === 'ema-sweep'
                    ? 'var(--accent-cyan)'
                    : 'var(--text-muted)',
              }}
            >
              EMA 5..20 × 21..60
            </button>
            <button
              type="button"
              data-testid="gs-mode-bb"
              onClick={() => startTransition(() => setModeOverride('bb-sweep'))}
              className="px-2 py-1 rounded font-semibold cursor-pointer"
              style={{
                backgroundColor:
                  activeMode === 'bb-sweep' ? 'var(--bg-elevated)' : 'transparent',
                color:
                  activeMode === 'bb-sweep'
                    ? 'var(--accent-cyan)'
                    : 'var(--text-muted)',
              }}
            >
              BB StdDev × Lookback
            </button>
          </div>

          <div
            className="inline-flex rounded border p-0.5 font-mono-num text-[10px]"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-canvas)',
            }}
          >
            <button
              type="button"
              data-testid="gs-metric-sharpe"
              onClick={() => setMetric('sharpe')}
              className="px-2 py-1 rounded font-semibold cursor-pointer"
              style={{
                backgroundColor:
                  metric === 'sharpe' ? 'var(--bg-elevated)' : 'transparent',
                color:
                  metric === 'sharpe' ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              Sharpe
            </button>
            <button
              type="button"
              data-testid="gs-metric-dd"
              onClick={() => setMetric('drawdown')}
              className="px-2 py-1 rounded font-semibold cursor-pointer"
              style={{
                backgroundColor:
                  metric === 'drawdown' ? 'var(--bg-elevated)' : 'transparent',
                color:
                  metric === 'drawdown' ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              Max DD %
            </button>
          </div>

          <button
            type="button"
            data-testid="gs-apply-optimal-btn"
            onClick={() => onApplyCell(grid.optimalCell, activeMode)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-[11px] font-bold cursor-pointer transition-all hover:brightness-110"
            style={{
              backgroundColor: 'var(--accent-amber)',
              color: '#06080d',
            }}
          >
            <TargetOptimalIcon className="w-3.5 h-3.5" />
            {t.applyOptimal}
          </button>
        </div>
      </div>

      {/* 2D 6x6 Interactive Heatmap Grid */}
      <div className="p-3 overflow-x-auto terminal-scroll">
        <table className="w-full min-w-[540px] border-collapse font-mono-num text-center">
          <thead>
            <tr>
              <th
                className="p-1.5 text-left text-[10px] uppercase border-b"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-muted)',
                }}
              >
                {grid.rowAxisLabel} \ {grid.colAxisLabel}
              </th>
              {grid.colValues.map((colVal) => (
                <th
                  key={`col-${colVal}`}
                  className="p-1.5 text-[10px] font-bold border-b"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {activeMode === 'bb-sweep' ? `${colVal}B` : `Slow ${colVal}`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.cells.map((row, rIdx) => (
              <tr key={`row-${grid.rowValues[rIdx]}`}>
                <td
                  className="p-1.5 text-left text-[10px] font-bold whitespace-nowrap"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {activeMode === 'bb-sweep'
                    ? `${grid.rowValues[rIdx].toFixed(1)}σ`
                    : `Fast ${grid.rowValues[rIdx]}`}
                </td>
                {row.map((cell, cIdx) => {
                  const active = isCellActive(cell);
                  const bg =
                    metric === 'sharpe'
                      ? getSharpeCellBg(cell.sharpeRatio, grid.minSharpe, grid.maxSharpe)
                      : getDrawdownCellBg(
                          cell.maxDrawdownPct,
                          grid.minDrawdownPct,
                          grid.maxDrawdownPct,
                        );

                  const borderColor = active
                    ? 'var(--accent-cyan)'
                    : cell.isOptimal
                      ? 'var(--accent-amber)'
                      : 'var(--border-hairline)';

                  return (
                    <td key={`cell-${rIdx}-${cIdx}`} className="p-1">
                      <button
                        type="button"
                        data-testid={`gs-cell-${rIdx}-${cIdx}`}
                        data-optimal={cell.isOptimal ? 'true' : 'false'}
                        data-active={active ? 'true' : 'false'}
                        onMouseEnter={() => setHoveredCell(cell)}
                        onFocus={() => setHoveredCell(cell)}
                        onClick={() => onApplyCell(cell, activeMode)}
                        className="w-full rounded px-1.5 py-2 transition-all cursor-pointer flex flex-col items-center justify-center relative hover:brightness-125"
                        style={{
                          backgroundColor: bg,
                          border:
                            active || cell.isOptimal
                              ? `2px solid ${borderColor}`
                              : `1px solid ${borderColor}`,
                          color: 'var(--text-primary)',
                        }}
                        title={`Sharpe ${cell.sharpeRatio.toFixed(2)} | Max DD -${cell.maxDrawdownPct.toFixed(1)}% | Return ${cell.totalReturnPct >= 0 ? '+' : ''}${cell.totalReturnPct.toFixed(1)}%`}
                      >
                        {cell.isOptimal && (
                          <span
                            className="absolute top-0.5 right-0.5"
                            style={{ color: 'var(--accent-amber)' }}
                            aria-label="Optimal Sharpe cell"
                          >
                            <TargetOptimalIcon className="w-2.5 h-2.5" />
                          </span>
                        )}
                        <span className="text-xs font-bold leading-tight">
                          {metric === 'sharpe'
                            ? cell.sharpeRatio.toFixed(2)
                            : `-${cell.maxDrawdownPct.toFixed(1)}%`}
                        </span>
                        <span
                          className="text-[9px] leading-tight mt-0.5"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {metric === 'sharpe'
                            ? `DD ${cell.maxDrawdownPct.toFixed(1)}%`
                            : `SR ${cell.sharpeRatio.toFixed(2)}`}
                        </span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Live Cell Telemetry & Legend Strip */}
      <div
        className="px-3.5 py-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num"
        style={{
          borderColor: 'var(--border-hairline)',
          backgroundColor: 'var(--bg-canvas)',
        }}
        data-testid="gs-inspector-bar"
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span style={{ color: 'var(--accent-amber)' }} className="font-bold">
            {hoveredCell ? 'INSPECT:' : 'OPTIMAL:'}{' '}
            {activeMode === 'bb-sweep'
              ? `StdDev ${inspected.bbStdDev.toFixed(1)}σ / Lookback ${inspected.slowPeriod}B`
              : `Fast ${inspected.fastPeriod} / Slow ${inspected.slowPeriod}`}
          </span>
          <span>
            <span style={{ color: 'var(--text-muted)' }}>Sharpe </span>
            <strong
              style={{
                color:
                  inspected.sharpeRatio >= 0
                    ? 'var(--bid-color)'
                    : 'var(--ask-color)',
              }}
            >
              {inspected.sharpeRatio.toFixed(2)}
            </strong>
          </span>
          <span>
            <span style={{ color: 'var(--text-muted)' }}>MaxDD </span>
            <strong style={{ color: 'var(--ask-color)' }}>
              -{inspected.maxDrawdownPct.toFixed(2)}%
            </strong>
          </span>
          <span>
            <span style={{ color: 'var(--text-muted)' }}>Return </span>
            <strong
              style={{
                color:
                  inspected.totalReturnPct >= 0
                    ? 'var(--bid-color)'
                    : 'var(--ask-color)',
              }}
            >
              {inspected.totalReturnPct >= 0 ? '+' : ''}
              {inspected.totalReturnPct.toFixed(2)}%
            </strong>
          </span>
          <span>
            <span style={{ color: 'var(--text-muted)' }}>Trades </span>
            <strong>{inspected.totalTrades}</strong>
          </span>
        </div>

        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
          {t.clickCellHint}
        </span>
      </div>
    </section>
  );
};

export default GridSearchHeatmapPanel;
