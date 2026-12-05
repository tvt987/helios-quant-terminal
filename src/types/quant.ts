export type MarketSymbol =
  | 'BTC/USDT'
  | 'ETH/USDT'
  | 'SOL/USDT'
  | 'VN30F1M'
  | 'XAU/USD'
  | 'NVDA/USD';

export type AssetClass = 'crypto' | 'vietnam-futures' | 'commodity' | 'equity';

export type Timeframe = '1m' | '5m' | '15m' | '1H' | '4H';

export type OrderSide = 'buy' | 'sell';

export type OrderType = 'market' | 'limit' | 'stop-limit' | 'twap' | 'iceberg';

export type ShockType =
  | 'flash-crash'
  | 'short-squeeze'
  | 'whale-sweep'
  | 'restore-liquidity';

export type ShockRegime = 'normal' | 'flash-crash' | 'short-squeeze' | 'whale-impact';

export type Locale = 'en' | 'vi';

export type ThemeMode = 'dark' | 'light';

export type TerminalView = 'desk' | 'backtest' | 'options' | 'router' | 'var-vol' | 'risk';

export type StrategyId =
  | 'ema-crossover'
  | 'bb-reversion'
  | 'vwap-scalper'
  | 'grid-mm';

export interface MarketConfig {
  symbol: MarketSymbol;
  nameEn: string;
  nameVi: string;
  exchange: string;
  assetClass: AssetClass;
  basePrice: number;
  tickSize: number;
  lotSize: number;
  priceDecimals: number;
  qtyDecimals: number;
  quoteCurrency: string;
  contractMultiplierUsd: number;
  dailyVolatility: number;
  baseDepthUsd: number;
  maxLeverage: number;
  maintenanceMarginRate: number;
  seed: number;
}

