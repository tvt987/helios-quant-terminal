import type { Candle, MarketConfig, MarketSymbol, Timeframe } from '../types/quant';

export const MARKET_LIST: MarketConfig[] = [
  {
    symbol: 'BTC/USDT',
    nameEn: 'Bitcoin Perpetual',
    nameVi: 'Bitcoin Hợp đồng Vĩnh cửu',
    exchange: 'HELIOS-PERP',
    assetClass: 'crypto',
    basePrice: 94850.0,
    tickSize: 0.5,
    lotSize: 0.001,
    priceDecimals: 2,
    qtyDecimals: 3,
    quoteCurrency: 'USDT',
    contractMultiplierUsd: 1,
    dailyVolatility: 0.032,
    baseDepthUsd: 4_800_000,
    maxLeverage: 20,
    maintenanceMarginRate: 0.005,
    seed: 101101,
  },
  {
    symbol: 'ETH/USDT',
    nameEn: 'Ethereum Perpetual',
    nameVi: 'Ethereum Hợp đồng Vĩnh cửu',
    exchange: 'HELIOS-PERP',
    assetClass: 'crypto',
    basePrice: 3420.5,
    tickSize: 0.1,
    lotSize: 0.01,
    priceDecimals: 2,
    qtyDecimals: 2,
    quoteCurrency: 'USDT',
    contractMultiplierUsd: 1,
    dailyVolatility: 0.038,
    baseDepthUsd: 3_100_000,
    maxLeverage: 20,
    maintenanceMarginRate: 0.005,
    seed: 202202,
  },
  {
    symbol: 'SOL/USDT',
    nameEn: 'Solana Perpetual',
    nameVi: 'Solana Hợp đồng Vĩnh cửu',
    exchange: 'HELIOS-PERP',
    assetClass: 'crypto',
    basePrice: 218.4,
    tickSize: 0.05,
    lotSize: 0.1,
    priceDecimals: 2,
    qtyDecimals: 1,
    quoteCurrency: 'USDT',
    contractMultiplierUsd: 1,
    dailyVolatility: 0.052,
    baseDepthUsd: 1_900_000,
    maxLeverage: 20,
    maintenanceMarginRate: 0.006,
    seed: 303303,
  },
  {
    symbol: 'VN30F1M',
    nameEn: 'VN30 Index Futures (HNX)',
    nameVi: 'Hợp đồng Tương lai Chỉ số VN30',
    exchange: 'HNX-DERIV',
    assetClass: 'vietnam-futures',
    basePrice: 1342.5,
    tickSize: 0.1,
    lotSize: 1,
    priceDecimals: 1,
    qtyDecimals: 0,
    quoteCurrency: 'PTS',
    contractMultiplierUsd: 4.0, // 100,000 VND per index point ~= 4 USD/pt
    dailyVolatility: 0.014,
    baseDepthUsd: 2_600_000,
    maxLeverage: 10,
    maintenanceMarginRate: 0.01,
    seed: 404404,
  },
  {
    symbol: 'XAU/USD',
    nameEn: 'Spot Gold Institutional',
    nameVi: 'Vàng Giao ngay Tổ chức',
    exchange: 'LBMA-ECN',
    assetClass: 'commodity',
    basePrice: 2684.2,
    tickSize: 0.1,
    lotSize: 0.1,
    priceDecimals: 2,
    qtyDecimals: 1,
    quoteCurrency: 'USD',
    contractMultiplierUsd: 1,
    dailyVolatility: 0.012,
    baseDepthUsd: 5_400_000,
    maxLeverage: 20,
    maintenanceMarginRate: 0.005,
    seed: 505505,
  },
  {
    symbol: 'NVDA/USD',
    nameEn: 'NVIDIA Corp ECN',
    nameVi: 'Cổ phiếu NVIDIA ECN',
    exchange: 'NASDAQ-ECN',
    assetClass: 'equity',
    basePrice: 146.8,
    tickSize: 0.01,
    lotSize: 1,
    priceDecimals: 2,
    qtyDecimals: 0,
    quoteCurrency: 'USD',
    contractMultiplierUsd: 1,
    dailyVolatility: 0.029,
    baseDepthUsd: 3_750_000,
    maxLeverage: 10,
    maintenanceMarginRate: 0.008,
    seed: 606606,
  },
];

export const MARKETS_BY_SYMBOL: Record<MarketSymbol, MarketConfig> = MARKET_LIST.reduce(
  (acc, item) => {
    acc[item.symbol] = item;
    return acc;
  },
  {} as Record<MarketSymbol, MarketConfig>,
);

export const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '1H', '4H'];

export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1H': 3600,
  '4H': 14400,
};

