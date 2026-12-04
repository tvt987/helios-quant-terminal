import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MARKETS_BY_SYMBOL, MARKET_LIST, roundToTick } from './data/markets';
import {
  createAlgoBattleState,
  getQuickScalpQty,
  recordHumanBattleFill,
  seedBookmapState,
  stepAlgoBattleTick,
  stepBookmapOnTick,
} from './engines/bookmapBattleEngine';
import {
  applyLiquidityShock,
  cancelRestingOrder,
  closePositionAtMarket,
  computeDeskRiskSummary,
  createInitialDeskAccount,
  createInitialMarketsMap,
  executeOrder,
  modifyRestingOrderPrice,
  revalueAccountPositions,
  simulateMarketTick,
} from './engines/matchingEngine';
import { TRANSLATIONS } from './i18n/translations';
import type {
  AlgoBattleState,
  BattleMode,
  BookmapState,
  DeskAccountState,
  IndicatorToggles,
  Locale,
  MarketState,
  MarketSymbol,
  OrderRequest,
  OrderSide,
  RiskRewardDrawing,
  ShockType,
  TerminalView,
  ThemeMode,
  Timeframe,
} from './types/quant';
import {
  clearDeskSnapshot,
  loadDeskSnapshot,
  saveDeskSnapshot,
} from './utils/exportAndPayment';
import {
  isEditableKeyboardTarget,
  resolveStudioShortcutAction,
} from './utils/studioMotion';
import {
  CandlestickIcon,
  CpuBacktestIcon,
  GlobeIcon,
  HeliosLogoIcon,
  KeyLicenseIcon,
  MoonIcon,
  OptionsSurfaceIcon,
  PauseIcon,
  PlayIcon,
  ShieldRiskIcon,
  SmartRouterIcon,
  SunIcon,
  VarVolatilityIcon,
} from './components/Icons';
import { ShockLabBar } from './components/ShockLabBar';

const QuantChartCanvas = React.lazy(() =>
  import('./components/QuantChartCanvas').then((m) => ({ default: m.QuantChartCanvas })),
);
const OrderBookPanel = React.lazy(() =>
  import('./components/OrderBookPanel').then((m) => ({ default: m.OrderBookPanel })),
);
const OrderTicketPanel = React.lazy(() =>
  import('./components/OrderTicketPanel').then((m) => ({ default: m.OrderTicketPanel })),
);
const PositionsBlotterDock = React.lazy(() =>
  import('./components/PositionsBlotterDock').then((m) => ({ default: m.PositionsBlotterDock })),
);
const AlgoBattleHud = React.lazy(() => import('./components/AlgoBattleHud'));
const AlgoBacktestLab = React.lazy(() => import('./components/AlgoBacktestLab'));
const OptionsGreeksLab = React.lazy(() => import('./components/OptionsGreeksLab'));
const SmartOrderRouterPanel = React.lazy(() => import('./components/SmartOrderRouterPanel'));
const RiskVarVolatilityLab = React.lazy(() => import('./components/RiskVarVolatilityLab'));
const RiskMatrixView = React.lazy(() => import('./components/RiskMatrixView'));
const LicenseModal = React.lazy(() => import('./components/LicenseModal'));

function bootstrapInitialDesk(): {
  markets: Record<MarketSymbol, MarketState>;
  account: DeskAccountState;
} {
  const initMarkets = createInitialMarketsMap();
  const saved = loadDeskSnapshot();
  if (saved) {
    return {
      markets: initMarkets,
      account: revalueAccountPositions(saved, initMarkets, Date.now()),
    };
  }

  let acc = createInitialDeskAccount();
  const seedBtc = executeOrder(
    initMarkets['BTC/USDT'],
    acc,
    { symbol: 'BTC/USDT', side: 'buy', type: 'market', qty: 0.35, leverage: 5 },
    Date.now() - 420_000,
  );
  initMarkets['BTC/USDT'] = seedBtc.market;
  acc = seedBtc.account;

  // Seed 1 live resting Buy Limit order directly visible & draggable on the Bookmap chart!
  const btcCfg = MARKETS_BY_SYMBOL['BTC/USDT'];
  const restingBidPrice = roundToTick(
    initMarkets['BTC/USDT'].book.midPrice * 0.9945,
    btcCfg.tickSize,
  );
  const seedLimit = executeOrder(
    initMarkets['BTC/USDT'],
    acc,
    {
      symbol: 'BTC/USDT',
      side: 'buy',
      type: 'limit',
      qty: 0.2,
      price: restingBidPrice,
      leverage: 5,
    },
    Date.now() - 240_000,
  );
  initMarkets['BTC/USDT'] = seedLimit.market;
  acc = seedLimit.account;

  const seedVn30 = executeOrder(
    initMarkets.VN30F1M,
    acc,
    { symbol: 'VN30F1M', side: 'buy', type: 'market', qty: 4, leverage: 5 },
    Date.now() - 180_000,
  );
  initMarkets.VN30F1M = seedVn30.market;
  acc = seedVn30.account;

  return { markets: initMarkets, account: revalueAccountPositions(acc, initMarkets, Date.now()) };
}

