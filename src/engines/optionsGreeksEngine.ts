import type {
  BlackScholesInput,
  GreeksSurfaceCell,
  GreeksSurfaceRow,
  IvSmilePoint,
  OptionGreeks,
  OptionLegSpec,
  OptionStrategyId,
  PayoffCurvePoint,
  StrategyAnalysisInput,
  StrategyAnalysisResult,
} from '../types/quant';

const INV_SQRT_2PI = 0.3989422804014327;

// Abramowitz & Stegun 26.2.17 constants (max absolute error < 7.5e-8)
const AS_P = 0.2316419;
const AS_B1 = 0.31938153;
const AS_B2 = -0.356563782;
const AS_B3 = 1.781477937;
const AS_B4 = -1.821255978;
const AS_B5 = 1.330274429;

export const SURFACE_DTE_GRID: readonly number[] = [7, 14, 30, 60, 90, 180];
export const SURFACE_MONEYNESS_PCTS: readonly number[] = [
  80, 85, 90, 95, 100, 105, 110, 115, 120,
];

/** Standard normal probability density function phi(x). */
export function normalPdf(x: number): number {
  return INV_SQRT_2PI * Math.exp(-0.5 * x * x);
}

/**
 * Standard normal cumulative distribution function N(x) via Abramowitz-Stegun 26.2.17.
 * Precision guaranteed < 7.5e-8 across all real x, with exact symmetry N(x) + N(-x) = 1.
 */
export function normalCdf(x: number): number {
  if (!Number.isFinite(x)) {
    return x > 0 ? 1 : 0;
  }
  if (x === 0) return 0.5;
  const ax = Math.abs(x);
  if (ax > 10) {
    return x > 0 ? 1 : 0;
  }
  const t = 1 / (1 + AS_P * ax);
  const poly =
    t * (AS_B1 + t * (AS_B2 + t * (AS_B3 + t * (AS_B4 + t * AS_B5))));
  const cdfPos = 1 - normalPdf(ax) * poly;
  return x > 0 ? cdfPos : 1 - cdfPos;
}

/**
 * Exact Black-Scholes-Merton European option valuation & full 5-Greek analytics
 * (Delta, Gamma, Vega per +1% IV, Theta per calendar day, Rho per +1% rate).
 */
export function calculateBlackScholes(input: BlackScholesInput): OptionGreeks {
  const S = Math.max(1e-6, input.spot);
  const K = Math.max(1e-6, input.strike);
  const T = Math.max(0, input.dteDays) / 365;
  const sigma = Math.max(1e-4, input.volatility);
  const r = input.riskFreeRate;
  const q = Math.max(0, input.dividendYield ?? 0);

  const intrinsicCall = Math.max(0, S - K);
  const intrinsicPut = Math.max(0, K - S);

  if (T <= 1e-9) {
    const callDelta = S > K ? 1 : S < K ? 0 : 0.5;
    const putDelta = callDelta - 1;
    return {
      callPrice: intrinsicCall,
      putPrice: intrinsicPut,
      callDelta,
      putDelta,
      gamma: 0,
      vega: 0,
      callTheta: 0,
      putTheta: 0,
      callRho: 0,
      putRho: 0,
      d1: S > K ? 10 : S < K ? -10 : 0,
      d2: S > K ? 10 : S < K ? -10 : 0,
      intrinsicCall,
      intrinsicPut,
      putCallParityResidual: Math.abs(intrinsicCall - intrinsicPut - (S - K)),
    };
  }

  const sqrtT = Math.sqrt(T);
  const sigmaSqrtT = sigma * sqrtT;
  const d1 = (Math.log(S / K) + (r - q + 0.5 * sigma * sigma) * T) / sigmaSqrtT;
  const d2 = d1 - sigmaSqrtT;

  const disc = Math.exp(-r * T);
  const discQ = Math.exp(-q * T);
  const nd1 = normalCdf(d1);
  const nd2 = normalCdf(d2);
  const nNegD1 = normalCdf(-d1);
  const nNegD2 = normalCdf(-d2);
  const pdfD1 = normalPdf(d1);

  const callPrice = Math.max(0, S * discQ * nd1 - K * disc * nd2);
  const putPrice = Math.max(0, K * disc * nNegD2 - S * discQ * nNegD1);

  const callDelta = discQ * nd1;
  const putDelta = discQ * (nd1 - 1);
  const gamma = (discQ * pdfD1) / (S * sigmaSqrtT);
  const vega = (S * discQ * pdfD1 * sqrtT) / 100; // per +1% IV move

  const commonThetaTerm = -(S * discQ * pdfD1 * sigma) / (2 * sqrtT);
  const callTheta = (commonThetaTerm - r * K * disc * nd2 + q * S * discQ * nd1) / 365;
  const putTheta = (commonThetaTerm + r * K * disc * nNegD2 - q * S * discQ * nNegD1) / 365;

  const callRho = (K * T * disc * nd2) / 100;
  const putRho = -(K * T * disc * nNegD2) / 100;

  const parityExpected = S * discQ - K * disc;
  const putCallParityResidual = Math.abs(callPrice - putPrice - parityExpected);

  return {
    callPrice,
    putPrice,
    callDelta,
    putDelta,
    gamma,
    vega,
    callTheta,
    putTheta,
    callRho,
    putRho,
    d1,
    d2,
    intrinsicCall,
    intrinsicPut,
    putCallParityResidual,
  };
}

