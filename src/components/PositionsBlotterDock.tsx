import React, { useState } from 'react';
import { MARKETS_BY_SYMBOL } from '../data/markets';
import type { Translations } from '../i18n/translations';
import type {
  DeskAccountState,
  DeskRiskSummary,
  MarketSymbol,
  Position,
} from '../types/quant';
import { exportLiveFillsToCsv, triggerTextDownload } from '../utils/exportAndPayment';
import { DownloadIcon } from './Icons';

interface PositionsBlotterDockProps {
  account: DeskAccountState;
  risk: DeskRiskSummary;
  t: Translations;
  onClosePosition: (symbol: MarketSymbol) => void;
  onCancelOrder: (orderId: string, symbol: MarketSymbol) => void;
  onSelectSymbol: (symbol: MarketSymbol) => void;
}

type DockTab = 'positions' | 'resting' | 'blotter' | 'risk';

export const PositionsBlotterDock: React.FC<PositionsBlotterDockProps> = ({
  account,
  risk,
  t,
  onClosePosition,
  onCancelOrder,
  onSelectSymbol,
}) => {
  const [tab, setTab] = useState<DockTab>('positions');

  const positionList = Object.values(account.positions).filter((p): p is Position => Boolean(p));

  const handleExportFills = () => {
    const csv = exportLiveFillsToCsv(account.fills);
    triggerTextDownload('helios-live-blotter.csv', csv, 'text/csv');
  };

  return (
    <div className="panel-card rounded-lg overflow-hidden flex flex-col min-w-0">
      {/* Dock Tabs */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b"
        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}
      >
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'positions', label: `${t.tabPositions} (${positionList.length})` },
              { id: 'resting', label: `${t.tabResting} (${account.restingOrders.length})` },
              { id: 'blotter', label: `${t.tabBlotter} (${account.fills.length})` },
              { id: 'risk', label: t.tabRiskSummary },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`dock-tab-${item.id}`}
                onClick={() => setTab(item.id)}
                className="px-2.5 py-1 text-[11px] font-semibold rounded transition-colors cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                  borderBottom: active ? '2px solid var(--accent-amber)' : '2px solid transparent',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {account.fills.length > 0 && (
          <button
            type="button"
            data-testid="export-live-csv-btn"
            onClick={handleExportFills}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold rounded border cursor-pointer"
            style={{
              borderColor: 'var(--border-strong)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
            }}
          >
            <DownloadIcon className="w-3 h-3" />
            {t.exportCsv}
          </button>
        )}
      </div>

      {/* Tab Contents */}
      <div className="overflow-x-auto terminal-scroll min-h-[145px]">
        {tab === 'positions' && (
          positionList.length === 0 ? (
            <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {t.noPositions}
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-[11px] font-mono-num">
              <thead>
                <tr className="border-b uppercase text-[10px]" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                  <th className="py-2 px-3">{t.symbol}</th>
                  <th className="py-2 px-2">{t.side}</th>
                  <th className="py-2 px-2 text-right">{t.size}</th>
                  <th className="py-2 px-2 text-right">{t.entryPrice}</th>
                  <th className="py-2 px-2 text-right">{t.markPrice}</th>
                  <th className="py-2 px-2 text-right">{t.pnlRoe}</th>
                  <th className="py-2 px-2 text-right">{t.liqPrice}</th>
                  <th className="py-2 px-3 text-right">{t.action}</th>
                </tr>
              </thead>
              <tbody>
                {positionList.map((pos) => {
                  const cfg = MARKETS_BY_SYMBOL[pos.symbol];
                  const isProfit = pos.unrealizedPnlUsd >= 0;
                  return (
                    <tr
                      key={pos.symbol}
                      data-testid={`pos-row-${pos.symbol}`}
                      className="border-b hover:bg-white/[0.02]"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      <td className="py-2 px-3 font-semibold">
                        <button
                          type="button"
                          onClick={() => onSelectSymbol(pos.symbol)}
                          className="cursor-pointer hover:underline"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {pos.symbol}
                        </button>
                      </td>
                      <td className="py-2 px-2">
                        <span
                          className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase"
                          style={{
                            backgroundColor: pos.side === 'long' ? 'var(--bid-soft)' : 'var(--ask-soft)',
                            color: pos.side === 'long' ? 'var(--bid-color)' : 'var(--ask-color)',
                          }}
                        >
                          {pos.side} {pos.leverage}x
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right">{pos.qty.toFixed(cfg.qtyDecimals)}</td>
                      <td className="py-2 px-2 text-right">{pos.entryPrice.toFixed(cfg.priceDecimals)}</td>
                      <td className="py-2 px-2 text-right">{pos.markPrice.toFixed(cfg.priceDecimals)}</td>
                      <td
                        className="py-2 px-2 text-right font-semibold"
                        style={{ color: isProfit ? 'var(--bid-color)' : 'var(--ask-color)' }}
                      >
                        {isProfit ? '+' : ''}${pos.unrealizedPnlUsd.toFixed(2)} ({isProfit ? '+' : ''}
                        {pos.roePct.toFixed(1)}%)
                      </td>
                      <td className="py-2 px-2 text-right" style={{ color: 'var(--ask-color)' }}>
                        {pos.liquidationPrice.toFixed(cfg.priceDecimals)} ({pos.liquidationDistancePct.toFixed(1)}%)
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          data-testid={`close-pos-${pos.symbol}`}
                          onClick={() => onClosePosition(pos.symbol)}
                          className="px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer"
                          style={{
                            borderColor: 'var(--ask-color)',
                            color: 'var(--ask-color)',
                            backgroundColor: 'var(--ask-soft)',
                          }}
                        >
                          {t.closeMarket}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )
        )}

        {tab === 'resting' && (
          account.restingOrders.length === 0 ? (
            <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {t.noResting}
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-[11px] font-mono-num">
              <thead>
                <tr className="border-b uppercase text-[10px]" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                  <th className="py-2 px-3">ID</th>
                  <th className="py-2 px-2">{t.symbol}</th>
                  <th className="py-2 px-2">Type</th>
                  <th className="py-2 px-2">{t.side}</th>
                  <th className="py-2 px-2 text-right">{t.price}</th>
                  <th className="py-2 px-2 text-right">Rem / Total</th>
                  <th className="py-2 px-2">Detail</th>
                  <th className="py-2 px-3 text-right">{t.action}</th>
                </tr>
              </thead>
              <tbody>
                {account.restingOrders.map((ord) => {
                  const cfg = MARKETS_BY_SYMBOL[ord.symbol];
                  return (
                    <tr key={ord.orderId} className="border-b" style={{ borderColor: 'var(--border-hairline)' }}>
                      <td className="py-2 px-3" style={{ color: 'var(--text-muted)' }}>{ord.orderId}</td>
                      <td className="py-2 px-2 font-semibold">{ord.symbol}</td>
                      <td className="py-2 px-2 uppercase">{ord.type}</td>
                      <td
                        className="py-2 px-2 uppercase font-semibold"
                        style={{ color: ord.side === 'buy' ? 'var(--bid-color)' : 'var(--ask-color)' }}
                      >
                        {ord.side}
                      </td>
                      <td className="py-2 px-2 text-right">{ord.price.toFixed(cfg.priceDecimals)}</td>
                      <td className="py-2 px-2 text-right">
                        {ord.remainingQty.toFixed(cfg.qtyDecimals)} / {ord.totalQty.toFixed(cfg.qtyDecimals)}
                      </td>
                      <td className="py-2 px-2 text-[10px]" style={{ color: 'var(--accent-amber)' }}>
                        {ord.type === 'stop-limit' && ord.triggerPrice
                          ? `Trig @ ${ord.triggerPrice.toFixed(cfg.priceDecimals)}`
                          : ord.type === 'twap'
                            ? `${ord.twapRemainingSlices}/${ord.twapTotalSlices} slices left`
                            : ord.type === 'iceberg'
                              ? `Peak ${ord.displayQty?.toFixed(cfg.qtyDecimals)} | Res ${ord.reserveQty?.toFixed(cfg.qtyDecimals)}`
                              : 'Maker Queue'}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onCancelOrder(ord.orderId, ord.symbol)}
                          className="px-2 py-0.5 rounded text-[10px] border cursor-pointer"
                          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
                        >
                          {t.cancel}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )
        )}

        {tab === 'blotter' && (
          account.fills.length === 0 ? (
            <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {t.noFills}
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-[11px] font-mono-num">
              <thead>
                <tr className="border-b uppercase text-[10px]" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                  <th className="py-2 px-3">Time</th>
                  <th className="py-2 px-2">{t.symbol}</th>
                  <th className="py-2 px-2">{t.side}</th>
                  <th className="py-2 px-2">Type</th>
                  <th className="py-2 px-2 text-right">Fill Price</th>
                  <th className="py-2 px-2 text-right">{t.size}</th>
                  <th className="py-2 px-2 text-right">Slip (bps)</th>
                  <th className="py-2 px-2 text-right">Fee</th>
                  <th className="py-2 px-3 text-right">Realized PnL</th>
                </tr>
              </thead>
              <tbody>
                {account.fills.slice(0, 30).map((f) => {
                  const cfg = MARKETS_BY_SYMBOL[f.symbol];
                  return (
                    <tr key={f.fillId} className="border-b" style={{ borderColor: 'var(--border-hairline)' }}>
                      <td className="py-1.5 px-3" style={{ color: 'var(--text-muted)' }}>
                        {new Date(f.timestamp).toISOString().slice(11, 19)}
                      </td>
                      <td className="py-1.5 px-2 font-semibold">{f.symbol}</td>
                      <td
                        className="py-1.5 px-2 uppercase font-semibold"
                        style={{ color: f.side === 'buy' ? 'var(--bid-color)' : 'var(--ask-color)' }}
                      >
                        {f.side}
                      </td>
                      <td className="py-1.5 px-2 uppercase">
                        {f.orderType}{' '}
                        <span
                          className="text-[9px] px-1 rounded"
                          style={{
                            backgroundColor: f.liquidity === 'maker' ? 'var(--bid-soft)' : 'var(--accent-amber-soft)',
                            color: f.liquidity === 'maker' ? 'var(--bid-color)' : 'var(--accent-amber)',
                          }}
                        >
                          {f.liquidity}
                        </span>
                      </td>
                      <td className="py-1.5 px-2 text-right">{f.price.toFixed(cfg.priceDecimals)}</td>
                      <td className="py-1.5 px-2 text-right">{f.qty.toFixed(cfg.qtyDecimals)}</td>
                      <td className="py-1.5 px-2 text-right">{f.slippageBps.toFixed(2)}</td>
                      <td className="py-1.5 px-2 text-right">${f.feeUsd.toFixed(2)}</td>
                      <td
                        className="py-1.5 px-3 text-right font-semibold"
                        style={{
                          color:
                            f.realizedPnlUsd > 0
                              ? 'var(--bid-color)'
                              : f.realizedPnlUsd < 0
                                ? 'var(--ask-color)'
                                : 'var(--text-muted)',
                        }}
                      >
                        {f.realizedPnlUsd === 0
                          ? '--'
                          : `${f.realizedPnlUsd > 0 ? '+' : ''}$${f.realizedPnlUsd.toFixed(2)}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )
        )}

        {tab === 'risk' && (
          <div className="p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono-num">
            {[
              { label: t.equity, value: `$${risk.equityUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, accent: 'var(--text-primary)' },
              { label: t.freeMargin, value: `$${risk.freeMarginUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, accent: 'var(--accent-cyan)' },
              { label: t.unrealizedPnl, value: `${risk.unrealizedPnlUsd >= 0 ? '+' : ''}$${risk.unrealizedPnlUsd.toFixed(2)}`, accent: risk.unrealizedPnlUsd >= 0 ? 'var(--bid-color)' : 'var(--ask-color)' },
              { label: 'Realized PnL', value: `${risk.realizedPnlUsd >= 0 ? '+' : ''}$${risk.realizedPnlUsd.toFixed(2)}`, accent: risk.realizedPnlUsd >= 0 ? 'var(--bid-color)' : 'var(--ask-color)' },
              { label: t.marginUsed, value: `${risk.marginRatioPct.toFixed(2)}%`, accent: risk.marginRatioPct > 65 ? 'var(--ask-color)' : 'var(--accent-amber)' },
              { label: 'Gross Exposure', value: `$${Math.round(risk.grossExposureUsd).toLocaleString('en-US')}`, accent: 'var(--text-primary)' },
              { label: 'Effective Leverage', value: `${risk.effectiveLeverage.toFixed(2)}x`, accent: 'var(--accent-amber)' },
              { label: 'Cumulative Fees', value: `$${risk.totalFeesUsd.toFixed(2)}`, accent: 'var(--text-secondary)' },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-md p-2.5 border"
                style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
              >
                <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  {stat.label}
                </div>
                <div className="text-sm font-bold mt-1" style={{ color: stat.accent }}>
                  {stat.value}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
