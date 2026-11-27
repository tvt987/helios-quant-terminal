import type {
  BollingerOutput,
  Candle,
  IndicatorBundle,
  MacdOutput,
} from '../types/quant';

/**
 * Simple Moving Average (SMA).
 * Returns null for indices < period - 1.
 */
export function calculateSMA(values: number[], period: number): (number | null)[] {
  const n = values.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (period <= 0 || n < period) return out;

  let runningSum = 0;
  for (let i = 0; i < n; i++) {
    runningSum += values[i];
    if (i >= period) {
      runningSum -= values[i - period];
    }
    if (i >= period - 1) {
      out[i] = runningSum / period;
    }
  }
  return out;
}

/**
 * Exponential Moving Average (EMA) with standard SMA seed at index period - 1
 * and smoothing factor k = 2 / (period + 1).
 */
export function calculateEMA(values: number[], period: number): (number | null)[] {
  const n = values.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (period <= 0 || n < period) return out;

  let seedSum = 0;
  for (let i = 0; i < period; i++) {
    seedSum += values[i];
  }
  let ema = seedSum / period;
  out[period - 1] = ema;

  const k = 2 / (period + 1);
  for (let i = period; i < n; i++) {
    ema = (values[i] - ema) * k + ema;
    out[i] = ema;
  }
  return out;
}

/**
 * Bollinger Bands (default 20 period, 2 standard deviations).
 * Uses population standard deviation over the trailing `period` closes.
 */
export function calculateBollingerBands(
  values: number[],
  period = 20,
  stdDevMultiplier = 2,
): BollingerOutput {
  const n = values.length;
  const upper: (number | null)[] = new Array(n).fill(null);
  const middle: (number | null)[] = new Array(n).fill(null);
  const lower: (number | null)[] = new Array(n).fill(null);
  const bandwidth: (number | null)[] = new Array(n).fill(null);
  const percentB: (number | null)[] = new Array(n).fill(null);

  if (period <= 1 || n < period) {
    return { upper, middle, lower, bandwidth, percentB };
  }

  for (let i = period - 1; i < n; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sum += values[j];
    }
    const mean = sum / period;
    let sqDiffSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = values[j] - mean;
      sqDiffSum += diff * diff;
    }
    const std = Math.sqrt(sqDiffSum / period);
    const up = mean + stdDevMultiplier * std;
    const lo = mean - stdDevMultiplier * std;

    middle[i] = mean;
    upper[i] = up;
    lower[i] = lo;
    bandwidth[i] = mean !== 0 ? (up - lo) / mean : 0;
    const span = up - lo;
    percentB[i] = span > 1e-12 ? (values[i] - lo) / span : 0.5;
  }

  return { upper, middle, lower, bandwidth, percentB };
}

/**
 * Session Volume-Weighted Average Price (VWAP):
 * cumulative(TypicalPrice * Volume) / cumulative(Volume), TypicalPrice = (H + L + C) / 3.
 */
export function calculateSessionVWAP(candles: Candle[]): number[] {
  const out: number[] = new Array(candles.length);
  let cumPV = 0;
  let cumVol = 0;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const typical = (c.high + c.low + c.close) / 3;
    const vol = Math.max(0, c.volume);
    cumPV += typical * vol;
    cumVol += vol;
    out[i] = cumVol > 0 ? cumPV / cumVol : typical;
  }
  return out;
}

/**
 * Wilder's Relative Strength Index (RSI, default period 14).
 * Bounded strictly in [0, 100].
 */
export function calculateRSI(values: number[], period = 14): (number | null)[] {
  const n = values.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (period <= 0 || n <= period) return out;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const delta = values[i] - values[i - 1];
    if (delta >= 0) {
      gainSum += delta;
    } else {
      lossSum += -delta;
    }
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = computeRsiValue(avgGain, avgLoss);

  for (let i = period + 1; i < n; i++) {
    const delta = values[i] - values[i - 1];
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = computeRsiValue(avgGain, avgLoss);
  }

  return out;
}

function computeRsiValue(avgGain: number, avgLoss: number): number {
  if (avgLoss === 0 && avgGain === 0) return 50;
  if (avgLoss === 0) return 100;
  if (avgGain === 0) return 0;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

/**
 * Moving Average Convergence Divergence (MACD, default 12, 26, 9).
 */
export function calculateMACD(
  values: number[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9,
): MacdOutput {
  const n = values.length;
  const macdLine: (number | null)[] = new Array(n).fill(null);
  const signalLine: (number | null)[] = new Array(n).fill(null);
  const histogram: (number | null)[] = new Array(n).fill(null);

  if (fastPeriod <= 0 || slowPeriod <= fastPeriod || signalPeriod <= 0 || n < slowPeriod) {
    return { macdLine, signalLine, histogram };
  }

  const fastEma = calculateEMA(values, fastPeriod);
  const slowEma = calculateEMA(values, slowPeriod);

  const validMacdValues: number[] = [];
  const validIndices: number[] = [];

  for (let i = 0; i < n; i++) {
    const f = fastEma[i];
    const s = slowEma[i];
    if (f !== null && s !== null) {
      const m = f - s;
      macdLine[i] = m;
      validMacdValues.push(m);
      validIndices.push(i);
    }
  }

  const sigEma = calculateEMA(validMacdValues, signalPeriod);
  for (let j = 0; j < validIndices.length; j++) {
    const idx = validIndices[j];
    const sig = sigEma[j];
    if (sig !== null && macdLine[idx] !== null) {
      signalLine[idx] = sig;
      histogram[idx] = (macdLine[idx] as number) - sig;
    }
  }

  return { macdLine, signalLine, histogram };
}

export function computeAllIndicators(candles: Candle[]): IndicatorBundle {
  const closes = candles.map((c) => c.close);
  return {
    ema9: calculateEMA(closes, 9),
    ema21: calculateEMA(closes, 21),
    bollinger: calculateBollingerBands(closes, 20, 2),
    vwap: calculateSessionVWAP(candles),
    rsi: calculateRSI(closes, 14),
    macd: calculateMACD(closes, 12, 26, 9),
  };
}
