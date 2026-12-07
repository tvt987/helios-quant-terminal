import React, { startTransition, useDeferredValue, useMemo, useState } from 'react';
import {
  CRISIS_SCENARIOS,
  DEFAULT_MC_PATHS,
  DEFAULT_MC_SEED,
  DEFAULT_RISK_WEIGHTS,
  RISK_INSTRUMENTS,
  RISK_INSTRUMENT_IDS,
  SABR_MONEYNESS_PCTS,
  buildSabrSmileSurface,
  computeRiskVarEngine,
} from '../engines/riskVarEngine';
import type { Translations } from '../i18n/translations';
import type {
  CrisisScenarioId,
  HoldingHorizonDays,
  Locale,
  RiskInstrumentId,
  VarHistogramBin,
} from '../types/quant';
import {
  BoltIcon,
  CheckIcon,
  RefreshIcon,
  ShieldRiskIcon,
  VarVolatilityIcon,
} from './Icons';

interface RiskVarVolatilityLabProps {
  locale: Locale;
  t: Translations;
}

const PORTFOLIO_PRESETS: readonly {
  id: string;
  labelEn: string;
  labelVi: string;
  leverage: number;
  weights: Record<RiskInstrumentId, number>;
}[] = [
  {
    id: 'balanced',
    labelEn: 'Multi-Asset Desk',
    labelVi: 'Đa Tài Sản Chuẩn',
    leverage: 2.5,
    weights: { ...DEFAULT_RISK_WEIGHTS },
  },
  {
    id: 'crypto-aggro',
    labelEn: 'Crypto High-Beta (4x)',
    labelVi: 'Crypto Rủi Ro Cao (4x)',
    leverage: 4.0,
    weights: {
      'BTC-PERP': 42,
      'ETH-PERP': 28,
      VN30F1M: 10,
      'XAU-USD': 5,
      'NVDA-EQ': 15,
    },
  },
  {
    id: 'gold-shield',
    labelEn: 'Gold Safe-Haven',
    labelVi: 'Phòng Thủ Vàng',
    leverage: 1.5,
    weights: {
      'BTC-PERP': 10,
      'ETH-PERP': 5,
      VN30F1M: 25,
      'XAU-USD': 40,
      'NVDA-EQ': 20,
    },
  },
];

const SABR_REGIMES: readonly {
  id: string;
  labelEn: string;
  labelVi: string;
  atmVolPct: number;
  skew: number;
  convexity: number;
}[] = [
  {
    id: 'equity-smirk',
    labelEn: 'Put Skew Smirk',
    labelVi: 'Lệch Put (Equity)',
    atmVolPct: 45,
    skew: -0.35,
    convexity: 0.55,
  },
  {
    id: 'crypto-smile',
    labelEn: 'Fat-Tail Convex Smile',
    labelVi: 'Nụ Cười Đuôi Dày',
    atmVolPct: 68,
    skew: -0.15,
    convexity: 0.95,
  },
  {
    id: 'gold-call-skew',
    labelEn: 'Upside Call Skew',
    labelVi: 'Lệch Call (Vàng)',
    atmVolPct: 24,
    skew: 0.35,
    convexity: 0.45,
  },
];

function fmtUsdCompact(value: number, showSign = false): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : showSign && value > 0 ? '+' : '';
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  }
  if (abs >= 1_000) {
    return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  }
  return `${sign}$${abs.toFixed(0)}`;
}

