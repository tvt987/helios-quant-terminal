import { MARKETS_BY_SYMBOL } from '../data/markets';
import type {
  MarketSymbol,
  SorBenchmarkVenue,
  SorRequest,
  SorResult,
  SorUrgency,
  SorVenueAllocation,
  SorVenueId,
  SorVenueProfile,
} from '../types/quant';

export const SOR_VENUES: readonly SorVenueProfile[] = [
  {
    id: 'binance-inst',
    name: 'Binance Institutional',
    shortName: 'BINANCE INST',
    venueType: 'lit-cex',
    availableDepthUsd: 5_500_000,
    maxCapacityUsd: 15_000_000,
    baseSpreadBps: 1.2,
    makerFeeBps: 1.0,
    takerFeeBps: 2.5,
    impactCoeffBps: 9.5,
    latencyMs: 14,
    fillRatePct: 99.4,
    accentColor: '#f59e0b',
  },
  {
    id: 'coinbase-prime',
    name: 'Coinbase Prime',
    shortName: 'COINBASE PRIME',
    venueType: 'prime-ecn',
    availableDepthUsd: 4_200_000,
    maxCapacityUsd: 15_000_000,
    baseSpreadBps: 1.8,
    makerFeeBps: 1.4,
    takerFeeBps: 3.1,
    impactCoeffBps: 10.8,
    latencyMs: 19,
    fillRatePct: 98.9,
    accentColor: '#22d3ee',
  },
  {
    id: 'cme-globex',
    name: 'CME Globex',
    shortName: 'CME GLOBEX',
    venueType: 'regulated-futures',
    availableDepthUsd: 4_800_000,
    maxCapacityUsd: 15_000_000,
    baseSpreadBps: 1.5,
    makerFeeBps: 0.8,
    takerFeeBps: 1.8,
    impactCoeffBps: 10.2,
    latencyMs: 11,
    fillRatePct: 99.7,
    accentColor: '#818cf8',
  },
  {
    id: 'vn30f1m-hose-dark',
    name: 'VN30F1M HOSE Dark Pool',
    shortName: 'HOSE DARK POOL',
    venueType: 'dark-pool',
    availableDepthUsd: 2_600_000,
    maxCapacityUsd: 3_200_000,
    baseSpreadBps: 0.0, // midpoint dark block execution
    makerFeeBps: 0.6,
    takerFeeBps: 1.2,
    impactCoeffBps: 7.4,
    latencyMs: 8,
    fillRatePct: 94.2,
    accentColor: '#10b981',
  },
];

interface UrgencyParameters {
  makerShare: number;
  spreadMult: number;
  impactMult: number;
}

const URGENCY_PARAMS: Record<SorUrgency, UrgencyParameters> = {
  passive: { makerShare: 0.65, spreadMult: 0.65, impactMult: 0.82 },
  balanced: { makerShare: 0.3, spreadMult: 1.0, impactMult: 1.0 },
  aggressive: { makerShare: 0.0, spreadMult: 1.15, impactMult: 1.28 },
};

/**
 * Symbol-specific depth scaling multiplier so routing reflects each asset class's
 * real liquidity footprint while remaining 100% deterministic.
 */
function getSymbolLiquidityFactor(symbol: MarketSymbol): number {
  const cfg = MARKETS_BY_SYMBOL[symbol];
  if (!cfg) return 1.0;
  // Normalize around BTC/USDT baseDepthUsd ($4.8M)
  return Math.max(0.55, Math.min(1.45, cfg.baseDepthUsd / 4_800_000));
}

function getPrimaryLitVenueId(symbol: MarketSymbol): SorVenueId {
  const cfg = MARKETS_BY_SYMBOL[symbol];
  if (!cfg) return 'binance-inst';
  if (cfg.assetClass === 'crypto') return 'binance-inst';
  return 'cme-globex';
}

interface VenueCostModel {
  profile: SorVenueProfile;
  spreadBps: number;
  feeBps: number;
  baseCostBps: number; // a_i = spreadBps + feeBps
  impactSlopeBpsPerUsd: number; // b_i = (impactCoeff * impactMult) / scaledDepth
  capacityUsd: number;
}

