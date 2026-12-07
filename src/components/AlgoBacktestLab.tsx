import React, { Suspense, startTransition, useDeferredValue, useMemo, useState } from 'react';
import { MARKET_LIST } from '../data/markets';
import { DEFAULT_BACKTEST_CONFIG, runBacktest } from '../engines/backtester';
import type { Translations } from '../i18n/translations';
import type {
  BacktestConfig,
  GridSearchCell,
  GridSearchMode,
  Locale,
  MarketSymbol,
  StrategyId,
} from '../types/quant';
import {
  exportBacktestTradesToCsv,
  generateTearSheetMarkdown,
  triggerTextDownload,
} from '../utils/exportAndPayment';
import { CpuBacktestIcon, DownloadIcon, PrinterIcon, RefreshIcon } from './Icons';

const GridSearchHeatmapPanel = React.lazy(() => import('./GridSearchHeatmapPanel'));

interface AlgoBacktestLabProps {
  activeSymbol: MarketSymbol;
  locale: Locale;
  t: Translations;
}

const STRATEGIES: StrategyId[] = [
  'ema-crossover',
  'bb-reversion',
  'vwap-scalper',
  'grid-mm',
];

export const AlgoBacktestLab: React.FC<AlgoBacktestLabProps> = ({
  activeSymbol,
  locale,
  t,
}) => {
  const [config, setConfig] = useState<BacktestConfig>({
    ...DEFAULT_BACKTEST_CONFIG,
    symbol: activeSymbol,
  });
  const [runCounter, setRunCounter] = useState(0);
  const [appliedGridNotice, setAppliedGridNotice] = useState<string | null>(null);

  const handleApplyGridCell = (cell: GridSearchCell, mode: GridSearchMode) => {
    setConfig((prev) => ({
      ...prev,
      strategy:
        mode === 'bb-sweep'
          ? 'bb-reversion'
          : prev.strategy === 'bb-reversion'
            ? 'ema-crossover'
            : prev.strategy,
      fastPeriod: cell.fastPeriod,
      slowPeriod: cell.slowPeriod,
      bbStdDev: cell.bbStdDev,
    }));
    setAppliedGridNotice(
      mode === 'bb-sweep'
        ? `Applied Grid Cell: BB ${cell.bbStdDev.toFixed(1)}σ × ${cell.slowPeriod}B (Sharpe ${cell.sharpeRatio.toFixed(2)})`
        : `Applied Grid Cell: Fast ${cell.fastPeriod} × Slow ${cell.slowPeriod} (Sharpe ${cell.sharpeRatio.toFixed(2)})`,
    );
  };

  const deferredConfig = useDeferredValue(config);
  const result = useMemo(() => {
    void runCounter;
    return runBacktest(deferredConfig);
  }, [deferredConfig, runCounter]);

  const fmtMoney = (v: number) => {
    if (config.capitalCurrency === 'VND') {
      if (Math.abs(v) >= 1e9) return `${(v / 1e9).toFixed(2)}B VND`;
      if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(1)}M VND`;
      return `${Math.round(v).toLocaleString('en-US')} VND`;
    }
    return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const setCapitalPreset = (preset: 'USD' | 'VND') => {
    setConfig((prev) => ({
      ...prev,
      capitalCurrency: preset,
      initialCapital: preset === 'USD' ? 100_000 : 2_500_000_000,
    }));
  };

  const handleExportCsv = () => {
    const csv = exportBacktestTradesToCsv(result);
    triggerTextDownload(
      `helios-backtest-${config.symbol.replace('/', '-')}-${config.strategy}.csv`,
      csv,
      'text/csv',
    );
  };

  const handleExportMd = () => {
    const md = generateTearSheetMarkdown(result, locale);
    triggerTextDownload(
      `helios-tearsheet-${config.symbol.replace('/', '-')}-${config.strategy}.md`,
      md,
      'text/markdown',
    );
  };

  return (
    <div className="flex flex-col gap-3 min-w-0" data-testid="algo-backtest-lab">
      {/* Header Banner */}
      <div className="panel-card rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--accent-amber-soft)', color: 'var(--accent-amber)' }}
          >
            <CpuBacktestIcon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-base sm:text-lg font-bold tracking-tight">
              {t.backtestTitle}
            </h1>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {t.backtestSubtitle}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 no-print">
          <span
            className="px-2 py-1 rounded text-[11px] font-mono-num border"
            style={{
              borderColor: 'var(--bid-color)',
              backgroundColor: 'var(--bid-soft)',
              color: 'var(--bid-color)',
            }}
          >
            {result.candlesCount} BARS | {result.executionTimeMs.toFixed(2)} ms
          </span>
          <button
            type="button"
            data-testid="bt-export-csv"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-semibold border cursor-pointer"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
            }}
          >
            <DownloadIcon className="w-3.5 h-3.5" />
            {t.exportCsv}
          </button>
          <button
            type="button"
            data-testid="bt-export-md"
            onClick={handleExportMd}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-semibold border cursor-pointer"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
            }}
          >
            <DownloadIcon className="w-3.5 h-3.5" />
            {t.exportTearSheet}
          </button>
          <button
            type="button"
            data-testid="bt-print-a4"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--accent-amber)',
              color: '#06080d',
            }}
          >
            <PrinterIcon className="w-3.5 h-3.5" />
            {t.printA4}
          </button>
        </div>
      </div>

      {/* Strategy Selection Grid (4 Institutional Strategies) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {STRATEGIES.map((sid) => {
          const active = config.strategy === sid;
          return (
            <button
              key={sid}
              type="button"
              data-testid={`strategy-card-${sid}`}
              onClick={() => startTransition(() => setConfig((prev) => ({ ...prev, strategy: sid })))}
              className="panel-card rounded-lg p-3 text-left transition-all cursor-pointer"
              style={{
                borderColor: active ? 'var(--accent-amber)' : 'var(--border-hairline)',
                backgroundColor: active ? 'var(--bg-elevated)' : 'var(--bg-surface)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold" style={{ color: active ? 'var(--accent-amber)' : 'var(--text-primary)' }}>
                  {t.strategies[sid].name}
                </span>
                {active && (
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: 'var(--accent-amber)' }}
                  />
                )}
              </div>
              <p className="text-[11px] mt-1 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {t.strategies[sid].desc}
              </p>
            </button>
          );
        })}
      </div>

      {/* Parameter Control Studio */}
      <div className="panel-card rounded-lg p-3 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 items-end no-print">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            {t.symbol}
          </span>
          <select
            value={config.symbol}
            data-testid="bt-symbol-select"
            onChange={(e) => setConfig((prev) => ({ ...prev, symbol: e.target.value as MarketSymbol }))}
            className="px-2 py-1.5 rounded border text-xs font-mono-num"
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
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            {t.fastPeriod}
          </span>
          <input
            type="number"
            data-testid="bt-fast-input"
            min={3}
            max={40}
            value={config.fastPeriod}
            onChange={(e) => setConfig((p) => ({ ...p, fastPeriod: Math.max(2, Number(e.target.value) || 9) }))}
            className="px-2 py-1.5 rounded border text-xs font-mono-num"
            style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            {t.slowPeriod}
          </span>
          <input
            type="number"
            data-testid="bt-slow-input"
            min={10}
            max={100}
            value={config.slowPeriod}
            onChange={(e) => setConfig((p) => ({ ...p, slowPeriod: Math.max(p.fastPeriod + 1, Number(e.target.value) || 21) }))}
            className="px-2 py-1.5 rounded border text-xs font-mono-num"
            style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            {t.stopLoss}
          </span>
          <input
            type="number"
            min={0.5}
            max={20}
            step={0.5}
            value={config.stopLossPct}
            onChange={(e) => setConfig((p) => ({ ...p, stopLossPct: Math.max(0.5, Number(e.target.value) || 2.5) }))}
            className="px-2 py-1.5 rounded border text-xs font-mono-num"
            style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            {t.takeProfit}
          </span>
          <input
            type="number"
            min={0.5}
            max={40}
            step={0.5}
            value={config.takeProfitPct}
            onChange={(e) => setConfig((p) => ({ ...p, takeProfitPct: Math.max(0.5, Number(e.target.value) || 5.5) }))}
            className="px-2 py-1.5 rounded border text-xs font-mono-num"
            style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            {t.leverage} ({config.leverage}x)
          </span>
          <input
            type="range"
            min={1}
            max={10}
            value={config.leverage}
            onChange={(e) => setConfig((p) => ({ ...p, leverage: Number(e.target.value) }))}
            className="w-full accent-amber-500 my-1.5 cursor-pointer"
          />
        </label>

        <div className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            {t.initialCapital}
          </span>
          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              data-testid="cap-usd-btn"
              onClick={() => setCapitalPreset('USD')}
              className="py-1.5 text-[10px] font-mono-num font-bold rounded border cursor-pointer"
              style={{
                borderColor: config.capitalCurrency === 'USD' ? 'var(--accent-cyan)' : 'var(--border-hairline)',
                backgroundColor: config.capitalCurrency === 'USD' ? 'var(--bg-elevated)' : 'transparent',
                color: config.capitalCurrency === 'USD' ? 'var(--accent-cyan)' : 'var(--text-secondary)',
              }}
            >
              $100K
            </button>
            <button
              type="button"
              data-testid="cap-vnd-btn"
              onClick={() => setCapitalPreset('VND')}
              className="py-1.5 text-[10px] font-mono-num font-bold rounded border cursor-pointer"
              style={{
                borderColor: config.capitalCurrency === 'VND' ? 'var(--accent-cyan)' : 'var(--border-hairline)',
                backgroundColor: config.capitalCurrency === 'VND' ? 'var(--bg-elevated)' : 'transparent',
                color: config.capitalCurrency === 'VND' ? 'var(--accent-cyan)' : 'var(--text-secondary)',
              }}
            >
              2.5B ₫
            </button>
          </div>
        </div>

        <button
          type="button"
          data-testid="bt-run-btn"
          onClick={() => setRunCounter((c) => c + 1)}
          className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded text-xs font-bold cursor-pointer"
          style={{ backgroundColor: 'var(--bid-color)', color: '#ffffff' }}
        >
          <RefreshIcon className="w-3.5 h-3.5" />
          RUN
        </button>
      </div>

      {/* Applied Grid-Search Feedback Banner */}
      {appliedGridNotice && (
        <div
          className="px-3 py-1.5 rounded-md border text-[11px] font-mono-num flex items-center justify-between gap-2"
          data-testid="bt-grid-applied-banner"
          style={{
            borderColor: 'var(--accent-cyan)',
            backgroundColor: 'var(--bg-elevated)',
            color: 'var(--accent-cyan)',
          }}
        >
          <span>{appliedGridNotice}</span>
          <button
            type="button"
            onClick={() => setAppliedGridNotice(null)}
            className="text-[10px] underline cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            {t.close}
          </button>
        </div>
      )}

      {/* Lazy-Loaded 2D Strategy Parameter Grid-Search Sharpe Heatmap (6x6) */}
      <Suspense
        fallback={
          <div
            className="panel-card rounded-lg p-6 text-center text-xs font-mono-num"
            style={{ color: 'var(--text-muted)' }}
          >
            Loading 6×6 Strategy Grid-Search Heatmap Engine...
          </div>
        }
      >
        <GridSearchHeatmapPanel
          config={config}
          t={t}
          onApplyCell={handleApplyGridCell}
        />
      </Suspense>

      {/* Institutional Tear-Sheet KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 font-mono-num">
        {[
          {
            label: t.netReturn,
            value: `${result.totalReturnPct >= 0 ? '+' : ''}${result.totalReturnPct.toFixed(2)}%`,
            sub: fmtMoney(result.finalEquity),
            color: result.totalReturnPct >= 0 ? 'var(--bid-color)' : 'var(--ask-color)',
          },
          {
            label: `${t.alpha} vs B&H`,
            value: `${result.alphaPct >= 0 ? '+' : ''}${result.alphaPct.toFixed(2)}%`,
            sub: `B&H ${result.buyAndHoldReturnPct >= 0 ? '+' : ''}${result.buyAndHoldReturnPct.toFixed(2)}%`,
            color: result.alphaPct >= 0 ? 'var(--accent-cyan)' : 'var(--accent-amber)',
          },
          {
            label: `${t.sharpe} / ${t.sortino}`,
            value: `${result.sharpeRatio.toFixed(2)} / ${result.sortinoRatio.toFixed(2)}`,
            sub: `${t.calmar}: ${result.calmarRatio.toFixed(2)}`,
            color: 'var(--text-primary)',
          },
          {
            label: t.maxDrawdown,
            value: `-${result.maxDrawdownPct.toFixed(2)}%`,
            sub: `${result.maxDrawdownDurationBars} bars underwater`,
            color: 'var(--ask-color)',
          },
          {
            label: t.winRate,
            value: `${result.winRatePct.toFixed(1)}%`,
            sub: `${result.winningTrades}W / ${result.losingTrades}L (${result.totalTrades})`,
            color: result.winRatePct >= 50 ? 'var(--bid-color)' : 'var(--accent-amber)',
          },
          {
            label: t.profitFactor,
            value: result.profitFactor.toFixed(2),
            sub: `Exp: ${fmtMoney(result.expectancy)}`,
            color: result.profitFactor >= 1.2 ? 'var(--bid-color)' : 'var(--text-primary)',
          },
        ].map((kpi) => (
          <div key={kpi.label} className="panel-card rounded-lg p-3">
            <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              {kpi.label}
            </div>
            <div className="text-base font-bold mt-1" style={{ color: kpi.color }}>
              {kpi.value}
            </div>
            <div className="text-[10px] mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
              {kpi.sub}
            </div>
          </div>
        ))}
      </div>

      {/* Main Analytics Charts: Equity vs B&H SVG + Underwater Drawdown SVG */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="panel-card rounded-lg p-3 lg:col-span-2 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide">{t.equityVsBh}</span>
            <div className="flex items-center gap-3 text-[10px] font-mono-num">
              <span className="inline-flex items-center gap-1" style={{ color: 'var(--bid-color)' }}>
                <span className="w-2.5 h-0.5 inline-block" style={{ backgroundColor: 'var(--bid-color)' }} />
                Strategy
              </span>
              <span className="inline-flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                <span className="w-2.5 h-0.5 inline-block" style={{ backgroundColor: 'var(--text-muted)' }} />
                Buy &amp; Hold
              </span>
            </div>
          </div>
          <EquityCurveSvg
            equity={result.equityCurve}
            benchmark={result.buyAndHoldCurve}
            fmtMoney={fmtMoney}
          />
        </div>

        {/* VaR Risk Analytics Panel + Return Distribution */}
        <div className="panel-card rounded-lg p-3 flex flex-col gap-3">
          <div>
            <div className="text-xs font-bold uppercase tracking-wide">{t.varPanelTitle}</div>
            <div className="mt-2 space-y-2 font-mono-num text-[11px]">
              <div
                className="p-2 rounded border"
                style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
              >
                <div className="text-[10px] uppercase" style={{ color: 'var(--accent-cyan)' }}>
                  {t.parametricVar}
                </div>
                <div className="flex justify-between mt-1">
                  <span style={{ color: 'var(--text-muted)' }}>95% Conf:</span>
                  <span style={{ color: 'var(--ask-color)' }}>
                    -{result.parametricVaR95Pct.toFixed(2)}% ({fmtMoney(result.parametricVaR95Amount)})
                  </span>
                </div>
                <div className="flex justify-between mt-0.5">
                  <span style={{ color: 'var(--text-muted)' }}>99% Conf:</span>
                  <span style={{ color: 'var(--ask-color)' }}>
                    -{result.parametricVaR99Pct.toFixed(2)}% ({fmtMoney(result.parametricVaR99Amount)})
                  </span>
                </div>
              </div>

              <div
                className="p-2 rounded border"
                style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
              >
                <div className="text-[10px] uppercase" style={{ color: 'var(--accent-amber)' }}>
                  {t.historicalVar}
                </div>
                <div className="flex justify-between mt-1">
                  <span style={{ color: 'var(--text-muted)' }}>95% Empirical:</span>
                  <span style={{ color: 'var(--ask-color)' }}>
                    -{result.historicalVaR95Pct.toFixed(2)}% ({fmtMoney(result.historicalVaR95Amount)})
                  </span>
                </div>
                <div className="flex justify-between mt-0.5">
                  <span style={{ color: 'var(--text-muted)' }}>99% Empirical:</span>
                  <span style={{ color: 'var(--ask-color)' }}>
                    -{result.historicalVaR99Pct.toFixed(2)}% ({fmtMoney(result.historicalVaR99Amount)})
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
            <div className="text-[11px] font-bold uppercase tracking-wide mb-2">
              {t.returnDist}
            </div>
            <ReturnHistogramSvg buckets={result.returnDistribution} />
          </div>
        </div>
      </div>

      {/* Underwater Drawdown Chart */}
      <div className="panel-card rounded-lg p-3">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-xs font-bold uppercase tracking-wide">{t.underwaterDd}</span>
          <span className="text-[11px] font-mono-num" style={{ color: 'var(--ask-color)' }}>
            Peak-to-Trough Max: -{result.maxDrawdownPct.toFixed(2)}%
          </span>
        </div>
        <UnderwaterDrawdownSvg series={result.underwaterDrawdown} />
      </div>

      {/* Backtest Trade Blotter Table */}
      <div className="panel-card rounded-lg overflow-hidden">
        <div
          className="px-3 py-2 border-b flex items-center justify-between"
          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}
        >
          <span className="text-xs font-bold uppercase tracking-wide">
            Algorithmic Trade Blotter ({result.trades.length} {t.totalTrades})
          </span>
          <span className="text-[10px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
            Fee {config.feeBps} bps | Slip {config.slippageBps} bps
          </span>
        </div>
        <div className="overflow-x-auto terminal-scroll max-h-[260px]">
          <table className="w-full text-left border-collapse text-[11px] font-mono-num">
            <thead>
              <tr className="border-b text-[10px] uppercase" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                <th className="py-2 px-3">#</th>
                <th className="py-2 px-2">{t.side}</th>
                <th className="py-2 px-2">Bars</th>
                <th className="py-2 px-2 text-right">{t.entryPrice}</th>
                <th className="py-2 px-2 text-right">Exit Price</th>
                <th className="py-2 px-2 text-right">Fee</th>
                <th className="py-2 px-2 text-right">Net PnL</th>
                <th className="py-2 px-2 text-right">ROE %</th>
                <th className="py-2 px-3 text-right">Exit Reason</th>
              </tr>
            </thead>
            <tbody>
              {result.trades.slice(-40).reverse().map((tr) => (
                <tr key={tr.id} className="border-b" style={{ borderColor: 'var(--border-hairline)' }}>
                  <td className="py-1.5 px-3" style={{ color: 'var(--text-muted)' }}>#{tr.id}</td>
                  <td className="py-1.5 px-2">
                    <span
                      className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase"
                      style={{
                        backgroundColor: tr.side === 'long' ? 'var(--bid-soft)' : 'var(--ask-soft)',
                        color: tr.side === 'long' ? 'var(--bid-color)' : 'var(--ask-color)',
                      }}
                    >
                      {tr.side}
                    </span>
                  </td>
                  <td className="py-1.5 px-2" style={{ color: 'var(--text-secondary)' }}>
                    {tr.entryBar} → {tr.exitBar}
                  </td>
                  <td className="py-1.5 px-2 text-right">{tr.entryPrice.toFixed(2)}</td>
                  <td className="py-1.5 px-2 text-right">{tr.exitPrice.toFixed(2)}</td>
                  <td className="py-1.5 px-2 text-right" style={{ color: 'var(--text-muted)' }}>
                    {fmtMoney(tr.feePaid)}
                  </td>
                  <td
                    className="py-1.5 px-2 text-right font-semibold"
                    style={{ color: tr.netPnl >= 0 ? 'var(--bid-color)' : 'var(--ask-color)' }}
                  >
                    {tr.netPnl >= 0 ? '+' : ''}
                    {fmtMoney(tr.netPnl)}
                  </td>
                  <td
                    className="py-1.5 px-2 text-right"
                    style={{ color: tr.returnPct >= 0 ? 'var(--bid-color)' : 'var(--ask-color)' }}
                  >
                    {tr.returnPct >= 0 ? '+' : ''}
                    {tr.returnPct.toFixed(2)}%
                  </td>
                  <td className="py-1.5 px-3 text-right uppercase text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                    {tr.exitReason}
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

const EquityCurveSvg: React.FC<{
  equity: number[];
  benchmark: number[];
  fmtMoney: (v: number) => string;
}> = ({ equity, benchmark, fmtMoney }) => {
  const W = 720;
  const H = 220;
  const padL = 74;
  const padR = 14;
  const padT = 12;
  const padB = 22;

  const all = [...equity, ...benchmark];
  const minV = Math.min(...all);
  const maxV = Math.max(...all);
  const span = Math.max(1, maxV - minV);
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xOf = (i: number) => padL + (i / Math.max(1, equity.length - 1)) * plotW;
  const yOf = (v: number) => padT + plotH - ((v - minV) / span) * plotH;

  const stride = Math.max(1, Math.floor(equity.length / 160));
  const buildPath = (arr: number[]) => {
    const pts: string[] = [];
    for (let i = 0; i < arr.length; i += stride) {
      pts.push(`${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(arr[i]).toFixed(1)}`);
    }
    const last = arr.length - 1;
    pts.push(`L ${xOf(last).toFixed(1)} ${yOf(arr[last]).toFixed(1)}`);
    return pts.join(' ');
  };

  const eqLine = buildPath(equity);
  const bhLine = buildPath(benchmark);
  const eqArea = `${eqLine} L ${xOf(equity.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${padL} ${(padT + plotH).toFixed(1)} Z`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block" data-testid="bt-equity-svg">
      <defs>
        <linearGradient id="heliosEqFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--bid-color)" stopOpacity="0.3" />
          <stop offset="100%" stopColor="var(--bid-color)" stopOpacity="0.02" />
        </linearGradient>
      </defs>

      {[0, 0.25, 0.5, 0.75, 1].map((f) => {
        const y = padT + plotH * f;
        const val = maxV - span * f;
        return (
          <g key={f}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="var(--chart-grid)" strokeWidth="1" />
            <text
              x={padL - 6}
              y={y + 3}
              textAnchor="end"
              fontSize="9.5"
              fill="var(--text-muted)"
              fontFamily="JetBrains Mono, monospace"
            >
              {fmtMoney(val)}
            </text>
          </g>
        );
      })}

      <path d={eqArea} fill="url(#heliosEqFill)" />
      <path d={bhLine} fill="none" stroke="var(--text-muted)" strokeWidth="1.3" strokeDasharray="4 3" />
      <path d={eqLine} fill="none" stroke="var(--bid-color)" strokeWidth="2" />

      <text x={padL} y={H - 5} fontSize="9.5" fill="var(--text-muted)" fontFamily="JetBrains Mono, monospace">
        Bar 0
      </text>
      <text x={padL + plotW / 2} y={H - 5} textAnchor="middle" fontSize="9.5" fill="var(--text-muted)" fontFamily="JetBrains Mono, monospace">
        Bar {Math.round(equity.length / 2)}
      </text>
      <text x={W - padR} y={H - 5} textAnchor="end" fontSize="9.5" fill="var(--text-muted)" fontFamily="JetBrains Mono, monospace">
        Bar {equity.length}
      </text>
    </svg>
  );
};

const UnderwaterDrawdownSvg: React.FC<{ series: number[] }> = ({ series }) => {
  const W = 960;
  const H = 104;
  const padL = 44;
  const padR = 12;
  const padT = 8;
  const padB = 18;
  const minDd = Math.min(-1, ...series);
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const xOf = (i: number) => padL + (i / Math.max(1, series.length - 1)) * plotW;
  const yOf = (v: number) => padT + (v / minDd) * plotH;

  const stride = Math.max(1, Math.floor(series.length / 180));
  const pts: string[] = [];
  for (let i = 0; i < series.length; i += stride) {
    pts.push(`${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(series[i]).toFixed(1)}`);
  }
  const last = series.length - 1;
  pts.push(`L ${xOf(last).toFixed(1)} ${yOf(series[last]).toFixed(1)}`);
  const linePath = pts.join(' ');
  const areaPath = `${linePath} L ${xOf(last).toFixed(1)} ${padT} L ${padL} ${padT} Z`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block" data-testid="bt-drawdown-svg">
      <line x1={padL} y1={padT} x2={W - padR} y2={padT} stroke="var(--border-strong)" strokeWidth="1" />
      <line x1={padL} y1={padT + plotH / 2} x2={W - padR} y2={padT + plotH / 2} stroke="var(--chart-grid)" strokeWidth="1" />
      <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke="var(--chart-grid)" strokeWidth="1" />

      <text x={padL - 5} y={padT + 4} textAnchor="end" fontSize="9" fill="var(--text-muted)" fontFamily="JetBrains Mono, monospace">
        0%
      </text>
      <text x={padL - 5} y={padT + plotH / 2 + 3} textAnchor="end" fontSize="9" fill="var(--text-muted)" fontFamily="JetBrains Mono, monospace">
        {(minDd / 2).toFixed(1)}%
      </text>
      <text x={padL - 5} y={padT + plotH + 3} textAnchor="end" fontSize="9" fill="var(--ask-color)" fontFamily="JetBrains Mono, monospace">
        {minDd.toFixed(1)}%
      </text>

      <path d={areaPath} fill="var(--ask-soft)" />
      <path d={linePath} fill="none" stroke="var(--ask-color)" strokeWidth="1.5" />
    </svg>
  );
};

const ReturnHistogramSvg: React.FC<{
  buckets: { label: string; count: number; isPositive: boolean }[];
}> = ({ buckets }) => {
  const W = 320;
  const H = 96;
  const maxC = Math.max(1, ...buckets.map((b) => b.count));
  const barW = (W - 16) / buckets.length - 4;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block">
      {buckets.map((b, i) => {
        const h = (b.count / maxC) * (H - 28);
        const x = 8 + i * (barW + 4);
        const y = H - 18 - h;
        return (
          <g key={b.label}>
            <rect
              x={x}
              y={y}
              width={barW}
              height={Math.max(2, h)}
              rx="2"
              fill={b.isPositive ? 'var(--bid-color)' : 'var(--ask-color)'}
              fillOpacity="0.8"
            />
            {b.count > 0 && (
              <text
                x={x + barW / 2}
                y={y - 3}
                textAnchor="middle"
                fontSize="8.5"
                fill="var(--text-secondary)"
                fontFamily="JetBrains Mono, monospace"
              >
                {b.count}
              </text>
            )}
            <text
              x={x + barW / 2}
              y={H - 5}
              textAnchor="middle"
              fontSize="7.5"
              fill="var(--text-muted)"
              fontFamily="JetBrains Mono, monospace"
            >
              {b.label.replace('..', '-')}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

export default AlgoBacktestLab;
