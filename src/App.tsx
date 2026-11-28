import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { MARKETS_BY_SYMBOL, MARKET_LIST } from './data/markets';
import {
  applyLiquidityShock,
  cancelRestingOrder,
  closePositionAtMarket,
  computeDeskRiskSummary,
  createInitialDeskAccount,
  createInitialMarketsMap,
  executeOrder,
  revalueAccountPositions,
  simulateMarketTick,
} from './engines/matchingEngine';
import { TRANSLATIONS } from './i18n/translations';
import type {
  DeskAccountState,
  IndicatorToggles,
  Locale,
  MarketState,
  MarketSymbol,
  OrderRequest,
  OrderSide,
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
import { OrderBookPanel } from './components/OrderBookPanel';
import { OrderTicketPanel } from './components/OrderTicketPanel';
import { PositionsBlotterDock } from './components/PositionsBlotterDock';
import { QuantChartCanvas } from './components/QuantChartCanvas';
import { ShockLabBar } from './components/ShockLabBar';

const AlgoBacktestLab = React.lazy(() => import('./components/AlgoBacktestLab'));
const OptionsGreeksLab = React.lazy(() => import('./components/OptionsGreeksLab'));
const SmartOrderRouterPanel = React.lazy(() => import('./components/SmartOrderRouterPanel'));
const RiskVarVolatilityLab = React.lazy(() => import('./components/RiskVarVolatilityLab'));
const RiskMatrixView = React.lazy(() => import('./components/RiskMatrixView'));
const LicenseModal = React.lazy(() => import('./components/LicenseModal'));

export const App: React.FC = () => {
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [locale, setLocale] = useState<Locale>('en');
  const [activeView, setActiveView] = useState<TerminalView>('desk');
  const [activeSymbol, setActiveSymbol] = useState<MarketSymbol>('BTC/USDT');
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
  const [isLive, setIsLive] = useState<boolean>(true);
  const [speed, setSpeed] = useState<1 | 3>(1);
  const [licenseOpen, setLicenseOpen] = useState<boolean>(false);

  const [indicators, setIndicators] = useState<IndicatorToggles>({
    ema9: true,
    ema21: true,
    bollinger: true,
    vwap: true,
    rsi: true,
    macd: false,
  });

  const [markets, setMarkets] = useState<Record<MarketSymbol, MarketState>>(() =>
    createInitialMarketsMap(),
  );

  const [account, setAccount] = useState<DeskAccountState>(() => {
    const saved = loadDeskSnapshot();
    if (saved) return saved;
    // Seed a realistic initial institutional BTC/USDT & VN30F1M position so the hero desk is immediately alive
    const initMarkets = createInitialMarketsMap();
    let acc = createInitialDeskAccount();
    const seedBtc = executeOrder(
      initMarkets['BTC/USDT'],
      acc,
      { symbol: 'BTC/USDT', side: 'buy', type: 'market', qty: 0.35, leverage: 5 },
      Date.now() - 420_000,
    );
    acc = seedBtc.account;
    const seedVn30 = executeOrder(
      initMarkets.VN30F1M,
      acc,
      { symbol: 'VN30F1M', side: 'buy', type: 'market', qty: 4, leverage: 5 },
      Date.now() - 180_000,
    );
    return seedVn30.account;
  });

  const [quotedPrice, setQuotedPrice] = useState<{
    price: number;
    side: OrderSide;
    seq: number;
  } | null>(null);

  const [lastFeedback, setLastFeedback] = useState<{
    text: string;
    tone: 'ok' | 'err' | 'info';
  } | null>(null);

  const t = TRANSLATIONS[locale];

  // Sync HTML data-theme attribute
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Persist account state to localStorage
  useEffect(() => {
    saveDeskSnapshot(account);
  }, [account]);

  // Live Institutional Tick Engine (Pause/Resume + 1x / 3x speed)
  useEffect(() => {
    if (!isLive) return;
    const intervalMs = speed === 3 ? 420 : 1250;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setMarkets((prevMarkets) => {
        const nextMarkets = { ...prevMarkets };
        setAccount((prevAcc) => {
          let workingAcc = prevAcc;
          // Tick active symbol + background drift on all other markets
          for (const m of MARKET_LIST) {
            const stepped = simulateMarketTick(nextMarkets[m.symbol], workingAcc, now);
            nextMarkets[m.symbol] = stepped.market;
            workingAcc = stepped.account;
          }
          return revalueAccountPositions(workingAcc, nextMarkets, now);
        });
        return nextMarkets;
      });
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [isLive, speed]);

  // Command Keyboard Shortcuts (Alt+1/2/3/4/5/6 view switching)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.altKey && e.key === '1') setActiveView('desk');
      else if (e.altKey && e.key === '2') setActiveView('backtest');
      else if (e.altKey && e.key === '3') setActiveView('options');
      else if (e.altKey && e.key === '4') setActiveView('router');
      else if (e.altKey && e.key === '5') setActiveView('var-vol');
      else if (e.altKey && e.key === '6') setActiveView('risk');
      else if (e.key === 'Escape' && licenseOpen) setLicenseOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [licenseOpen]);

  const activeMarket = markets[activeSymbol];
  const activeCfg = MARKETS_BY_SYMBOL[activeSymbol];
  const risk = useMemo(() => computeDeskRiskSummary(account), [account]);

  const handleToggleIndicator = useCallback((key: keyof IndicatorToggles) => {
    setIndicators((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleSelectBookPrice = useCallback((price: number, suggestedSide: OrderSide) => {
    setQuotedPrice((prev) => ({ price, side: suggestedSide, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const handleSubmitOrder = useCallback(
    (request: OrderRequest) => {
      const now = Date.now();
      const targetMarket = markets[request.symbol];
      const exec = executeOrder(targetMarket, account, request, now);
      if (!exec.result.accepted) {
        setLastFeedback({
          text: exec.result.reason ?? 'Order rejected',
          tone: 'err',
        });
        return;
      }

      const nextMarkets = { ...markets, [request.symbol]: exec.market };
      setMarkets(nextMarkets);
      setAccount(revalueAccountPositions(exec.account, nextMarkets, now));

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
    [markets, account],
  );

  const handleTriggerShock = useCallback(
    (shockType: ShockType) => {
      const now = Date.now();
      const res = applyLiquidityShock(markets[activeSymbol], account, shockType, now);
      const nextMarkets = { ...markets, [activeSymbol]: res.market };
      setMarkets(nextMarkets);
      setAccount(revalueAccountPositions(res.account, nextMarkets, now));
      setLastFeedback({
        text: res.summary,
        tone: shockType === 'flash-crash' ? 'err' : shockType === 'restore-liquidity' ? 'ok' : 'info',
      });
    },
    [markets, activeSymbol, account],
  );

  const handleClosePosition = useCallback(
    (symbol: MarketSymbol) => {
      const now = Date.now();
      const res = closePositionAtMarket(markets[symbol], account, symbol, now);
      const nextMarkets = { ...markets, [symbol]: res.market };
      setMarkets(nextMarkets);
      setAccount(revalueAccountPositions(res.account, nextMarkets, now));
      if (res.result?.accepted) {
        setLastFeedback({
          text: `CLOSED ${symbol} position @ ${res.result.vwapPrice.toFixed(MARKETS_BY_SYMBOL[symbol].priceDecimals)}`,
          tone: 'ok',
        });
      }
    },
    [markets, account],
  );

  const handleCancelOrder = useCallback(
    (orderId: string, symbol: MarketSymbol) => {
      const res = cancelRestingOrder(markets[symbol], account, orderId);
      setMarkets((prev) => ({ ...prev, [symbol]: res.market }));
      setAccount(res.account);
      setLastFeedback({ text: `CANCELLED order ${orderId}`, tone: 'info' });
    },
    [markets, account],
  );

  const handleResetDesk = useCallback(() => {
    clearDeskSnapshot();
    const freshMarkets = createInitialMarketsMap();
    setMarkets(freshMarkets);
    setAccount(createInitialDeskAccount());
    setLastFeedback({ text: 'Desk reset to $250,000.00 institutional margin account', tone: 'info' });
  }, []);

  return (
    <div
      className="min-h-screen w-full max-w-full overflow-x-hidden flex flex-col"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Top Institutional Workstation Header */}
      <header
        className="sticky top-0 z-30 border-b px-3 py-2 flex flex-wrap items-center justify-between gap-2 no-print"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        {/* Brand + Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <HeliosLogoIcon className="w-7 h-7" />
            <div className="leading-tight">
              <div className="font-display text-sm font-bold tracking-wider flex items-center gap-1.5">
                {t.brandTitle}
                <span
                  className="text-[9px] font-mono-num px-1.5 py-0.5 rounded font-bold"
                  style={{ backgroundColor: 'var(--accent-amber-soft)', color: 'var(--accent-amber)' }}
                >
                  v4.0 PRO
                </span>
              </div>
              <div className="text-[9px] tracking-[0.16em] uppercase" style={{ color: 'var(--text-muted)' }}>
                {t.brandSubtitle}
              </div>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-1" aria-label="Primary Terminal Views">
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
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    border: active ? '1px solid var(--border-strong)' : '1px solid transparent',
                  }}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{nav.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Live Telemetry + Engine Controls + EN/VI + Theme + 28.9M License */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Desk Equity Readout (desktop) */}
          <div
            className="hidden xl:flex items-center gap-3 px-2.5 py-1 rounded-md border font-mono-num text-[11px]"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
          >
            <div>
              <span style={{ color: 'var(--text-muted)' }}>{t.equity}: </span>
              <strong style={{ color: 'var(--text-primary)' }}>
                ${risk.equityUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>uPnL: </span>
              <strong style={{ color: risk.unrealizedPnlUsd >= 0 ? 'var(--bid-color)' : 'var(--ask-color)' }}>
                {risk.unrealizedPnlUsd >= 0 ? '+' : ''}${risk.unrealizedPnlUsd.toFixed(2)}
              </strong>
            </div>
          </div>

          {/* Live Tick Pause / Resume + 1x/3x */}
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

          {/* EN / VI Bilingual Toggle */}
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

          {/* Dark / Light Theme Toggle */}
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

          {/* Enterprise Institutional License Modal Trigger */}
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
        className="border-b px-3 py-1.5 overflow-x-auto terminal-scroll no-print"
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
      <main className="flex-1 w-full max-w-[1680px] mx-auto p-2.5 sm:p-3 flex flex-col gap-2.5 min-w-0">
        {activeView === 'desk' && (
          <>
            {/* Active Market Stats Strip */}
            <div
              className="panel-card rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-3 font-mono-num"
              data-testid="active-market-banner"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div>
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

            {/* 1-Click Liquidity Stress Shock Lab */}
            <ShockLabBar
              shockRegime={activeMarket.shockRegime}
              liquidityHealth={activeMarket.book.liquidityHealth}
              spreadBps={activeMarket.book.spreadBps}
              t={t}
              onTriggerShock={handleTriggerShock}
            />

            {/* Core 3-Column Institutional Trading Grid: Chart (6) + L2 Orderbook & Depth (3) + Execution Ticket (3) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-stretch">
              <div className="lg:col-span-6 xl:col-span-6 min-w-0 flex flex-col">
                <QuantChartCanvas
                  symbol={activeSymbol}
                  candles={activeMarket.candlesByTf[timeframe]}
                  timeframe={timeframe}
                  onTimeframeChange={setTimeframe}
                  indicators={indicators}
                  onToggleIndicator={handleToggleIndicator}
                  theme={theme}
                />
              </div>

              <div className="lg:col-span-3 xl:col-span-3 min-w-0 flex flex-col">
                <OrderBookPanel
                  book={activeMarket.book}
                  tape={activeMarket.tape}
                  t={t}
                  onSelectPrice={handleSelectBookPrice}
                />
              </div>

              <div className="lg:col-span-3 xl:col-span-3 min-w-0 flex flex-col">
                <OrderTicketPanel
                  market={activeMarket}
                  risk={risk}
                  t={t}
                  quotedPrice={quotedPrice}
                  onSubmitOrder={handleSubmitOrder}
                  lastFeedback={lastFeedback}
                />
              </div>
            </div>

            {/* Bottom Institutional Dock: Positions, Resting Orders, Live Fill Blotter & Risk */}
            <PositionsBlotterDock
              account={account}
              risk={risk}
              t={t}
              onClosePosition={handleClosePosition}
              onCancelOrder={handleCancelOrder}
              onSelectSymbol={setActiveSymbol}
            />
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
          HELIOS QUANT TERMINAL v4.0 • L2 FIFO Engine, VaR/CVaR Crisis Stress Studio, SABR IV Smile, Options Greeks, Multi-Venue SOR &amp; FastAPI Stack • TVT Studio
        </span>
        <span>
          Simulated Institutional Paper Desk • Zero Custody • Alt+1/2/3/4/5/6 Navigation
        </span>
      </footer>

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