function buildVenueModels(
  symbol: MarketSymbol,
  urgency: SorUrgency,
  orderNotionalUsd: number,
): VenueCostModel[] {
  const u = URGENCY_PARAMS[urgency];
  const liqFactor = getSymbolLiquidityFactor(symbol);

  const models = SOR_VENUES.map((profile) => {
    const scaledDepth = profile.availableDepthUsd * liqFactor;
    const spreadBps = (profile.baseSpreadBps * 0.5) * u.spreadMult;
    const feeBps =
      u.makerShare * profile.makerFeeBps +
      (1 - u.makerShare) * profile.takerFeeBps;
    const baseCostBps = spreadBps + feeBps;
    const impactSlopeBpsPerUsd = (profile.impactCoeffBps * u.impactMult) / scaledDepth;
    const capacityUsd =
      profile.venueType === 'dark-pool'
        ? profile.maxCapacityUsd * Math.min(1.2, Math.max(0.75, liqFactor))
        : Math.max(profile.maxCapacityUsd, orderNotionalUsd * 1.25);

    return {
      profile,
      spreadBps,
      feeBps,
      baseCostBps,
      impactSlopeBpsPerUsd,
      capacityUsd,
    };
  });

  // Guarantee total capacity always covers orderNotionalUsd
  const totalCap = models.reduce((acc, m) => acc + m.capacityUsd, 0);
  if (totalCap < orderNotionalUsd) {
    const scale = (orderNotionalUsd * 1.05) / totalCap;
    for (const m of models) {
      m.capacityUsd *= scale;
    }
  }
  return models;
}

/**
 * Exact KKT convex water-filling optimizer minimizing total Implementation Shortfall:
 *   min sum_i (a_i * x_i + b_i * x_i^2) * 1e-4
 *   s.t. 0 <= x_i <= C_i, sum_i x_i = Q
 * Because each b_i > 0, the objective is strictly convex and the KKT threshold lambda*
 * gives the unique global minimum, provably <= any feasible single-venue sweep.
 */