export const App: React.FC = () => {
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [locale, setLocale] = useState<Locale>('en');
  const [activeView, setActiveView] = useState<TerminalView>('desk');
  const [activeSymbol, setActiveSymbol] = useState<MarketSymbol>('BTC/USDT');
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
  const [isLive, setIsLive] = useState<boolean>(true);
  const [speed, setSpeed] = useState<1 | 3>(1);
  const [licenseOpen, setLicenseOpen] = useState<boolean>(false);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [resetViewSeq, setResetViewSeq] = useState<number>(0);

  const [indicators, setIndicators] = useState<IndicatorToggles>({
    ema9: true,
    ema21: true,
    bollinger: false,
    vwap: true,
    rsi: true,
    macd: false,
  });

  const initialDeskRef = useRef<ReturnType<typeof bootstrapInitialDesk> | null>(null);
  if (!initialDeskRef.current) {
    initialDeskRef.current = bootstrapInitialDesk();
  }

  const [markets, setMarkets] = useState<Record<MarketSymbol, MarketState>>(
    () => initialDeskRef.current!.markets,
  );
  const [account, setAccount] = useState<DeskAccountState>(
    () => initialDeskRef.current!.account,
  );

  const [bookmap, setBookmap] = useState<BookmapState>(() =>
    seedBookmapState(
      'BTC/USDT',
      initialDeskRef.current!.markets['BTC/USDT'].candlesByTf['15m'],
      initialDeskRef.current!.markets['BTC/USDT'].book,
    ),
  );

  const [battle, setBattle] = useState<AlgoBattleState | null>(null);

  const [quotedPrice, setQuotedPrice] = useState<{
    price: number;
    side: OrderSide;
    seq: number;
  } | null>(null);

  const [lastFeedback, setLastFeedback] = useState<{
    text: string;
    tone: 'ok' | 'err' | 'info';
  } | null>(null);

  // Refs for atomic lockstep tick simulation without nested setState
  const marketsRef = useRef(markets);
  const accountRef = useRef(account);
  const bookmapRef = useRef(bookmap);
  const battleRef = useRef(battle);
  const activeSymbolRef = useRef(activeSymbol);
  const timeframeRef = useRef(timeframe);

  marketsRef.current = markets;
  accountRef.current = account;
  bookmapRef.current = bookmap;
  battleRef.current = battle;
  activeSymbolRef.current = activeSymbol;
  timeframeRef.current = timeframe;

  const t = TRANSLATIONS[locale];

  // Sync HTML data-theme attribute
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Persist account state to localStorage
  useEffect(() => {
    saveDeskSnapshot(account);
  }, [account]);

  // Re-seed Bookmap Liquidity Heatmap whenever active symbol or timeframe changes
  useEffect(() => {
    const m = marketsRef.current[activeSymbol];
    const seeded = seedBookmapState(activeSymbol, m.candlesByTf[timeframe], m.book);
    setBookmap(seeded);
    bookmapRef.current = seeded;

    if (battleRef.current?.active && battleRef.current.symbol !== activeSymbol) {
      const curRisk = computeDeskRiskSummary(accountRef.current);
      const nextBattle = createAlgoBattleState(
        activeSymbol,
        curRisk.equityUsd,
        battleRef.current.mode,
        Date.now(),
      );
      setBattle(nextBattle);
      battleRef.current = nextBattle;
    }
  }, [activeSymbol, timeframe]);

  // Live Institutional Tick Engine (Atomic Lockstep; pauses automatically when tab is hidden)
  useEffect(() => {
    if (!isLive) return;
    const intervalMs = speed === 3 ? 420 : 1250;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const now = Date.now();
      const prevMarkets = marketsRef.current;
      const nextMarkets = { ...prevMarkets };
      let workingAcc = accountRef.current;

      for (const m of MARKET_LIST) {
        const stepped = simulateMarketTick(nextMarkets[m.symbol], workingAcc, now);
        nextMarkets[m.symbol] = stepped.market;
        workingAcc = stepped.account;
      }
      const nextAcc = revalueAccountPositions(workingAcc, nextMarkets, now);

      const sym = activeSymbolRef.current;
      const tf = timeframeRef.current;
      const activeMkt = nextMarkets[sym];
      const nextBookmap = stepBookmapOnTick(
        bookmapRef.current,
        activeMkt.candlesByTf[tf],
        activeMkt.book,
        activeMkt.tape,
        activeMkt.tickCounter,
      );

      marketsRef.current = nextMarkets;
      accountRef.current = nextAcc;
      bookmapRef.current = nextBookmap;

      setMarkets(nextMarkets);
      setAccount(nextAcc);
      setBookmap(nextBookmap);

      const curBattle = battleRef.current;
      if (curBattle && curBattle.active && !curBattle.finished) {
        const nextRisk = computeDeskRiskSummary(nextAcc);
        const nextBattle = stepAlgoBattleTick(
          curBattle,
          activeMkt,
          activeMkt.candlesByTf[tf],
          nextBookmap,
          nextRisk.equityUsd,
          intervalMs / 1000,
          now,
        );
        battleRef.current = nextBattle;
        setBattle(nextBattle);
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [isLive, speed]);

  // VIP Pro Studio + Institutional Keyboard Shortcuts (1-6 / Alt+1-6 views, Space Live/Pause, R Reset Chart, L EN/VI, ? Legend)
  useEffect(() => {
    const viewOrder: TerminalView[] = ['desk', 'backtest', 'options', 'router', 'var-vol', 'risk'];
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableKeyboardTarget(e.target)) return;

      // Preserve legacy Alt+1..6 view navigation
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key >= '1' && e.key <= '6') {
        const nextView = viewOrder[Number(e.key) - 1];
        if (nextView) setActiveView(nextView);
        return;
      }

      if (e.key === 'Escape') {
        if (licenseOpen) {
          setLicenseOpen(false);
          return;
        }
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
      }

      const action = resolveStudioShortcutAction(e, {
        viewCount: viewOrder.length,
        shortcutsOpen,
      });
      if (!action) return;

      if (action.type === 'select-view') {
        const nextView = viewOrder[action.index];
        if (nextView) setActiveView(nextView);
      } else if (action.type === 'toggle-play') {
        e.preventDefault();
        setIsLive((prev) => !prev);
      } else if (action.type === 'reset-view') {
        setResetViewSeq((prev) => prev + 1);
      } else if (action.type === 'toggle-lang') {
        setLocale((prev) => (prev === 'en' ? 'vi' : 'en'));
      } else if (action.type === 'toggle-shortcuts') {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      } else if (action.type === 'close-shortcuts') {
        setShortcutsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [licenseOpen, shortcutsOpen]);

  const activeMarket = markets[activeSymbol];
  const activeCfg = MARKETS_BY_SYMBOL[activeSymbol];
  const risk = useMemo(() => computeDeskRiskSummary(account), [account]);

  const activeRestingOrders = useMemo(
    () => account.restingOrders.filter((o) => o.symbol === activeSymbol),
    [account.restingOrders, activeSymbol],
  );

  const handleToggleIndicator = useCallback((key: keyof IndicatorToggles) => {
    setIndicators((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleSelectBookPrice = useCallback((price: number, suggestedSide: OrderSide) => {
    setQuotedPrice((prev) => ({ price, side: suggestedSide, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const handleSubmitOrder = useCallback(
    (request: OrderRequest, customReason?: string) => {
      const now = Date.now();
      const targetMarket = marketsRef.current[request.symbol];
      const exec = executeOrder(targetMarket, accountRef.current, request, now);
      if (!exec.result.accepted) {
        setLastFeedback({
          text: exec.result.reason ?? 'Order rejected',
          tone: 'err',
        });
        return;
      }

      const nextMarkets = { ...marketsRef.current, [request.symbol]: exec.market };
      const nextAcc = revalueAccountPositions(exec.account, nextMarkets, now);
      marketsRef.current = nextMarkets;
      accountRef.current = nextAcc;
      setMarkets(nextMarkets);
      setAccount(nextAcc);

      if (request.symbol === activeSymbolRef.current) {
        const tf = timeframeRef.current;
        const nextBm = stepBookmapOnTick(
          bookmapRef.current,
          exec.market.candlesByTf[tf],
          exec.market.book,
          exec.market.tape,
          exec.market.tickCounter,
        );
        bookmapRef.current = nextBm;
        setBookmap(nextBm);

        // Plot cyan YOU execution marker on candles if Battle Arena is active
        if (battleRef.current?.active && exec.result.filledQty > 0) {
          const realized = exec.result.fills.reduce((s, f) => s + f.realizedPnlUsd, 0);
          const candles = exec.market.candlesByTf[tf];
          const updatedBattle = recordHumanBattleFill(
            battleRef.current,
            request.side,
            exec.result.filledQty,
            exec.result.vwapPrice,
            realized,
            candles.length - 1,
            candles[candles.length - 1].time,
            customReason ?? 'Desk Fill',
          );
          battleRef.current = updatedBattle;
          setBattle(updatedBattle);
        }
      }

      const cfg = MARKETS_BY_SYMBOL[request.symbol];
      if (exec.result.status === 'filled') {
        setLastFeedback({
          text: `FILLED ${request.side.toUpperCase()} ${exec.result.filledQty.toFixed(cfg.qtyDecimals)} ${request.symbol} @ ${exec.result.vwapPrice.toFixed(cfg.priceDecimals)} | Slip ${exec.result.slippageBps.toFixed(2)} bps | Fee $${exec.result.totalFeeUsd.toFixed(2)}`,
          tone: 'ok',
        });
      } else if (exec.result.status === 'twap-active') {
        setLastFeedback({
          text: `TWAP ACTIVE: Slice 1 filled (${exec.result.filledQty.toFixed(cfg.qtyDecimals)}), ${exec.result.remainingQty.toFixed(cfg.qtyDecimals)} queued across upcoming ticks`,
          tone: 'info',
        });
      } else {
        setLastFeedback({
          text: `${exec.result.status.toUpperCase()}: ${request.type.toUpperCase()} ${request.side.toUpperCase()} ${exec.result.remainingQty.toFixed(cfg.qtyDecimals)} @ ${exec.result.vwapPrice.toFixed(cfg.priceDecimals)}`,
          tone: 'info',
        });
      }
    },
    [],
  );

  // 1-Click DOM Instant Resting Limit Order -> appears immediately as draggable line on chart
  const handleInstantLimitOrder = useCallback(
    (price: number, side: OrderSide, qty: number) => {
      const sym = activeSymbolRef.current;
      const cfg = MARKETS_BY_SYMBOL[sym];
      handleSubmitOrder(
        {
          symbol: sym,
          side,
          type: 'limit',
          qty,
          price,
          leverage: Math.min(5, cfg.maxLeverage),
        },
        'DOM 1-Click',
      );
    },
    [handleSubmitOrder],
  );

  // Direct Canvas Vertical Drag to Modify Resting Limit Price
  const handleModifyOrderPrice = useCallback((orderId: string, newPrice: number) => {
    const sym = activeSymbolRef.current;
    const cfg = MARKETS_BY_SYMBOL[sym];
    const now = Date.now();
    const res = modifyRestingOrderPrice(
      marketsRef.current[sym],
      accountRef.current,
      orderId,
      newPrice,
      now,
    );
    const nextMarkets = { ...marketsRef.current, [sym]: res.market };
    const nextAcc = revalueAccountPositions(res.account, nextMarkets, now);
    marketsRef.current = nextMarkets;
    accountRef.current = nextAcc;
    setMarkets(nextMarkets);
    setAccount(nextAcc);

    if (res.filledImmediately) {
      setLastFeedback({
        text: `FILLED AMENDED ORDER ${orderId} @ ${newPrice.toFixed(cfg.priceDecimals)}`,
        tone: 'ok',
      });
    } else if (res.updatedOrder) {
      setLastFeedback({
        text: `MODIFIED ${res.updatedOrder.side.toUpperCase()} LIMIT ${orderId} -> ${res.updatedOrder.price.toFixed(cfg.priceDecimals)}`,
        tone: 'info',
      });
    }
  }, []);

  // 1-Click "Execute R:R Order" directly from Chart Risk-Reward Planner Box
  const handleExecuteRiskReward = useCallback(
    (box: RiskRewardDrawing) => {
      const sym = activeSymbolRef.current;
      const mkt = marketsRef.current[sym];
      const entrySide: OrderSide = box.side === 'long' ? 'buy' : 'sell';
      const tpSide: OrderSide = box.side === 'long' ? 'sell' : 'buy';
      const nearMarket =
        Math.abs(box.entryPrice - mkt.book.midPrice) / Math.max(1, mkt.book.midPrice) <= 0.0018;

      handleSubmitOrder(
        {
          symbol: sym,
          side: entrySide,
          type: nearMarket ? 'market' : 'limit',
          qty: box.qty,
          price: nearMarket ? undefined : box.entryPrice,
          leverage: box.leverage,
        },
        'Chart R:R Exec',
      );

      // Place companion Take-Profit resting Limit order on chart
      handleSubmitOrder(
        {
          symbol: sym,
          side: tpSide,
          type: 'limit',
          qty: box.qty,
          price: box.takeProfitPrice,
          leverage: box.leverage,
        },
        'R:R Take-Profit',
      );
    },
    [handleSubmitOrder],
  );

  const handleTriggerShock = useCallback((shockType: ShockType) => {
    const now = Date.now();
    const sym = activeSymbolRef.current;
    const tf = timeframeRef.current;
    const res = applyLiquidityShock(marketsRef.current[sym], accountRef.current, shockType, now);
    const nextMarkets = { ...marketsRef.current, [sym]: res.market };
    const nextAcc = revalueAccountPositions(res.account, nextMarkets, now);
    const nextBm = stepBookmapOnTick(
      bookmapRef.current,
      res.market.candlesByTf[tf],
      res.market.book,
      res.market.tape,
      res.market.tickCounter,
    );

    marketsRef.current = nextMarkets;
    accountRef.current = nextAcc;
    bookmapRef.current = nextBm;

    setMarkets(nextMarkets);
    setAccount(nextAcc);
    setBookmap(nextBm);
    setLastFeedback({
      text: res.summary,
      tone: shockType === 'flash-crash' ? 'err' : shockType === 'restore-liquidity' ? 'ok' : 'info',
    });
  }, []);

  const handleClosePosition = useCallback((symbol: MarketSymbol) => {
    const now = Date.now();
    const res = closePositionAtMarket(marketsRef.current[symbol], accountRef.current, symbol, now);
    const nextMarkets = { ...marketsRef.current, [symbol]: res.market };
    const nextAcc = revalueAccountPositions(res.account, nextMarkets, now);
    marketsRef.current = nextMarkets;
    accountRef.current = nextAcc;
    setMarkets(nextMarkets);
    setAccount(nextAcc);

    if (res.result?.accepted) {
      if (symbol === activeSymbolRef.current && battleRef.current?.active && res.result.filledQty > 0) {
        const realized = res.result.fills.reduce((s, f) => s + f.realizedPnlUsd, 0);
        const candles = res.market.candlesByTf[timeframeRef.current];
        const closeSide: OrderSide = res.result.fills[0]?.side ?? 'sell';
        const nextBattle = recordHumanBattleFill(
          battleRef.current,
          closeSide,
          res.result.filledQty,
          res.result.vwapPrice,
          realized,
          candles.length - 1,
          candles[candles.length - 1].time,
          'Flatten MKT',
        );
        battleRef.current = nextBattle;
        setBattle(nextBattle);
      }
      setLastFeedback({
        text: `CLOSED ${symbol} position @ ${res.result.vwapPrice.toFixed(MARKETS_BY_SYMBOL[symbol].priceDecimals)}`,
        tone: 'ok',
      });
    }
  }, []);

  const handleCancelOrder = useCallback((orderId: string, symbol: MarketSymbol) => {
    const res = cancelRestingOrder(marketsRef.current[symbol], accountRef.current, orderId);
    const nextMarkets = { ...marketsRef.current, [symbol]: res.market };
    marketsRef.current = nextMarkets;
    accountRef.current = res.account;
    setMarkets(nextMarkets);
    setAccount(res.account);
    setLastFeedback({ text: `CANCELLED order ${orderId}`, tone: 'info' });
  }, []);

  const handleResetDesk = useCallback(() => {
    clearDeskSnapshot();
    const freshMarkets = createInitialMarketsMap();
    const freshAcc = createInitialDeskAccount();
    marketsRef.current = freshMarkets;
    accountRef.current = freshAcc;
    setMarkets(freshMarkets);
    setAccount(freshAcc);
    const sym = activeSymbolRef.current;
    const tf = timeframeRef.current;
    const freshBm = seedBookmapState(sym, freshMarkets[sym].candlesByTf[tf], freshMarkets[sym].book);
    bookmapRef.current = freshBm;
    setBookmap(freshBm);
    setLastFeedback({ text: 'Desk reset to $250,000.00 institutional margin account', tone: 'info' });
  }, []);

  // Live Algo Battle Arena Controls
  const handleToggleBattle = useCallback(() => {
    if (battleRef.current?.active) {
      battleRef.current = null;
      setBattle(null);
      return;
    }
    const sym = activeSymbolRef.current;
    const curRisk = computeDeskRiskSummary(accountRef.current);
    const fresh = createAlgoBattleState(sym, curRisk.equityUsd, 'sprint-60s', Date.now());
    battleRef.current = fresh;
    setBattle(fresh);
    // Switch to 1m live scalp tape so bot & human execution markers plot cleanly across streaming bars
    setTimeframe('1m');
    timeframeRef.current = '1m';
    setIsLive(true);
  }, []);

  const handleResetBattle = useCallback((modeOverride?: BattleMode) => {
    const sym = activeSymbolRef.current;
    const curRisk = computeDeskRiskSummary(accountRef.current);
    const mode = modeOverride ?? battleRef.current?.mode ?? 'sprint-60s';
    const fresh = createAlgoBattleState(sym, curRisk.equityUsd, mode, Date.now());
    battleRef.current = fresh;
    setBattle(fresh);
    setIsLive(true);
  }, []);

  const handleBattleQuickScalp = useCallback(
    (side: OrderSide) => {
      const sym = activeSymbolRef.current;
      const cfg = MARKETS_BY_SYMBOL[sym];
      handleSubmitOrder(
        {
          symbol: sym,
          side,
          type: 'market',
          qty: getQuickScalpQty(sym),
          leverage: Math.min(5, cfg.maxLeverage),
        },
        `Arena ${side.toUpperCase()} Scalp`,
      );
    },
    [handleSubmitOrder],
  );

  return (
    <div
      className="min-h-screen w-full max-w-full overflow-x-hidden flex flex-col"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Top Institutional Workstation Header (Single-row crisp layout at 1440px) */}
      <header
        className="sticky top-0 z-30 border-b px-2.5 py-1.5 flex flex-wrap xl:flex-nowrap items-center justify-between gap-2 no-print"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        {/* Brand + Navigation Tabs */}
        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <HeliosLogoIcon className="w-6 h-6" />
            <div className="leading-tight">
              <div className="font-display text-[13px] font-bold tracking-wider flex items-center gap-1">
                {t.brandTitle}
                <span
                  className="text-[8.5px] font-mono-num px-1 py-0.5 rounded font-bold"
                  style={{ backgroundColor: 'var(--accent-amber-soft)', color: 'var(--accent-amber)' }}
                >
                  v5.0 PRO
                </span>
              </div>
              <div className="text-[8.5px] tracking-[0.14em] uppercase" style={{ color: 'var(--text-muted)' }}>
                {t.brandSubtitle}
              </div>
            </div>
          </div>

          <nav className="flex flex-wrap xl:flex-nowrap items-center gap-0.5" aria-label="Primary Terminal Views">
            {(
              [
                { id: 'desk', label: t.navDesk, icon: CandlestickIcon },
                { id: 'backtest', label: t.navBacktest, icon: CpuBacktestIcon },
                { id: 'options', label: t.navOptions, icon: OptionsSurfaceIcon },
                { id: 'router', label: t.navRouter, icon: SmartRouterIcon },
                { id: 'var-vol', label: t.navVarVol, icon: VarVolatilityIcon },
                { id: 'risk', label: t.navRisk, icon: ShieldRiskIcon },
              ] as const
            ).map((nav) => {
              const Icon = nav.icon;
              const active = activeView === nav.id;
              return (
                <button
                  key={nav.id}
                  type="button"
                  data-testid={`nav-${nav.id}`}
                  onClick={() => setActiveView(nav.id)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    border: active ? '1px solid var(--border-strong)' : '1px solid transparent',
                  }}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">{nav.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Live Telemetry + Engine Controls + EN/VI + Theme + 28.9M License */}
        <div className="flex flex-wrap xl:flex-nowrap items-center gap-1.5 shrink-0">
          <div
            className="hidden xl:flex items-center gap-2 px-2 py-1 rounded-md border font-mono-num text-[10.5px] whitespace-nowrap"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
          >
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Eq </span>
              <strong style={{ color: 'var(--text-primary)' }}>
                ${risk.equityUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}
              </strong>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>uPnL </span>
              <strong style={{ color: risk.unrealizedPnlUsd >= 0 ? 'var(--bid-color)' : 'var(--ask-color)' }}>
                {risk.unrealizedPnlUsd >= 0 ? '+$' : '-$'}{Math.abs(risk.unrealizedPnlUsd).toFixed(1)}
              </strong>
            </div>
          </div>

          <div
            className="inline-flex items-center rounded-md border overflow-hidden"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
          >
            <button
              type="button"
              data-testid="toggle-live-btn"
              onClick={() => setIsLive((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono-num font-bold cursor-pointer"
              style={{ color: isLive ? 'var(--bid-color)' : 'var(--text-muted)' }}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${isLive ? 'live-dot' : ''}`}
                style={{ backgroundColor: isLive ? 'var(--bid-color)' : 'var(--text-muted)' }}
              />
              {isLive ? <PauseIcon className="w-3 h-3" /> : <PlayIcon className="w-3 h-3" />}
              <span className="hidden md:inline">{isLive ? t.engineLive : t.enginePaused}</span>
            </button>
            <button
              type="button"
              data-testid="toggle-speed-btn"
              onClick={() => setSpeed((s) => (s === 1 ? 3 : 1))}
              className="px-2 py-1 text-[10px] font-mono-num font-bold border-l cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                color: speed === 3 ? 'var(--accent-amber)' : 'var(--text-secondary)',
              }}
            >
              {speed}x
            </button>
          </div>

          <button
            type="button"
            data-testid="toggle-locale-btn"
            onClick={() => setLocale((l) => (l === 'en' ? 'vi' : 'en'))}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md border text-[11px] font-mono-num font-bold cursor-pointer"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
            }}
          >
            <GlobeIcon className="w-3.5 h-3.5" />
            {locale.toUpperCase()}
          </button>

          <button
            type="button"
            data-testid="btn-shortcuts-toggle"
            aria-expanded={shortcutsOpen}
            aria-label={locale === 'vi' ? 'Phím tắt terminal (?)' : 'Terminal keyboard shortcuts (?)'}
            title={locale === 'vi' ? 'Phím tắt (?)' : 'Shortcuts (?)'}
            onClick={() => setShortcutsOpen((prev) => !prev)}
            className="hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-md border text-[11px] font-mono-num font-bold cursor-pointer transition-colors"
            style={{
              borderColor: shortcutsOpen ? 'var(--accent-amber)' : 'var(--border-hairline)',
              backgroundColor: shortcutsOpen ? 'var(--accent-amber-soft)' : 'var(--bg-elevated)',
              color: shortcutsOpen ? 'var(--accent-amber)' : 'var(--text-secondary)',
            }}
          >
            ?
          </button>

          <button
            type="button"
            data-testid="toggle-theme-btn"
            onClick={() => setTheme((th) => (th === 'dark' ? 'light' : 'dark'))}
            className="p-1.5 rounded-md border cursor-pointer"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
            }}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <SunIcon className="w-4 h-4" /> : <MoonIcon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            data-testid="open-license-btn"
            onClick={() => setLicenseOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-bold cursor-pointer transition-all hover:brightness-110"
            style={{
              backgroundColor: 'var(--accent-amber)',
              color: '#06080d',
            }}
          >
            <KeyLicenseIcon className="w-3.5 h-3.5" />
            <span>{t.licenseBtn}</span>
          </button>
        </div>
      </header>

      {/* Multi-Asset 6-Market Institutional Ticker Strip */}
      <div
        className="border-b px-3 py-1 overflow-x-auto terminal-scroll no-print"
        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex items-center gap-2 min-w-max">
          {MARKET_LIST.map((m) => {
            const st = markets[m.symbol];
            const isSelected = m.symbol === activeSymbol;
            const up = st.change24hPct >= 0;
            return (
              <button
                key={m.symbol}
                type="button"
                data-testid={`market-pill-${m.symbol}`}
                onClick={() => setActiveSymbol(m.symbol)}
                className="flex items-center gap-2.5 px-2.5 py-1 rounded-md border transition-all cursor-pointer font-mono-num"
                style={{
                  borderColor: isSelected ? 'var(--accent-amber)' : 'var(--border-hairline)',
                  backgroundColor: isSelected ? 'var(--bg-elevated)' : 'var(--bg-surface)',
                }}
              >
                <div className="text-left">
                  <div className="text-[11px] font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>
                    {m.symbol}
                  </div>
                  <div className="text-[9px] leading-tight" style={{ color: 'var(--text-muted)' }}>
                    {m.exchange}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>
                    {st.lastPrice.toFixed(m.priceDecimals)}
                  </div>
                  <div
                    className="text-[10px] font-semibold leading-tight"
                    style={{ color: up ? 'var(--bid-color)' : 'var(--ask-color)' }}
                  >
                    {up ? '+' : ''}
                    {st.change24hPct.toFixed(2)}%
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Workspace */}
      <main className="flex-1 w-full max-w-[1680px] mx-auto p-2 sm:p-2.5 flex flex-col gap-2 min-w-0">
        {activeView === 'desk' && (
          <>
            {/* Active Market Stats Strip */}
            <div
              className="panel-card rounded-lg px-3 py-1.5 flex flex-wrap items-center justify-between gap-3 font-mono-num"
              data-testid="active-market-banner"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-display text-base sm:text-lg font-bold tracking-tight">
                    {activeSymbol}
                  </span>
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded font-semibold uppercase"
                    style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--accent-cyan)' }}
                  >
                    {locale === 'vi' ? activeCfg.nameVi : activeCfg.nameEn}
                  </span>
                </div>
                <span
                  className="text-lg sm:text-xl font-bold"
                  style={{ color: activeMarket.change24hPct >= 0 ? 'var(--bid-color)' : 'var(--ask-color)' }}
                >
                  {activeMarket.lastPrice.toFixed(activeCfg.priceDecimals)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px]">
                <div>
                  <span className="block text-[9px] uppercase" style={{ color: 'var(--text-muted)' }}>
                    {t.change24h}
                  </span>
                  <span
                    className="font-bold"
                    style={{ color: activeMarket.change24hPct >= 0 ? 'var(--bid-color)' : 'var(--ask-color)' }}
                  >
                    {activeMarket.change24hPct >= 0 ? '+' : ''}
                    {activeMarket.change24hPct.toFixed(2)}%
                  </span>
                </div>
                <div>
                  <span className="block text-[9px] uppercase" style={{ color: 'var(--text-muted)' }}>
                    {t.spread}
                  </span>
                  <span className="font-bold" style={{ color: 'var(--accent-amber)' }}>
                    {activeMarket.book.spreadBps.toFixed(2)} bps
                  </span>
                </div>
                <div>
                  <span className="block text-[9px] uppercase" style={{ color: 'var(--text-muted)' }}>
                    {t.highLow24h}
                  </span>
                  <span>
                    {activeMarket.high24h.toFixed(activeCfg.priceDecimals)} /{' '}
                    {activeMarket.low24h.toFixed(activeCfg.priceDecimals)}
                  </span>
                </div>
                <div>
                  <span className="block text-[9px] uppercase" style={{ color: 'var(--text-muted)' }}>
                    {t.vol24h}
                  </span>
                  <span>${(activeMarket.volume24hUsd / 1e6).toFixed(1)}M</span>
                </div>
              </div>
            </div>

            {/* 1-Click Liquidity Stress Shock Lab + Launch Live Bot Battle Trigger */}
            <ShockLabBar
              shockRegime={activeMarket.shockRegime}
              liquidityHealth={activeMarket.book.liquidityHealth}
              spreadBps={activeMarket.book.spreadBps}
              t={t}
              onTriggerShock={handleTriggerShock}
              battleActive={Boolean(battle?.active)}
              onToggleBattle={handleToggleBattle}
            />

            {/* Docked Compact Live Algo Battle Arena HUD (Right above primary chart stage when active) */}
            {battle?.active && (
              <Suspense fallback={null}>
                <AlgoBattleHud
                  battle={battle}
                  humanEquityUsd={risk.equityUsd}
                  humanPosition={account.positions[activeSymbol]}
                  speed={speed}
                  onChangeSpeed={setSpeed}
                  onChangeMode={(m) => handleResetBattle(m)}
                  onQuickScalp={handleBattleQuickScalp}
                  onFlattenHuman={() => handleClosePosition(activeSymbol)}
                  onResetBattle={() => handleResetBattle()}
                  onCloseBattle={() => {
                    battleRef.current = null;
                    setBattle(null);
                  }}
                />
              </Suspense>
            )}

            {/* Core 3-Column Institutional Trading Grid: Wide Bookmap×TV Stage + L2 DOM Ladder + Ticket */}
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_285px_290px] xl:grid-cols-[minmax(0,1fr)_315px_315px] gap-2.5 items-stretch">
              <div className="min-w-0 flex flex-col">
                <Suspense
                  fallback={
                    <div
                      className="panel-card rounded-lg min-h-[460px] flex items-center justify-center font-mono-num text-xs"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Initializing Bookmap Canvas Stage...
                    </div>
                  }
                >
                  <QuantChartCanvas
                    symbol={activeSymbol}
                    candles={activeMarket.candlesByTf[timeframe]}
                    book={activeMarket.book}
                    bookmap={bookmap}
                    timeframe={timeframe}
                    onTimeframeChange={setTimeframe}
                    indicators={indicators}
                    onToggleIndicator={handleToggleIndicator}
                    theme={theme}
                    isLive={isLive}
                    resetViewSeq={resetViewSeq}
                    activePosition={account.positions[activeSymbol]}
                    restingOrders={activeRestingOrders}
                    battleMarkers={battle?.active ? battle.markers : []}
                    onModifyOrderPrice={handleModifyOrderPrice}
                    onCancelOrder={handleCancelOrder}
                    onExecuteRiskReward={handleExecuteRiskReward}
                  />
                </Suspense>
              </div>

              <div className="min-w-0 flex flex-col">
                <Suspense
                  fallback={
                    <div
                      className="panel-card rounded-lg min-h-[380px] flex items-center justify-center font-mono-num text-xs"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Loading L2 Order Book...
                    </div>
                  }
                >
                  <OrderBookPanel
                    book={activeMarket.book}
                    tape={activeMarket.tape}
                    t={t}
                    onSelectPrice={handleSelectBookPrice}
                    onInstantLimitOrder={handleInstantLimitOrder}
                  />
                </Suspense>
              </div>

              <div className="min-w-0 flex flex-col">
                <Suspense
                  fallback={
                    <div
                      className="panel-card rounded-lg min-h-[380px] flex items-center justify-center font-mono-num text-xs"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Loading Order Ticket...
                    </div>
                  }
                >
                  <OrderTicketPanel
                    market={activeMarket}
                    risk={risk}
                    t={t}
                    quotedPrice={quotedPrice}
                    onSubmitOrder={(req) => handleSubmitOrder(req)}
                    lastFeedback={lastFeedback}
                  />
                </Suspense>
              </div>
            </div>

            {/* Bottom Institutional Dock: Positions, Resting Orders, Live Fill Blotter & Risk */}
            <div className="cv-auto">
              <Suspense
                fallback={
                  <div
                    className="panel-card rounded-lg p-6 text-center font-mono-num text-xs"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Loading Positions &amp; Fill Blotter...
                  </div>
                }
              >
                <PositionsBlotterDock
                  account={account}
                  risk={risk}
                  t={t}
                  onClosePosition={handleClosePosition}
                  onCancelOrder={handleCancelOrder}
                  onSelectSymbol={setActiveSymbol}
                />
              </Suspense>
            </div>
          </>
        )}

        {activeView === 'backtest' && (
          <Suspense
            fallback={
              <div
                className="panel-card rounded-lg p-8 text-center text-xs font-mono-num"
                style={{ color: 'var(--text-muted)' }}
              >
                Loading Quantitative Algorithmic Backtester &amp; Grid-Search Lab...
              </div>
            }
          >
            <AlgoBacktestLab activeSymbol={activeSymbol} locale={locale} t={t} />
          </Suspense>
        )}

        {activeView === 'options' && (
          <Suspense
            fallback={
              <div
                className="panel-card rounded-lg p-8 text-center text-xs font-mono-num"
                style={{ color: 'var(--text-muted)' }}
              >
                Loading Black-Scholes Options Pricing, IV Smile &amp; Greeks Surface Lab...
              </div>
            }
          >
            <OptionsGreeksLab
              activeSymbol={activeSymbol}
              markets={markets}
              locale={locale}
              t={t}
            />
          </Suspense>
        )}

        {activeView === 'router' && (
          <Suspense
            fallback={
              <div
                className="panel-card rounded-lg p-8 text-center text-xs font-mono-num"
                style={{ color: 'var(--text-muted)' }}
              >
                Loading Multi-Venue Smart Order Router &amp; Implementation Shortfall Engine...
              </div>
            }
          >
            <SmartOrderRouterPanel
              activeSymbol={activeSymbol}
              markets={markets}
              t={t}
            />
          </Suspense>
        )}

        {activeView === 'var-vol' && (
          <Suspense
            fallback={
              <div
                className="panel-card rounded-lg p-8 text-center text-xs font-mono-num"
                style={{ color: 'var(--text-muted)' }}
              >
                Loading Institutional VaR / CVaR Historical-Shock Stress Studio &amp; SABR IV Smile...
              </div>
            }
          >
            <RiskVarVolatilityLab locale={locale} t={t} />
          </Suspense>
        )}

        {activeView === 'risk' && (
          <Suspense
            fallback={
              <div
                className="panel-card rounded-lg p-8 text-center text-xs font-mono-num"
                style={{ color: 'var(--text-muted)' }}
              >
                Loading 6-Asset Rolling Correlation &amp; Risk Matrix Engine...
              </div>
            }
          >
            <RiskMatrixView
              account={account}
              risk={risk}
              markets={markets}
              activeSymbol={activeSymbol}
              t={t}
              onResetDesk={handleResetDesk}
            />
          </Suspense>
        )}
      </main>

      {/* Footer */}
      <footer
        className="border-t px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono-num no-print"
        style={{
          borderColor: 'var(--border-hairline)',
          backgroundColor: 'var(--bg-surface)',
          color: 'var(--text-muted)',
        }}
      >
        <span>
          HELIOS QUANT TERMINAL v5.0 • Bookmap L2 Liquidity Heatmap, TradingView Pro Drawing, Live Algo Battle Arena, VaR/CVaR &amp; FastAPI Stack • TVT Studio
        </span>
        <span>
          Simulated Institutional Paper Desk · Zero Custody · Shortcuts: 1-6 / Space / R / L / ?
        </span>
      </footer>

      {/* VIP Pro Terminal Keyboard Shortcut Legend Pill */}
      {shortcutsOpen && (
        <div
          role="dialog"
          aria-label={locale === 'vi' ? 'Phím tắt Terminal' : 'Terminal Keyboard Shortcuts'}
          data-testid="studio-shortcut-legend"
          className="no-print fixed right-4 bottom-12 z-50 w-[min(320px,calc(100vw-2rem))] rounded-lg border p-3.5 shadow-2xl backdrop-blur-md"
          style={{
            borderColor: 'var(--border-strong)',
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          <div
            className="mb-2 flex items-center justify-between border-b pb-1.5"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <span
              className="font-mono-num text-[10px] font-bold tracking-[0.14em] uppercase"
              style={{ color: 'var(--accent-amber)' }}
            >
              {locale === 'vi' ? 'PHÍM TẮT DESK' : 'DESK SHORTCUTS'}
            </span>
            <button
              type="button"
              onClick={() => setShortcutsOpen(false)}
              className="rounded px-1.5 py-0.5 font-mono-num text-[10px] cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              ESC
            </button>
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 font-mono-num text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <dt style={{ color: 'var(--text-muted)' }}>
                {locale === 'vi' ? 'Chuyển Tab' : 'Switch Views'}
              </dt>
              <dd
                className="rounded border px-1.5 py-0.5 text-[10px] font-bold"
                style={{
                  borderColor: 'var(--border-strong)',
                  backgroundColor: 'var(--bg-canvas)',
                  color: 'var(--text-primary)',
                }}
              >
                1-6
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt style={{ color: 'var(--text-muted)' }}>
                {locale === 'vi' ? 'Chạy/Dừng' : 'Live/Pause'}
              </dt>
              <dd
                className="rounded border px-1.5 py-0.5 text-[10px] font-bold"
                style={{
                  borderColor: 'var(--border-strong)',
                  backgroundColor: 'var(--bg-canvas)',
                  color: 'var(--text-primary)',
                }}
              >
                Space
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt style={{ color: 'var(--text-muted)' }}>
                {locale === 'vi' ? 'Reset biểu đồ' : 'Reset Chart'}
              </dt>
              <dd
                className="rounded border px-1.5 py-0.5 text-[10px] font-bold"
                style={{
                  borderColor: 'var(--border-strong)',
                  backgroundColor: 'var(--bg-canvas)',
                  color: 'var(--text-primary)',
                }}
              >
                R
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt style={{ color: 'var(--text-muted)' }}>
                {locale === 'vi' ? 'Ngôn ngữ' : 'Language'}
              </dt>
              <dd
                className="rounded border px-1.5 py-0.5 text-[10px] font-bold"
                style={{
                  borderColor: 'var(--border-strong)',
                  backgroundColor: 'var(--bg-canvas)',
                  color: 'var(--text-primary)',
                }}
              >
                L
              </dd>
            </div>
            <div
              className="col-span-2 flex items-center justify-between gap-2 border-t pt-1.5"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <dt style={{ color: 'var(--text-muted)' }}>
                {locale === 'vi' ? 'Ẩn/Hiện bảng phím tắt' : 'Toggle shortcuts'}
              </dt>
              <dd
                className="rounded border px-1.5 py-0.5 text-[10px] font-bold"
                style={{
                  borderColor: 'var(--border-strong)',
                  backgroundColor: 'var(--bg-canvas)',
                  color: 'var(--text-primary)',
                }}
              >
                ?
              </dd>
            </div>
          </dl>
        </div>
      )}

      {/* Live MBBank VietQR Institutional License Modal (Lazy-Loaded) */}
      {licenseOpen && (
        <Suspense fallback={null}>
          <LicenseModal
            open={licenseOpen}
            locale={locale}
            t={t}
            onClose={() => setLicenseOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
};

export default App;