export interface Candle {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface QueueEntry {
  orderId: string;
  qty: number;
  timestamp: number;
  isUser: boolean;
  displayQty?: number;
  reserveQty?: number;
}

export interface OrderBookLevel {
  price: number;
  qty: number;
  cumulativeQty: number;
  notionalUsd: number;
  orderCount: number;
  hasUserOrder: boolean;
  queue: QueueEntry[];
}

export interface OrderBook {
  symbol: MarketSymbol;
  bids: OrderBookLevel[]; // descending by price
  asks: OrderBookLevel[]; // ascending by price
  bestBid: number;
  bestAsk: number;
  midPrice: number;
  spreadAbs: number;
  spreadBps: number;
  bidDepthUsd: number;
  askDepthUsd: number;
  imbalance: number; // -1..+1
  liquidityHealth: number; // 0..100
}

export interface RestingOrder {
  orderId: string;
  symbol: MarketSymbol;
  side: OrderSide;
  type: Exclude<OrderType, 'market'>;
  price: number;
  triggerPrice?: number;
  triggered?: boolean;
  totalQty: number;
  filledQty: number;
  remainingQty: number;
  displayQty?: number;
  reserveQty?: number;
  twapTotalSlices?: number;
  twapRemainingSlices?: number;
  twapSliceQty?: number;
  leverage: number;
  timestamp: number;
  status: 'resting' | 'pending-trigger' | 'twap-active' | 'filled' | 'cancelled';
}

export interface FillRecord {
  fillId: string;
  orderId: string;
  symbol: MarketSymbol;
  side: OrderSide;
  orderType: OrderType;
  liquidity: 'maker' | 'taker';
  price: number;
  qty: number;
  notionalUsd: number;
  feeRate: number;
  feeUsd: number;
  slippageBps: number;
  realizedPnlUsd: number;
  timestamp: number;
}

export interface TapePrint {
  id: string;
  price: number;
  qty: number;
  side: OrderSide;
  timestamp: number;
  isWhale?: boolean;
}

export interface Position {
  symbol: MarketSymbol;
  side: 'long' | 'short';
  qty: number;
  entryPrice: number;
  markPrice: number;
  leverage: number;
  initialMarginUsd: number;
  maintenanceMarginUsd: number;
  unrealizedPnlUsd: number;
  roePct: number;
  liquidationPrice: number;
  liquidationDistancePct: number;
  updatedAt: number;
}

export interface OrderRequest {
  symbol: MarketSymbol;
  side: OrderSide;
  type: OrderType;
  qty: number;
  price?: number;
  triggerPrice?: number;
  leverage: number;
  twapSlices?: number;
  icebergDisplayQty?: number;
}

export interface PreTradeEstimate {
  estVwap: number;
  slippageBps: number;
  liquidity: 'maker' | 'taker';
  feeRate: number;
  feeUsd: number;
  notionalUsd: number;
  requiredMarginUsd: number;
  estLiquidationPrice: number;
  canFillImmediately: boolean;
}

export interface ExecutionResult {
  orderId: string;
  accepted: boolean;
  reason?: string;
  vwapPrice: number;
  filledQty: number;
  remainingQty: number;
  slippageBps: number;
  totalFeeUsd: number;
  fills: FillRecord[];
  restingOrder?: RestingOrder;
  status: 'filled' | 'partial-resting' | 'resting' | 'pending-trigger' | 'twap-active' | 'rejected';
}

export interface MarketState {
  symbol: MarketSymbol;
  book: OrderBook;
  candlesByTf: Record<Timeframe, Candle[]>;
  lastPrice: number;
  open24h: number;
  high24h: number;
  low24h: number;
  change24hPct: number;
  volume24hUsd: number;
  tape: TapePrint[];
  shockRegime: ShockRegime;
  tickCounter: number;
}

export interface DeskAccountState {
  initialBalanceUsd: number;
  cashBalanceUsd: number;
  realizedPnlUsd: number;
  totalFeesUsd: number;
  positions: Partial<Record<MarketSymbol, Position>>;
  restingOrders: RestingOrder[];
  fills: FillRecord[];
}

export interface DeskRiskSummary {
  equityUsd: number;
  cashBalanceUsd: number;
  usedMarginUsd: number;
  freeMarginUsd: number;
  marginRatioPct: number;
  unrealizedPnlUsd: number;
  realizedPnlUsd: number;
  totalFeesUsd: number;
  grossExposureUsd: number;
  netExposureUsd: number;
  effectiveLeverage: number;
}

export interface IndicatorToggles {
  ema9: boolean;
  ema21: boolean;
  bollinger: boolean;
  vwap: boolean;
  rsi: boolean;
  macd: boolean;
}

export interface BollingerOutput {
  upper: (number | null)[];
  middle: (number | null)[];
  lower: (number | null)[];
  bandwidth: (number | null)[];
  percentB: (number | null)[];
}

export interface MacdOutput {
  macdLine: (number | null)[];
  signalLine: (number | null)[];
  histogram: (number | null)[];
}

export interface IndicatorBundle {
  ema9: (number | null)[];
  ema21: (number | null)[];
  bollinger: BollingerOutput;
  vwap: number[];
  rsi: (number | null)[];
  macd: MacdOutput;
}

export interface BacktestConfig {
  symbol: MarketSymbol;
  strategy: StrategyId;
  fastPeriod: number;
  slowPeriod: number;
  bbStdDev?: number;
  stopLossPct: number;
  takeProfitPct: number;
  leverage: number;
  initialCapital: number;
  capitalCurrency: 'USD' | 'VND';
  feeBps: number;
  slippageBps: number;
  barCount: number;
}

export interface BacktestTrade {
  id: number;
  side: 'long' | 'short';
  entryBar: number;
  exitBar: number;
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  exitPrice: number;
  qty: number;
  notional: number;
  grossPnl: number;
  feePaid: number;
  netPnl: number;
  returnPct: number;
  exitReason: 'signal' | 'stop-loss' | 'take-profit' | 'end-of-test';
}

export interface ReturnBucket {
  label: string;
  minPct: number;
  maxPct: number;
  count: number;
  isPositive: boolean;
}

export interface BacktestResult {
  config: BacktestConfig;
  candlesCount: number;
  executionTimeMs: number;
  finalEquity: number;
  totalReturnPct: number;
  buyAndHoldReturnPct: number;
  alphaPct: number;
  sharpeRatio: number;
  sortinoRatio: number;
  calmarRatio: number;
  maxDrawdownPct: number;
  maxDrawdownDurationBars: number;
  winRatePct: number;
  profitFactor: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  avgWin: number;
  avgLoss: number;
  expectancy: number;
  parametricVaR95Pct: number;
  parametricVaR99Pct: number;
  historicalVaR95Pct: number;
  historicalVaR99Pct: number;
  parametricVaR95Amount: number;
  parametricVaR99Amount: number;
  historicalVaR95Amount: number;
  historicalVaR99Amount: number;
  equityCurve: number[];
  buyAndHoldCurve: number[];
  underwaterDrawdown: number[];
  trades: BacktestTrade[];
  returnDistribution: ReturnBucket[];
}

export type LicenseTier = 'standard' | 'enterprise';

export type GridSearchMode = 'ema-sweep' | 'bb-sweep';

export interface GridSearchCell {
  rowIndex: number;
  colIndex: number;
  rowValue: number;
  colValue: number;
  fastPeriod: number;
  slowPeriod: number;
  bbStdDev: number;
  sharpeRatio: number;
  sortinoRatio: number;
  calmarRatio: number;
  maxDrawdownPct: number;
  totalReturnPct: number;
  winRatePct: number;
  totalTrades: number;
  isOptimal: boolean;
}

export interface GridSearchResult {
  symbol: MarketSymbol;
  strategy: StrategyId;
  mode: GridSearchMode;
  rowAxisLabel: string;
  colAxisLabel: string;
  rowValues: number[];
  colValues: number[];
  cells: GridSearchCell[][]; // 6x6 matrix [row][col]
  optimalCell: GridSearchCell;
  minSharpe: number;
  maxSharpe: number;
  minDrawdownPct: number;
  maxDrawdownPct: number;
  candlesCount: number;
  executionTimeMs: number;
}

export interface CorrelationMatrixResult {
  symbols: MarketSymbol[];
  windowBars: number;
  matrix: Record<MarketSymbol, Record<MarketSymbol, number>>;
  avgOffDiagonalCorr: number;
  diversificationScore: number; // 0..100
  highestPair: { a: MarketSymbol; b: MarketSymbol; corr: number };
  lowestPair: { a: MarketSymbol; b: MarketSymbol; corr: number };
}

export interface OrderFlowMetrics {
  symbol: MarketSymbol;
  midPrice: number;
  microPrice: number;
  spreadAbs: number;
  spreadBps: number;
  l1OfiPct: number; // -100..+100 top-of-book order-flow imbalance
  depthOfiPct: number; // -100..+100 weighted multi-level OFI %
  bidDepthUsd: number;
  askDepthUsd: number;
  bidSharePct: number; // 0..100
  askSharePct: number; // 0..100
  regimeBias: 'bid-dominant' | 'balanced' | 'ask-dominant';
}

// ---------------------------------------------------------------------------
// v3.0 Black-Scholes Options Pricing, IV Smile & Greeks Surface Types
// ---------------------------------------------------------------------------

export type OptionType = 'call' | 'put';

export type OptionStrategyId =
  | 'long-call'
  | 'bull-call-spread'
  | 'iron-condor'
  | 'delta-neutral-straddle';

export interface BlackScholesInput {
  spot: number;
  strike: number;
  dteDays: number;
  volatility: number; // annualized decimal e.g. 0.45 for 45%
  riskFreeRate: number; // annualized decimal e.g. 0.045 for 4.5%
  dividendYield?: number; // optional continuous dividend yield q (default 0)
}

export interface OptionGreeks {
  callPrice: number;
  putPrice: number;
  callDelta: number;
  putDelta: number;
  gamma: number;
  vega: number; // per +1% IV move
  callTheta: number; // per calendar day
  putTheta: number; // per calendar day
  callRho: number; // per +1% rate move
  putRho: number; // per +1% rate move
  d1: number;
  d2: number;
  intrinsicCall: number;
  intrinsicPut: number;
  putCallParityResidual: number;
}

export interface OptionLegSpec {
  id: string;
  label: string;
  optionType: OptionType;
  side: 'long' | 'short';
  strike: number;
  qty: number;
  impliedVol: number;
  entryPrice: number;
  delta: number;
  gamma: number;
  vega: number;
  theta: number;
  rho: number;
}

export interface PayoffCurvePoint {
  spot: number;
  expirationPnl: number;
  t0Pnl: number;
  midLifePnl: number;
}

export interface StrategyAnalysisInput {
  strategy: OptionStrategyId;
  spot: number;
  dteDays: number;
  volatility: number;
  riskFreeRate: number;
  contracts?: number;
  strikeOffsetPct?: number;
  gridPoints?: number;
}

export interface StrategyAnalysisResult {
  strategy: OptionStrategyId;
  spot: number;
  dteDays: number;
  baseVolatility: number;
  riskFreeRate: number;
  contracts: number;
  legs: OptionLegSpec[];
  netPremiumUsd: number; // positive = debit, negative = credit
  netDelta: number;
  netGamma: number;
  netVega: number;
  netTheta: number;
  netRho: number;
  maxProfitUsd: number | null; // null = Unlimited
  maxLossUsd: number | null; // null = Unlimited
  breakevens: number[];
  probabilityOfProfitPct: number;
  payoffCurve: PayoffCurvePoint[];
}

export interface IvSmilePoint {
  moneynessPct: number;
  strike: number;
  impliedVolPct: number;
  callPrice: number;
  putPrice: number;
  callDelta: number;
  putDelta: number;
  gamma: number;
  vega: number;
  callTheta: number;
}

export type GreeksSurfaceMetric = 'iv' | 'delta' | 'gamma' | 'vega' | 'theta';

export interface GreeksSurfaceCell {
  dteDays: number;
  moneynessPct: number;
  strike: number;
  impliedVolPct: number;
  delta: number;
  gamma: number;
  vega: number;
  theta: number;
  callPrice: number;
}

export interface GreeksSurfaceRow {
  dteDays: number;
  cells: GreeksSurfaceCell[];
}

// ---------------------------------------------------------------------------
// v3.0 Multi-Venue Smart Order Router (SOR) & Implementation Shortfall Types
// ---------------------------------------------------------------------------

export type SorVenueId =
  | 'binance-inst'
  | 'coinbase-prime'
  | 'cme-globex'
  | 'vn30f1m-hose-dark';

export type SorUrgency = 'passive' | 'balanced' | 'aggressive';

export interface SorVenueProfile {
  id: SorVenueId;
  name: string;
  shortName: string;
  venueType: 'lit-cex' | 'prime-ecn' | 'regulated-futures' | 'dark-pool';
  availableDepthUsd: number;
  maxCapacityUsd: number;
  baseSpreadBps: number;
  makerFeeBps: number;
  takerFeeBps: number;
  impactCoeffBps: number;
  latencyMs: number;
  fillRatePct: number;
  accentColor: string;
}

export interface SorRequest {
  symbol: MarketSymbol;
  side: OrderSide;
  orderNotionalUsd: number;
  referencePrice: number;
  urgency: SorUrgency;
}

export interface SorVenueAllocation {
  venueId: SorVenueId;
  venueName: string;
  shortName: string;
  venueType: SorVenueProfile['venueType'];
  allocatedNotionalUsd: number;
  allocationPct: number;
  childQty: number;
  effectiveFeeBps: number;
  spreadCostBps: number;
  marketImpactBps: number;
  totalVenueCostBps: number;
  venueExecPrice: number;
  latencyMs: number;
  accentColor: string;
}

export interface SorBenchmarkVenue {
  venueId: SorVenueId;
  venueName: string;
  totalCostBps: number;
  spreadCostBps: number;
  marketImpactBps: number;
  feeBps: number;
  totalCostUsd: number;
  execPrice: number;
}

export interface SorResult {
  symbol: MarketSymbol;
  side: OrderSide;
  urgency: SorUrgency;
  orderNotionalUsd: number;
  totalQty: number;
  referencePrice: number;
  sorVwapPrice: number;
  sorTotalCostBps: number;
  sorSpreadCostBps: number;
  sorMarketImpactBps: number;
  sorFeeBps: number;
  sorTotalCostUsd: number;
  singleVenueBaseline: SorBenchmarkVenue;
  bestSingleVenue: SorBenchmarkVenue;
  allSingleVenueBenchmarks: SorBenchmarkVenue[];
  slippageSavedBps: number;
  dollarSavedUsd: number;
  vsBestSingleSavedBps: number;
  vsBestSingleSavedUsd: number;
  vwapImprovementAbs: number;
  vwapImprovementBps: number;
  allocations: SorVenueAllocation[];
  executionTimeMs: number;
}

// ---------------------------------------------------------------------------
// v4.0 Institutional VaR / CVaR Stress Studio & SABR IV Smile Surface Types
// ---------------------------------------------------------------------------

export type RiskInstrumentId =
  | 'BTC-PERP'
  | 'ETH-PERP'
  | 'VN30F1M'
  | 'XAU-USD'
  | 'NVDA-EQ';

export type HoldingHorizonDays = 1 | 5 | 10;

export type CrisisScenarioId =
  | 'gfc-2008'
  | 'covid-2020'
  | 'rate-hike-2022'
  | 'vn30-flash-crash';

export type MarginSurvivalVerdict = 'SURVIVES' | 'LIQUIDATION BREACH';

export interface RiskInstrumentSpec {
  symbol: RiskInstrumentId;
  nameEn: string;
  nameVi: string;
  assetClass: string;
  annualVol: number;
  dailyVol: number;
  defaultWeightPct: number;
  accentColor: string;
}

export interface CrisisScenarioPreset {
  id: CrisisScenarioId;
  nameEn: string;
  nameVi: string;
  subtitle: string;
  descriptionEn: string;
  descriptionVi: string;
  shocks: Record<RiskInstrumentId, number>;
}

export interface RiskVarInput {
  weights: Record<RiskInstrumentId, number>;
  portfolioNotionalUsd: number;
  horizonDays: HoldingHorizonDays;
  leverage: number;
  scenarioId: CrisisScenarioId;
  numPaths?: number;
  seed?: number;
}

export interface ComponentVarAttribution {
  symbol: RiskInstrumentId;
  nameEn: string;
  nameVi: string;
  weightPct: number;
  notionalUsd: number;
  annualVolPct: number;
  standaloneVar99Usd: number;
  componentVar99Usd: number;
  componentVarSharePct: number;
  mcCvar99ContribUsd: number;
  accentColor: string;
}

export interface VarHistogramBin {
  binIndex: number;
  minPnlUsd: number;
  maxPnlUsd: number;
  midPnlUsd: number;
  count: number;
  densityPct: number;
  isCvarTail: boolean;
  isVar95Tail: boolean;
}

export interface CrisisAssetImpact {
  symbol: RiskInstrumentId;
  weightPct: number;
  shockPct: number;
  leveragedPnlUsd: number;
}

export interface CrisisStressResult {
  scenarioId: CrisisScenarioId;
  nameEn: string;
  nameVi: string;
  subtitle: string;
  unleveredReturnPct: number;
  leveragedReturnPct: number;
  pnlDrawdownUsd: number;
  postShockEquityUsd: number;
  maintenanceMarginUsd: number;
  marginSurplusUsd: number;
  marginSurplusPct: number;
  verdict: MarginSurvivalVerdict;
  assetImpacts: CrisisAssetImpact[];
}

export interface AutoDeleverageRecommendation {
  targetScenarioId: CrisisScenarioId;
  currentLeverage: number;
  recommendedLeverage: number;
  recommendedWeightsPct: Record<RiskInstrumentId, number>;
  projectedDrawdownUsd: number;
  projectedPostShockEquityUsd: number;
  projectedMarginSurplusPct: number;
  projectedVerdict: MarginSurvivalVerdict;
  lossReductionUsd: number;
  rationaleEn: string;
  rationaleVi: string;
}

export interface RiskVarResult {
  portfolioNotionalUsd: number;
  grossExposureUsd: number;
  horizonDays: HoldingHorizonDays;
  leverage: number;
  numPaths: number;
  seed: number;
  normalizedWeights: Record<RiskInstrumentId, number>;
  portfolioDailyVolPct: number;
  portfolioHorizonVolPct: number;
  parametricVar95Usd: number;
  parametricVar95Pct: number;
  parametricVar99Usd: number;
  parametricVar99Pct: number;
  parametricCvar99Usd: number;
  parametricCvar99Pct: number;
  mcVar95Usd: number;
  mcVar95Pct: number;
  mcVar99Usd: number;
  mcVar99Pct: number;
  mcCvar99Usd: number;
  mcCvar99Pct: number;
  maintenanceMarginUsd: number;
  marginCallBufferPct: number;
  diversificationBenefitUsd: number;
  diversificationBenefitPct: number;
  componentVar: ComponentVarAttribution[];
  histogram: VarHistogramBin[];
  activeCrisis: CrisisStressResult;
  allCrises: CrisisStressResult[];
  autoDeleverageHedge: AutoDeleverageRecommendation;
  choleskyLower: number[][];
  executionTimeMs: number;
}

export type SabrTenorDays = 7 | 30 | 90 | 180;

export interface SabrSmileParams {
  atmVol: number; // sigma_0 in decimal (0.15..0.95)
  skew: number; // rho (-0.85..+0.50)
  convexity: number; // nu (0.10..1.20)
}

export interface SabrSmilePoint {
  moneynessPct: number;
  logMoneyness: number;
  impliedVolPct: number;
}

export interface SabrTenorCurve {
  tenorDays: SabrTenorDays;
  label: '7D' | '30D' | '90D' | '180D';
  accentColor: string;
  atmVolPct: number;
  riskReversal25Pct: number;
  butterfly25Pct: number;
  points: SabrSmilePoint[];
}

// ---------------------------------------------------------------------------
// v5.0 Bookmap Liquidity Heatmap, TradingView Pro Drawings & Live Algo Battle
// ---------------------------------------------------------------------------

export interface HeatmapCell {
  priceBucket: number;
  bidDepthUsd: number;
  askDepthUsd: number;
  totalDepthUsd: number;
  intensity: number; // 0..1 normalized
  side: 'bid' | 'ask' | 'neutral';
  isWhaleWall: boolean; // > 75th percentile depth threshold
}

export interface SpoofPullEvent {
  id: string;
  barIndex: number;
  time: number;
  priceBucket: number;
  side: 'bid' | 'ask';
  prevDepthUsd: number;
  nextDepthUsd: number;
  dropPct: number; // 0..1 (e.g. 0.78 => 78% depth pulled)
  tradedVolumeUsd: number;
}

export interface TradeBubble {
  id: string;
  barIndex: number;
  time: number;
  price: number;
  qty: number;
  notionalUsd: number;
  side: OrderSide;
  radiusPx: number;
  isWhale: boolean;
}

export interface BookmapColumn {
  barIndex: number;
  time: number;
  bucketStep: number;
  cells: HeatmapCell[];
  whaleThresholdUsd: number;
}

export interface BookmapState {
  symbol: MarketSymbol;
  bucketStep: number;
  columns: BookmapColumn[];
  bubbles: TradeBubble[];
  spoofPulls: SpoofPullEvent[];
  whaleWallCount: number;
  activeWhaleBids: { price: number; depthUsd: number }[];
  activeWhaleAsks: { price: number; depthUsd: number }[];
  seenTapeIds: string[];
}

export interface ChartLayerToggles {
  heatmap: boolean;
  bubbles: boolean;
  candles: boolean;
}

export interface ChartViewport {
  visibleBars: number; // clamped 24..160
  rightOffsetBars: number; // 0 = snapped to live right edge
}

export type DrawingTool =
  | 'pointer'
  | 'trendline'
  | 'hline'
  | 'fibonacci'
  | 'rr-long'
  | 'rr-short';

export interface TrendlineDrawing {
  id: string;
  type: 'trendline';
  startBar: number;
  startPrice: number;
  endBar: number;
  endPrice: number;
}

export interface HLineDrawing {
  id: string;
  type: 'hline';
  price: number;
  label?: string;
}

export interface FibonacciDrawing {
  id: string;
  type: 'fibonacci';
  startBar: number;
  startPrice: number;
  endBar: number;
  endPrice: number;
}

export interface RiskRewardDrawing {
  id: string;
  type: 'rr-box';
  side: 'long' | 'short';
  startBar: number;
  endBar: number;
  entryPrice: number;
  takeProfitPrice: number;
  stopLossPrice: number;
  qty: number;
  leverage: number;
}

export type ChartDrawing =
  | TrendlineDrawing
  | HLineDrawing
  | FibonacciDrawing
  | RiskRewardDrawing;

export interface FibonacciLevelSpec {
  ratio: number;
  label: string;
  price: number;
  strokeColor: string;
  fillColor: string;
}

export interface RiskRewardMetrics {
  rewardUsd: number;
  riskUsd: number;
  rewardPct: number;
  riskPct: number;
  rrRatio: number;
  isValid: boolean;
  summaryLabel: string;
}

export type BattleActorId = 'human' | 'mm-alpha' | 'apex-momentum';

export type BattleMode = 'sprint-60s' | 'continuous';

export interface BattleExecutionMarker {
  id: string;
  actor: BattleActorId;
  barIndex: number;
  time: number;
  side: OrderSide;
  price: number;
  qty: number;
  realizedPnlUsd: number;
  reason: string;
}

export interface BattleBotAccount {
  id: Exclude<BattleActorId, 'human'>;
  name: string;
  role: string;
  color: string;
  initialEquityUsd: number;
  cashUsd: number;
  positionQty: number; // >0 long, <0 short, 0 flat
  avgEntryPrice: number;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number;
  equityUsd: number;
  pnlUsd: number;
  pnlPct: number;
  tradesCount: number;
  winningTrades: number;
  closingTrades: number;
  winRatePct: number;
  totalFeesUsd: number;
  lastSignal: string;
  equityCurve: number[];
}

export interface AlgoBattleState {
  active: boolean;
  mode: BattleMode;
  symbol: MarketSymbol;
  startedAt: number;
  elapsedSec: number;
  durationSec: number;
  finished: boolean;
  tickCount: number;
  humanBaselineEquityUsd: number;
  humanEquityCurve: number[];
  humanTrades: number;
  humanWinningTrades: number;
  humanClosingTrades: number;
  bots: {
    'mm-alpha': BattleBotAccount;
    'apex-momentum': BattleBotAccount;
  };
  markers: BattleExecutionMarker[];
}

export interface BattleLeaderboardEntry {
  rank: 1 | 2 | 3;
  actor: BattleActorId;
  name: string;
  role: string;
  color: string;
  pnlUsd: number;
  pnlPct: number;
  tradesCount: number;
  winRatePct: number;
  positionLabel: string;
  lastSignal: string;
  equityCurve: number[];
}
