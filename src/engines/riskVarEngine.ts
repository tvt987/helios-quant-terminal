import type {
  AutoDeleverageRecommendation,
  ComponentVarAttribution,
  CrisisAssetImpact,
  CrisisScenarioId,
  CrisisScenarioPreset,
  CrisisStressResult,
  MarginSurvivalVerdict,
  RiskInstrumentId,
  RiskInstrumentSpec,
  RiskVarInput,
  RiskVarResult,
  SabrSmileParams,
  SabrSmilePoint,
  SabrTenorCurve,
  SabrTenorDays,
  VarHistogramBin,
} from '../types/quant';

export const TRADING_DAYS_PER_YEAR = 252;
export const SQRT_TRADING_DAYS = Math.sqrt(TRADING_DAYS_PER_YEAR);
export const MAINTENANCE_MARGIN_RATE = 0.10; // 10% of gross leveraged notional
export const DEFAULT_MC_PATHS = 1000;
export const DEFAULT_MC_SEED = 20260401;

// Exact standard normal quantiles & Gaussian 99% CVaR tail factor: phi(z99) / 0.01
export const Z_SCORE_95 = 1.6448536269514722;
export const Z_SCORE_99 = 2.3263478740408408;
export const GAUSSIAN_CVAR_99_MULT = 2.665214220345808;

export const RISK_INSTRUMENT_IDS: readonly RiskInstrumentId[] = [
  'BTC-PERP',
  'ETH-PERP',
  'VN30F1M',
  'XAU-USD',
  'NVDA-EQ',
] as const;

export const RISK_INSTRUMENTS: readonly RiskInstrumentSpec[] = [
  {
    symbol: 'BTC-PERP',
    nameEn: 'Bitcoin Perpetual',
    nameVi: 'Hợp Đồng Vĩnh Cửu BTC',
    assetClass: 'Crypto Perpetual',
    annualVol: 0.72,
    dailyVol: 0.72 / SQRT_TRADING_DAYS,
    defaultWeightPct: 25,
    accentColor: '#f59e0b',
  },
  {
    symbol: 'ETH-PERP',
    nameEn: 'Ethereum Perpetual',
    nameVi: 'Hợp Đồng Vĩnh Cửu ETH',
    assetClass: 'Crypto Perpetual',
    annualVol: 0.82,
    dailyVol: 0.82 / SQRT_TRADING_DAYS,
    defaultWeightPct: 15,
    accentColor: '#818cf8',
  },
  {
    symbol: 'VN30F1M',
    nameEn: 'VN30 Front-Month Futures',
    nameVi: 'Phái Sinh VN30F1M (HNX)',
    assetClass: 'Index Futures',
    annualVol: 0.24,
    dailyVol: 0.24 / SQRT_TRADING_DAYS,
    defaultWeightPct: 20,
    accentColor: '#22d3ee',
  },
  {
    symbol: 'XAU-USD',
    nameEn: 'Spot Gold Bullion',
    nameVi: 'Vàng Giao Ngay XAU/USD',
    assetClass: 'Safe-Haven Commodity',
    annualVol: 0.155,
    dailyVol: 0.155 / SQRT_TRADING_DAYS,
    defaultWeightPct: 15,
    accentColor: '#10b981',
  },
  {
    symbol: 'NVDA-EQ',
    nameEn: 'NVIDIA Institutional Equity',
    nameVi: 'Cổ Phiếu NVIDIA (NASDAQ)',
    assetClass: 'US Growth Equity',
    annualVol: 0.52,
    dailyVol: 0.52 / SQRT_TRADING_DAYS,
    defaultWeightPct: 25,
    accentColor: '#e879f9',
  },
] as const;

export const DEFAULT_RISK_WEIGHTS: Record<RiskInstrumentId, number> = {
  'BTC-PERP': 25,
  'ETH-PERP': 15,
  VN30F1M: 20,
  'XAU-USD': 15,
  'NVDA-EQ': 25,
};

/**
 * Fixed institutional 5x5 cross-asset correlation matrix
 * Order: [BTC-PERP, ETH-PERP, VN30F1M, XAU-USD, NVDA-EQ]
 * Verified symmetric positive-definite (all eigenvalues > 0).
 */
export const CORRELATION_MATRIX_5X5: readonly (readonly number[])[] = [
  [1.0, 0.84, 0.26, 0.08, 0.52],
  [0.84, 1.0, 0.24, 0.05, 0.48],
  [0.26, 0.24, 1.0, -0.06, 0.34],
  [0.08, 0.05, -0.06, 1.0, -0.1],
  [0.52, 0.48, 0.34, -0.1, 1.0],
] as const;

