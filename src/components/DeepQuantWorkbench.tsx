import React, { startTransition, useMemo, useRef, useState } from 'react';
import {
  ChaosSloStressEngine,
  type SloBurnAndMttrSnapshot,
} from '../engines/chaosSloStressEngine';
import type { Translations } from '../i18n/translations';
import type {
  DeskAccountState,
  DeskRiskSummary,
  Locale,
  MarketState,
  MarketSymbol,
  OrderSide,
} from '../types/quant';
import AlgoBacktestLab from './AlgoBacktestLab';
import LicenseModal from './LicenseModal';
import OptionsGreeksLab from './OptionsGreeksLab';
import { OrderBookPanel } from './OrderBookPanel';
import { PositionsBlotterDock } from './PositionsBlotterDock';
import RiskMatrixView from './RiskMatrixView';
import RiskVarVolatilityLab from './RiskVarVolatilityLab';
import SmartOrderRouterPanel from './SmartOrderRouterPanel';

export type DeepWorkbenchTab =
  | 'hdr-chaos'
  | 'blotter-dom'
  | 'backtest'
  | 'options'
  | 'router'
  | 'var-risk';

export interface DeepQuantWorkbenchProps {
  activeTab: DeepWorkbenchTab;
  onTabChange: (tab: DeepWorkbenchTab) => void;
  activeSymbol: MarketSymbol;
  markets: Record<MarketSymbol, MarketState>;
  account: DeskAccountState;
  risk: DeskRiskSummary;
  locale: Locale;
  t: Translations;
  licenseOpen: boolean;
  onCloseLicense: () => void;
  onSelectPrice: (price: number, side: OrderSide) => void;
  onInstantLimitOrder: (price: number, side: OrderSide, qty: number) => void;
  onClosePosition: (symbol: MarketSymbol) => void;
  onCancelOrder: (orderId: string, symbol: MarketSymbol) => void;
  onSelectSymbol: (symbol: MarketSymbol) => void;
  onResetDesk: () => void;
  orderExecSeq: number;
}

