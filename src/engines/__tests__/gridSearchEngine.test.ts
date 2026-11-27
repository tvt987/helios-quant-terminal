import { describe, expect, it } from 'vitest';
import { MARKET_LIST, generateDeterministicCandles } from '../../data/markets';
import { DEFAULT_BACKTEST_CONFIG, runBacktest } from '../backtester';
import {
  BB_LOOKBACK_GRID,
  BB_STDDEV_GRID,
  EMA_FAST_GRID,
  EMA_SLOW_GRID,
  runStrategyGridSearch,
} from '../gridSearchEngine';

describe('2D Strategy Parameter Grid-Search Sharpe Heatmap Engine (6x6)', () => {
  it('generates an exact 6x6 (36-cell) EMA Fast x Slow parameter matrix', () => {
    const res = runStrategyGridSearch(DEFAULT_BACKTEST_CONFIG, 'ema-sweep');

    expect(res.mode).toBe('ema-sweep');
    expect(res.rowValues).toEqual([...EMA_FAST_GRID]);
    expect(res.colValues).toEqual([...EMA_SLOW_GRID]);
    expect(res.cells).toHaveLength(6);
    for (const row of res.cells) {
      expect(row).toHaveLength(6);
    }
    expect(res.candlesCount).toBe(500);
  });

  it('generates an exact 6x6 Bollinger StdDev x Lookback parameter matrix', () => {
    const res = runStrategyGridSearch(
      { ...DEFAULT_BACKTEST_CONFIG, strategy: 'bb-reversion' },
      'bb-sweep',
    );

    expect(res.mode).toBe('bb-sweep');
    expect(res.strategy).toBe('bb-reversion');
    expect(res.rowValues).toEqual([...BB_STDDEV_GRID]);
    expect(res.colValues).toEqual([...BB_LOOKBACK_GRID]);
    expect(res.cells).toHaveLength(6);
    expect(res.cells.flat()).toHaveLength(36);
  });

  it('is 100% deterministic across repeated sweeps on the same config', () => {
    const a = runStrategyGridSearch(DEFAULT_BACKTEST_CONFIG, 'ema-sweep');
    const b = runStrategyGridSearch(DEFAULT_BACKTEST_CONFIG, 'ema-sweep');

    expect(a.optimalCell.fastPeriod).toBe(b.optimalCell.fastPeriod);
    expect(a.optimalCell.slowPeriod).toBe(b.optimalCell.slowPeriod);
    expect(a.optimalCell.sharpeRatio).toBe(b.optimalCell.sharpeRatio);
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        expect(a.cells[r][c].sharpeRatio).toBe(b.cells[r][c].sharpeRatio);
        expect(a.cells[r][c].maxDrawdownPct).toBe(b.cells[r][c].maxDrawdownPct);
      }
    }
  });

  it('marks exactly one optimal cell whose Sharpe Ratio is >= every other cell', () => {
    const res = runStrategyGridSearch(DEFAULT_BACKTEST_CONFIG, 'ema-sweep');
    const flat = res.cells.flat();
    const optimalCells = flat.filter((cell) => cell.isOptimal);

    expect(optimalCells).toHaveLength(1);
    expect(optimalCells[0]).toEqual(res.optimalCell);
    for (const cell of flat) {
      expect(res.optimalCell.sharpeRatio).toBeGreaterThanOrEqual(cell.sharpeRatio);
    }
    expect(res.maxSharpe).toBe(res.optimalCell.sharpeRatio);
    expect(res.minSharpe).toBeLessThanOrEqual(res.maxSharpe);
  });

  it('reproduces identical Sharpe & Max Drawdown when applying any heatmap cell into runBacktest', () => {
    const res = runStrategyGridSearch(DEFAULT_BACKTEST_CONFIG, 'ema-sweep');
    const target = res.optimalCell;

    const replay = runBacktest({
      ...DEFAULT_BACKTEST_CONFIG,
      strategy: res.strategy,
      fastPeriod: target.fastPeriod,
      slowPeriod: target.slowPeriod,
      bbStdDev: target.bbStdDev,
    });

    expect(replay.sharpeRatio).toBe(target.sharpeRatio);
    expect(Number(replay.maxDrawdownPct.toFixed(2))).toBe(target.maxDrawdownPct);
    expect(replay.totalTrades).toBe(target.totalTrades);
  });

  it('reproduces identical metrics when applying a Bollinger heatmap cell into runBacktest', () => {
    const bbConfig = { ...DEFAULT_BACKTEST_CONFIG, strategy: 'bb-reversion' as const };
    const res = runStrategyGridSearch(bbConfig, 'bb-sweep');
    const chosen = res.cells[2][3];

    const replay = runBacktest({
      ...bbConfig,
      fastPeriod: chosen.fastPeriod,
      slowPeriod: chosen.slowPeriod,
      bbStdDev: chosen.bbStdDev,
    });

    expect(replay.sharpeRatio).toBe(chosen.sharpeRatio);
    expect(replay.totalTrades).toBe(chosen.totalTrades);
  });

  it('completes a full 36-cell 500-bar EMA sweep rapidly with valid executionTimeMs telemetry', () => {
    // Warm up JIT once, then measure deterministic sweep latency
    runStrategyGridSearch(DEFAULT_BACKTEST_CONFIG, 'ema-sweep');
    const measured = runStrategyGridSearch(DEFAULT_BACKTEST_CONFIG, 'ema-sweep');

    expect(measured.executionTimeMs).toBeGreaterThan(0);
    expect(measured.executionTimeMs).toBeLessThan(120);
  });

  it('executes cleanly across all 6 institutional markets without NaN or Infinity', () => {
    for (const m of MARKET_LIST) {
      const res = runStrategyGridSearch(
        { ...DEFAULT_BACKTEST_CONFIG, symbol: m.symbol },
        'ema-sweep',
      );
      expect(res.cells.flat()).toHaveLength(36);
      for (const cell of res.cells.flat()) {
        expect(Number.isFinite(cell.sharpeRatio)).toBe(true);
        expect(Number.isFinite(cell.maxDrawdownPct)).toBe(true);
        expect(cell.maxDrawdownPct).toBeGreaterThanOrEqual(0);
        expect(cell.fastPeriod).toBeLessThan(cell.slowPeriod);
      }
    }
  });

  it('auto-selects bb-sweep mode when baseConfig.strategy is bb-reversion and mode is omitted', () => {
    const res = runStrategyGridSearch({
      ...DEFAULT_BACKTEST_CONFIG,
      strategy: 'bb-reversion',
    });
    expect(res.mode).toBe('bb-sweep');
    expect(res.rowAxisLabel).toContain('StdDev');
  });

  it('auto-selects ema-sweep mode when baseConfig.strategy is ema-crossover and mode is omitted', () => {
    const res = runStrategyGridSearch({
      ...DEFAULT_BACKTEST_CONFIG,
      strategy: 'ema-crossover',
    });
    expect(res.mode).toBe('ema-sweep');
    expect(res.rowAxisLabel).toContain('Fast EMA');
  });

  it('accepts custom externally supplied OHLCV candles for out-of-sample sweeps', () => {
    const custom = generateDeterministicCandles('VN30F1M', '5m', 240, 999);
    const res = runStrategyGridSearch(
      { ...DEFAULT_BACKTEST_CONFIG, symbol: 'VN30F1M', barCount: 240 },
      'ema-sweep',
      custom,
    );
    expect(res.candlesCount).toBe(240);
    expect(res.cells.flat()).toHaveLength(36);
    expect(res.optimalCell.isOptimal).toBe(true);
  });

  it('tracks min/max Sharpe and min/max Drawdown bounds accurately across the 36 cells', () => {
    const res = runStrategyGridSearch(DEFAULT_BACKTEST_CONFIG, 'bb-sweep');
    const sharpes = res.cells.flat().map((c) => c.sharpeRatio);
    const dds = res.cells.flat().map((c) => c.maxDrawdownPct);

    expect(res.minSharpe).toBe(Math.min(...sharpes));
    expect(res.maxSharpe).toBe(Math.max(...sharpes));
    expect(res.minDrawdownPct).toBe(Math.min(...dds));
    expect(res.maxDrawdownPct).toBe(Math.max(...dds));
  });
});