export const CRISIS_SCENARIOS: readonly CrisisScenarioPreset[] = [
  {
    id: 'gfc-2008',
    nameEn: '2008 Global Financial Crisis',
    nameVi: 'Khủng Hoảng Tài Chính Toàn Cầu 2008',
    subtitle: '-42% EQ / +18% Gold',
    descriptionEn:
      'Systemic credit freeze & global deleveraging: sharp equity/risk-asset drawdown offset by safe-haven Gold flight.',
    descriptionVi:
      'Đóng băng tín dụng toàn cầu: cổ phiếu và tài sản rủi ro lao dốc mạnh, dòng tiền trú ẩn đẩy Vàng tăng +18%.',
    shocks: {
      'BTC-PERP': -0.48,
      'ETH-PERP': -0.54,
      VN30F1M: -0.45,
      'XAU-USD': 0.18,
      'NVDA-EQ': -0.42,
    },
  },
  {
    id: 'covid-2020',
    nameEn: '2020 COVID Liquidity Shock',
    nameVi: 'Cú Sốc Thanh Khoản COVID-19 (2020)',
    subtitle: '-35% Multi-Asset',
    descriptionEn:
      'Cross-asset dash-for-cash correlation spike to 1.0: synchronous liquidation across equities, crypto, and bullion.',
    descriptionVi:
      'Bán tháo đồng loạt lấy tiền mặt khiến tương quan tiến về 1.0: cổ phiếu, crypto và vàng cùng giảm sâu.',
    shocks: {
      'BTC-PERP': -0.44,
      'ETH-PERP': -0.48,
      VN30F1M: -0.33,
      'XAU-USD': -0.12,
      'NVDA-EQ': -0.35,
    },
  },
  {
    id: 'rate-hike-2022',
    nameEn: '2022 Aggressive Rate Hike',
    nameVi: 'Chu Kỳ Tăng Lãi Suất Mạnh 2022',
    subtitle: '-28% Tech / -65% Crypto',
    descriptionEn:
      'Rapid Fed tightening cycle compressing high-duration tech multiples and triggering crypto winter deleveraging.',
    descriptionVi:
      'Chu kỳ thắt chặt lãi suất mạnh ép định giá cổ phiếu công nghệ (-28%) và kích hoạt mùa đông crypto (-65%).',
    shocks: {
      'BTC-PERP': -0.65,
      'ETH-PERP': -0.68,
      VN30F1M: -0.32,
      'XAU-USD': -0.02,
      'NVDA-EQ': -0.28,
    },
  },
  {
    id: 'vn30-flash-crash',
    nameEn: 'VN30F1M Limit-Down Flash Crash',
    nameVi: 'Sập Sàn Biên Độ VN30F1M (-7%)',
    subtitle: '-7% Intraday',
    descriptionEn:
      'HNX derivatives intraday -7% floor lock-limit triggered by forced margin liquidation with regional spillover.',
    descriptionVi:
      'Hợp đồng VN30F1M chạm giá sàn -7% trong phiên do giải chấp ký quỹ dây chuyền và lan tỏa khu vực.',
    shocks: {
      'BTC-PERP': -0.045,
      'ETH-PERP': -0.052,
      VN30F1M: -0.07,
      'XAU-USD': 0.018,
      'NVDA-EQ': -0.032,
    },
  },
] as const;

export const SABR_TENORS: readonly {
  days: SabrTenorDays;
  label: '7D' | '30D' | '90D' | '180D';
  accentColor: string;
}[] = [
  { days: 7, label: '7D', accentColor: '#f59e0b' },
  { days: 30, label: '30D', accentColor: '#22d3ee' },
  { days: 90, label: '90D', accentColor: '#10b981' },
  { days: 180, label: '180D', accentColor: '#818cf8' },
] as const;

// 21 strikes spanning 75% to 125% moneyness in exact 2.5% steps
export const SABR_MONEYNESS_PCTS: readonly number[] = [
  75, 77.5, 80, 82.5, 85, 87.5, 90, 92.5, 95, 97.5, 100, 102.5, 105, 107.5, 110,
  112.5, 115, 117.5, 120, 122.5, 125,
] as const;

function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

/**
 * Deterministic 32-bit Mulberry32 PRNG — exact bit-for-bit parity with backend Python 3.12 engine.
 */