/** Deterministic Mulberry32 PRNG */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic Box-Muller Gaussian sample */
export function gaussianSample(rng: () => number): number {
  const u1 = Math.max(1e-9, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export function roundToTick(price: number, tickSize: number): number {
  const inv = 1 / tickSize;
  return Math.max(tickSize, Math.round(price * inv) / inv);
}

export function roundToLot(qty: number, lotSize: number): number {
  const inv = 1 / lotSize;
  return Math.max(0, Math.round(qty * inv) / inv);
}

/**
 * Generates deterministic institutional OHLCV candle series with realistic
 * regime shifts (momentum waves + volatility clustering + mean reversion).
 */
export function generateDeterministicCandles(
  symbol: MarketSymbol,
  timeframe: Timeframe,
  count: number,
  seedOffset = 0,
  endUnixSeconds = 1795680000,
): Candle[] {
  const cfg = MARKETS_BY_SYMBOL[symbol];
  const tfSec = TIMEFRAME_SECONDS[timeframe];
  const tfScale = Math.sqrt(tfSec / 86400);
  const barVol = cfg.dailyVolatility * tfScale;
  const rng = createSeededRng(cfg.seed + tfSec * 13 + count * 7 + seedOffset);

  const rawCloses: number[] = [];
  let price = cfg.basePrice;
  let localVol = barVol;
  let drift = 0;

  for (let i = 0; i < count; i++) {
    // Periodic institutional regime transitions every ~45 bars
    if (i % 45 === 0) {
      const regimePick = rng();
      if (regimePick < 0.35) {
        drift = barVol * 0.28; // bullish impulse
      } else if (regimePick < 0.65) {
        drift = -barVol * 0.24; // bearish markdown
      } else {
        drift = 0; // range / accumulation
      }
    }
    const z = gaussianSample(rng);
    // GARCH-like volatility clustering
    localVol = Math.min(
      barVol * 2.6,
      Math.max(barVol * 0.45, 0.86 * localVol + 0.14 * barVol * Math.abs(z)),
    );
    const meanRev = ((cfg.basePrice - price) / cfg.basePrice) * 0.008;
    const ret = drift + meanRev + localVol * z;
    price = Math.max(cfg.tickSize * 20, price * (1 + ret));
    rawCloses.push(price);
  }

  // Re-anchor final bar close tightly around basePrice so all timeframes align cleanly
  const scaleFactor = cfg.basePrice / rawCloses[rawCloses.length - 1];
  const candles: Candle[] = [];
  const startTime = endUnixSeconds - count * tfSec;

  let prevClose = roundToTick(rawCloses[0] * scaleFactor, cfg.tickSize);
  for (let i = 0; i < count; i++) {
    const close = roundToTick(rawCloses[i] * scaleFactor, cfg.tickSize);
    const open = i === 0 ? prevClose : prevClose;
    const rangeSpan = Math.max(
      cfg.tickSize * 2,
      Math.abs(close - open) + close * barVol * (0.45 + rng() * 0.9),
    );
    const high = roundToTick(
      Math.max(open, close) + rangeSpan * (0.2 + rng() * 0.45),
      cfg.tickSize,
    );
    const low = roundToTick(
      Math.max(cfg.tickSize, Math.min(open, close) - rangeSpan * (0.2 + rng() * 0.45)),
      cfg.tickSize,
    );
    const moveIntensity = Math.abs(close - open) / Math.max(cfg.tickSize, open * barVol);
    const baseVolUnits =
      (cfg.baseDepthUsd / Math.max(1, close * cfg.contractMultiplierUsd)) * (tfSec / 300);
    const volume = Number(
      (baseVolUnits * (0.45 + rng() * 1.15 + moveIntensity * 0.85)).toFixed(
        Math.max(0, cfg.qtyDecimals),
      ),
    );
    candles.push({
      time: startTime + i * tfSec,
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close,
      volume: Math.max(cfg.lotSize, volume),
    });
    prevClose = close;
  }
  return candles;
}

/** Static cross-asset correlation matrix for institutional Risk Analytics view */
export const CROSS_ASSET_CORRELATIONS: Record<MarketSymbol, Record<MarketSymbol, number>> = {
  'BTC/USDT': {
    'BTC/USDT': 1.0,
    'ETH/USDT': 0.86,
    'SOL/USDT': 0.78,
    VN30F1M: 0.24,
    'XAU/USD': 0.31,
    'NVDA/USD': 0.54,
  },
  'ETH/USDT': {
    'BTC/USDT': 0.86,
    'ETH/USDT': 1.0,
    'SOL/USDT': 0.82,
    VN30F1M: 0.21,
    'XAU/USD': 0.26,
    'NVDA/USD': 0.49,
  },
  'SOL/USDT': {
    'BTC/USDT': 0.78,
    'ETH/USDT': 0.82,
    'SOL/USDT': 1.0,
    VN30F1M: 0.19,
    'XAU/USD': 0.18,
    'NVDA/USD': 0.51,
  },
  VN30F1M: {
    'BTC/USDT': 0.24,
    'ETH/USDT': 0.21,
    'SOL/USDT': 0.19,
    VN30F1M: 1.0,
    'XAU/USD': -0.09,
    'NVDA/USD': 0.34,
  },
  'XAU/USD': {
    'BTC/USDT': 0.31,
    'ETH/USDT': 0.26,
    'SOL/USDT': 0.18,
    VN30F1M: -0.09,
    'XAU/USD': 1.0,
    'NVDA/USD': 0.08,
  },
  'NVDA/USD': {
    'BTC/USDT': 0.54,
    'ETH/USDT': 0.49,
    'SOL/USDT': 0.51,
    VN30F1M: 0.34,
    'XAU/USD': 0.08,
    'NVDA/USD': 1.0,
  },
};
