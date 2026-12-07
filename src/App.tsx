import React, {
  Suspense,
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { DeskRightRail } from './components/DeskRightRail';
import type { DeepWorkbenchTab } from './components/DeepQuantWorkbench';
import { HeliosHybridStage } from './components/HeliosHybridStage';
import {
  GlobeIcon,
  HeliosLogoIcon,
  KeyLicenseIcon,
  PauseIcon,
  PlayIcon,
} from './components/Icons';
import { MARKETS_BY_SYMBOL, MARKET_LIST, roundToLot, roundToTick } from './data/markets';
import { seedBookmapState, stepBookmapOnTick } from './engines/bookmapBattleEngine';
import { computeOrderFlowImbalance } from './engines/correlationEngine';
import {
  cancelRestingOrder,
  closePositionAtMarket,
  computeDeskRiskSummary,
  createInitialDeskAccount,
  createInitialMarketsMap,
  executeOrder,
  revalueAccountPositions,
  simulateMarketTick,
} from './engines/matchingEngine';
import type { QuantActivityPhaseId } from './engines/quantActivityDirector';
import { QuantAudioFoley, type VolAlertKind } from './engines/quantAudioFoley';
import type {
  HybridCanvasMode,
  LightingPreset,
  VolRegimeId,
} from './graphics/heliosWebgl2HybridEngine';
import { TRANSLATIONS } from './i18n/translations';
import type {
  BookmapState,
  DeskAccountState,
  Locale,
  MarketState,
  MarketSymbol,
  OrderRequest,
  OrderSide,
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

const DeepQuantWorkbench = React.lazy(() => import('./components/DeepQuantWorkbench'));
const ProjectDocsDrawer = React.lazy(() => import('./components/ProjectDocsDrawer'));

function resolveInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'en';
  try {
    const q = new URLSearchParams(window.location.search).get('lang');
    if (q === 'vi') return 'vi';
  } catch {
    // Ignore URL parse error
  }
  return 'en';
}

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
  const [lightingPreset, setLightingPreset] = useState<LightingPreset>('obsidian');
  const theme: ThemeMode = lightingPreset === 'daylight' ? 'light' : 'dark';
  const [locale, setLocale] = useState<Locale>(resolveInitialLocale);
  const [canvasMode, setCanvasMode] = useState<HybridCanvasMode>('split');
  const [volRegime, setVolRegime] = useState<VolRegimeId>('normal');
  const [selectedUv, setSelectedUv] = useState<[number, number]>([0.5, 0.24]);
  const [baseVolatility, setBaseVolatility] = useState<number>(0.48);
  const riskFreeRate = 0.045;

  const [activeSymbol, setActiveSymbol] = useState<MarketSymbol>('BTC/USDT');
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
  const [isLive, setIsLive] = useState<boolean>(true);
  const [speed, setSpeed] = useState<1 | 3>(1);
  const [licenseOpen, setLicenseOpen] = useState<boolean>(false);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [docsOpen, setDocsOpen] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(false);
  const [resetViewSeq, setResetViewSeq] = useState<number>(0);

  // Wave 19H Opt-In Procedural Web Audio Institutional Desk Foley (zero AudioContext until click)
  const audioFoleyRef = useRef<QuantAudioFoley | null>(null);
  const docsOpenRef = useRef<boolean>(docsOpen);
  const bgPausedRef = useRef<boolean>(false);
  docsOpenRef.current = docsOpen;

  // Deferred single `workbench-deep` chunk state (mounts on scroll or Deep Workbench click -> <=3 eager T=0 JS chunks!)
  const [workbenchMounted, setWorkbenchMounted] = useState<boolean>(false);
  const [deepTab, setDeepTab] = useState<DeepWorkbenchTab>('hdr-chaos');
  const [orderExecSeq, setOrderExecSeq] = useState<number>(0);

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

  const [quotedPrice, setQuotedPrice] = useState<{
    price: number;
    side: OrderSide;
    seq: number;
  } | null>(null);

  const [lastFeedback, setLastFeedback] = useState<{
    text: string;
    tone: 'ok' | 'err' | 'info';
  } | null>(null);

  const marketsRef = useRef(markets);
  const accountRef = useRef(account);
  const bookmapRef = useRef(bookmap);
  const activeSymbolRef = useRef(activeSymbol);
  const timeframeRef = useRef(timeframe);

  marketsRef.current = markets;
  accountRef.current = account;
  bookmapRef.current = bookmap;
  activeSymbolRef.current = activeSymbol;
  timeframeRef.current = timeframe;

  const t = TRANSLATIONS[locale];

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.lang = locale;
  }, [theme, locale]);

  useEffect(() => {
    saveDeskSnapshot(account);
  }, [account]);

  // Mount opt-in procedural Web Audio controller & background pause tracker (0 AudioContext at T=0)
  useEffect(() => {
    const foley = new QuantAudioFoley();
    audioFoleyRef.current = foley;

    const onPauseBg = (ev: Event) => {
      const detail = (ev as CustomEvent<{ paused?: boolean } | boolean>).detail;
      if (typeof detail === 'boolean') {
        bgPausedRef.current = detail;
      } else if (detail && typeof detail.paused === 'boolean') {
        bgPausedRef.current = detail.paused;
      } else {
        bgPausedRef.current = true;
      }
    };
    window.addEventListener('tvt:pause-bg-webgl', onPauseBg);

    return () => {
      window.removeEventListener('tvt:pause-bg-webgl', onPauseBg);
      foley.dispose();
      audioFoleyRef.current = null;
    };
  }, []);

  // Auto-silence institutional audio immediately when Docs drawer opens or live engine pauses
  useEffect(() => {
    audioFoleyRef.current?.setExternalPause(docsOpen || !isLive);
  }, [docsOpen, isLive]);

  const handleToggleSound = useCallback(() => {
    const foley = audioFoleyRef.current;
    if (!foley) return;
    const nextEnabled = foley.toggle();
    setSoundEnabled(nextEnabled);
    if (nextEnabled) {
      foley.playPhaseTransition('delta-hedge');
    }
  }, []);

  const handlePhaseTransitionSound = useCallback((phaseId: QuantActivityPhaseId) => {
    audioFoleyRef.current?.playPhaseTransition(phaseId);
  }, []);

  const handleVolAlertSound = useCallback((kind: VolAlertKind) => {
    audioFoleyRef.current?.playVolAlert(kind);
  }, []);

  // Mount deferred `workbench-deep` chunk automatically when user scrolls toward below-fold section
  useEffect(() => {
    if (workbenchMounted) return;
    const onScroll = () => {
      if (window.scrollY > 24) {
        setWorkbenchMounted(true);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [workbenchMounted]);

  // Re-seed Bookmap Liquidity Heatmap when active symbol or timeframe changes
  useEffect(() => {
    const m = marketsRef.current[activeSymbol];
    const seeded = seedBookmapState(activeSymbol, m.candlesByTf[timeframe], m.book);
    setBookmap(seeded);
    bookmapRef.current = seeded;
    setBaseVolatility(
      Math.max(0.18, Math.min(0.95, MARKETS_BY_SYMBOL[activeSymbol].dailyVolatility * Math.sqrt(365) * 0.8)),
    );
  }, [activeSymbol, timeframe]);

  // Quantized institutional tick engine (>=1250ms default, never inside rAF — Rule 9; 0% CPU when hidden or Docs open)
  useEffect(() => {
    if (!isLive) return;
    const intervalMs = speed === 3 ? 650 : 1400;
    const timer = window.setInterval(() => {
      if (document.hidden || docsOpenRef.current || bgPausedRef.current) return;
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

      const deltaDir = activeMkt.lastPrice - prevMarkets[sym].lastPrice;
      audioFoleyRef.current?.playTapeTick(deltaDir);

      startTransition(() => {
        setMarkets(nextMarkets);
        setAccount(nextAcc);
        setBookmap(nextBookmap);
      });
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [isLive, speed]);

  // Keyboard shortcuts (1-6 tabs, Space Live/Pause, R Reset 3D, L EN/VI, ? Legend)
  useEffect(() => {
    const deepOrder: DeepWorkbenchTab[] = [
      'hdr-chaos',
      'blotter-dom',
      'backtest',
      'options',
      'router',
      'var-risk',
    ];
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableKeyboardTarget(e.target)) return;
      if (docsOpen) {
        if (e.key === 'Escape') {
          setDocsOpen(false);
        }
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
        viewCount: deepOrder.length,
        shortcutsOpen,
      });
      if (!action) return;

      if (action.type === 'select-view') {
        const targetTab = deepOrder[action.index];
        if (targetTab) {
          setWorkbenchMounted(true);
          setDeepTab(targetTab);
        }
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
  }, [docsOpen, licenseOpen, shortcutsOpen]);

  const activeMarket = markets[activeSymbol];
  const activeCfg = MARKETS_BY_SYMBOL[activeSymbol];
  const deferredAccount = useDeferredValue(account);
  const deferredActiveBook = useDeferredValue(activeMarket.book);

  const risk = useMemo(() => computeDeskRiskSummary(deferredAccount), [deferredAccount]);
  const orderFlow = useMemo(
    () => computeOrderFlowImbalance(deferredActiveBook, 10),
    [deferredActiveBook],
  );

  const activeRestingOrders = useMemo(
    () => account.restingOrders.filter((o) => o.symbol === activeSymbol),
    [account.restingOrders, activeSymbol],
  );

  const handleToggleLighting = useCallback(() => {
    setLightingPreset((prev) => (prev === 'obsidian' ? 'daylight' : 'obsidian'));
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
      setOrderExecSeq((n) => n + 1);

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
      }

      const cfg = MARKETS_BY_SYMBOL[request.symbol];
      const prefix = customReason ? `[${customReason}] ` : '';
      if (exec.result.status === 'filled') {
        audioFoleyRef.current?.playOrderFill(request.side, 1.0);
        setLastFeedback({
          text: `${prefix}FILLED ${request.side.toUpperCase()} ${exec.result.filledQty.toFixed(cfg.qtyDecimals)} @ ${exec.result.vwapPrice.toFixed(cfg.priceDecimals)} (${exec.result.slippageBps.toFixed(2)} bps)`,
          tone: 'ok',
        });
      } else {
        audioFoleyRef.current?.playOrderFill(request.side, 0.55);
        setLastFeedback({
          text: `${prefix}${exec.result.status.toUpperCase()} ${request.side.toUpperCase()} ${exec.result.remainingQty.toFixed(cfg.qtyDecimals)} @ ${exec.result.vwapPrice.toFixed(cfg.priceDecimals)}`,
          tone: 'info',
        });
      }
    },
    [],
  );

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
      setLastFeedback({
        text: `CLOSED ${symbol} @ ${res.result.vwapPrice.toFixed(MARKETS_BY_SYMBOL[symbol].priceDecimals)}`,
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
    setLastFeedback({ text: `CANCELLED ${orderId}`, tone: 'info' });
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
    setLastFeedback({ text: 'Desk reset to $250,000.00 margin account', tone: 'info' });
  }, []);

  // Jump to Deep Quant Workbench (keeps ~435px of live WebGL2 <canvas> visible above ~465px of HDR & SLO Lab!)
  const handleJumpToWorkbench = useCallback(
    (targetTab: DeepWorkbenchTab = 'hdr-chaos') => {
      audioFoleyRef.current?.playVolAlert('gamma-squeeze');
      startTransition(() => {
        setWorkbenchMounted(true);
        setDeepTab(targetTab);
        setCanvasMode('bookmap');
        setVolRegime('vol-spike');
      });

      // Inject a deterministic institutional sweep so Bookmap bubbles print live
      const sym = activeSymbolRef.current;
      const cfg = MARKETS_BY_SYMBOL[sym];
      const mkt = marketsRef.current[sym];
      const sweepQty = Math.max(
        cfg.lotSize * 2,
        roundToLot((cfg.baseDepthUsd * 0.06) / Math.max(1, mkt.book.midPrice * cfg.contractMultiplierUsd), cfg.lotSize),
      );
      handleSubmitOrder(
        {
          symbol: sym,
          side: 'buy',
          type: 'market',
          qty: sweepQty,
          leverage: Math.min(5, cfg.maxLeverage),
        },
        'HDR Sweep',
      );

      window.scrollTo({ top: 235, behavior: 'instant' });
    },
    [handleSubmitOrder],
  );

  return (
    <div
      className="min-h-screen w-full max-w-full overflow-x-clip flex flex-col"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Slim Top Institutional Workstation Masthead */}
      <header
        className="sticky top-0 z-30 border-b px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 no-print"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <HeliosLogoIcon className="w-6 h-6" />
            <div className="leading-tight">
              <div className="font-display text-[13px] font-bold tracking-wider flex items-center gap-1">
                <span>{t.brandTitle}</span>
                <span
                  className="text-[8.5px] font-mono-num px-1 py-0.5 rounded font-bold"
                  style={{ backgroundColor: 'var(--accent-amber-soft)', color: 'var(--accent-amber)' }}
                >
                  v6.0 HYBRID
                </span>
              </div>
              <div className="hidden sm:block text-[8.5px] tracking-[0.12em] uppercase" style={{ color: 'var(--text-muted)' }}>
                {t.brandSubtitle}
              </div>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-1" aria-label="Primary Workstation Navigation">
            <button
              type="button"
              data-testid="nav-desk"
              onClick={() => window.scrollTo({ top: 0, behavior: 'instant' })}
              className="px-2 py-1 rounded text-[11px] font-semibold border cursor-pointer whitespace-nowrap"
              style={{
                borderColor: 'var(--border-strong)',
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-primary)',
              }}
            >
              {t.navDesk}
            </button>

            <button
              type="button"
              data-testid="workbench-jump-btn"
              onClick={() => handleJumpToWorkbench('hdr-chaos')}
              className="px-2.5 py-1 rounded text-[11px] font-bold border cursor-pointer whitespace-nowrap"
              style={{
                borderColor: 'var(--accent-cyan)',
                backgroundColor: 'var(--bg-canvas)',
                color: 'var(--accent-cyan)',
              }}
            >
              {locale === 'vi' ? 'Bàn Chuyên Sâu' : 'Deep Workbench'}
            </button>

            <button
              type="button"
              data-testid="nav-backtest"
              onClick={() => handleJumpToWorkbench('backtest')}
              className="hidden md:inline-flex px-2 py-1 rounded text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t.navBacktest}
            </button>

            <button
              type="button"
              data-testid="nav-options"
              onClick={() => handleJumpToWorkbench('options')}
              className="hidden lg:inline-flex px-2 py-1 rounded text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t.navOptions}
            </button>

            <button
              type="button"
              data-testid="nav-router"
              onClick={() => handleJumpToWorkbench('router')}
              className="hidden xl:inline-flex px-2 py-1 rounded text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t.navRouter}
            </button>
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <div
            className="hidden xl:flex items-center gap-2.5 px-2 py-1 rounded border font-mono-num text-[10.5px] whitespace-nowrap"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
          >
            <span>
              <span style={{ color: 'var(--text-muted)' }}>Eq </span>
              <strong>${risk.equityUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}</strong>
            </span>
            <span>
              <span style={{ color: 'var(--text-muted)' }}>uPnL </span>
              <strong style={{ color: risk.unrealizedPnlUsd >= 0 ? 'var(--bid-color)' : 'var(--ask-color)' }}>
                {risk.unrealizedPnlUsd >= 0 ? '+$' : '-$'}
                {Math.abs(risk.unrealizedPnlUsd).toFixed(1)}
              </strong>
            </span>
          </div>

          {/* Live / Pause + Speed */}
          <div
            className="inline-flex items-center rounded border overflow-hidden"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
          >
            <button
              type="button"
              data-testid="toggle-live-btn"
              onClick={() => setIsLive((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono-num font-bold cursor-pointer whitespace-nowrap"
              style={{ color: isLive ? 'var(--bid-color)' : 'var(--text-muted)' }}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${isLive ? 'live-dot' : ''}`}
                style={{ backgroundColor: isLive ? 'var(--bid-color)' : 'var(--text-muted)' }}
              />
              {isLive ? <PauseIcon className="w-3 h-3" /> : <PlayIcon className="w-3 h-3" />}
              <span className="hidden sm:inline">{isLive ? t.engineLive : t.enginePaused}</span>
            </button>
            <button
              type="button"
              data-testid="toggle-speed-btn"
              onClick={() => setSpeed((s) => (s === 1 ? 3 : 1))}
              className="px-1.5 py-1 text-[10px] font-mono-num font-bold border-l cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                color: speed === 3 ? 'var(--accent-amber)' : 'var(--text-secondary)',
              }}
            >
              {speed}x
            </button>
          </div>

          {/* EN / VI Locale Toggle */}
          <button
            type="button"
            data-testid="toggle-locale-btn"
            onClick={() => setLocale((l) => (l === 'en' ? 'vi' : 'en'))}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-mono-num font-bold cursor-pointer whitespace-nowrap"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
            }}
          >
            <GlobeIcon className="w-3.5 h-3.5" />
            <span>{locale.toUpperCase()}</span>
          </button>

          {/* Wave 18 Engineering Dossier & Docs Reader Launcher (Strictly Lazy-Loaded) */}
          <button
            type="button"
            data-testid="project-docs-launcher"
            onClick={() => setDocsOpen(true)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-mono-num font-bold cursor-pointer whitespace-nowrap"
            style={{
              borderColor: 'var(--accent-cyan)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--accent-cyan)',
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="w-3.5 h-3.5" aria-hidden="true">
              <path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H19v18H7.5A2.5 2.5 0 0 0 5 22V4.5Z" strokeLinejoin="round" />
              <path d="M5 19.5A2.5 2.5 0 0 1 7.5 17H19" strokeLinecap="round" />
              <path d="M9.5 7h5.5M9.5 11h4" strokeLinecap="round" />
            </svg>
            <span className="hidden sm:inline">{locale === 'vi' ? 'Tài Liệu' : 'Docs & Tech'}</span>
            <span className="sm:hidden">Docs</span>
          </button>

          {/* Commercial License Modal Trigger */}
          <button
            type="button"
            data-testid="open-license-btn"
            onClick={() => {
              setWorkbenchMounted(true);
              setLicenseOpen(true);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-bold cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: 'var(--accent-amber)',
              color: '#070b14',
            }}
          >
            <KeyLicenseIcon className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t.licenseBtn}</span>
          </button>
        </div>
      </header>

      {/* Compact 6-Market Institutional Ticker Strip (Wraps cleanly on mobile with 0px page overflow) */}
      <div
        className="border-b px-2.5 py-1 flex flex-wrap items-center justify-between gap-1.5 no-print"
        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {MARKET_LIST.map((m) => {
            const st = markets[m.symbol];
            const isSelected = m.symbol === activeSymbol;
            const up = st.change24hPct >= 0;
            return (
              <button
                key={m.symbol}
                type="button"
                data-testid={`market-pill-${m.symbol}`}
                onClick={() => startTransition(() => setActiveSymbol(m.symbol))}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border font-mono-num text-[10.5px] cursor-pointer whitespace-nowrap"
                style={{
                  borderColor: isSelected ? 'var(--accent-amber)' : 'var(--border-hairline)',
                  backgroundColor: isSelected ? 'var(--bg-elevated)' : 'var(--bg-surface)',
                }}
              >
                <span className="font-bold">{m.symbol}</span>
                <span>{st.lastPrice.toFixed(m.priceDecimals)}</span>
                <span
                  className="font-semibold"
                  style={{ color: up ? 'var(--bid-color)' : 'var(--ask-color)' }}
                >
                  {up ? '+' : ''}
                  {st.change24hPct.toFixed(2)}%
                </span>
              </button>
            );
          })}
        </div>

        <div className="hidden xl:flex items-center gap-3 font-mono-num text-[10.5px]">
          <span>
            <span style={{ color: 'var(--text-muted)' }}>{activeSymbol} </span>
            <strong>{locale === 'vi' ? activeCfg.nameVi : activeCfg.nameEn}</strong>
          </span>
          <span>
            <span style={{ color: 'var(--text-muted)' }}>{t.spread}: </span>
            <strong style={{ color: 'var(--accent-amber)' }}>
              {activeMarket.book.spreadBps.toFixed(2)} bps
            </strong>
          </span>
          <span>
            <span style={{ color: 'var(--text-muted)' }}>{t.vol24h}: </span>
            <strong>${(activeMarket.volume24hUsd / 1e6).toFixed(1)}M</strong>
          </span>
        </div>
      </div>

      {/* Main Persistent Hybrid Quant Workspace */}
      <main className="flex-1 w-full max-w-[1680px] mx-auto p-2 sm:p-2.5 flex flex-col gap-3 min-w-0">
        {/* ABOVE THE FOLD: >=70% Single-Canvas WebGL2 Hybrid Stage + <=30% Focused Right Execution/Greeks Rail */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_370px] gap-2.5 items-stretch">
          <div className="min-w-0 flex flex-col">
            <HeliosHybridStage
              symbol={activeSymbol}
              candles={activeMarket.candlesByTf[timeframe]}
              book={activeMarket.book}
              bookmap={bookmap}
              restingOrders={activeRestingOrders}
              ofiPct={orderFlow.depthOfiPct}
              microPrice={orderFlow.microPrice}
              baseVolatility={baseVolatility}
              riskFreeRate={riskFreeRate}
              timeframe={timeframe}
              onTimeframeChange={setTimeframe}
              canvasMode={canvasMode}
              onCanvasModeChange={setCanvasMode}
              lightingPreset={lightingPreset}
              onToggleLighting={handleToggleLighting}
              volRegime={volRegime}
              onVolRegimeChange={setVolRegime}
              selectedUv={selectedUv}
              onSelectUv={setSelectedUv}
              onSelectBookPrice={handleSelectBookPrice}
              isLive={isLive}
              resetSeq={resetViewSeq}
              locale={locale}
              soundEnabled={soundEnabled}
              onToggleSound={handleToggleSound}
              onPhaseTransitionSound={handlePhaseTransitionSound}
              onVolAlertSound={handleVolAlertSound}
            />
          </div>

          <div className="min-w-0 flex flex-col">
            <DeskRightRail
              market={activeMarket}
              risk={risk}
              locale={locale}
              quotedPrice={quotedPrice}
              selectedUv={selectedUv}
              onSelectUv={setSelectedUv}
              baseVolatility={baseVolatility}
              onBaseVolatilityChange={setBaseVolatility}
              riskFreeRate={riskFreeRate}
              volRegime={volRegime}
              onSubmitOrder={handleSubmitOrder}
              onSelectBookPrice={handleSelectBookPrice}
              lastFeedback={lastFeedback}
            />
          </div>
        </div>

        {/* BELOW THE FOLD: Deferred Single `workbench-deep` Chunk (min-h-[640px] preserves exact scroll geometry!) */}
        <section
          id="deep-workbench-section"
          className="min-h-[640px] flex flex-col gap-3 min-w-0"
          aria-label={locale === 'vi' ? 'Bàn Định Lượng Chuyên Sâu' : 'Deep Quantitative Workbench'}
        >
          {workbenchMounted ? (
            <Suspense
              fallback={
                <div
                  className="panel-card rounded-lg p-8 min-h-[620px] flex items-center justify-center font-mono-num text-xs"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {locale === 'vi'
                    ? 'Đang nạp Phòng Độ Trễ Gil Tene HDR & Bàn Định Lượng Chuyên Sâu...'
                    : 'Loading Gil Tene HDR Latency & Deep Quantitative Workbench...'}
                </div>
              }
            >
              <DeepQuantWorkbench
                activeTab={deepTab}
                onTabChange={setDeepTab}
                activeSymbol={activeSymbol}
                markets={markets}
                account={account}
                risk={risk}
                locale={locale}
                t={t}
                licenseOpen={licenseOpen}
                onCloseLicense={() => setLicenseOpen(false)}
                onSelectPrice={handleSelectBookPrice}
                onInstantLimitOrder={handleInstantLimitOrder}
                onClosePosition={handleClosePosition}
                onCancelOrder={handleCancelOrder}
                onSelectSymbol={setActiveSymbol}
                onResetDesk={handleResetDesk}
                orderExecSeq={orderExecSeq}
              />
            </Suspense>
          ) : (
            <div className="panel-card rounded-lg p-5 min-h-[620px] flex flex-col justify-between gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3" style={{ borderColor: 'var(--border-hairline)' }}>
                <div>
                  <h2 className="font-display text-sm sm:text-base font-bold">
                    {locale === 'vi'
                      ? 'Phòng Kiểm Thử Độ Trễ Khớp Lệnh HDR (p50/p95/p99/p99.9), Sổ L2 & Định Lượng Chuyên Sâu'
                      : 'Matching-Engine HDR Latency (p50/p95/p99/p99.9), Full L2 DOM & Quantitative Suite'}
                  </h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    {locale === 'vi'
                      ? 'Cuộn xuống hoặc chọn mô-đun để mở tức thì gói công cụ chuyên sâu mà không ngắt kết nối WebGL2.'
                      : 'Scroll down or select a module below to mount the full institutional lab while keeping the WebGL2 stage live.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setWorkbenchMounted(true)}
                  className="px-3 py-1.5 rounded text-xs font-mono-num font-bold cursor-pointer whitespace-nowrap"
                  style={{ backgroundColor: 'var(--accent-cyan)', color: '#041019' }}
                >
                  {locale === 'vi' ? 'Kích Hoạt Toàn Bộ Mô-Đun' : 'Mount Deep Modules'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 flex-1">
                {(
                  [
                    {
                      tab: 'hdr-chaos' as const,
                      titleEn: 'Gil Tene HDR Latency & SLO Burn Lab',
                      titleVi: 'Độ Trễ Gil Tene HDR & Tốc Độ Đốt SLO',
                      descEn: '2,560-slot bitwise microsecond histogram (p50/p95/p99/p99.9), 4-vector fault injection & MTTR.',
                      descVi: 'Biểu đồ 2.560 khe vi giây (p50/p95/p99/p99.9), tiêm lỗi 4 chiều & đo MTTR chính xác.',
                    },
                    {
                      tab: 'blotter-dom' as const,
                      titleEn: '15-Level FIFO DOM & Fill Blotter',
                      titleVi: 'Sổ Lệnh FIFO 15 Tầng & Nhật Ký Khớp',
                      descEn: 'Price-time priority resting queues, 1-click maker limits, open positions & UTF-8 BOM CSV export.',
                      descVi: 'Hàng đợi ưu tiên giá-thời gian, đặt lệnh 1 chạm, quản lý vị thế & xuất CSV UTF-8 BOM.',
                    },
                    {
                      tab: 'backtest' as const,
                      titleEn: '500-Bar Vectorized Backtest & 6x6 Grid',
                      titleVi: 'Backtest 500 Nến & Tối Ưu Lưới 6x6',
                      descEn: '4 institutional strategies, Sharpe/Sortino/Calmar, Parametric & Empirical VaR + A4 Tear-Sheet.',
                      descVi: '4 chiến lược thuật toán, Sharpe/Sortino/Calmar, VaR chuẩn/thực nghiệm & báo cáo A4.',
                    },
                    {
                      tab: 'options' as const,
                      titleEn: 'Multi-Leg Black-Scholes Payoff Lab',
                      titleVi: 'Chiến Lược Quyền Chọn Đa Chân BSM',
                      descEn: 'Iron Condor, Bull Call Spread & Delta-Neutral Straddle with exact PoP% & 1e-8 parity.',
                      descVi: 'Iron Condor, Bull Call Spread & Straddle trung hòa Delta kèm xác suất lời chính xác.',
                    },
                    {
                      tab: 'router' as const,
                      titleEn: 'KKT Convex Smart Order Router',
                      titleVi: 'Định Tuyến Lệnh Lồi KKT Đa Sàn',
                      descEn: 'Water-filling shortfall optimizer across Binance Inst, Coinbase Prime, CME & VN30F1M.',
                      descVi: 'Tối ưu trượt giá đa sàn qua Binance Inst, Coinbase Prime, CME Globex & VN30F1M.',
                    },
                    {
                      tab: 'var-risk' as const,
                      titleEn: 'Cholesky Monte Carlo VaR & 6x6 Corr',
                      titleVi: 'Monte Carlo Cholesky VaR & Tương Quan',
                      descEn: '1,000-path correlated Expected Shortfall, 4 historical crisis replays & Auto-Deleverage Hedge.',
                      descVi: '1.000 kịch bản Monte Carlo CVaR, 4 cú sốc lịch sử & khuyến nghị hạ đòn bẩy tự động.',
                    },
                  ] as const
                ).map((card) => (
                  <button
                    key={card.tab}
                    type="button"
                    onClick={() => {
                      setWorkbenchMounted(true);
                      setDeepTab(card.tab);
                    }}
                    className="rounded-lg border p-4 text-left flex flex-col justify-between gap-2 cursor-pointer"
                    style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
                  >
                    <div>
                      <div className="font-display text-xs font-bold" style={{ color: 'var(--accent-cyan)' }}>
                        {locale === 'vi' ? card.titleVi : card.titleEn}
                      </div>
                      <p className="text-[11px] mt-1.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {locale === 'vi' ? card.descVi : card.descEn}
                      </p>
                    </div>
                    <span className="text-[10px] font-mono-num font-bold" style={{ color: 'var(--accent-amber)' }}>
                      {locale === 'vi' ? 'Mở Mô-Đun ->' : 'Open Module ->'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Docked Institutional Footer (Zero overlap with any fixed dock) */}
      <footer
        className="border-t px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono-num no-print"
        style={{
          borderColor: 'var(--border-hairline)',
          backgroundColor: 'var(--bg-surface)',
          color: 'var(--text-muted)',
        }}
      >
        <span>
          HELIOS QUANT TERMINAL v6.0 · Single-Canvas WebGL2 L2 Bookmap + 3D Black-Scholes IV Surface + Gil Tene HDR Lab · TVT Studio
        </span>
        <span>
          Deterministic FastAPI Parity · Zero Custody · Shortcuts: 1-6 / Space / R / L / ?
        </span>
      </footer>

      {/* Keyboard Shortcut Dialog (role="dialog", zero CSS blur) */}
      {shortcutsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={locale === 'vi' ? 'Phím tắt Terminal' : 'Terminal Keyboard Shortcuts'}
          data-testid="studio-shortcut-legend"
          className="no-print fixed right-4 bottom-12 z-50 w-[min(320px,calc(100vw-2rem))] rounded-lg border p-3.5 shadow-2xl"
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
              <dt style={{ color: 'var(--text-muted)' }}>{locale === 'vi' ? 'Mô-đun' : 'Modules'}</dt>
              <dd className="font-bold">1-6</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt style={{ color: 'var(--text-muted)' }}>{locale === 'vi' ? 'Chạy/Dừng' : 'Live/Pause'}</dt>
              <dd className="font-bold">Space</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt style={{ color: 'var(--text-muted)' }}>{locale === 'vi' ? 'Góc 3D' : 'Reset 3D'}</dt>
              <dd className="font-bold">R</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt style={{ color: 'var(--text-muted)' }}>{locale === 'vi' ? 'Ngôn ngữ' : 'Language'}</dt>
              <dd className="font-bold">L</dd>
            </div>
          </dl>
        </div>
      )}

      {/* Lazy-Mounted Engineering Dossier Drawer (0 eager chunk overhead at T=0) */}
      {docsOpen && (
        <Suspense fallback={null}>
          <ProjectDocsDrawer
            isOpen={docsOpen}
            onClose={() => setDocsOpen(false)}
            locale={locale}
            theme={theme}
          />
        </Suspense>
      )}
    </div>
  );
};

export default App;