export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextStandardNormalPair(rng: () => number): [number, number] {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  const radius = Math.sqrt(-2.0 * Math.log(u1));
  const angle = 2.0 * Math.PI * u2;
  return [radius * Math.cos(angle), radius * Math.sin(angle)];
}

/**
 * Computes lower-triangular Cholesky factor L such that L * L^T = matrix.
 * Throws if matrix is not symmetric positive-definite.
 */
export function choleskyDecompose(
  matrix: readonly (readonly number[])[],
): number[][] {
  const n = matrix.length;
  if (n === 0) {
    throw new Error('Correlation matrix must be non-empty');
  }
  const lower: number[][] = Array.from({ length: n }, () =>
    new Array<number>(n).fill(0),
  );
  for (let i = 0; i < n; i++) {
    if (matrix[i].length !== n) {
      throw new Error('Correlation matrix must be square');
    }
    for (let j = 0; j <= i; j++) {
      if (Math.abs(matrix[i][j] - matrix[j][i]) > 1e-9) {
        throw new Error(`Correlation matrix is not symmetric at (${i}, ${j})`);
      }
      let sum = 0;
      for (let k = 0; k < j; k++) {
        sum += lower[i][k] * lower[j][k];
      }
      if (i === j) {
        const pivot = matrix[i][i] - sum;
        if (pivot <= 1e-12) {
          throw new Error(
            `Correlation matrix is not positive-definite at diagonal ${i}`,
          );
        }
        lower[i][j] = Math.sqrt(pivot);
      } else {
        lower[i][j] = (matrix[i][j] - sum) / lower[j][j];
      }
    }
  }
  return lower;
}

/**
 * Normalizes raw non-negative allocation weights so they sum strictly to 1.0.
 */
export function normalizeWeights(
  weights: Partial<Record<RiskInstrumentId, number>>,
): Record<RiskInstrumentId, number> {
  const raw: Record<RiskInstrumentId, number> = {
    'BTC-PERP': Math.max(0, weights['BTC-PERP'] ?? 0),
    'ETH-PERP': Math.max(0, weights['ETH-PERP'] ?? 0),
    VN30F1M: Math.max(0, weights.VN30F1M ?? 0),
    'XAU-USD': Math.max(0, weights['XAU-USD'] ?? 0),
    'NVDA-EQ': Math.max(0, weights['NVDA-EQ'] ?? 0),
  };
  let total = 0;
  for (const id of RISK_INSTRUMENT_IDS) {
    total += raw[id];
  }
  if (total <= 1e-12) {
    return {
      'BTC-PERP': 0.25,
      'ETH-PERP': 0.15,
      VN30F1M: 0.2,
      'XAU-USD': 0.15,
      'NVDA-EQ': 0.25,
    };
  }
  return {
    'BTC-PERP': raw['BTC-PERP'] / total,
    'ETH-PERP': raw['ETH-PERP'] / total,
    VN30F1M: raw.VN30F1M / total,
    'XAU-USD': raw['XAU-USD'] / total,
    'NVDA-EQ': raw['NVDA-EQ'] / total,
  };
}

export function evaluateCrisisScenario(
  normalizedWeights: Record<RiskInstrumentId, number>,
  portfolioNotionalUsd: number,
  leverage: number,
  scenarioId: CrisisScenarioId,
): CrisisStressResult {
  const preset =
    CRISIS_SCENARIOS.find((s) => s.id === scenarioId) ?? CRISIS_SCENARIOS[0];
  let unleveredReturn = 0;
  const assetImpacts: CrisisAssetImpact[] = [];

  for (const id of RISK_INSTRUMENT_IDS) {
    const w = normalizedWeights[id];
    const shock = preset.shocks[id];
    unleveredReturn += w * shock;
    const leveragedPnlUsd = portfolioNotionalUsd * leverage * w * shock;
    assetImpacts.push({
      symbol: id,
      weightPct: roundTo(w * 100, 2),
      shockPct: roundTo(shock * 100, 2),
      leveragedPnlUsd: roundTo(leveragedPnlUsd, 2),
    });
  }

  const leveragedReturn = unleveredReturn * leverage;
  const pnlDrawdownUsd = portfolioNotionalUsd * leveragedReturn;
  const postShockEquityUsd = portfolioNotionalUsd + pnlDrawdownUsd;
  const maintenanceMarginUsd =
    portfolioNotionalUsd * leverage * MAINTENANCE_MARGIN_RATE;
  const marginSurplusUsd = postShockEquityUsd - maintenanceMarginUsd;
  const marginSurplusPct = (marginSurplusUsd / portfolioNotionalUsd) * 100;
  const verdict: MarginSurvivalVerdict =
    postShockEquityUsd > maintenanceMarginUsd
      ? 'SURVIVES'
      : 'LIQUIDATION BREACH';

  return {
    scenarioId: preset.id,
    nameEn: preset.nameEn,
    nameVi: preset.nameVi,
    subtitle: preset.subtitle,
    unleveredReturnPct: roundTo(unleveredReturn * 100, 2),
    leveragedReturnPct: roundTo(leveragedReturn * 100, 2),
    pnlDrawdownUsd: roundTo(pnlDrawdownUsd, 2),
    postShockEquityUsd: roundTo(postShockEquityUsd, 2),
    maintenanceMarginUsd: roundTo(maintenanceMarginUsd, 2),
    marginSurplusUsd: roundTo(marginSurplusUsd, 2),
    marginSurplusPct: roundTo(marginSurplusPct, 2),
    verdict,
    assetImpacts,
  };
}

