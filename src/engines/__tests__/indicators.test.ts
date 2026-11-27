import { describe, expect, it } from 'vitest';
import { generateDeterministicCandles } from '../../data/markets';
import type { Candle } from '../../types/quant';
import {
  calculateBollingerBands,
  calculateEMA,
  calculateMACD,
  calculateRSI,
  calculateSMA,
  calculateSessionVWAP,
  computeAllIndicators,
} from '../indicators';

describe('Technical Indicators Mathematical Engine', () => {
  it('computes exact SMA values and null warmup indices', () => {
    const values = [10, 20, 30, 40, 50];
    const sma3 = calculateSMA(values, 3);
    expect(sma3).toEqual([null, null, 20, 30, 40]);
  });

  it('returns all nulls when series shorter than SMA period', () => {
    expect(calculateSMA([1, 2], 5)).toEqual([null, null]);
    expect(calculateSMA([1, 2, 3], 0)).toEqual([null, null, null]);
  });

  it('computes exact EMA with SMA seed and smoothing factor k = 2 / (N + 1)', () => {
    const values = [10, 12, 14, 16, 20];
    // Period 3 -> k = 2/4 = 0.5
    // index 2 seed = (10+12+14)/3 = 12
    // index 3 = (16 - 12)*0.5 + 12 = 14
    // index 4 = (20 - 14)*0.5 + 14 = 17
    const ema3 = calculateEMA(values, 3);
    expect(ema3[0]).toBeNull();
    expect(ema3[1]).toBeNull();
    expect(ema3[2]).toBeCloseTo(12, 8);
    expect(ema3[3]).toBeCloseTo(14, 8);
    expect(ema3[4]).toBeCloseTo(17, 8);
  });

  it('computes EMA 9 and EMA 21 on constant series equal to the constant', () => {
    const flat = new Array(30).fill(42.5);
    const ema9 = calculateEMA(flat, 9);
    const ema21 = calculateEMA(flat, 21);
    expect(ema9[8]).toBeCloseTo(42.5, 8);
    expect(ema9[29]).toBeCloseTo(42.5, 8);
    expect(ema21[20]).toBeCloseTo(42.5, 8);
    expect(ema21[29]).toBeCloseTo(42.5, 8);
  });

  it('computes exact Bollinger Bands (mean ± 2σ population std dev)', () => {
    // Values: [2, 4, 4, 4, 5, 5, 7, 9] -> mean = 5, pop variance = 4, std = 2
    const vals = [2, 4, 4, 4, 5, 5, 7, 9];
    const bb = calculateBollingerBands(vals, 8, 2);
    expect(bb.middle[7]).toBeCloseTo(5, 8);
    expect(bb.upper[7]).toBeCloseTo(9, 8);
    expect(bb.lower[7]).toBeCloseTo(1, 8);
    expect(bb.bandwidth[7]).toBeCloseTo(8 / 5, 8);
    expect(bb.percentB[7]).toBeCloseTo(1, 8);
  });

  it('handles zero-volatility flat Bollinger Bands gracefully without NaN', () => {
    const flat = new Array(25).fill(100);
    const bb = calculateBollingerBands(flat, 20, 2);
    expect(bb.middle[19]).toBe(100);
    expect(bb.upper[19]).toBe(100);
    expect(bb.lower[19]).toBe(100);
    expect(bb.bandwidth[19]).toBe(0);
    expect(bb.percentB[19]).toBe(0.5);
  });

  it('computes exact Session VWAP = cumulative(TypicalPrice * Vol) / cumulative(Vol)', () => {
    const candles: Candle[] = [
      { time: 1, open: 100, high: 110, low: 90, close: 100, volume: 10 }, // TP = 100, PV = 1000
      { time: 2, open: 100, high: 130, low: 110, close: 120, volume: 30 }, // TP = 120, PV = 3600
    ];
    const vwap = calculateSessionVWAP(candles);
    expect(vwap[0]).toBeCloseTo(100, 8);
    // (1000 + 3600) / 40 = 115
    expect(vwap[1]).toBeCloseTo(115, 8);
  });

  it('falls back to typical price if cumulative volume is zero in VWAP', () => {
    const candles: Candle[] = [
      { time: 1, open: 50, high: 56, low: 44, close: 50, volume: 0 },
    ];
    expect(calculateSessionVWAP(candles)[0]).toBeCloseTo(50, 8);
  });

  it('computes Wilder RSI(14) = 100 on strictly rising prices, 0 on strictly falling, 50 on flat', () => {
    const rising = Array.from({ length: 20 }, (_, i) => 100 + i * 2);
    const falling = Array.from({ length: 20 }, (_, i) => 200 - i * 2);
    const flat = Array.from({ length: 20 }, () => 100);

    expect(calculateRSI(rising, 14)[19]).toBe(100);
    expect(calculateRSI(falling, 14)[19]).toBe(0);
    expect(calculateRSI(flat, 14)[19]).toBe(50);
  });

  it('computes bounded Wilder RSI(14) in [0, 100] with exact seed at index 14', () => {
    const candles = generateDeterministicCandles('BTC/USDT', '15m', 120);
    const rsi = calculateRSI(candles.map((c) => c.close), 14);
    expect(rsi[13]).toBeNull();
    expect(rsi[14]).not.toBeNull();
    for (let i = 14; i < rsi.length; i++) {
      expect(rsi[i]!).toBeGreaterThanOrEqual(0);
      expect(rsi[i]!).toBeLessThanOrEqual(100);
    }
  });

  it('computes exact MACD(12, 26, 9) where macdLine = EMA12 - EMA26 and histogram = macd - signal', () => {
    const candles = generateDeterministicCandles('ETH/USDT', '1H', 100);
    const closes = candles.map((c) => c.close);
    const ema12 = calculateEMA(closes, 12);
    const ema26 = calculateEMA(closes, 26);
    const macd = calculateMACD(closes, 12, 26, 9);

    expect(macd.macdLine[24]).toBeNull();
    expect(macd.macdLine[25]).toBeCloseTo((ema12[25] as number) - (ema26[25] as number), 10);

    // Signal line begins 8 bars after macdLine starts -> index 25 + 8 = 33
    expect(macd.signalLine[32]).toBeNull();
    expect(macd.signalLine[33]).not.toBeNull();

    for (let i = 33; i < closes.length; i++) {
      expect(macd.macdLine[i]).toBeCloseTo((ema12[i] as number) - (ema26[i] as number), 10);
      expect(macd.histogram[i]).toBeCloseTo((macd.macdLine[i] as number) - (macd.signalLine[i] as number), 10);
    }
  });

  it('bundles all 6 institutional indicators cleanly via computeAllIndicators', () => {
    const candles = generateDeterministicCandles('VN30F1M', '15m', 120);
    const bundle = computeAllIndicators(candles);
    expect(bundle.ema9).toHaveLength(120);
    expect(bundle.ema21).toHaveLength(120);
    expect(bundle.bollinger.upper).toHaveLength(120);
    expect(bundle.vwap).toHaveLength(120);
    expect(bundle.rsi).toHaveLength(120);
    expect(bundle.macd.histogram).toHaveLength(120);
    expect(bundle.bollinger.upper[119]!).toBeGreaterThan(bundle.bollinger.lower[119]!);
  });
});