/**
 * Sticky-moneyness institutional Implied Volatility Smile & Term-Structure surface.
 * Anchored exactly to baseVol at ATM (strike === spot) with realistic downside put skew
 * and far-wing convexity that steepens at shorter DTEs.
 */
export function computeImpliedVolSmile(
  baseVol: number,
  strike: number,
  spot: number,
  dteDays: number,
): number {
  const safeBase = Math.max(0.05, Math.min(2.0, baseVol));
  const m = Math.log(Math.max(1e-6, strike) / Math.max(1e-6, spot));
  if (Math.abs(m) < 1e-9) return safeBase;

  const dte = Math.max(7, dteDays);
  const termFactor = Math.min(1.45, Math.pow(30 / dte, 0.25));
  const skewCoeff = -0.24 * termFactor;
  const smileCoeff = 0.85 * termFactor;

  const mult = 1 + skewCoeff * m + smileCoeff * m * m;
  return Math.max(0.08, Math.min(1.8, safeBase * Math.max(0.72, mult)));
}

/** Rounds strike nicely based on spot magnitude for clean institutional option chains. */
export function roundStrikeForSpot(rawStrike: number, spot: number): number {
  if (spot >= 20_000) return Math.round(rawStrike / 250) * 250;
  if (spot >= 1_000) return Math.round(rawStrike / 10) * 10;
  if (spot >= 100) return Math.round(rawStrike * 2) / 2;
  return Math.round(rawStrike * 100) / 100;
}

/** Builds a 9-strike Implied Volatility Smile & Greeks slice at a given DTE. */
export function buildIvSmileSeries(
  spot: number,
  dteDays: number,
  baseVolatility: number,
  riskFreeRate: number,
): IvSmilePoint[] {
  return SURFACE_MONEYNESS_PCTS.map((mPct) => {
    const strike = roundStrikeForSpot(spot * (mPct / 100), spot);
    const iv = computeImpliedVolSmile(baseVolatility, strike, spot, dteDays);
    const g = calculateBlackScholes({
      spot,
      strike,
      dteDays,
      volatility: iv,
      riskFreeRate,
    });
    return {
      moneynessPct: mPct,
      strike,
      impliedVolPct: iv * 100,
      callPrice: g.callPrice,
      putPrice: g.putPrice,
      callDelta: g.callDelta,
      putDelta: g.putDelta,
      gamma: g.gamma,
      vega: g.vega,
      callTheta: g.callTheta,
    };
  });
}

/** Builds a 6 (DTE) x 9 (Strike Moneyness) institutional Greeks & IV surface. */
export function buildGreeksSurface(
  spot: number,
  baseVolatility: number,
  riskFreeRate: number,
): GreeksSurfaceRow[] {
  return SURFACE_DTE_GRID.map((dteDays) => {
    const cells: GreeksSurfaceCell[] = SURFACE_MONEYNESS_PCTS.map((mPct) => {
      const strike = roundStrikeForSpot(spot * (mPct / 100), spot);
      const iv = computeImpliedVolSmile(baseVolatility, strike, spot, dteDays);
      const g = calculateBlackScholes({
        spot,
        strike,
        dteDays,
        volatility: iv,
        riskFreeRate,
      });
      return {
        dteDays,
        moneynessPct: mPct,
        strike,
        impliedVolPct: iv * 100,
        delta: g.callDelta,
        gamma: g.gamma,
        vega: g.vega,
        theta: g.callTheta,
        callPrice: g.callPrice,
      };
    });
    return { dteDays, cells };
  });
}

interface RawLegDraft {
  id: string;
  label: string;
  optionType: 'call' | 'put';
  side: 'long' | 'short';
  strike: number;
  qty: number;
  useFlatVol?: boolean;
}