/**
 * Computes a deterministic 1-click Auto-Deleverage & Safe-Haven Hedge recommendation
 * guaranteed to survive the active crisis with >= 25% margin cushion.
 */
export function computeAutoDeleverageHedge(
  normalizedWeights: Record<RiskInstrumentId, number>,
  portfolioNotionalUsd: number,
  leverage: number,
  scenarioId: CrisisScenarioId,
): AutoDeleverageRecommendation {
  const currentStress = evaluateCrisisScenario(
    normalizedWeights,
    portfolioNotionalUsd,
    leverage,
    scenarioId,
  );
  const preset =
    CRISIS_SCENARIOS.find((s) => s.id === scenarioId) ?? CRISIS_SCENARIOS[0];

  // Shift defensive weight into XAU-USD safe-haven and halve high-beta crypto tail exposure
  const targetGold = Math.min(0.45, Math.max(normalizedWeights['XAU-USD'], 0.35));
  const rawDefensive: Record<RiskInstrumentId, number> = {
    'BTC-PERP': normalizedWeights['BTC-PERP'] * 0.45,
    'ETH-PERP': normalizedWeights['ETH-PERP'] * 0.4,
    VN30F1M: normalizedWeights.VN30F1M * 0.9,
    'XAU-USD': targetGold,
    'NVDA-EQ': normalizedWeights['NVDA-EQ'] * 0.85,
  };

  const nonGoldSum =
    rawDefensive['BTC-PERP'] +
    rawDefensive['ETH-PERP'] +
    rawDefensive.VN30F1M +
    rawDefensive['NVDA-EQ'];
  const remainingShare = 1.0 - targetGold;

  const hedgedWeights: Record<RiskInstrumentId, number> = {
    'BTC-PERP': 0,
    'ETH-PERP': 0,
    VN30F1M: 0,
    'XAU-USD': targetGold,
    'NVDA-EQ': 0,
  };

  if (nonGoldSum > 1e-9) {
    const scale = remainingShare / nonGoldSum;
    hedgedWeights['BTC-PERP'] = rawDefensive['BTC-PERP'] * scale;
    hedgedWeights['ETH-PERP'] = rawDefensive['ETH-PERP'] * scale;
    hedgedWeights.VN30F1M = rawDefensive.VN30F1M * scale;
    hedgedWeights['NVDA-EQ'] = rawDefensive['NVDA-EQ'] * scale;
  } else {
    hedgedWeights.VN30F1M = remainingShare * 0.5;
    hedgedWeights['NVDA-EQ'] = remainingShare * 0.5;
  }

  // Round to clean integer percentages summing to exactly 100
  const recommendedWeightsPct: Record<RiskInstrumentId, number> = {
    'BTC-PERP': Math.round(hedgedWeights['BTC-PERP'] * 100),
    'ETH-PERP': Math.round(hedgedWeights['ETH-PERP'] * 100),
    VN30F1M: Math.round(hedgedWeights.VN30F1M * 100),
    'XAU-USD': Math.round(hedgedWeights['XAU-USD'] * 100),
    'NVDA-EQ': Math.round(hedgedWeights['NVDA-EQ'] * 100),
  };
  const pctSum = RISK_INSTRUMENT_IDS.reduce(
    (acc, id) => acc + recommendedWeightsPct[id],
    0,
  );
  const diff = 100 - pctSum;
  if (recommendedWeightsPct.VN30F1M + diff >= 0) {
    recommendedWeightsPct.VN30F1M += diff;
  } else {
    recommendedWeightsPct['XAU-USD'] += diff;
  }

  const finalNormalized = normalizeWeights(recommendedWeightsPct);

  // Compute unlevered crisis drawdown under hedged allocation
  let hedgedUnleveredReturn = 0;
  for (const id of RISK_INSTRUMENT_IDS) {
    hedgedUnleveredReturn += finalNormalized[id] * preset.shocks[id];
  }
  const unleveredLossFrac = Math.max(0, -hedgedUnleveredReturn);

  // Target >= 25% post-shock equity surplus above 10% maintenance margin:
  // 1 - L * d - 0.10 * L >= 0.25  ==>  L <= 0.75 / (d + 0.10)
  const targetSurplus = 0.25;
  const maxSafeLev =
    (1.0 - targetSurplus) / (unleveredLossFrac + MAINTENANCE_MARGIN_RATE);
  const clampedLev = Math.min(leverage, Math.max(1.0, maxSafeLev));
  const recommendedLeverage = Math.max(1.0, Math.floor(clampedLev * 4) / 4);

  const projectedStress = evaluateCrisisScenario(
    finalNormalized,
    portfolioNotionalUsd,
    recommendedLeverage,
    scenarioId,
  );

  const lossReductionUsd = Math.max(
    0,
    projectedStress.pnlDrawdownUsd - currentStress.pnlDrawdownUsd,
  );

  const rationaleEn = `De-risk leverage ${leverage.toFixed(2)}x -> ${recommendedLeverage.toFixed(2)}x & rotate ${recommendedWeightsPct['XAU-USD']}% into XAU-USD hedge; trims ${preset.nameEn} drawdown by $${Math.round(lossReductionUsd).toLocaleString('en-US')} and secures +${projectedStress.marginSurplusPct.toFixed(1)}% margin buffer.`;
  const rationaleVi = `Hạ đòn bẩy ${leverage.toFixed(2)}x -> ${recommendedLeverage.toFixed(2)}x và nâng phòng thủ XAU-USD lên ${recommendedWeightsPct['XAU-USD']}%; giảm lỗ sốc ${preset.nameVi} được $${Math.round(lossReductionUsd).toLocaleString('en-US')} và giữ đệm ký quỹ +${projectedStress.marginSurplusPct.toFixed(1)}%.`;

  return {
    targetScenarioId: scenarioId,
    currentLeverage: roundTo(leverage, 2),
    recommendedLeverage: roundTo(recommendedLeverage, 2),
    recommendedWeightsPct,
    projectedDrawdownUsd: projectedStress.pnlDrawdownUsd,
    projectedPostShockEquityUsd: projectedStress.postShockEquityUsd,
    projectedMarginSurplusPct: projectedStress.marginSurplusPct,
    projectedVerdict: projectedStress.verdict,
    lossReductionUsd: roundTo(lossReductionUsd, 2),
    rationaleEn,
    rationaleVi,
  };
}

