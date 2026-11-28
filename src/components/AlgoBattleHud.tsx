import React, { useMemo } from 'react';
import { getQuickScalpQty, rankBattleContestants } from '../engines/bookmapBattleEngine';
import type {
  AlgoBattleState,
  BattleMode,
  OrderSide,
  Position,
} from '../types/quant';
import { BattleArenaIcon, CloseIcon, RefreshIcon } from './Icons';

interface AlgoBattleHudProps {
  battle: AlgoBattleState;
  humanEquityUsd: number;
  humanPosition?: Position;
  speed: 1 | 3;
  onChangeSpeed: (s: 1 | 3) => void;
  onChangeMode: (m: BattleMode) => void;
  onQuickScalp: (side: OrderSide) => void;
  onFlattenHuman: () => void;
  onResetBattle: () => void;
  onCloseBattle: () => void;
}

export const AlgoBattleHud: React.FC<AlgoBattleHudProps> = ({
  battle,
  humanEquityUsd,
  humanPosition,
  speed,
  onChangeSpeed,
  onChangeMode,
  onQuickScalp,
  onFlattenHuman,
  onResetBattle,
  onCloseBattle,
}) => {
  const leaderboard = useMemo(
    () => rankBattleContestants(battle, humanEquityUsd, humanPosition),
    [battle, humanEquityUsd, humanPosition],
  );

  const scalpQty = getQuickScalpQty(battle.symbol);

  // Racing Equity Curve SVG geometry
  const raceChart = useMemo(() => {
    const W = 280;
    const H = 82;
    const padX = 6;
    const padY = 10;

    const allCurves = [
      { actor: 'human', color: '#22d3ee', points: battle.humanEquityCurve },
      { actor: 'mm-alpha', color: '#a78bfa', points: battle.bots['mm-alpha'].equityCurve },
      { actor: 'apex-momentum', color: '#fbbf24', points: battle.bots['apex-momentum'].equityCurve },
    ];

    let minVal = -40;
    let maxVal = 40;
    let maxLen = 2;
    for (const c of allCurves) {
      maxLen = Math.max(maxLen, c.points.length);
      for (const v of c.points) {
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
      }
    }
    const span = Math.max(20, maxVal - minVal);
    const yMin = minVal - span * 0.12;
    const yMax = maxVal + span * 0.12;
    const yRange = Math.max(1e-6, yMax - yMin);

    const toX = (idx: number, len: number) => {
      if (len <= 1) return padX;
      return padX + (idx / Math.max(1, maxLen - 1)) * (W - padX * 2);
    };
    const toY = (val: number) => padY + ((yMax - val) / yRange) * (H - padY * 2);
    const zeroY = toY(0);

    const paths = allCurves.map((c) => {
      const coords = c.points.map((v, i) => ({
        x: toX(i, c.points.length),
        y: toY(v),
      }));
      const d = coords
        .map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
        .join(' ');
      const last = coords[coords.length - 1] ?? { x: padX, y: zeroY };
      return { ...c, d, last };
    });

    return { W, H, zeroY, yMax, yMin, paths };
  }, [battle]);

  const remainingSec = Math.max(0, Math.ceil(battle.durationSec - battle.elapsedSec));
  const timerLabel =
    battle.mode === 'continuous'
      ? `LIVE ${Math.floor(battle.elapsedSec)}s`
      : battle.finished
        ? 'SPRINT COMPLETE'
        : `00:${String(remainingSec).padStart(2, '0')}`;

  return (
    <section
      data-testid="algo-battle-hud"
      className="panel-card rounded-lg px-3 py-2 border"
      style={{
        borderColor: 'rgba(167, 139, 250, 0.45)',
        background:
          'linear-gradient(135deg, rgba(15, 23, 42, 0.96) 0%, rgba(11, 16, 28, 0.98) 60%, rgba(28, 19, 48, 0.92) 100%)',
      }}
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-center">
        {/* Column 1: Arena Header + Controls + Human Quick-Scalp Buttons */}
        <div className="lg:col-span-4 flex flex-col gap-1.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="p-1 rounded"
                style={{ backgroundColor: 'rgba(167, 139, 250, 0.16)', color: '#a78bfa' }}
              >
                <BattleArenaIcon className="w-3.5 h-3.5" />
              </span>
              <span className="font-display text-xs font-bold tracking-wider uppercase text-slate-100 truncate">
                Live Algo Battle
              </span>
              <span
                data-testid="battle-timer-badge"
                className="px-1.5 py-0.5 rounded text-[10px] font-mono-num font-bold"
                style={{
                  backgroundColor: battle.finished
                    ? 'rgba(251, 191, 36, 0.2)'
                    : 'rgba(34, 211, 238, 0.16)',
                  color: battle.finished ? '#fbbf24' : '#22d3ee',
                }}
              >
                {timerLabel}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid="battle-reset-btn"
                onClick={onResetBattle}
                title="Restart Battle"
                className="p-1 rounded border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
              >
                <RefreshIcon className="w-3 h-3" />
              </button>
              <button
                type="button"
                data-testid="battle-close-btn"
                onClick={onCloseBattle}
                title="Close Arena HUD"
                className="p-1 rounded border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
              >
                <CloseIcon className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Mode + Speed Strip */}
          <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono-num">
            {(
              [
                { id: 'sprint-60s', label: '60s Sprint' },
                { id: 'continuous', label: 'Continuous' },
              ] as const
            ).map((m) => {
              const active = battle.mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  data-testid={`battle-mode-${m.id}`}
                  onClick={() => onChangeMode(m.id)}
                  className="px-2 py-0.5 rounded border cursor-pointer font-semibold"
                  style={{
                    borderColor: active ? '#a78bfa' : '#2a3954',
                    backgroundColor: active ? 'rgba(167, 139, 250, 0.18)' : 'transparent',
                    color: active ? '#e9d5ff' : '#94a3b8',
                  }}
                >
                  {m.label}
                </button>
              );
            })}

            <div className="inline-flex rounded border border-slate-700 overflow-hidden ml-auto">
              {([1, 3] as const).map((sp) => (
                <button
                  key={sp}
                  type="button"
                  data-testid={`battle-speed-${sp}x`}
                  onClick={() => onChangeSpeed(sp)}
                  className="px-2 py-0.5 font-bold cursor-pointer"
                  style={{
                    backgroundColor: speed === sp ? '#f59e0b' : 'transparent',
                    color: speed === sp ? '#06080d' : '#94a3b8',
                  }}
                >
                  {sp}x
                </button>
              ))}
            </div>
          </div>

          {/* Direct Human Scalp Controls */}
          <div className="grid grid-cols-3 gap-1.5 font-mono-num">
            <button
              type="button"
              data-testid="battle-scalp-buy"
              onClick={() => onQuickScalp('buy')}
              className="py-1 px-2 rounded text-[10.5px] font-bold uppercase tracking-wide cursor-pointer transition-all hover:brightness-115 active:scale-95"
              style={{ backgroundColor: '#059669', color: '#ffffff' }}
            >
              Buy {scalpQty}
            </button>
            <button
              type="button"
              data-testid="battle-scalp-sell"
              onClick={() => onQuickScalp('sell')}
              className="py-1 px-2 rounded text-[10.5px] font-bold uppercase tracking-wide cursor-pointer transition-all hover:brightness-115 active:scale-95"
              style={{ backgroundColor: '#e11d48', color: '#ffffff' }}
            >
              Sell {scalpQty}
            </button>
            <button
              type="button"
              data-testid="battle-scalp-flatten"
              onClick={onFlattenHuman}
              className="py-1 px-2 rounded text-[10.5px] font-bold uppercase tracking-wide border cursor-pointer transition-all hover:brightness-125"
              style={{
                borderColor: '#475569',
                backgroundColor: '#1e293b',
                color: '#e2e8f0',
              }}
            >
              Flatten
            </button>
          </div>
        </div>

        {/* Column 2: Live 3-Way Leaderboard */}
        <div
          className="lg:col-span-5 flex flex-col gap-1 font-mono-num min-w-0"
          data-testid="battle-leaderboard"
        >
          {leaderboard.map((row) => {
            const isPos = row.pnlUsd >= 0;
            const rankColor =
              row.rank === 1 ? '#fbbf24' : row.rank === 2 ? '#cbd5e1' : '#64748b';
            return (
              <div
                key={row.actor}
                data-testid={`battle-row-${row.actor}`}
                className="flex items-center justify-between gap-2 px-2 py-1 rounded border text-[10.5px]"
                style={{
                  borderColor:
                    row.rank === 1 ? 'rgba(251, 191, 36, 0.45)' : 'rgba(51, 65, 85, 0.65)',
                  backgroundColor:
                    row.rank === 1 ? 'rgba(251, 191, 36, 0.07)' : 'rgba(6, 10, 20, 0.68)',
                }}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-5 text-center font-bold text-[10px] shrink-0"
                    style={{ color: rankColor }}
                  >
                    #{row.rank}
                  </span>
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: row.color }}
                  />
                  <span className="font-bold text-slate-100 truncate">{row.name}</span>
                  <span
                    className="hidden sm:inline px-1 py-0.2 rounded text-[9px] font-semibold shrink-0"
                    style={{
                      backgroundColor: 'rgba(30, 41, 59, 0.9)',
                      color: '#94a3b8',
                    }}
                  >
                    {row.positionLabel}
                  </span>
                </div>

                <div className="flex items-center gap-2.5 shrink-0 text-right">
                  <span className="hidden xl:inline text-[9.5px] text-slate-400 max-w-[115px] truncate">
                    {row.lastSignal}
                  </span>
                  <span className="text-[9.5px] text-slate-400">
                    {row.tradesCount}T · {row.winRatePct.toFixed(0)}%W
                  </span>
                  <span
                    className="font-bold min-w-[92px]"
                    style={{ color: isPos ? '#34d399' : '#fb7185' }}
                  >
                    {isPos ? '+$' : '-$'}
                    {Math.abs(row.pnlUsd).toFixed(1)} ({isPos ? '+' : ''}
                    {row.pnlPct.toFixed(2)}%)
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Column 3: Live 3-Line Racing Equity Curve SVG */}
        <div
          className="lg:col-span-3 rounded border p-1.5 flex flex-col justify-between"
          style={{
            borderColor: 'rgba(51, 65, 85, 0.75)',
            backgroundColor: 'rgba(5, 8, 17, 0.85)',
          }}
        >
          <div className="flex items-center justify-between text-[9px] font-mono-num px-1 mb-0.5">
            <span className="text-slate-400 uppercase tracking-wider">Equity Race ($)</span>
            <div className="flex items-center gap-2">
              <span style={{ color: '#22d3ee' }}>YOU</span>
              <span style={{ color: '#a78bfa' }}>MM</span>
              <span style={{ color: '#fbbf24' }}>APX</span>
            </div>
          </div>

          <svg
            data-testid="battle-equity-race-svg"
            viewBox={`0 0 ${raceChart.W} ${raceChart.H}`}
            className="w-full h-[70px] block overflow-visible"
            role="img"
            aria-label="Live 3-Way Algo Battle Equity Race"
          >
            {/* Zero baseline */}
            <line
              x1={4}
              y1={raceChart.zeroY}
              x2={raceChart.W - 4}
              y2={raceChart.zeroY}
              stroke="rgba(148, 163, 184, 0.28)"
              strokeDasharray="3 3"
              strokeWidth={1}
            />
            {raceChart.paths.map((p) => (
              <g key={p.actor}>
                <path
                  d={p.d}
                  fill="none"
                  stroke={p.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <circle
                  cx={p.last.x}
                  cy={p.last.y}
                  r={3}
                  fill={p.color}
                  stroke="#050811"
                  strokeWidth={1}
                />
              </g>
            ))}
          </svg>
        </div>
      </div>
    </section>
  );
};

export default AlgoBattleHud;