function buildStrategyLegsDraft(
  strategy: OptionStrategyId,
  spot: number,
  dteDays: number,
  volatility: number,
  riskFreeRate: number,
  contracts: number,
  strikeOffsetPct: number,
): RawLegDraft[] {
  const T = Math.max(1, dteDays) / 365;
  const atmStrike = roundStrikeForSpot(spot * (1 + strikeOffsetPct / 100), spot);

  switch (strategy) {
    case 'long-call':
      return [
        {
          id: 'leg-1',
          label: 'Long ATM Call',
          optionType: 'call',
          side: 'long',
          strike: atmStrike,
          qty: contracts,
        },
      ];

    case 'bull-call-spread': {
      const kLong = roundStrikeForSpot(spot * (0.97 + strikeOffsetPct / 100), spot);
      const kShort = Math.max(
        kLong + Math.max(1, spot * 0.02),
        roundStrikeForSpot(spot * (1.06 + strikeOffsetPct / 100), spot),
      );
      return [
        {
          id: 'leg-1',
          label: 'Long Lower Call',
          optionType: 'call',
          side: 'long',
          strike: kLong,
          qty: contracts,
        },
        {
          id: 'leg-2',
          label: 'Short Upper Call',
          optionType: 'call',
          side: 'short',
          strike: kShort,
          qty: contracts,
        },
      ];
    }

    case 'iron-condor': {
      const kLongPut = roundStrikeForSpot(spot * 0.88, spot);
      const kShortPut = roundStrikeForSpot(spot * 0.94, spot);
      const kShortCall = roundStrikeForSpot(spot * 1.06, spot);
      const kLongCall = roundStrikeForSpot(spot * 1.12, spot);
      return [
        {
          id: 'leg-1',
          label: 'Long Wing Put',
          optionType: 'put',
          side: 'long',
          strike: kLongPut,
          qty: contracts,
        },
        {
          id: 'leg-2',
          label: 'Short Body Put',
          optionType: 'put',
          side: 'short',
          strike: kShortPut,
          qty: contracts,
        },
        {
          id: 'leg-3',
          label: 'Short Body Call',
          optionType: 'call',
          side: 'short',
          strike: kShortCall,
          qty: contracts,
        },
        {
          id: 'leg-4',
          label: 'Long Wing Call',
          optionType: 'call',
          side: 'long',
          strike: kLongCall,
          qty: contracts,
        },
      ];
    }

    case 'delta-neutral-straddle': {
      // Exact Black-Scholes delta-neutral strike K* = S * exp((r + 0.5*sigma^2)*T) => d1 = 0 => Call Delta = +0.5, Put Delta = -0.5
      const dnStrike = Number(
        (spot * Math.exp((riskFreeRate + 0.5 * volatility * volatility) * T)).toFixed(
          spot >= 100 ? 2 : 4,
        ),
      );
      return [
        {
          id: 'leg-1',
          label: 'Long DN Call',
          optionType: 'call',
          side: 'long',
          strike: dnStrike,
          qty: contracts,
          useFlatVol: true,
        },
        {
          id: 'leg-2',
          label: 'Long DN Put',
          optionType: 'put',
          side: 'long',
          strike: dnStrike,
          qty: contracts,
          useFlatVol: true,
        },
      ];
    }
  }
}

function evaluatePortfolioExpirationPnl(
  legs: OptionLegSpec[],
  netPremiumUsd: number,
  terminalSpot: number,
): number {
  let intrinsicValue = 0;
  for (const leg of legs) {
    const sign = leg.side === 'long' ? 1 : -1;
    const pay =
      leg.optionType === 'call'
        ? Math.max(0, terminalSpot - leg.strike)
        : Math.max(0, leg.strike - terminalSpot);
    intrinsicValue += sign * leg.qty * pay;
  }
  return intrinsicValue - netPremiumUsd;
}

function evaluatePortfolioLivePnl(
  legs: OptionLegSpec[],
  netPremiumUsd: number,
  evalSpot: number,
  remainingDteDays: number,
  riskFreeRate: number,
): number {
  let value = 0;
  for (const leg of legs) {
    const sign = leg.side === 'long' ? 1 : -1;
    const g = calculateBlackScholes({
      spot: evalSpot,
      strike: leg.strike,
      dteDays: remainingDteDays,
      volatility: leg.impliedVol,
      riskFreeRate,
    });
    const px = leg.optionType === 'call' ? g.callPrice : g.putPrice;
    value += sign * leg.qty * px;
  }
  return value - netPremiumUsd;
}