export const DeepQuantWorkbench: React.FC<DeepQuantWorkbenchProps> = ({
  activeTab,
  onTabChange,
  activeSymbol,
  markets,
  account,
  risk,
  locale,
  t,
  licenseOpen,
  onCloseLicense,
  onSelectPrice,
  onInstantLimitOrder,
  onClosePosition,
  onCancelOrder,
  onSelectSymbol,
  onResetDesk,
  orderExecSeq,
}) => {
  // Wave 13 Gil Tene Exact Bitwise HDR Latency Histogram & SRE Chaos Burn-Rate Engine
  const chaosEngineRef = useRef<ChaosSloStressEngine | null>(null);
  const simClockRef = useRef<number>(1_795_680_000);
  if (!chaosEngineRef.current) {
    const eng = new ChaosSloStressEngine(0x20261205, {
      sloTarget: 0.999,
      latencyBudgetUs: 2_500,
      windowHours: 720,
    });
    eng.simulateBatch(5_000, simClockRef.current);
    chaosEngineRef.current = eng;
  }

  const [chaosRev, setChaosRev] = useState(0);
  const [packetLossPct, setPacketLossPct] = useState(0);
  const [thermalPct, setThermalPct] = useState(0);
  const [noisyNeighborPct, setNoisyNeighborPct] = useState(12);
  const [partitionActive, setPartitionActive] = useState(false);

  // Record a deterministic sub-millisecond observation whenever a live desk order executes
  const lastRecordedSeqRef = useRef(0);
  if (orderExecSeq > lastRecordedSeqRef.current) {
    lastRecordedSeqRef.current = orderExecSeq;
    chaosEngineRef.current.recordObservation(410 + (orderExecSeq % 9) * 38, false);
  }

  const sloSnap: SloBurnAndMttrSnapshot = useMemo(() => {
    void chaosRev;
    void orderExecSeq;
    return chaosEngineRef.current!.getSnapshot();
  }, [chaosRev, orderExecSeq]);

  const applyFaultsAndSimulate = (
    overrides: Partial<{
      loss: number;
      thermal: number;
      noisy: number;
      partition: boolean;
    }>,
    batchCount = 4_000,
  ) => {
    const nextLoss = overrides.loss ?? packetLossPct;
    const nextThermal = overrides.thermal ?? thermalPct;
    const nextNoisy = overrides.noisy ?? noisyNeighborPct;
    const nextPart = overrides.partition ?? partitionActive;

    setPacketLossPct(nextLoss);
    setThermalPct(nextThermal);
    setNoisyNeighborPct(nextNoisy);
    setPartitionActive(nextPart);

    startTransition(() => {
      const eng = chaosEngineRef.current!;
      eng.setChaosFaults({
        packetLossRate: nextLoss / 100,
        thermalThrottlePct: nextThermal / 100,
        noisyNeighborIntensity: nextNoisy / 100,
        networkPartitionActive: nextPart,
        partitionBlastPct: nextPart ? 0.28 : 0,
      });
      simClockRef.current += 3_600;
      eng.simulateBatch(batchCount, simClockRef.current);
      setChaosRev((r) => r + 1);
    });
  };

  const handleResetChaos = () => {
    const eng = chaosEngineRef.current!;
    eng.reset();
    setPacketLossPct(0);
    setThermalPct(0);
    setNoisyNeighborPct(10);
    setPartitionActive(false);
    eng.setChaosFaults({
      packetLossRate: 0,
      thermalThrottlePct: 0,
      noisyNeighborIntensity: 0.1,
      networkPartitionActive: false,
      partitionBlastPct: 0,
    });
    simClockRef.current += 1_000;
    eng.simulateBatch(5_000, simClockRef.current);
    setChaosRev((r) => r + 1);
  };

  const severityTone =
    sloSnap.alertSeverity === 'CRITICAL_14.4X' || sloSnap.alertSeverity === 'PAGE_6X'
      ? 'var(--ask-color)'
      : sloSnap.alertSeverity === 'TICKET_2X'
        ? 'var(--accent-amber)'
        : 'var(--bid-color)';

  const activeMarket = markets[activeSymbol];

  return (
    <div className="flex flex-col gap-3 min-w-0" data-testid="deep-quant-workbench">
      {/* Sub-Navigation Strip for Deferred Deep Quant Modules */}
      <div
        className="panel-card rounded-lg p-1.5 flex flex-wrap items-center justify-between gap-2"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              {
                id: 'hdr-chaos',
                en: 'Matching HDR & SLO Lab',
                vi: 'Độ Trễ HDR & SLO Lab',
              },
              {
                id: 'blotter-dom',
                en: 'Full L2 DOM & Blotter',
                vi: 'Sổ L2 & Vị Thế',
              },
              {
                id: 'backtest',
                en: '500-Bar Algo Backtest',
                vi: 'Kiểm Thử 500 Nến',
              },
              {
                id: 'options',
                en: 'Multi-Leg Options Lab',
                vi: 'Quyền Chọn Đa Chân',
              },
              {
                id: 'router',
                en: 'KKT Smart Router',
                vi: 'Định Tuyến KKT SOR',
              },
              {
                id: 'var-risk',
                en: 'VaR/CVaR & 6x6 Corr',
                vi: 'VaR/CVaR & Tương Quan',
              },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`deep-tab-${tab.id}`}
                onClick={() => startTransition(() => onTabChange(tab.id))}
                className="px-2.5 py-1.5 rounded text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: active ? 'var(--accent-cyan)' : 'transparent',
                  color: active ? '#041019' : 'var(--text-secondary)',
                }}
              >
                {locale === 'vi' ? tab.vi : tab.en}
              </button>
            );
          })}
        </div>

        <span className="px-2 text-[10px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
          {locale === 'vi'
            ? 'SONG SINH TẤT ĐỊNH · ZERO DRIFT'
            : 'DETERMINISTIC TWIN · ZERO FLOAT DRIFT'}
        </span>
      </div>

      {/* Tab 1: Wave 13 Matching-Engine Exact HDR Latency & SRE SLO Burn-Rate Lab */}
      {activeTab === 'hdr-chaos' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3" data-testid="hdr-slo-chaos-lab">
          {/* Left 7 Cols: HDR Percentile Telemetry Cards + Quantized Latency Bars */}
          <div className="lg:col-span-7 panel-card rounded-lg p-3.5 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2" style={{ borderColor: 'var(--border-hairline)' }}>
              <div>
                <h2 className="font-display text-sm font-bold">
                  {locale === 'vi'
                    ? 'Phân Phối Độ Trễ Khớp Lệnh Gil Tene HDR (2.560 Bucket Bitwise)'
                    : 'Matching-Engine Exact Gil Tene HDR Latency Histogram (2,560 Bitwise Slots)'}
                </h2>
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {locale === 'vi'
                    ? 'Sai số lượng tử <= 0.78125% · Không trôi dấu phẩy động Math.log · BigInt nguyên tử'
                    : 'Quantization error <= 0.78125% · Zero Math.log drift · Exact BigInt rank percentiles'}
                </p>
              </div>
              <span
                data-testid="slo-alert-severity-badge"
                className="px-2.5 py-1 rounded border text-[10.5px] font-mono-num font-bold whitespace-nowrap"
                style={{
                  borderColor: severityTone,
                  color: severityTone,
                  backgroundColor: 'var(--bg-canvas)',
                }}
              >
                SLO {sloSnap.alertSeverity} · Burn {sloSnap.burnRate.toFixed(2)}x
              </span>
            </div>

            {/* p50 / p95 / p99 / p99.9 KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono-num">
              {(
                [
                  { id: 'p50', label: 'p50 Median', val: sloSnap.latency.p50Us, accent: 'var(--bid-color)' },
                  { id: 'p95', label: 'p95 Tail', val: sloSnap.latency.p95Us, accent: 'var(--accent-cyan)' },
                  { id: 'p99', label: 'p99 SLA', val: sloSnap.latency.p99Us, accent: 'var(--accent-amber)' },
                  { id: 'p999', label: 'p99.9 Extreme', val: sloSnap.latency.p999Us, accent: 'var(--ask-color)' },
                ] as const
              ).map((m) => (
                <div
                  key={m.id}
                  data-testid={`hdr-metric-${m.id}`}
                  className="rounded-md border p-2.5"
                  style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
                >
                  <div className="text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>
                    {m.label}
                  </div>
                  <div className="text-base font-bold mt-0.5" style={{ color: m.accent }}>
                    {m.val.toLocaleString('en-US')} µs
                  </div>
                  <div className="text-[9.5px]" style={{ color: 'var(--text-secondary)' }}>
                    {(m.val / 1000).toFixed(2)} ms
                  </div>
                </div>
              ))}
            </div>

            {/* Visual Percentile Ladder vs 2,500 µs SLO Budget */}
            <div
              className="rounded-md border p-3 space-y-2 font-mono-num text-[11px]"
              style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
            >
              <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--text-muted)' }}>
                <span>
                  {locale === 'vi' ? 'Tổng Mẫu Khớp Lệnh' : 'Total Matched Events'}:{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {Number(sloSnap.totalRequests).toLocaleString('en-US')}
                  </strong>
                </span>
                <span>
                  {locale === 'vi' ? 'Ngân Sách Độ Trễ SLO' : 'SLO Latency Budget'}:{' '}
                  <strong style={{ color: 'var(--accent-amber)' }}>2,500 µs (99.9%)</strong>
                </span>
              </div>

              {(
                [
                  { label: 'p50', us: sloSnap.latency.p50Us, color: 'var(--bid-color)' },
                  { label: 'p95', us: sloSnap.latency.p95Us, color: 'var(--accent-cyan)' },
                  { label: 'p99', us: sloSnap.latency.p99Us, color: 'var(--accent-amber)' },
                  { label: 'p99.9', us: sloSnap.latency.p999Us, color: 'var(--ask-color)' },
                ] as const
              ).map((row) => {
                const pct = Math.min(100, Math.max(3, (Math.log10(Math.max(10, row.us)) / Math.log10(50_000)) * 100));
                return (
                  <div key={row.label} className="grid grid-cols-[52px_minmax(0,1fr)_88px] items-center gap-2">
                    <span className="font-bold">{row.label}</span>
                    <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                      <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: row.color }} />
                    </div>
                    <span className="text-right">{row.us.toLocaleString('en-US')} µs</span>
                  </div>
                );
              })}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t text-[10.5px]" style={{ borderColor: 'var(--border-hairline)' }}>
                <div>
                  <span className="block text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                    {locale === 'vi' ? 'Ngân Sách Lỗi Còn' : 'Budget Remaining'}
                  </span>
                  <strong style={{ color: sloSnap.errorBudgetRemainingPct > 30 ? 'var(--bid-color)' : 'var(--ask-color)' }}>
                    {sloSnap.errorBudgetRemainingPct.toFixed(2)}%
                  </strong>
                </div>
                <div>
                  <span className="block text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                    {locale === 'vi' ? 'Vượt Ngưỡng Trễ' : 'Latency Breaches'}
                  </span>
                  <strong>{Number(sloSnap.latencyBreaches).toLocaleString('en-US')}</strong>
                </div>
                <div>
                  <span className="block text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                    {locale === 'vi' ? 'Sự Cố Đã Khôi Phục' : 'Resolved Outages'}
                  </span>
                  <strong>{sloSnap.resolvedIncidents}</strong>
                </div>
                <div>
                  <span className="block text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                    MTTR
                  </span>
                  <strong>{Math.round(sloSnap.mttrMs).toLocaleString('en-US')} ms</strong>
                </div>
              </div>
            </div>
          </div>

          {/* Right 5 Cols: 4-Vector SRE Chaos Injector & 10K Burst Controls */}
          <div className="lg:col-span-5 panel-card rounded-lg p-3.5 flex flex-col justify-between gap-3">
            <div className="flex flex-col gap-2.5">
              <h3 className="font-display text-sm font-bold">
                {locale === 'vi'
                  ? 'Bộ Tiêm Lỗi Chaos 4 Chiều & Kiểm Thử Chịu Tải 10K Lệnh'
                  : '4-Vector Matching Engine Chaos Injector & 10K Burst Lab'}
              </h3>

              <label className="flex flex-col gap-1 text-[11px] font-mono-num">
                <div className="flex justify-between">
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {locale === 'vi' ? 'Mất Gói Tin FIX/UDP' : 'Packet Loss Rate'}
                  </span>
                  <strong>{packetLossPct}%</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={25}
                  step={1}
                  value={packetLossPct}
                  onChange={(e) => applyFaultsAndSimulate({ loss: Number(e.target.value) }, 2_000)}
                  className="w-full accent-rose-500 cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-1 text-[11px] font-mono-num">
                <div className="flex justify-between">
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {locale === 'vi' ? 'Giảm Xung Nhiệt CPU' : 'Thermal Throttle'}
                  </span>
                  <strong>{thermalPct}%</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={75}
                  step={5}
                  value={thermalPct}
                  onChange={(e) => applyFaultsAndSimulate({ thermal: Number(e.target.value) }, 2_000)}
                  className="w-full accent-amber-500 cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-1 text-[11px] font-mono-num">
                <div className="flex justify-between">
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {locale === 'vi' ? 'Nhiễu Hàng Đợi M/M/1' : 'Noisy Neighbor Queue'}
                  </span>
                  <strong>{noisyNeighborPct}%</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={90}
                  step={5}
                  value={noisyNeighborPct}
                  onChange={(e) => applyFaultsAndSimulate({ noisy: Number(e.target.value) }, 2_000)}
                  className="w-full accent-cyan-400 cursor-pointer"
                />
              </label>

              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  data-testid="chaos-10k-burst-btn"
                  onClick={() => applyFaultsAndSimulate({}, 10_000)}
                  className="py-1.5 px-2.5 rounded border text-[11px] font-mono-num font-bold cursor-pointer whitespace-nowrap"
                  style={{
                    borderColor: 'var(--accent-cyan)',
                    backgroundColor: 'var(--bg-canvas)',
                    color: 'var(--accent-cyan)',
                  }}
                >
                  {locale === 'vi' ? 'Bắn Lô 10.000 Lệnh' : 'Run 10K Burst'}
                </button>

                <button
                  type="button"
                  data-testid="chaos-partition-btn"
                  onClick={() => applyFaultsAndSimulate({ partition: !partitionActive }, 3_000)}
                  className="py-1.5 px-2.5 rounded border text-[11px] font-mono-num font-bold cursor-pointer whitespace-nowrap"
                  style={{
                    borderColor: 'var(--ask-color)',
                    backgroundColor: partitionActive ? 'var(--ask-color)' : 'var(--ask-soft)',
                    color: partitionActive ? '#ffffff' : 'var(--ask-color)',
                  }}
                >
                  {partitionActive
                    ? locale === 'vi'
                      ? 'Khôi Phục Phân Mảnh'
                      : 'Heal Partition'
                    : locale === 'vi'
                      ? 'Cắt Kết Nối Mạng'
                      : 'Inject Partition'}
                </button>
              </div>
            </div>

            <button
              type="button"
              data-testid="chaos-reset-btn"
              onClick={handleResetChaos}
              className="w-full py-1.5 px-3 rounded border text-[11px] font-mono-num font-semibold cursor-pointer"
              style={{
                borderColor: 'var(--border-strong)',
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-primary)',
              }}
            >
              {locale === 'vi' ? 'Đặt Lại Bộ Đếm HDR & SLO' : 'Reset HDR Histogram & SLO Budget'}
            </button>
          </div>
        </div>
      )}

      {/* Tab 2: Full L2 Orderbook DOM Ladder + Positions & Resting Blotter */}
      {activeTab === 'blotter-dom' && (
        <div className="grid grid-cols-1 xl:grid-cols-[360px_minmax(0,1fr)] gap-3">
          <OrderBookPanel
            book={activeMarket.book}
            tape={activeMarket.tape}
            t={t}
            onSelectPrice={onSelectPrice}
            onInstantLimitOrder={onInstantLimitOrder}
          />
          <PositionsBlotterDock
            account={account}
            risk={risk}
            t={t}
            onClosePosition={onClosePosition}
            onCancelOrder={onCancelOrder}
            onSelectSymbol={onSelectSymbol}
          />
        </div>
      )}

      {/* Tab 3: 500-Bar Algo Backtest & 6x6 Grid-Search Sharpe Heatmap */}
      {activeTab === 'backtest' && (
        <AlgoBacktestLab activeSymbol={activeSymbol} locale={locale} t={t} />
      )}

      {/* Tab 4: Multi-Leg Black-Scholes Options & Payoff Analyzer */}
      {activeTab === 'options' && (
        <OptionsGreeksLab activeSymbol={activeSymbol} markets={markets} locale={locale} t={t} />
      )}

      {/* Tab 5: KKT Multi-Venue Smart Order Router */}
      {activeTab === 'router' && (
        <SmartOrderRouterPanel activeSymbol={activeSymbol} markets={markets} t={t} />
      )}

      {/* Tab 6: Cholesky VaR/CVaR Stress Studio & 6x6 Rolling Correlation Matrix */}
      {activeTab === 'var-risk' && (
        <div className="flex flex-col gap-3">
          <RiskVarVolatilityLab locale={locale} t={t} />
          <RiskMatrixView
            account={account}
            risk={risk}
            markets={markets}
            activeSymbol={activeSymbol}
            t={t}
            onResetDesk={onResetDesk}
          />
        </div>
      )}

      {/* On-Demand Commercial VietQR License Modal */}
      {licenseOpen && (
        <LicenseModal open={licenseOpen} locale={locale} t={t} onClose={onCloseLicense} />
      )}
    </div>
  );
};

export default DeepQuantWorkbench;