function fmtUsdExact(value: number, showSign = false): string {
  const sign = value < 0 ? '-' : showSign && value > 0 ? '+' : '';
  return `${sign}$${Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

export const RiskVarVolatilityLab: React.FC<RiskVarVolatilityLabProps> = ({
  locale,
  t,
}) => {
  const [weights, setWeights] = useState<Record<RiskInstrumentId, number>>({
    ...DEFAULT_RISK_WEIGHTS,
  });
  const [portfolioNotionalUsd, setPortfolioNotionalUsd] = useState<number>(2_500_000);
  const [horizonDays, setHorizonDays] = useState<HoldingHorizonDays>(1);
  const [leverage, setLeverage] = useState<number>(2.5);
  const [scenarioId, setScenarioId] = useState<CrisisScenarioId>('gfc-2008');
  const [hoveredBinIdx, setHoveredBinIdx] = useState<number | null>(null);
  const [hedgeAppliedNote, setHedgeAppliedNote] = useState<string | null>(null);

  // SABR Implied Volatility Smile Controls
  const [atmVolPct, setAtmVolPct] = useState<number>(45);
  const [sabrSkew, setSabrSkew] = useState<number>(-0.35);
  const [sabrConvexity, setSabrConvexity] = useState<number>(0.55);
  const [selectedStrikePct, setSelectedStrikePct] = useState<number>(90);

  const deferredWeights = useDeferredValue(weights);
  const deferredNotional = useDeferredValue(portfolioNotionalUsd);
  const deferredHorizon = useDeferredValue(horizonDays);
  const deferredLeverage = useDeferredValue(leverage);
  const deferredScenario = useDeferredValue(scenarioId);
  const deferredAtmVol = useDeferredValue(atmVolPct);
  const deferredSabrSkew = useDeferredValue(sabrSkew);
  const deferredSabrConvexity = useDeferredValue(sabrConvexity);

  const varResult = useMemo(
    () =>
      computeRiskVarEngine({
        weights: deferredWeights,
        portfolioNotionalUsd: deferredNotional,
        horizonDays: deferredHorizon,
        leverage: deferredLeverage,
        scenarioId: deferredScenario,
        numPaths: DEFAULT_MC_PATHS,
        seed: DEFAULT_MC_SEED,
      }),
    [deferredWeights, deferredNotional, deferredHorizon, deferredLeverage, deferredScenario],
  );

  const sabrSurface = useMemo(
    () =>
      buildSabrSmileSurface({
        atmVol: deferredAtmVol / 100,
        skew: deferredSabrSkew,
        convexity: deferredSabrConvexity,
      }),
    [deferredAtmVol, deferredSabrSkew, deferredSabrConvexity],
  );

  const handleWeightChange = (id: RiskInstrumentId, rawVal: number) => {
    setHedgeAppliedNote(null);
    setWeights((prev) => ({
      ...prev,
      [id]: Math.max(0, Math.min(100, rawVal)),
    }));
  };

  const handleApplyHedge = () => {
    const rec = varResult.autoDeleverageHedge;
    setWeights({ ...rec.recommendedWeightsPct });
    setLeverage(rec.recommendedLeverage);
    setHedgeAppliedNote(
      locale === 'vi'
        ? `Đã áp dụng hạ đòn bẩy ${rec.recommendedLeverage.toFixed(2)}x và xoay ${rec.recommendedWeightsPct['XAU-USD']}% XAU-USD phòng thủ.`
        : `Applied ${rec.recommendedLeverage.toFixed(2)}x deleverage & rotated ${rec.recommendedWeightsPct['XAU-USD']}% into XAU-USD defensive hedge.`,
    );
  };

  const handleResetDefaults = () => {
    setWeights({ ...DEFAULT_RISK_WEIGHTS });
    setPortfolioNotionalUsd(2_500_000);
    setHorizonDays(1);
    setLeverage(2.5);
    setScenarioId('gfc-2008');
    setHedgeAppliedNote(null);
  };

  // --- Histogram SVG Geometry ---
  const histW = 680;
  const histH = 228;
  const histPad = { top: 28, right: 16, bottom: 32, left: 44 };
  const histPlotW = histW - histPad.left - histPad.right;
  const histPlotH = histH - histPad.top - histPad.bottom;

  const histMinPnl = varResult.histogram[0]?.minPnlUsd ?? -1;
  const histMaxPnl =
    varResult.histogram[varResult.histogram.length - 1]?.maxPnlUsd ?? 1;
  const histSpan = Math.max(1, histMaxPnl - histMinPnl);
  const histMaxCount = Math.max(
    1,
    ...varResult.histogram.map((b) => b.count),
  );

  const mapHistX = (pnlUsd: number): number =>
    histPad.left +
    Math.max(0, Math.min(1, (pnlUsd - histMinPnl) / histSpan)) * histPlotW;

  const xVar95 = mapHistX(-varResult.mcVar95Usd);
  const xVar99 = mapHistX(-varResult.mcVar99Usd);
  const xCvar99 = mapHistX(-varResult.mcCvar99Usd);
  const xZero = mapHistX(0);

  const hoveredBin: VarHistogramBin | null =
    hoveredBinIdx !== null &&
    hoveredBinIdx >= 0 &&
    hoveredBinIdx < varResult.histogram.length
      ? varResult.histogram[hoveredBinIdx]
      : null;

  // --- SABR Smile SVG Geometry ---
  const smileW = 720;
  const smileH = 270;
  const smilePad = { top: 24, right: 24, bottom: 36, left: 52 };
  const smilePlotW = smileW - smilePad.left - smilePad.right;
  const smilePlotH = smileH - smilePad.top - smilePad.bottom;

  const allIvValues = sabrSurface.flatMap((c) =>
    c.points.map((p) => p.impliedVolPct),
  );
  const ivMinRaw = Math.min(...allIvValues);
  const ivMaxRaw = Math.max(...allIvValues);
  const ivMin = Math.max(0, Math.floor((ivMinRaw - 3) / 5) * 5);
  const ivMax = Math.ceil((ivMaxRaw + 3) / 5) * 5;
  const ivSpan = Math.max(5, ivMax - ivMin);

  const mapSmileX = (mPct: number): number =>
    smilePad.left + ((mPct - 75) / 50) * smilePlotW;
  const mapSmileY = (ivPctVal: number): number =>
    smilePad.top + (1 - (ivPctVal - ivMin) / ivSpan) * smilePlotH;

  const selectedStrikeIndex = Math.max(
    0,
    SABR_MONEYNESS_PCTS.findIndex((m) => m === selectedStrikePct),
  );
  const selectedStrikeData = sabrSurface.map((curve) => ({
    label: curve.label,
    tenorDays: curve.tenorDays,
    accentColor: curve.accentColor,
    ivPct: curve.points[selectedStrikeIndex]?.impliedVolPct ?? curve.atmVolPct,
    atmVolPct: curve.atmVolPct,
  }));
  const termSlope180v7 =
    (selectedStrikeData[3]?.ivPct ?? 0) - (selectedStrikeData[0]?.ivPct ?? 0);

  const activePresetMeta =
    CRISIS_SCENARIOS.find((s) => s.id === scenarioId) ?? CRISIS_SCENARIOS[0];
  const activeCrisis = varResult.activeCrisis;
  const isBreach = activeCrisis.verdict === 'LIQUIDATION BREACH';

  const bufferColor =
    varResult.marginCallBufferPct >= 20
      ? 'var(--bid-color)'
      : varResult.marginCallBufferPct >= 0
        ? 'var(--accent-amber)'
        : 'var(--ask-color)';

  return (
    <div
      className="flex flex-col gap-3 min-w-0"
      data-testid="risk-var-vol-lab"
    >
      {/* Top Studio Header */}
      <div className="panel-card rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
            style={{
              backgroundColor: 'var(--ask-soft)',
              color: 'var(--ask-color)',
            }}
          >
            <VarVolatilityIcon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-base sm:text-lg font-bold tracking-tight">
              {t.varVolTitle}
            </h1>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {t.varVolSubtitle}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-[11px]">
          <span
            className="px-2 py-1 rounded border"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--accent-cyan)',
            }}
          >
            MC {varResult.numPaths.toLocaleString('en-US')} PATHS · CHOLESKY 5×5
          </span>
          <span
            className="px-2 py-1 rounded border"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--accent-amber)',
            }}
          >
            {horizonDays}D · {leverage.toFixed(2)}x LEV
          </span>
          <span
            className="px-2 py-1 rounded border"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-canvas)',
              color: 'var(--text-secondary)',
            }}
          >
            {varResult.executionTimeMs.toFixed(2)}ms
          </span>
        </div>
      </div>

      {/* SECTION 1: Portfolio Allocation Controls + KPI Strip + P&L Loss Histogram */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        {/* Left: Portfolio Controls (5 cols) */}
        <section className="lg:col-span-5 panel-card rounded-lg p-3.5 flex flex-col gap-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-xs font-bold uppercase tracking-wider">
                {locale === 'vi'
                  ? 'Cấu Hình Danh Mục & Ký Quỹ Tổ Chức'
                  : 'Portfolio Allocation & Margin Controls'}
              </h2>
              <p
                className="text-[11px]"
                style={{ color: 'var(--text-muted)' }}
              >
                {locale === 'vi'
                  ? 'Tự động chuẩn hóa tỷ trọng 100% trên 5 tài sản tương quan Cholesky'
                  : 'Auto-normalized 100% weights across 5 Cholesky-correlated instruments'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-mono-num font-bold cursor-pointer hover:brightness-110"
              style={{
                borderColor: 'var(--border-strong)',
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-secondary)',
              }}
            >
              <RefreshIcon className="w-3 h-3" />
              Reset
            </button>
          </div>

          {/* Quick Portfolio Presets */}
          <div className="grid grid-cols-3 gap-1.5">
            {PORTFOLIO_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`portfolio-preset-${preset.id}`}
                onClick={() => {
                  startTransition(() => {
                    setWeights({ ...preset.weights });
                    setLeverage(preset.leverage);
                    setHedgeAppliedNote(null);
                  });
                }}
                className="px-2 py-1.5 rounded border text-[10px] font-semibold text-center cursor-pointer transition-colors"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                {locale === 'vi' ? preset.labelVi : preset.labelEn}
              </button>
            ))}
          </div>

          {/* Notional + Horizon + Leverage */}
          <div
            className="rounded-md border p-2.5 flex flex-col gap-2.5"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-canvas)',
            }}
          >
            {/* Portfolio Notional Slider */}
            <div>
              <div className="flex items-center justify-between text-[11px] font-mono-num mb-1">
                <span style={{ color: 'var(--text-secondary)' }}>
                  {locale === 'vi' ? 'Vốn Danh Mục (Equity)' : 'Portfolio Notional'}
                </span>
                <strong style={{ color: 'var(--text-primary)' }}>
                  {fmtUsdExact(portfolioNotionalUsd)}
                </strong>
              </div>
              <input
                type="range"
                data-testid="var-notional-slider"
                min={100_000}
                max={10_000_000}
                step={100_000}
                value={portfolioNotionalUsd}
                onChange={(e) => setPortfolioNotionalUsd(Number(e.target.value))}
                className="w-full accent-amber-500 cursor-pointer"
                aria-label="Portfolio Notional USD"
              />
              <div
                className="flex justify-between text-[9px] font-mono-num"
                style={{ color: 'var(--text-muted)' }}
              >
                <span>$100K</span>
                <span>$2.5M</span>
                <span>$5.0M</span>
                <span>$10.0M</span>
              </div>
            </div>

            {/* Holding Horizon & Leverage Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
              <div>
                <span
                  className="block text-[10px] font-mono-num uppercase mb-1"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {locale === 'vi' ? 'Kỳ Hạn Nắm Giữ' : 'Holding Horizon'}
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {([1, 5, 10] as const).map((h) => {
                    const active = horizonDays === h;
                    return (
                      <button
                        key={h}
                        type="button"
                        data-testid={`var-horizon-${h}`}
                        onClick={() => startTransition(() => setHorizonDays(h))}
                        className="py-1 rounded border text-[11px] font-mono-num font-bold cursor-pointer"
                        style={{
                          borderColor: active
                            ? 'var(--accent-cyan)'
                            : 'var(--border-hairline)',
                          backgroundColor: active
                            ? 'var(--bg-elevated)'
                            : 'var(--bg-surface)',
                          color: active
                            ? 'var(--accent-cyan)'
                            : 'var(--text-secondary)',
                        }}
                      >
                        {h}d
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-[10px] font-mono-num mb-1">
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {locale === 'vi' ? 'Đòn Bẩy' : 'Leverage'}
                  </span>
                  <strong style={{ color: 'var(--accent-amber)' }}>
                    {leverage.toFixed(2)}x ({fmtUsdCompact(varResult.grossExposureUsd)})
                  </strong>
                </div>
                <input
                  type="range"
                  data-testid="var-leverage-slider"
                  min={1.0}
                  max={5.0}
                  step={0.25}
                  value={leverage}
                  onChange={(e) => {
                    setLeverage(Number(e.target.value));
                    setHedgeAppliedNote(null);
                  }}
                  className="w-full accent-amber-500 cursor-pointer"
                  aria-label="Portfolio Leverage"
                />
              </div>
            </div>
          </div>

          {/* 5 Instrument Allocation Sliders */}
          <div className="flex flex-col gap-2">
            {RISK_INSTRUMENTS.map((inst) => {
              const normPct = varResult.normalizedWeights[inst.symbol] * 100;
              const grossLeg = varResult.grossExposureUsd * varResult.normalizedWeights[inst.symbol];
              return (
                <div
                  key={inst.symbol}
                  className="rounded-md border px-2.5 py-2"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono-num mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: inst.accentColor }}
                      />
                      <strong style={{ color: 'var(--text-primary)' }}>
                        {inst.symbol}
                      </strong>
                      <span
                        className="text-[10px] truncate"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        σ {(inst.annualVol * 100).toFixed(1)}%
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className="text-[10px]"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {fmtUsdCompact(grossLeg)}
                      </span>
                      <strong
                        className="w-11 text-right"
                        style={{ color: inst.accentColor }}
                      >
                        {normPct.toFixed(1)}%
                      </strong>
                    </div>
                  </div>
                  <input
                    type="range"
                    data-testid={`weight-slider-${inst.symbol}`}
                    min={0}
                    max={100}
                    step={1}
                    value={weights[inst.symbol]}
                    onChange={(e) =>
                      handleWeightChange(inst.symbol, Number(e.target.value))
                    }
                    className="w-full accent-cyan-400 cursor-pointer"
                    aria-label={`${inst.symbol} portfolio weight`}
                  />
                </div>
              );
            })}
          </div>
        </section>

        {/* Right: 6 VaR/CVaR KPI Cards + P&L Loss Distribution Histogram SVG (7 cols) */}
        <section className="lg:col-span-7 flex flex-col gap-3 min-w-0">
          {/* 6 KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div
              className="panel-card rounded-lg p-2.5 font-mono-num"
              data-testid="kpi-mc-var-95"
            >
              <div
                className="text-[10px] uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                {horizonDays}D 95% VaR (MC)
              </div>
              <div
                className="text-base sm:text-lg font-bold mt-0.5"
                style={{ color: 'var(--accent-amber)' }}
              >
                -{fmtUsdCompact(varResult.mcVar95Usd)}
              </div>
              <div
                className="text-[10px] mt-0.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                {varResult.mcVar95Pct.toFixed(2)}% Eq · Param{' '}
                {varResult.parametricVar95Pct.toFixed(2)}%
              </div>
            </div>

            <div
              className="panel-card rounded-lg p-2.5 font-mono-num"
              data-testid="kpi-mc-var-99"
            >
              <div
                className="text-[10px] uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                {horizonDays}D 99% VaR (MC)
              </div>
              <div
                className="text-base sm:text-lg font-bold mt-0.5"
                style={{ color: '#fb7185' }}
              >
                -{fmtUsdCompact(varResult.mcVar99Usd)}
              </div>
              <div
                className="text-[10px] mt-0.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                {varResult.mcVar99Pct.toFixed(2)}% Eq · Param{' '}
                {varResult.parametricVar99Pct.toFixed(2)}%
              </div>
            </div>

            <div
              className="panel-card rounded-lg p-2.5 font-mono-num"
              data-testid="kpi-mc-cvar-99"
              style={{ borderColor: 'rgba(244, 63, 94, 0.45)' }}
            >
              <div
                className="text-[10px] uppercase tracking-wider"
                style={{ color: 'var(--ask-color)' }}
              >
                {horizonDays}D 99% CVaR (ES)
              </div>
              <div
                className="text-base sm:text-lg font-bold mt-0.5"
                style={{ color: 'var(--ask-color)' }}
              >
                -{fmtUsdCompact(varResult.mcCvar99Usd)}
              </div>
              <div
                className="text-[10px] mt-0.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                {varResult.mcCvar99Pct.toFixed(2)}% Eq · Param{' '}
                {varResult.parametricCvar99Pct.toFixed(2)}%
              </div>
            </div>

            <div
              className="panel-card rounded-lg p-2.5 font-mono-num"
              data-testid="kpi-margin-buffer"
            >
              <div
                className="text-[10px] uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                Margin Call Buffer
              </div>
              <div
                className="text-base sm:text-lg font-bold mt-0.5"
                style={{ color: bufferColor }}
              >
                {varResult.marginCallBufferPct >= 0 ? '+' : ''}
                {varResult.marginCallBufferPct.toFixed(1)}%
              </div>
              <div
                className="text-[10px] mt-0.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                Maint. Margin {fmtUsdCompact(varResult.maintenanceMarginUsd)}
              </div>
            </div>

            <div className="panel-card rounded-lg p-2.5 font-mono-num">
              <div
                className="text-[10px] uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                Diversification Gain
              </div>
              <div
                className="text-base sm:text-lg font-bold mt-0.5"
                style={{ color: 'var(--bid-color)' }}
              >
                +{fmtUsdCompact(varResult.diversificationBenefitUsd)}
              </div>
              <div
                className="text-[10px] mt-0.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                -{varResult.diversificationBenefitPct.toFixed(1)}% vs Standalone
              </div>
            </div>

            <div className="panel-card rounded-lg p-2.5 font-mono-num">
              <div
                className="text-[10px] uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                Portfolio Vol ({horizonDays}D)
              </div>
              <div
                className="text-base sm:text-lg font-bold mt-0.5"
                style={{ color: 'var(--accent-cyan)' }}
              >
                {varResult.portfolioHorizonVolPct.toFixed(2)}%
              </div>
              <div
                className="text-[10px] mt-0.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                1D Unlevered σ {varResult.portfolioDailyVolPct.toFixed(2)}%
              </div>
            </div>
          </div>

          {/* Inline SVG P&L Loss Distribution Histogram */}
          <div className="panel-card rounded-lg p-3.5 flex flex-col gap-2 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-xs font-bold uppercase tracking-wider">
                  {locale === 'vi'
                    ? 'Phân Phối Lãi/Lỗ Monte Carlo (1.000 Kịch Bản) & Đuôi CVaR 99%'
                    : 'Monte Carlo P&L Loss Distribution (1,000 Paths) & CVaR 99% Tail'}
                </h2>
                <p
                  className="text-[11px] font-mono-num"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {hoveredBin
                    ? `Bin ${fmtUsdCompact(hoveredBin.minPnlUsd, true)} to ${fmtUsdCompact(hoveredBin.maxPnlUsd, true)} · ${hoveredBin.count} paths (${hoveredBin.densityPct.toFixed(1)}%)`
                    : locale === 'vi'
                      ? 'Di chuột vào từng cột phân phối để xem xác suất kịch bản'
                      : 'Hover or click any histogram bar to inspect P&L bin density'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono-num">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-rose-500/80 inline-block" />
                  CVaR 99% Tail
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-amber-500/80 inline-block" />
                  VaR 95%–99%
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/75 inline-block" />
                  Positive P&amp;L
                </span>
              </div>
            </div>

            <div className="w-full overflow-hidden">
              <svg
                viewBox={`0 0 ${histW} ${histH}`}
                className="w-full h-auto block"
                role="img"
                aria-label="Monte Carlo P&L Loss Distribution Histogram with VaR 95%, VaR 99%, and CVaR 99% markers"
                data-testid="var-pnl-histogram-svg"
                onMouseLeave={() => setHoveredBinIdx(null)}
              >
                {/* Crimson shaded CVaR 99% tail region */}
                <rect
                  x={histPad.left}
                  y={histPad.top}
                  width={Math.max(2, xVar99 - histPad.left)}
                  height={histPlotH}
                  fill="rgba(244, 63, 94, 0.12)"
                />

                {/* Horizontal Gridlines */}
                {[0.25, 0.5, 0.75, 1].map((frac) => {
                  const y = histPad.top + (1 - frac) * histPlotH;
                  return (
                    <g key={frac}>
                      <line
                        x1={histPad.left}
                        y1={y}
                        x2={histW - histPad.right}
                        y2={y}
                        stroke="var(--chart-grid)"
                        strokeWidth={1}
                      />
                      <text
                        x={histPad.left - 6}
                        y={y + 3}
                        textAnchor="end"
                        fill="var(--chart-axis)"
                        fontSize={9}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {Math.round(histMaxCount * frac)}
                      </text>
                    </g>
                  );
                })}

                {/* Histogram Bars */}
                {varResult.histogram.map((bin) => {
                  const barSlotW = histPlotW / varResult.histogram.length;
                  const bx = histPad.left + bin.binIndex * barSlotW + 1;
                  const bw = Math.max(2, barSlotW - 2);
                  const bh = (bin.count / histMaxCount) * histPlotH;
                  const by = histPad.top + histPlotH - bh;
                  const isHovered = hoveredBinIdx === bin.binIndex;

                  let fill = 'rgba(34, 211, 238, 0.52)';
                  if (bin.isCvarTail) {
                    fill = isHovered
                      ? 'rgba(244, 63, 94, 0.98)'
                      : 'rgba(244, 63, 94, 0.82)';
                  } else if (bin.isVar95Tail) {
                    fill = isHovered
                      ? 'rgba(245, 158, 11, 0.98)'
                      : 'rgba(245, 158, 11, 0.75)';
                  } else if (bin.midPnlUsd >= 0) {
                    fill = isHovered
                      ? 'rgba(16, 185, 129, 0.95)'
                      : 'rgba(16, 185, 129, 0.65)';
                  } else if (isHovered) {
                    fill = 'rgba(34, 211, 238, 0.92)';
                  }

                  return (
                    <rect
                      key={bin.binIndex}
                      x={bx}
                      y={by}
                      width={bw}
                      height={Math.max(1, bh)}
                      rx={1.5}
                      fill={fill}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredBinIdx(bin.binIndex)}
                      onClick={() => setHoveredBinIdx(bin.binIndex)}
                    />
                  );
                })}

                {/* Zero PnL reference line */}
                <line
                  x1={xZero}
                  y1={histPad.top}
                  x2={xZero}
                  y2={histPad.top + histPlotH}
                  stroke="var(--border-strong)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                <text
                  x={xZero}
                  y={histH - 8}
                  textAnchor="middle"
                  fill="var(--chart-axis)"
                  fontSize={9}
                  fontFamily="JetBrains Mono, monospace"
                >
                  $0
                </text>

                {/* VaR 95% Vertical Dashed Marker */}
                <line
                  x1={xVar95}
                  y1={histPad.top - 4}
                  x2={xVar95}
                  y2={histPad.top + histPlotH}
                  stroke="#f59e0b"
                  strokeWidth={1.6}
                  strokeDasharray="4 3"
                />
                <text
                  x={Math.min(histW - 44, xVar95 + 4)}
                  y={histPad.top + 10}
                  textAnchor="start"
                  fill="#f59e0b"
                  fontSize={9.5}
                  fontWeight={700}
                  fontFamily="JetBrains Mono, monospace"
                >
                  VaR 95%
                </text>

                {/* VaR 99% Vertical Dashed Marker */}
                <line
                  x1={xVar99}
                  y1={histPad.top - 12}
                  x2={xVar99}
                  y2={histPad.top + histPlotH}
                  stroke="#fb7185"
                  strokeWidth={1.8}
                  strokeDasharray="4 3"
                />
                <text
                  x={Math.max(histPad.left + 26, xVar99)}
                  y={histPad.top - 14}
                  textAnchor="middle"
                  fill="#fb7185"
                  fontSize={9.5}
                  fontWeight={700}
                  fontFamily="JetBrains Mono, monospace"
                >
                  VaR 99%
                </text>

                {/* CVaR 99% Expected Shortfall Marker */}
                <line
                  x1={xCvar99}
                  y1={histPad.top}
                  x2={xCvar99}
                  y2={histPad.top + histPlotH}
                  stroke="#f43f5e"
                  strokeWidth={2}
                  strokeDasharray="2 2"
                />
                <text
                  x={Math.max(histPad.left + 28, xCvar99 - 2)}
                  y={histPad.top + 22}
                  textAnchor="middle"
                  fill="#f43f5e"
                  fontSize={9.5}
                  fontWeight={700}
                  fontFamily="JetBrains Mono, monospace"
                >
                  CVaR 99%
                </text>

                {/* X-Axis Endpoint Labels */}
                <text
                  x={histPad.left}
                  y={histH - 8}
                  textAnchor="start"
                  fill="var(--ask-color)"
                  fontSize={9}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {fmtUsdCompact(histMinPnl, true)}
                </text>
                <text
                  x={histW - histPad.right}
                  y={histH - 8}
                  textAnchor="end"
                  fill="var(--bid-color)"
                  fontSize={9}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {fmtUsdCompact(histMaxPnl, true)}
                </text>

                {/* Baseline */}
                <line
                  x1={histPad.left}
                  y1={histPad.top + histPlotH}
                  x2={histW - histPad.right}
                  y2={histPad.top + histPlotH}
                  stroke="var(--border-strong)"
                  strokeWidth={1}
                />
              </svg>
            </div>
          </div>
        </section>
      </div>

      {/* SECTION 2: 4 Historical Crisis Stress Replay Presets + Auto-Deleverage Hedge */}
      <section className="panel-card rounded-lg p-3.5 flex flex-col gap-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldRiskIcon className="w-4 h-4 text-rose-400" />
            <div>
              <h2 className="font-display text-xs sm:text-sm font-bold uppercase tracking-wider">
                {locale === 'vi'
                  ? '4 Kịch Bản Khủng Hoảng Lịch Sử & Tự Động Hạ Đòn Bẩy Phòng Vệ'
                  : '4 Historical Crisis Stress Replay Presets & Auto-Deleverage Hedge'}
              </h2>
              <p
                className="text-[11px]"
                style={{ color: 'var(--text-secondary)' }}
              >
                {locale === 'vi'
                  ? 'Kiểm thử thanh khoản ký quỹ tức thời và đề xuất cân bằng lại tỷ trọng Vàng + giảm đòn bẩy 1 chạm'
                  : 'Instant margin survival verdict against 4 systemic crises with 1-click Auto-Deleverage Hedge optimizer'}
              </p>
            </div>
          </div>

          <span
            data-testid="crisis-verdict-badge"
            className="px-2.5 py-1 rounded border text-[11px] font-mono-num font-bold"
            style={{
              borderColor: isBreach ? 'var(--ask-color)' : 'var(--bid-color)',
              backgroundColor: isBreach ? 'var(--ask-soft)' : 'var(--bid-soft)',
              color: isBreach ? 'var(--ask-color)' : 'var(--bid-color)',
            }}
          >
            {activeCrisis.verdict}
          </span>
        </div>

        {/* 4 Crisis Preset Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {varResult.allCrises.map((crisis) => {
            const selected = crisis.scenarioId === scenarioId;
            const breach = crisis.verdict === 'LIQUIDATION BREACH';
            return (
              <button
                key={crisis.scenarioId}
                type="button"
                data-testid={`crisis-preset-${crisis.scenarioId}`}
                onClick={() => {
                  setScenarioId(crisis.scenarioId);
                  setHedgeAppliedNote(null);
                }}
                className="rounded-lg border p-3 text-left transition-all cursor-pointer flex flex-col justify-between gap-2"
                style={{
                  borderColor: selected
                    ? breach
                      ? 'var(--ask-color)'
                      : 'var(--bid-color)'
                    : 'var(--border-hairline)',
                  backgroundColor: selected
                    ? 'var(--bg-elevated)'
                    : 'var(--bg-subtle)',
                }}
              >
                <div>
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className="text-[10px] font-mono-num font-bold uppercase px-1.5 py-0.5 rounded"
                      style={{
                        backgroundColor: breach
                          ? 'var(--ask-soft)'
                          : 'var(--bid-soft)',
                        color: breach ? 'var(--ask-color)' : 'var(--bid-color)',
                      }}
                    >
                      {crisis.verdict}
                    </span>
                    <span
                      className="text-[10px] font-mono-num"
                      style={{ color: 'var(--accent-amber)' }}
                    >
                      {crisis.subtitle}
                    </span>
                  </div>
                  <div
                    className="text-xs font-bold mt-1.5"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {locale === 'vi' ? crisis.nameVi : crisis.nameEn}
                  </div>
                </div>

                <div className="flex items-baseline justify-between font-mono-num pt-1 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
                  <span
                    className="text-sm font-bold"
                    style={{
                      color:
                        crisis.pnlDrawdownUsd >= 0
                          ? 'var(--bid-color)'
                          : 'var(--ask-color)',
                    }}
                  >
                    {fmtUsdCompact(crisis.pnlDrawdownUsd, true)}
                  </span>
                  <span
                    className="text-[11px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {crisis.leveragedReturnPct >= 0 ? '+' : ''}
                    {crisis.leveragedReturnPct.toFixed(1)}%
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Active Crisis Breakdown + 1-Click Auto-Deleverage Recommendation */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Asset-Level Crisis Impact Breakdown (7 cols) */}
          <div
            className="lg:col-span-7 rounded-lg border p-3 flex flex-col gap-2.5"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-canvas)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold">
                  {locale === 'vi'
                    ? activePresetMeta.nameVi
                    : activePresetMeta.nameEn}
                </div>
                <div
                  className="text-[11px]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {locale === 'vi'
                    ? activePresetMeta.descriptionVi
                    : activePresetMeta.descriptionEn}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 font-mono-num text-[11px]">
              <div
                className="rounded border p-2"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                <span
                  className="block text-[9px] uppercase"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Stress P&amp;L
                </span>
                <strong
                  style={{
                    color:
                      activeCrisis.pnlDrawdownUsd >= 0
                        ? 'var(--bid-color)'
                        : 'var(--ask-color)',
                  }}
                >
                  {fmtUsdExact(activeCrisis.pnlDrawdownUsd, true)}
                </strong>
              </div>
              <div
                className="rounded border p-2"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                <span
                  className="block text-[9px] uppercase"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Post-Shock Equity
                </span>
                <strong
                  style={{
                    color:
                      activeCrisis.postShockEquityUsd >
                      activeCrisis.maintenanceMarginUsd
                        ? 'var(--text-primary)'
                        : 'var(--ask-color)',
                  }}
                >
                  {fmtUsdExact(activeCrisis.postShockEquityUsd)}
                </strong>
              </div>
              <div
                className="rounded border p-2"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                <span
                  className="block text-[9px] uppercase"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Margin Surplus
                </span>
                <strong
                  style={{
                    color:
                      activeCrisis.marginSurplusUsd > 0
                        ? 'var(--bid-color)'
                        : 'var(--ask-color)',
                  }}
                >
                  {activeCrisis.marginSurplusPct >= 0 ? '+' : ''}
                  {activeCrisis.marginSurplusPct.toFixed(1)}%
                </strong>
              </div>
            </div>

            <div className="flex flex-col gap-1.5 font-mono-num text-[11px]">
              {activeCrisis.assetImpacts.map((imp) => {
                const positive = imp.leveragedPnlUsd >= 0;
                const barPct = Math.min(
                  100,
                  (Math.abs(imp.leveragedPnlUsd) /
                    Math.max(1, varResult.portfolioNotionalUsd * 0.6)) *
                    100,
                );
                return (
                  <div
                    key={imp.symbol}
                    className="grid grid-cols-12 items-center gap-2"
                  >
                    <span className="col-span-3 font-bold truncate">
                      {imp.symbol}
                    </span>
                    <span
                      className="col-span-2 text-right text-[10px]"
                      style={{
                        color: positive
                          ? 'var(--bid-color)'
                          : 'var(--ask-color)',
                      }}
                    >
                      {imp.shockPct >= 0 ? '+' : ''}
                      {imp.shockPct.toFixed(1)}%
                    </span>
                    <div
                      className="col-span-4 h-2 rounded overflow-hidden"
                      style={{ backgroundColor: 'var(--bg-elevated)' }}
                    >
                      <div
                        className="h-full rounded"
                        style={{
                          width: `${Math.max(3, barPct)}%`,
                          backgroundColor: positive
                            ? 'var(--bid-color)'
                            : 'var(--ask-color)',
                        }}
                      />
                    </div>
                    <span
                      className="col-span-3 text-right font-semibold"
                      style={{
                        color: positive
                          ? 'var(--bid-color)'
                          : 'var(--ask-color)',
                      }}
                    >
                      {fmtUsdCompact(imp.leveragedPnlUsd, true)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 1-Click Auto-Deleverage Hedge Action Card (5 cols) */}
          <div
            className="lg:col-span-5 rounded-lg border p-3 flex flex-col justify-between gap-2.5"
            style={{
              borderColor: isBreach
                ? 'rgba(245, 158, 11, 0.55)'
                : 'rgba(16, 185, 129, 0.4)',
              backgroundColor: 'var(--bg-elevated)',
            }}
          >
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-display font-bold uppercase tracking-wider">
                  <BoltIcon className="w-3.5 h-3.5 text-amber-400" />
                  {locale === 'vi'
                    ? 'Đề Xuất Tự Động Hạ Đòn Bẩy'
                    : 'Auto-Deleverage Hedge Engine'}
                </span>
                <span
                  className="text-[10px] font-mono-num font-bold px-1.5 py-0.5 rounded"
                  style={{
                    backgroundColor: 'var(--bid-soft)',
                    color: 'var(--bid-color)',
                  }}
                >
                  {varResult.autoDeleverageHedge.projectedVerdict}
                </span>
              </div>

              <p
                className="text-[11px] leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                {locale === 'vi'
                  ? varResult.autoDeleverageHedge.rationaleVi
                  : varResult.autoDeleverageHedge.rationaleEn}
              </p>

              <div className="grid grid-cols-2 gap-2 font-mono-num text-[11px]">
                <div
                  className="rounded border p-2"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-canvas)',
                  }}
                >
                  <span
                    className="block text-[9px] uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Target Leverage
                  </span>
                  <strong style={{ color: 'var(--accent-amber)' }}>
                    {varResult.autoDeleverageHedge.currentLeverage.toFixed(2)}x →{' '}
                    {varResult.autoDeleverageHedge.recommendedLeverage.toFixed(2)}x
                  </strong>
                </div>
                <div
                  className="rounded border p-2"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-canvas)',
                  }}
                >
                  <span
                    className="block text-[9px] uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Drawdown Saved
                  </span>
                  <strong style={{ color: 'var(--bid-color)' }}>
                    +{fmtUsdCompact(varResult.autoDeleverageHedge.lossReductionUsd)}
                  </strong>
                </div>
              </div>

              <div className="flex flex-wrap gap-1 font-mono-num text-[10px]">
                {RISK_INSTRUMENT_IDS.map((sym) => (
                  <span
                    key={sym}
                    className="px-1.5 py-0.5 rounded border"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-surface)',
                      color:
                        sym === 'XAU-USD'
                          ? 'var(--bid-color)'
                          : 'var(--text-secondary)',
                    }}
                  >
                    {sym}: {varResult.autoDeleverageHedge.recommendedWeightsPct[sym]}%
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                data-testid="apply-auto-deleverage-btn"
                onClick={handleApplyHedge}
                className="w-full py-2 px-3 rounded-md font-display text-xs font-bold uppercase tracking-wider cursor-pointer transition-all hover:brightness-110 inline-flex items-center justify-center gap-1.5"
                style={{
                  backgroundColor: 'var(--accent-amber)',
                  color: '#06080d',
                }}
              >
                <ShieldRiskIcon className="w-3.5 h-3.5" />
                {locale === 'vi'
                  ? 'Áp Dụng Auto-Deleverage Hedge (1 Chạm)'
                  : 'Apply 1-Click Auto-Deleverage Hedge'}
              </button>
              {hedgeAppliedNote && (
                <div
                  data-testid="hedge-applied-banner"
                  className="text-[10px] font-mono-num flex items-center gap-1"
                  style={{ color: 'var(--bid-color)' }}
                >
                  <CheckIcon className="w-3 h-3 shrink-0" />
                  <span>{hedgeAppliedNote}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3: Component VaR Attribution Table */}
      <section className="panel-card rounded-lg p-3.5 flex flex-col gap-2.5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xs sm:text-sm font-bold uppercase tracking-wider">
              {locale === 'vi'
                ? 'Phân Rã Component VaR 99% (Euler) & Đóng Góp Đuôi CVaR Theo Tài Sản'
                : 'Component VaR 99% (Euler Attribution) & Monte Carlo CVaR Tail Decomposition'}
            </h2>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {locale === 'vi'
                ? 'Tổng Component VaR bằng chính xác Parametric VaR 99% của danh mục'
                : 'Exact Euler marginal risk decomposition summing strictly to Portfolio Parametric 99% VaR'}
            </p>
          </div>
          <span
            className="text-[10px] font-mono-num px-2 py-0.5 rounded border"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-canvas)',
              color: 'var(--bid-color)',
            }}
          >
            DIVERSIFICATION BENEFIT -{varResult.diversificationBenefitPct.toFixed(1)}%
          </span>
        </div>

        <div className="w-full overflow-x-auto terminal-scroll">
          <table className="w-full text-left border-collapse font-mono-num text-[11px] min-w-[640px]">
            <thead>
              <tr
                className="border-b text-[10px] uppercase"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-muted)',
                }}
              >
                <th className="py-1.5 pr-2">Instrument</th>
                <th className="py-1.5 px-2 text-right">Weight</th>
                <th className="py-1.5 px-2 text-right">Gross Exposure</th>
                <th className="py-1.5 px-2 text-right">Ann. Vol</th>
                <th className="py-1.5 px-2 text-right">Standalone 99% VaR</th>
                <th className="py-1.5 px-2 text-right">Component 99% VaR</th>
                <th className="py-1.5 px-2">Risk Share %</th>
                <th className="py-1.5 pl-2 text-right">MC 99% CVaR Contrib</th>
              </tr>
            </thead>
            <tbody>
              {varResult.componentVar.map((row) => (
                <tr
                  key={row.symbol}
                  className="border-b"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <td className="py-2 pr-2 font-bold">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: row.accentColor }}
                      />
                      <span>{row.symbol}</span>
                    </span>
                  </td>
                  <td className="py-2 px-2 text-right">
                    {row.weightPct.toFixed(1)}%
                  </td>
                  <td className="py-2 px-2 text-right">
                    {fmtUsdCompact(row.notionalUsd)}
                  </td>
                  <td
                    className="py-2 px-2 text-right"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {row.annualVolPct.toFixed(1)}%
                  </td>
                  <td className="py-2 px-2 text-right">
                    {fmtUsdExact(row.standaloneVar99Usd)}
                  </td>
                  <td
                    className="py-2 px-2 text-right font-bold"
                    style={{ color: 'var(--accent-amber)' }}
                  >
                    {fmtUsdExact(row.componentVar99Usd)}
                  </td>
                  <td className="py-2 px-2">
                    <div className="flex items-center gap-2">
                      <div
                        className="w-20 h-2 rounded overflow-hidden"
                        style={{ backgroundColor: 'var(--bg-elevated)' }}
                      >
                        <div
                          className="h-full rounded"
                          style={{
                            width: `${Math.max(0, Math.min(100, row.componentVarSharePct))}%`,
                            backgroundColor: row.accentColor,
                          }}
                        />
                      </div>
                      <span className="w-10 text-right">
                        {row.componentVarSharePct.toFixed(1)}%
                      </span>
                    </div>
                  </td>
                  <td
                    className="py-2 pl-2 text-right font-bold"
                    style={{ color: 'var(--ask-color)' }}
                  >
                    {fmtUsdExact(row.mcCvar99ContribUsd)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr
                className="font-bold"
                style={{ backgroundColor: 'var(--bg-subtle)' }}
              >
                <td className="py-2 pr-2">TOTAL PORTFOLIO</td>
                <td className="py-2 px-2 text-right">100.0%</td>
                <td className="py-2 px-2 text-right">
                  {fmtUsdCompact(varResult.grossExposureUsd)}
                </td>
                <td className="py-2 px-2 text-right">—</td>
                <td className="py-2 px-2 text-right">
                  {fmtUsdExact(
                    varResult.parametricVar99Usd +
                      varResult.diversificationBenefitUsd,
                  )}
                </td>
                <td
                  className="py-2 px-2 text-right"
                  style={{ color: 'var(--accent-amber)' }}
                >
                  {fmtUsdExact(varResult.parametricVar99Usd)}
                </td>
                <td className="py-2 px-2 text-right">100.0%</td>
                <td
                  className="py-2 pl-2 text-right"
                  style={{ color: 'var(--ask-color)' }}
                >
                  {fmtUsdExact(varResult.mcCvar99Usd)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* SECTION 4: SABR-Inspired Implied Volatility Smile & Term-Structure SVG Visualizer */}
      <section
        className="panel-card rounded-lg p-3.5 flex flex-col gap-3 min-w-0"
        data-testid="sabr-iv-smile-section"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xs sm:text-sm font-bold uppercase tracking-wider">
              {locale === 'vi'
                ? 'Đường Cong Biến Động Ngầm Định SABR (IV Smile) & Cấu Trúc Kỳ Hạn (7D / 30D / 90D / 180D)'
                : 'SABR-Inspired Implied Volatility Smile & Multi-Tenor Term Structure (7D / 30D / 90D / 180D)'}
            </h2>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {locale === 'vi'
                ? 'Điều chỉnh biến động ATM (σ₀), độ lệch Skew (ρ) và độ lồi Convexity (ν); nhấp bất kỳ mức Strike 75%–125% để đọc cấu trúc kỳ hạn'
                : 'Interactive ATM Vol (σ₀), Skew (ρ) & Convexity (ν) surface across 75%–125% Moneyness — click any strike node to inspect term structure'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {SABR_REGIMES.map((reg) => (
              <button
                key={reg.id}
                type="button"
                data-testid={`sabr-regime-${reg.id}`}
                onClick={() => {
                  setAtmVolPct(reg.atmVolPct);
                  setSabrSkew(reg.skew);
                  setSabrConvexity(reg.convexity);
                }}
                className="px-2 py-1 rounded border text-[10px] font-mono-num font-bold cursor-pointer"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                {locale === 'vi' ? reg.labelVi : reg.labelEn}
              </button>
            ))}
          </div>
        </div>

        {/* 3 SABR Sliders */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div
            className="rounded-md border p-2.5 font-mono-num"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-canvas)',
            }}
          >
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span style={{ color: 'var(--text-secondary)' }}>
                ATM Vol (σ₀)
              </span>
              <strong style={{ color: 'var(--accent-cyan)' }}>
                {atmVolPct.toFixed(0)}%
              </strong>
            </div>
            <input
              type="range"
              data-testid="sabr-atm-slider"
              min={15}
              max={95}
              step={1}
              value={atmVolPct}
              onChange={(e) => setAtmVolPct(Number(e.target.value))}
              className="w-full accent-cyan-400 cursor-pointer"
              aria-label="SABR ATM Volatility"
            />
            <div
              className="flex justify-between text-[9px]"
              style={{ color: 'var(--text-muted)' }}
            >
              <span>15%</span>
              <span>55%</span>
              <span>95%</span>
            </div>
          </div>

          <div
            className="rounded-md border p-2.5 font-mono-num"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-canvas)',
            }}
          >
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span style={{ color: 'var(--text-secondary)' }}>Skew (ρ)</span>
              <strong
                style={{
                  color:
                    sabrSkew < 0
                      ? 'var(--ask-color)'
                      : sabrSkew > 0
                        ? 'var(--bid-color)'
                        : 'var(--text-primary)',
                }}
              >
                {sabrSkew >= 0 ? '+' : ''}
                {sabrSkew.toFixed(2)}
              </strong>
            </div>
            <input
              type="range"
              data-testid="sabr-skew-slider"
              min={-0.85}
              max={0.5}
              step={0.05}
              value={sabrSkew}
              onChange={(e) => setSabrSkew(Number(e.target.value))}
              className="w-full accent-rose-500 cursor-pointer"
              aria-label="SABR Skew Rho"
            />
            <div
              className="flex justify-between text-[9px]"
              style={{ color: 'var(--text-muted)' }}
            >
              <span>-0.85 (Put)</span>
              <span>0.00</span>
              <span>+0.50 (Call)</span>
            </div>
          </div>

          <div
            className="rounded-md border p-2.5 font-mono-num"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-canvas)',
            }}
          >
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span style={{ color: 'var(--text-secondary)' }}>
                Convexity (ν)
              </span>
              <strong style={{ color: 'var(--accent-amber)' }}>
                {sabrConvexity.toFixed(2)}
              </strong>
            </div>
            <input
              type="range"
              data-testid="sabr-convexity-slider"
              min={0.1}
              max={1.2}
              step={0.05}
              value={sabrConvexity}
              onChange={(e) => setSabrConvexity(Number(e.target.value))}
              className="w-full accent-amber-500 cursor-pointer"
              aria-label="SABR Convexity Nu"
            />
            <div
              className="flex justify-between text-[9px]"
              style={{ color: 'var(--text-muted)' }}
            >
              <span>0.10 (Flat)</span>
              <span>0.65</span>
              <span>1.20 (Steep)</span>
            </div>
          </div>
        </div>

        {/* SVG Smile Chart + Strike Tooltip Inspector */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
          <div className="lg:col-span-8 flex flex-col gap-2 min-w-0">
            {/* Legend + Quick Strike Pills */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono-num">
              <div className="flex flex-wrap items-center gap-3">
                {sabrSurface.map((curve) => (
                  <span
                    key={curve.label}
                    className="inline-flex items-center gap-1.5 font-bold"
                    style={{ color: curve.accentColor }}
                  >
                    <span
                      className="w-3 h-0.5 inline-block rounded"
                      style={{ backgroundColor: curve.accentColor }}
                    />
                    {curve.label}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {[80, 90, 100, 110, 120].map((m) => (
                  <button
                    key={m}
                    type="button"
                    data-testid={`sabr-strike-btn-${m}`}
                    onClick={() => setSelectedStrikePct(m)}
                    className="px-1.5 py-0.5 rounded border text-[10px] cursor-pointer"
                    style={{
                      borderColor:
                        selectedStrikePct === m
                          ? 'var(--accent-cyan)'
                          : 'var(--border-hairline)',
                      backgroundColor:
                        selectedStrikePct === m
                          ? 'var(--bg-elevated)'
                          : 'var(--bg-canvas)',
                      color:
                        selectedStrikePct === m
                          ? 'var(--accent-cyan)'
                          : 'var(--text-secondary)',
                    }}
                  >
                    {m}%{m === 100 ? ' ATM' : ''}
                  </button>
                ))}
              </div>
            </div>

            <div
              className="rounded-lg border p-2 overflow-hidden"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-canvas)',
              }}
            >
              <svg
                viewBox={`0 0 ${smileW} ${smileH}`}
                className="w-full h-auto block"
                role="img"
                aria-label="Multi-Tenor SABR Implied Volatility Smile Curves across 75% to 125% Moneyness"
                data-testid="sabr-smile-svg"
              >
                {/* Horizontal IV Gridlines */}
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                  const ivTick = ivMin + frac * ivSpan;
                  const y = mapSmileY(ivTick);
                  return (
                    <g key={frac}>
                      <line
                        x1={smilePad.left}
                        y1={y}
                        x2={smileW - smilePad.right}
                        y2={y}
                        stroke="var(--chart-grid)"
                        strokeWidth={1}
                      />
                      <text
                        x={smilePad.left - 8}
                        y={y + 3}
                        textAnchor="end"
                        fill="var(--chart-axis)"
                        fontSize={10}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {ivTick.toFixed(0)}%
                      </text>
                    </g>
                  );
                })}

                {/* Vertical Moneyness Gridlines */}
                {[75, 85, 95, 100, 105, 115, 125].map((m) => {
                  const x = mapSmileX(m);
                  const isAtm = m === 100;
                  return (
                    <g key={m}>
                      <line
                        x1={x}
                        y1={smilePad.top}
                        x2={x}
                        y2={smilePad.top + smilePlotH}
                        stroke={
                          isAtm ? 'var(--border-strong)' : 'var(--chart-grid)'
                        }
                        strokeWidth={isAtm ? 1.4 : 1}
                        strokeDasharray={isAtm ? '4 3' : undefined}
                      />
                      <text
                        x={x}
                        y={smileH - 12}
                        textAnchor="middle"
                        fill={isAtm ? 'var(--text-primary)' : 'var(--chart-axis)'}
                        fontSize={10}
                        fontWeight={isAtm ? 700 : 400}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {m}%
                      </text>
                    </g>
                  );
                })}

                {/* Active Selected Strike Vertical Highlight */}
                <line
                  x1={mapSmileX(selectedStrikePct)}
                  y1={smilePad.top}
                  x2={mapSmileX(selectedStrikePct)}
                  y2={smilePad.top + smilePlotH}
                  stroke="var(--accent-cyan)"
                  strokeWidth={1.3}
                  strokeDasharray="3 2"
                />

                {/* 4 Multi-Tenor Smile Polylines */}
                {sabrSurface.map((curve) => {
                  const d = curve.points
                    .map(
                      (pt, idx) =>
                        `${idx === 0 ? 'M' : 'L'} ${mapSmileX(pt.moneynessPct).toFixed(1)} ${mapSmileY(pt.impliedVolPct).toFixed(1)}`,
                    )
                    .join(' ');
                  const activePt = curve.points[selectedStrikeIndex];
                  return (
                    <g key={curve.label}>
                      <path
                        d={d}
                        fill="none"
                        stroke={curve.accentColor}
                        strokeWidth={curve.tenorDays === 30 ? 2.6 : 1.9}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {activePt && (
                        <circle
                          cx={mapSmileX(activePt.moneynessPct)}
                          cy={mapSmileY(activePt.impliedVolPct)}
                          r={4.2}
                          fill={curve.accentColor}
                          stroke="#06080d"
                          strokeWidth={1.4}
                        />
                      )}
                    </g>
                  );
                })}

                {/* Clickable & Hoverable Strike Columns */}
                {SABR_MONEYNESS_PCTS.map((m) => {
                  const colW = smilePlotW / SABR_MONEYNESS_PCTS.length;
                  const x = mapSmileX(m) - colW / 2;
                  return (
                    <rect
                      key={m}
                      x={Math.max(smilePad.left, x)}
                      y={smilePad.top}
                      width={colW}
                      height={smilePlotH}
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={() => setSelectedStrikePct(m)}
                      onClick={() => setSelectedStrikePct(m)}
                    />
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Clickable Strike Tooltip & 4-Tenor Term-Structure Readout (4 cols) */}
          <div className="lg:col-span-4 flex flex-col gap-2.5 min-w-0">
            <div
              className="rounded-lg border p-3 font-mono-num"
              data-testid="sabr-strike-tooltip"
              style={{
                borderColor: 'var(--accent-cyan)',
                backgroundColor: 'var(--bg-elevated)',
              }}
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
                <div>
                  <span
                    className="block text-[9px] uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Selected Moneyness Strike
                  </span>
                  <strong
                    className="text-sm"
                    style={{ color: 'var(--accent-cyan)' }}
                  >
                    {selectedStrikePct.toFixed(1)}%{' '}
                    {selectedStrikePct < 100
                      ? '(OTM Put)'
                      : selectedStrikePct > 100
                        ? '(OTM Call)'
                        : '(ATM)'}
                  </strong>
                </div>
                <span
                  className="text-[10px] px-1.5 py-0.5 rounded border"
                  style={{
                    borderColor: 'var(--border-strong)',
                    backgroundColor: 'var(--bg-canvas)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  ln(K/F) {Math.log(selectedStrikePct / 100).toFixed(3)}
                </span>
              </div>

              <div className="flex flex-col gap-1.5 mt-2 text-[11px]">
                {selectedStrikeData.map((row) => {
                  const spreadVsAtm = row.ivPct - row.atmVolPct;
                  return (
                    <div
                      key={row.label}
                      className="flex items-center justify-between"
                    >
                      <span
                        className="font-bold"
                        style={{ color: row.accentColor }}
                      >
                        {row.label} Tenor
                      </span>
                      <div className="flex items-center gap-2">
                        <strong style={{ color: 'var(--text-primary)' }}>
                          {row.ivPct.toFixed(2)}%
                        </strong>
                        <span
                          className="text-[10px] w-14 text-right"
                          style={{
                            color:
                              spreadVsAtm >= 0
                                ? 'var(--accent-amber)'
                                : 'var(--bid-color)',
                          }}
                        >
                          {spreadVsAtm >= 0 ? '+' : ''}
                          {spreadVsAtm.toFixed(2)}v
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div
                className="mt-2.5 pt-2 border-t flex items-center justify-between text-[10px]"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <span style={{ color: 'var(--text-muted)' }}>
                  Term Slope (180D − 7D)
                </span>
                <strong
                  style={{
                    color:
                      termSlope180v7 >= 0
                        ? 'var(--bid-color)'
                        : 'var(--ask-color)',
                  }}
                >
                  {termSlope180v7 >= 0 ? '+' : ''}
                  {termSlope180v7.toFixed(2)} vol pts
                </strong>
              </div>
            </div>

            {/* 4-Tenor Surface Metrics Grid */}
            <div className="grid grid-cols-2 gap-2 font-mono-num">
              {sabrSurface.map((curve) => (
                <div
                  key={curve.label}
                  className="rounded-md border p-2 text-[10px]"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-canvas)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <strong style={{ color: curve.accentColor }}>
                      {curve.label}
                    </strong>
                    <span>ATM {curve.atmVolPct.toFixed(1)}%</span>
                  </div>
                  <div
                    className="flex items-center justify-between mt-1"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span>RR25</span>
                    <span>
                      {curve.riskReversal25Pct >= 0 ? '+' : ''}
                      {curve.riskReversal25Pct.toFixed(2)}v
                    </span>
                  </div>
                  <div
                    className="flex items-center justify-between"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span>BF25</span>
                    <span style={{ color: 'var(--accent-amber)' }}>
                      +{curve.butterfly25Pct.toFixed(2)}v
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default RiskVarVolatilityLab;