/**
 * Computes exact breakevens, max profit/loss, and analytical risk-neutral
 * probability of profit for any multi-leg European option portfolio.
 */
function computeExactPayoffExtremaAndPop(
  legs: OptionLegSpec[],
  netPremiumUsd: number,
  spot: number,
  dteDays: number,
  baseVolatility: number,
  riskFreeRate: number,
): {
  maxProfitUsd: number | null;
  maxLossUsd: number | null;
  breakevens: number[];
  probabilityOfProfitPct: number;
} {
  const uniqueStrikes = Array.from(new Set(legs.map((l) => l.strike))).sort(
    (a, b) => a - b,
  );
  const vertices = [0, ...uniqueStrikes];

  const vertexPnls = vertices.map((v) =>
    evaluatePortfolioExpirationPnl(legs, netPremiumUsd, v),
  );

  // Asymptotic slope as S -> infinity equals sum of signed call quantities
  let slopeInf = 0;
  for (const leg of legs) {
    if (leg.optionType === 'call') {
      slopeInf += (leg.side === 'long' ? 1 : -1) * leg.qty;
    }
  }

  let maxProfitUsd: number | null = Math.max(...vertexPnls);
  let maxLossUsd: number | null = Math.min(...vertexPnls);

  if (slopeInf > 1e-8) {
    maxProfitUsd = null; // Unlimited upside
  } else if (slopeInf < -1e-8) {
    maxLossUsd = null; // Unlimited downside
  }

  // Exact piecewise-linear zero crossings (breakevens)
  const breakevens: number[] = [];
  for (let i = 0; i < vertices.length - 1; i++) {
    const x1 = vertices[i];
    const x2 = vertices[i + 1];
    const y1 = vertexPnls[i];
    const y2 = vertexPnls[i + 1];
    if (Math.abs(y1) < 1e-8 && x1 > 0) {
      breakevens.push(x1);
    } else if ((y1 < 0 && y2 > 0) || (y1 > 0 && y2 < 0)) {
      const root = x1 + ((0 - y1) / (y2 - y1)) * (x2 - x1);
      if (root > 0) breakevens.push(root);
    }
  }

  // Check upper ray [K_max, +Infinity)
  const lastX = vertices[vertices.length - 1];
  const lastY = vertexPnls[vertexPnls.length - 1];
  if (Math.abs(lastY) < 1e-8 && lastX > 0) {
    breakevens.push(lastX);
  } else if (Math.abs(slopeInf) > 1e-8) {
    const root = lastX - lastY / slopeInf;
    if (root > lastX) {
      breakevens.push(root);
    }
  }

  const dedupedBreakevens = breakevens
    .sort((a, b) => a - b)
    .filter((v, idx, arr) => idx === 0 || Math.abs(v - arr[idx - 1]) > spot * 1e-5);

  // Analytical log-normal Probability of Profit (PoP %)
  const T = Math.max(1 / 365, dteDays / 365);
  const sigma = Math.max(0.01, baseVolatility);
  const sigmaSqrtT = sigma * Math.sqrt(T);
  const drift = (riskFreeRate - 0.5 * sigma * sigma) * T;

  const cdfAt = (price: number): number => {
    if (price <= 0) return 0;
    if (!Number.isFinite(price)) return 1;
    const z = (Math.log(price / spot) - drift) / sigmaSqrtT;
    return normalCdf(z);
  };

  const splitPoints = Array.from(
    new Set([0, ...uniqueStrikes, ...dedupedBreakevens]),
  ).sort((a, b) => a - b);

  let pop = 0;
  for (let i = 0; i < splitPoints.length; i++) {
    const lo = splitPoints[i];
    const hi = i < splitPoints.length - 1 ? splitPoints[i + 1] : Number.POSITIVE_INFINITY;
    const probe = Number.isFinite(hi) ? (lo + hi) / 2 : lo + Math.max(1, spot * 0.25);
    const pnl = evaluatePortfolioExpirationPnl(legs, netPremiumUsd, probe);
    if (pnl > 0) {
      pop += Math.max(0, cdfAt(hi) - cdfAt(lo));
    }
  }

  return {
    maxProfitUsd: maxProfitUsd === null ? null : Number(maxProfitUsd.toFixed(2)),
    maxLossUsd: maxLossUsd === null ? null : Number(maxLossUsd.toFixed(2)),
    breakevens: dedupedBreakevens.map((b) => Number(b.toFixed(spot >= 100 ? 2 : 4))),
    probabilityOfProfitPct: Number(Math.max(0, Math.min(100, pop * 100)).toFixed(1)),
  };
}