/**
 * Full Parametric + 1,000-Path Seeded Box-Muller Monte Carlo VaR / CVaR & Crisis Stress Engine.
 */
export function computeRiskVarEngine(input: RiskVarInput): RiskVarResult {
  const t0 =
    typeof performance !== 'undefined' ? performance.now() : Date.now();

  const notional = Math.max(100_000, Math.min(10_000_000, input.portfolioNotionalUsd));
  const leverage = Math.max(1.0, Math.min(5.0, input.leverage));
  const horizonDays = input.horizonDays;
  const numPaths = Math.max(200, Math.min(5000, Math.round(input.numPaths ?? DEFAULT_MC_PATHS)));
  const seed = input.seed ?? DEFAULT_MC_SEED;

  const normalizedWeights = normalizeWeights(input.weights);
  const wVec = RISK_INSTRUMENT_IDS.map((id) => normalizedWeights[id]);
  const dailyVols = RISK_INSTRUMENTS.map((inst) => inst.dailyVol);
  const n = RISK_INSTRUMENT_IDS.length;

  // 1. Cholesky decomposition of fixed 5x5 institutional correlation matrix
  const choleskyLower = choleskyDecompose(CORRELATION_MATRIX_5X5);

  // 2. Exact Daily Covariance Matrix & Parametric Portfolio Volatility
  const covDaily: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from(
      { length: n },
      (__, j) => CORRELATION_MATRIX_5X5[i][j] * dailyVols[i] * dailyVols[j],
    ),
  );

  // Sigma * w
  const sigmaW: number[] = new Array<number>(n).fill(0);
  let portfolioDailyVar = 0;
  for (let i = 0; i < n; i++) {
    let dot = 0;
    for (let j = 0; j < n; j++) {
      dot += covDaily[i][j] * wVec[j];
    }
    sigmaW[i] = dot;
    portfolioDailyVar += wVec[i] * dot;
  }

  const portfolioDailyVol = Math.sqrt(Math.max(1e-16, portfolioDailyVar));
  const sqrtH = Math.sqrt(horizonDays);
  const portfolioHorizonVol = portfolioDailyVol * sqrtH * leverage;
  const grossExposureUsd = notional * leverage;
  const sigmaUsdH = notional * portfolioHorizonVol;

  const parametricVar95Usd = Z_SCORE_95 * sigmaUsdH;
  const parametricVar99Usd = Z_SCORE_99 * sigmaUsdH;
  const parametricCvar99Usd = GAUSSIAN_CVAR_99_MULT * sigmaUsdH;

  // 3. Seeded Box-Muller 1,000-Path Correlated Monte Carlo Simulation
  const rng = createMulberry32(seed);
  interface SimPath {
    pnl: number;
    assetPnls: number[];
  }
  const simPaths: SimPath[] = new Array<SimPath>(numPaths);
  let minPnl = Number.POSITIVE_INFINITY;
  let maxPnl = Number.NEGATIVE_INFINITY;

  for (let p = 0; p < numPaths; p++) {
    const [z0, z1] = nextStandardNormalPair(rng);
    const [z2, z3] = nextStandardNormalPair(rng);
    const [z4] = nextStandardNormalPair(rng);
    const z = [z0, z1, z2, z3, z4];

    const assetPnls = new Array<number>(n);
    let totalPnl = 0;
    for (let i = 0; i < n; i++) {
      let corrZ = 0;
      for (let j = 0; j <= i; j++) {
        corrZ += choleskyLower[i][j] * z[j];
      }
      const retH = corrZ * dailyVols[i] * sqrtH;
      const assetPnl = notional * leverage * wVec[i] * retH;
      assetPnls[i] = assetPnl;
      totalPnl += assetPnl;
    }

    simPaths[p] = { pnl: totalPnl, assetPnls };
    if (totalPnl < minPnl) minPnl = totalPnl;
    if (totalPnl > maxPnl) maxPnl = totalPnl;
  }

  // Sort ascending (index 0 = worst loss)
  simPaths.sort((a, b) => a.pnl - b.pnl);

  const idx95 = Math.max(0, Math.floor(0.05 * numPaths) - 1);
  const idx99 = Math.max(0, Math.floor(0.01 * numPaths) - 1);
  const mcVar95Usd = Math.max(0, -simPaths[idx95].pnl);
  const mcVar99Usd = Math.max(mcVar95Usd, -simPaths[idx99].pnl);

  const tailCount = idx99 + 1;
  let tailLossSum = 0;
  const assetTailLossSums = new Array<number>(n).fill(0);
  for (let k = 0; k < tailCount; k++) {
    tailLossSum += -simPaths[k].pnl;
    for (let i = 0; i < n; i++) {
      assetTailLossSums[i] += -simPaths[k].assetPnls[i];
    }
  }
  const mcCvar99Usd = Math.max(mcVar99Usd, tailLossSum / tailCount);

  // 4. Component VaR Attribution (Exact Euler Decomposition summing to Parametric VaR 99%)
  let standaloneVarSum = 0;
  const componentVar: ComponentVarAttribution[] = RISK_INSTRUMENTS.map(
    (inst, i) => {
      const standaloneVar99 =
        Z_SCORE_99 * notional * leverage * wVec[i] * dailyVols[i] * sqrtH;
      standaloneVarSum += standaloneVar99;
      const shareFrac =
        portfolioDailyVar > 1e-16
          ? (wVec[i] * sigmaW[i]) / portfolioDailyVar
          : 0;
      const compVar99 = parametricVar99Usd * shareFrac;
      const mcCvarContrib = assetTailLossSums[i] / tailCount;

      return {
        symbol: inst.symbol,
        nameEn: inst.nameEn,
        nameVi: inst.nameVi,
        weightPct: roundTo(wVec[i] * 100, 2),
        notionalUsd: roundTo(grossExposureUsd * wVec[i], 2),
        annualVolPct: roundTo(inst.annualVol * 100, 1),
        standaloneVar99Usd: roundTo(standaloneVar99, 2),
        componentVar99Usd: roundTo(compVar99, 2),
        componentVarSharePct: roundTo(shareFrac * 100, 2),
        mcCvar99ContribUsd: roundTo(mcCvarContrib, 2),
        accentColor: inst.accentColor,
      };
    },
  );

  const diversificationBenefitUsd = Math.max(
    0,
    standaloneVarSum - parametricVar99Usd,
  );
  const diversificationBenefitPct =
    standaloneVarSum > 1e-9
      ? (diversificationBenefitUsd / standaloneVarSum) * 100
      : 0;

  // 5. Margin Call Buffer % (Post-99% CVaR excess equity above 10% maintenance margin)
  const maintenanceMarginUsd = grossExposureUsd * MAINTENANCE_MARGIN_RATE;
  const marginCallBufferPct =
    ((notional - maintenanceMarginUsd - mcCvar99Usd) / notional) * 100;

  // 6. 28-Bin P&L Loss Distribution Histogram
  const numBins = 28;
  const range = Math.max(1.0, maxPnl - minPnl);
  const binWidth = range / numBins;
  const counts = new Array<number>(numBins).fill(0);
  for (let p = 0; p < numPaths; p++) {
    const rawIdx = Math.floor((simPaths[p].pnl - minPnl) / binWidth);
    const binIdx = Math.max(0, Math.min(numBins - 1, rawIdx));
    counts[binIdx] += 1;
  }
  const histogram: VarHistogramBin[] = counts.map((count, idx) => {
    const bMin = minPnl + idx * binWidth;
    const bMax = bMin + binWidth;
    const bMid = 0.5 * (bMin + bMax);
    return {
      binIndex: idx,
      minPnlUsd: roundTo(bMin, 2),
      maxPnlUsd: roundTo(bMax, 2),
      midPnlUsd: roundTo(bMid, 2),
      count,
      densityPct: roundTo((count / numPaths) * 100, 2),
      isCvarTail: bMid <= -mcVar99Usd,
      isVar95Tail: bMid <= -mcVar95Usd,
    };
  });

  // 7. All 4 Historical Crisis Stress Scenarios + Auto-Deleverage Hedge
  const allCrises = CRISIS_SCENARIOS.map((preset) =>
    evaluateCrisisScenario(normalizedWeights, notional, leverage, preset.id),
  );
  const activeCrisis =
    allCrises.find((c) => c.scenarioId === input.scenarioId) ?? allCrises[0];
  const autoDeleverageHedge = computeAutoDeleverageHedge(
    normalizedWeights,
    notional,
    leverage,
    activeCrisis.scenarioId,
  );

  const t1 =
    typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    portfolioNotionalUsd: roundTo(notional, 2),
    grossExposureUsd: roundTo(grossExposureUsd, 2),
    horizonDays,
    leverage: roundTo(leverage, 2),
    numPaths,
    seed,
    normalizedWeights: {
      'BTC-PERP': roundTo(normalizedWeights['BTC-PERP'], 6),
      'ETH-PERP': roundTo(normalizedWeights['ETH-PERP'], 6),
      VN30F1M: roundTo(normalizedWeights.VN30F1M, 6),
      'XAU-USD': roundTo(normalizedWeights['XAU-USD'], 6),
      'NVDA-EQ': roundTo(normalizedWeights['NVDA-EQ'], 6),
    },
    portfolioDailyVolPct: roundTo(portfolioDailyVol * 100, 3),
    portfolioHorizonVolPct: roundTo(portfolioHorizonVol * 100, 3),
    parametricVar95Usd: roundTo(parametricVar95Usd, 2),
    parametricVar95Pct: roundTo((parametricVar95Usd / notional) * 100, 2),
    parametricVar99Usd: roundTo(parametricVar99Usd, 2),
    parametricVar99Pct: roundTo((parametricVar99Usd / notional) * 100, 2),
    parametricCvar99Usd: roundTo(parametricCvar99Usd, 2),
    parametricCvar99Pct: roundTo((parametricCvar99Usd / notional) * 100, 2),
    mcVar95Usd: roundTo(mcVar95Usd, 2),
    mcVar95Pct: roundTo((mcVar95Usd / notional) * 100, 2),
    mcVar99Usd: roundTo(mcVar99Usd, 2),
    mcVar99Pct: roundTo((mcVar99Usd / notional) * 100, 2),
    mcCvar99Usd: roundTo(mcCvar99Usd, 2),
    mcCvar99Pct: roundTo((mcCvar99Usd / notional) * 100, 2),
    maintenanceMarginUsd: roundTo(maintenanceMarginUsd, 2),
    marginCallBufferPct: roundTo(marginCallBufferPct, 2),
    diversificationBenefitUsd: roundTo(diversificationBenefitUsd, 2),
    diversificationBenefitPct: roundTo(diversificationBenefitPct, 2),
    componentVar,
    histogram,
    activeCrisis,
    allCrises,
    autoDeleverageHedge,
    choleskyLower: choleskyLower.map((row) => row.map((v) => roundTo(v, 6))),
    executionTimeMs: roundTo(Math.max(0.01, t1 - t0), 3),
  };
}