function solveKktWaterFilling(models: VenueCostModel[], totalNotional: number): number[] {
  let lo = Math.min(...models.map((m) => m.baseCostBps));
  let hi =
    Math.max(
      ...models.map((m) => m.baseCostBps + 2 * m.impactSlopeBpsPerUsd * totalNotional),
    ) + 1.0;

  const allocAt = (lambda: number): number[] =>
    models.map((m) => {
      const raw = (lambda - m.baseCostBps) / (2 * m.impactSlopeBpsPerUsd);
      return Math.max(0, Math.min(m.capacityUsd, raw));
    });

  for (let iter = 0; iter < 90; iter++) {
    const mid = 0.5 * (lo + hi);
    const sum = allocAt(mid).reduce((a, b) => a + b, 0);
    if (sum < totalNotional) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const rawAllocs = allocAt(0.5 * (lo + hi));
  const rawSum = rawAllocs.reduce((a, b) => a + b, 0);
  if (rawSum > 0 && Math.abs(rawSum - totalNotional) > 1e-6) {
    const correction = totalNotional / rawSum;
    return rawAllocs.map((x) => x * correction);
  }
  return rawAllocs;
}

/**
 * Computes optimal multi-venue child-order allocation & Implementation Shortfall
 * decomposition across Binance Institutional, Coinbase Prime, CME Globex, and
 * VN30F1M HOSE Dark Pool.
 */
export function optimizeSmartOrderRoute(req: SorRequest): SorResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const orderNotionalUsd = Math.max(10_000, Math.min(50_000_000, req.orderNotionalUsd));
  const cfg = MARKETS_BY_SYMBOL[req.symbol];
  const refPrice = Math.max(1e-6, req.referencePrice || cfg?.basePrice || 100);
  const multiplier = cfg?.contractMultiplierUsd ?? 1;
  const totalQty = orderNotionalUsd / (refPrice * multiplier);
  const sideSign = req.side === 'buy' ? 1 : -1;

  const models = buildVenueModels(req.symbol, req.urgency, orderNotionalUsd);
  const allocNotionals = solveKktWaterFilling(models, orderNotionalUsd);

  let weightedSpreadBps = 0;
  let weightedImpactBps = 0;
  let weightedFeeBps = 0;

  const allocations: SorVenueAllocation[] = models.map((m, idx) => {
    const allocatedUsd = allocNotionals[idx];
    const weight = allocatedUsd / orderNotionalUsd;
    const marketImpactBps = m.impactSlopeBpsPerUsd * allocatedUsd;
    const totalVenueCostBps =
      allocatedUsd > 1e-6 ? m.spreadBps + m.feeBps + marketImpactBps : m.baseCostBps;
    const venueExecPrice = refPrice * (1 + (sideSign * totalVenueCostBps) / 10_000);

    weightedSpreadBps += weight * m.spreadBps;
    weightedImpactBps += weight * marketImpactBps;
    weightedFeeBps += weight * m.feeBps;

    return {
      venueId: m.profile.id,
      venueName: m.profile.name,
      shortName: m.profile.shortName,
      venueType: m.profile.venueType,
      allocatedNotionalUsd: Number(allocatedUsd.toFixed(2)),
      allocationPct: Number((weight * 100).toFixed(2)),
      childQty: Number((allocatedUsd / (refPrice * multiplier)).toFixed(4)),
      effectiveFeeBps: Number(m.feeBps.toFixed(3)),
      spreadCostBps: Number(m.spreadBps.toFixed(3)),
      marketImpactBps: Number(marketImpactBps.toFixed(3)),
      totalVenueCostBps: Number(totalVenueCostBps.toFixed(3)),
      venueExecPrice: Number(venueExecPrice.toFixed(cfg ? cfg.priceDecimals + 2 : 4)),
      latencyMs: m.profile.latencyMs,
      accentColor: m.profile.accentColor,
    };
  });

  const sorTotalCostBps = weightedSpreadBps + weightedImpactBps + weightedFeeBps;
  const sorTotalCostUsd = (orderNotionalUsd * sorTotalCostBps) / 10_000;
  const sorVwapPrice = refPrice * (1 + (sideSign * sorTotalCostBps) / 10_000);

  // Single-venue sweep benchmarks across all venues capable of taking the order
  // (for dark pool beyond its block cap, overflow incurs lit sweep routing penalty)
  const allSingleVenueBenchmarks: SorBenchmarkVenue[] = models.map((m) => {
    const overflowPenaltyBps =
      orderNotionalUsd > m.capacityUsd
        ? ((orderNotionalUsd - m.capacityUsd) / orderNotionalUsd) * 8.5
        : 0;
    const impactBps = m.impactSlopeBpsPerUsd * orderNotionalUsd + overflowPenaltyBps;
    const totalCostBps = m.spreadBps + m.feeBps + impactBps;
    const totalCostUsd = (orderNotionalUsd * totalCostBps) / 10_000;
    const execPrice = refPrice * (1 + (sideSign * totalCostBps) / 10_000);
    return {
      venueId: m.profile.id,
      venueName: m.profile.name,
      totalCostBps: Number(totalCostBps.toFixed(3)),
      spreadCostBps: Number(m.spreadBps.toFixed(3)),
      marketImpactBps: Number(impactBps.toFixed(3)),
      feeBps: Number(m.feeBps.toFixed(3)),
      totalCostUsd: Number(totalCostUsd.toFixed(2)),
      execPrice: Number(execPrice.toFixed(cfg ? cfg.priceDecimals + 2 : 4)),
    };
  });

  const primaryVenueId = getPrimaryLitVenueId(req.symbol);
  const singleVenueBaseline =
    allSingleVenueBenchmarks.find((b) => b.venueId === primaryVenueId) ??
    allSingleVenueBenchmarks[0];

  const bestSingleVenue = allSingleVenueBenchmarks.reduce((best, cur) =>
    cur.totalCostBps < best.totalCostBps ? cur : best,
  );

  const slippageSavedBps = Math.max(0, singleVenueBaseline.totalCostBps - sorTotalCostBps);
  const dollarSavedUsd = Math.max(0, singleVenueBaseline.totalCostUsd - sorTotalCostUsd);
  const vsBestSingleSavedBps = Math.max(0, bestSingleVenue.totalCostBps - sorTotalCostBps);
  const vsBestSingleSavedUsd = Math.max(0, bestSingleVenue.totalCostUsd - sorTotalCostUsd);
  const vwapImprovementAbs = Math.abs(singleVenueBaseline.execPrice - sorVwapPrice);

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    symbol: req.symbol,
    side: req.side,
    urgency: req.urgency,
    orderNotionalUsd: Number(orderNotionalUsd.toFixed(2)),
    totalQty: Number(totalQty.toFixed(4)),
    referencePrice: refPrice,
    sorVwapPrice: Number(sorVwapPrice.toFixed(cfg ? cfg.priceDecimals + 2 : 4)),
    sorTotalCostBps: Number(sorTotalCostBps.toFixed(3)),
    sorSpreadCostBps: Number(weightedSpreadBps.toFixed(3)),
    sorMarketImpactBps: Number(weightedImpactBps.toFixed(3)),
    sorFeeBps: Number(weightedFeeBps.toFixed(3)),
    sorTotalCostUsd: Number(sorTotalCostUsd.toFixed(2)),
    singleVenueBaseline,
    bestSingleVenue,
    allSingleVenueBenchmarks,
    slippageSavedBps: Number(slippageSavedBps.toFixed(3)),
    dollarSavedUsd: Number(dollarSavedUsd.toFixed(2)),
    vsBestSingleSavedBps: Number(vsBestSingleSavedBps.toFixed(3)),
    vsBestSingleSavedUsd: Number(vsBestSingleSavedUsd.toFixed(2)),
    vwapImprovementAbs: Number(vwapImprovementAbs.toFixed(cfg ? cfg.priceDecimals + 2 : 4)),
    vwapImprovementBps: Number(slippageSavedBps.toFixed(3)),
    allocations,
    executionTimeMs: Number(Math.max(0.02, t1 - t0).toFixed(2)),
  };
}