/**
 * Full multi-leg institutional options strategy analyzer.
 * Computes Black-Scholes fair prices, portfolio net Greeks, Expiration vs T+0 Live curve,
 * Breakeven markers, Max Profit / Max Loss, and Probability of Profit.
 */
export function analyzeOptionStrategy(
  input: StrategyAnalysisInput,
): StrategyAnalysisResult {
  const spot = Math.max(1e-4, input.spot);
  const dteDays = Math.max(1, Math.min(365, input.dteDays));
  const volatility = Math.max(0.05, Math.min(2.0, input.volatility));
  const riskFreeRate = input.riskFreeRate;
  const contracts = Math.max(0.01, input.contracts ?? 1);
  const strikeOffsetPct = input.strikeOffsetPct ?? 0;
  const gridPoints = Math.max(21, Math.min(121, input.gridPoints ?? 61));

  const drafts = buildStrategyLegsDraft(
    input.strategy,
    spot,
    dteDays,
    volatility,
    riskFreeRate,
    contracts,
    strikeOffsetPct,
  );

  let netPremiumUsd = 0;
  let netDelta = 0;
  let netGamma = 0;
  let netVega = 0;
  let netTheta = 0;
  let netRho = 0;

  const legs: OptionLegSpec[] = drafts.map((d) => {
    const iv = d.useFlatVol
      ? volatility
      : computeImpliedVolSmile(volatility, d.strike, spot, dteDays);
    const g = calculateBlackScholes({
      spot,
      strike: d.strike,
      dteDays,
      volatility: iv,
      riskFreeRate,
    });
    const sign = d.side === 'long' ? 1 : -1;
    const entryPrice = d.optionType === 'call' ? g.callPrice : g.putPrice;
    const delta = sign * d.qty * (d.optionType === 'call' ? g.callDelta : g.putDelta);
    const gamma = sign * d.qty * g.gamma;
    const vega = sign * d.qty * g.vega;
    const theta = sign * d.qty * (d.optionType === 'call' ? g.callTheta : g.putTheta);
    const rho = sign * d.qty * (d.optionType === 'call' ? g.callRho : g.putRho);

    netPremiumUsd += sign * d.qty * entryPrice;
    netDelta += delta;
    netGamma += gamma;
    netVega += vega;
    netTheta += theta;
    netRho += rho;

    return {
      id: d.id,
      label: d.label,
      optionType: d.optionType,
      side: d.side,
      strike: d.strike,
      qty: d.qty,
      impliedVol: iv,
      entryPrice,
      delta,
      gamma,
      vega,
      theta,
      rho,
    };
  });

  const minSpot = spot * 0.74;
  const maxSpot = spot * 1.26;
  const step = (maxSpot - minSpot) / (gridPoints - 1);
  const midDte = Math.max(0.5, dteDays * 0.5);

  const payoffCurve: PayoffCurvePoint[] = [];
  for (let i = 0; i < gridPoints; i++) {
    const s = minSpot + i * step;
    payoffCurve.push({
      spot: Number(s.toFixed(spot >= 100 ? 2 : 4)),
      expirationPnl: Number(
        evaluatePortfolioExpirationPnl(legs, netPremiumUsd, s).toFixed(2),
      ),
      t0Pnl: Number(
        evaluatePortfolioLivePnl(legs, netPremiumUsd, s, dteDays, riskFreeRate).toFixed(2),
      ),
      midLifePnl: Number(
        evaluatePortfolioLivePnl(legs, netPremiumUsd, s, midDte, riskFreeRate).toFixed(2),
      ),
    });
  }

  const extrema = computeExactPayoffExtremaAndPop(
    legs,
    netPremiumUsd,
    spot,
    dteDays,
    volatility,
    riskFreeRate,
  );

  return {
    strategy: input.strategy,
    spot,
    dteDays,
    baseVolatility: volatility,
    riskFreeRate,
    contracts,
    legs,
    netPremiumUsd: Number(netPremiumUsd.toFixed(2)),
    netDelta: Number(netDelta.toFixed(4)),
    netGamma: Number(netGamma.toFixed(6)),
    netVega: Number(netVega.toFixed(2)),
    netTheta: Number(netTheta.toFixed(2)),
    netRho: Number(netRho.toFixed(2)),
    maxProfitUsd: extrema.maxProfitUsd,
    maxLossUsd: extrema.maxLossUsd,
    breakevens: extrema.breakevens,
    probabilityOfProfitPct: extrema.probabilityOfProfitPct,
    payoffCurve,
  };
}