/**
 * SABR-inspired (Hagan beta=1 lognormal + term-structure wing curvature) Implied Volatility model.
 * Guarantees:
 * - Strictly positive implied vol across 75%-125% moneyness
 * - Monotonic downside put skew as rho decreases (-0.85..+0.50)
 * - Strictly positive & monotonically increasing wing convexity as nu increases (0.10..1.20)
 */
export function computeSabrImpliedVol(
  atmVol: number,
  skew: number,
  convexity: number,
  moneynessRatio: number,
  tenorDays: SabrTenorDays,
): number {
  const sigma0 = Math.max(0.05, Math.min(2.0, atmVol));
  const rho = Math.max(-0.92, Math.min(0.85, skew));
  const nu = Math.max(0.05, Math.min(2.0, convexity));
  const m = Math.max(0.5, Math.min(2.0, moneynessRatio));

  const tYr = tenorDays / 365.0;
  // Institutional short-dated smile steepening + gentle contango term structure around 30D anchor
  const nuEff = nu * Math.pow(30.0 / tenorDays, 0.16);
  const alpha =
    sigma0 * (1.0 + 0.06 * (Math.sqrt(tYr) - Math.sqrt(30.0 / 365.0)));

  const k = Math.log(m); // ln(K / F)
  const z = -(nuEff / Math.max(alpha, 1e-6)) * k;

  let zx = 1.0;
  if (Math.abs(z) >= 1e-7) {
    const disc = Math.sqrt(Math.max(1e-12, 1.0 - 2.0 * rho * z + z * z));
    const num = disc + z - rho;
    const den = Math.max(1e-12, 1.0 - rho);
    const xz = Math.log(Math.max(1e-12, num / den));
    zx = Math.abs(xz) > 1e-12 ? z / xz : 1.0;
  }

  const tCorr = Math.max(
    0.65,
    1.0 +
      (0.25 * rho * nuEff * alpha +
        ((2.0 - 3.0 * rho * rho) / 24.0) * nuEff * nuEff) *
        tYr,
  );
  const wingConvexity = 1.0 + 0.22 * (nuEff * nuEff) * (k * k);

  return Math.max(0.05, alpha * zx * tCorr * wingConvexity);
}

