import React from 'react';
import type { Translations } from '../i18n/translations';
import type { ShockRegime, ShockType } from '../types/quant';
import { BattleArenaIcon, BoltIcon, RefreshIcon, TrendDownIcon, TrendUpIcon } from './Icons';

interface ShockLabBarProps {
  shockRegime: ShockRegime;
  liquidityHealth: number;
  spreadBps: number;
  t: Translations;
  onTriggerShock: (shock: ShockType) => void;
  battleActive: boolean;
  onToggleBattle: () => void;
}

export const ShockLabBar: React.FC<ShockLabBarProps> = ({
  shockRegime,
  liquidityHealth,
  spreadBps,
  t,
  onTriggerShock,
  battleActive,
  onToggleBattle,
}) => {
  const regimeColor =
    shockRegime === 'flash-crash'
      ? 'var(--ask-color)'
      : shockRegime === 'short-squeeze'
        ? 'var(--bid-color)'
        : shockRegime === 'whale-impact'
          ? 'var(--accent-amber)'
          : 'var(--accent-cyan)';

  return (
    <div
      className="panel-card rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2"
      data-testid="shock-lab-bar"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-1.5">
          <BoltIcon className="w-3.5 h-3.5 text-amber-400" />
          <span className="text-[11px] font-bold tracking-wider uppercase">
            {t.shockLabTitle}
          </span>
        </div>

        <span
          data-testid="shock-regime-badge"
          className="px-2 py-0.5 rounded text-[10px] font-mono-num font-bold border"
          style={{
            borderColor: regimeColor,
            color: regimeColor,
            backgroundColor: 'var(--bg-canvas)',
          }}
        >
          {t.regimeLabels[shockRegime]}
        </span>

        <div className="hidden sm:flex items-center gap-1.5 text-[10px] font-mono-num">
          <span style={{ color: 'var(--text-muted)' }}>{t.liquidityHealth}:</span>
          <div className="w-16 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-elevated)' }}>
            <div
              className="h-full transition-all"
              style={{
                width: `${liquidityHealth}%`,
                backgroundColor:
                  liquidityHealth >= 70
                    ? 'var(--bid-color)'
                    : liquidityHealth >= 45
                      ? 'var(--accent-amber)'
                      : 'var(--ask-color)',
              }}
            />
          </div>
          <span style={{ color: 'var(--text-primary)' }}>{liquidityHealth}%</span>
          <span style={{ color: 'var(--text-muted)' }}>| {spreadBps.toFixed(1)} bps</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid="shock-flash-crash"
          onClick={() => onTriggerShock('flash-crash')}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold border transition-all cursor-pointer hover:brightness-110"
          style={{
            borderColor: 'var(--ask-color)',
            backgroundColor: 'var(--ask-soft)',
            color: 'var(--ask-color)',
          }}
        >
          <TrendDownIcon className="w-3.5 h-3.5" />
          {t.flashCrash}
        </button>

        <button
          type="button"
          data-testid="shock-short-squeeze"
          onClick={() => onTriggerShock('short-squeeze')}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold border transition-all cursor-pointer hover:brightness-110"
          style={{
            borderColor: 'var(--bid-color)',
            backgroundColor: 'var(--bid-soft)',
            color: 'var(--bid-color)',
          }}
        >
          <TrendUpIcon className="w-3.5 h-3.5" />
          {t.shortSqueeze}
        </button>

        <button
          type="button"
          data-testid="shock-whale-sweep"
          onClick={() => onTriggerShock('whale-sweep')}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold border transition-all cursor-pointer hover:brightness-110"
          style={{
            borderColor: 'var(--accent-amber)',
            backgroundColor: 'var(--accent-amber-soft)',
            color: 'var(--accent-amber)',
          }}
        >
          <BoltIcon className="w-3.5 h-3.5" />
          {t.whaleSweep}
        </button>

        <button
          type="button"
          data-testid="shock-restore"
          onClick={() => onTriggerShock('restore-liquidity')}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold border transition-all cursor-pointer hover:brightness-110"
          style={{
            borderColor: 'var(--border-strong)',
            backgroundColor: 'var(--bg-elevated)',
            color: 'var(--text-primary)',
          }}
        >
          <RefreshIcon className="w-3.5 h-3.5" />
          {t.restoreLiquidity}
        </button>

        <button
          type="button"
          data-testid="toggle-battle-btn"
          onClick={onToggleBattle}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-bold border transition-all cursor-pointer hover:brightness-115"
          style={{
            borderColor: battleActive ? '#a78bfa' : '#22d3ee',
            backgroundColor: battleActive
              ? 'rgba(167, 139, 250, 0.22)'
              : 'rgba(34, 211, 238, 0.14)',
            color: battleActive ? '#e9d5ff' : '#22d3ee',
          }}
        >
          <BattleArenaIcon className="w-3.5 h-3.5" />
          {battleActive ? 'Bot Battle LIVE' : 'Launch Live Bot Battle'}
        </button>
      </div>
    </div>
  );
};