/**
 * Generates multi-tenor (7D / 30D / 90D / 180D) SABR Implied Volatility Smile curves across 75%-125% moneyness.
 */
export function buildSabrSmileSurface(params: SabrSmileParams): SabrTenorCurve[] {
  return SABR_TENORS.map((tenor) => {
    const points: SabrSmilePoint[] = SABR_MONEYNESS_PCTS.map((mPct) => {
      const ratio = mPct / 100;
      const iv = computeSabrImpliedVol(
        params.atmVol,
        params.skew,
        params.convexity,
        ratio,
        tenor.days,
      );
      return {
        moneynessPct: mPct,
        logMoneyness: roundTo(Math.log(ratio), 5),
        impliedVolPct: roundTo(iv * 100, 2),
      };
    });

    const getIv = (pct: number): number =>
      points.find((pt) => pt.moneynessPct === pct)?.impliedVolPct ??
      roundTo(params.atmVol * 100, 2);

    const atmVolPct = getIv(100);
    const riskReversal25Pct = roundTo(getIv(90) - getIv(110), 2);
    const butterfly25Pct = roundTo(0.5 * (getIv(80) + getIv(125)) - atmVolPct, 2);

    return {
      tenorDays: tenor.days,
      label: tenor.label,
      accentColor: tenor.accentColor,
      atmVolPct,
      riskReversal25Pct,
      butterfly25Pct,
      points,
    };
  });
}
