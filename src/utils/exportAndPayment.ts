import type {
  BacktestResult,
  DeskAccountState,
  FillRecord,
  LicenseTier,
  Locale,
} from '../types/quant';

export const UTF8_BOM = '\uFEFF';

export const MBBANK_CONFIG = {
  bankName: 'MBBank (Military Commercial Joint Stock Bank)',
  bankBin: '970422',
  accountNumber: '0325456574',
  accountHolder: 'TRUONG VAN TINH',
  standardPriceVnd: 28_900_000,
  enterpriseMultiplier: 1.3,
  enterprisePriceVnd: 37_570_000, // 28,900,000 * 1.30
} as const;

export const DESK_STORAGE_KEY = 'helios_quant_desk_v1';

/**
 * Neutralizes CSV / Excel formula injection (OWASP CSV Injection defense):
 * prefixes cells starting with =, +, -, @, tab, or CR with a single quote,
 * then RFC-4180 escapes double quotes and wraps in quotes when required.
 */
export function sanitizeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const trimmedLeading = raw.replace(/^[\u0000-\u001F]+/, '');
  const needsFormulaGuard =
    /^[=+\-@\t\r]/.test(raw) || /^[=+\-@]/.test(trimmedLeading);
  const safe = needsFormulaGuard ? `'${raw}` : raw;

  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCsvWithBom(
  headers: string[],
  rows: (string | number | boolean | null | undefined)[][],
): string {
  const lines = [
    headers.map((h) => sanitizeCsvCell(h)).join(','),
    ...rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(',')),
  ];
  return `${UTF8_BOM}${lines.join('\r\n')}\r\n`;
}

export function exportLiveFillsToCsv(fills: FillRecord[]): string {
  const headers = [
    'Fill ID',
    'Order ID',
    'Timestamp ISO',
    'Symbol',
    'Side',
    'Order Type',
    'Liquidity',
    'Fill Price',
    'Quantity',
    'Notional USD',
    'Slippage (bps)',
    'Fee USD',
    'Realized PnL USD',
  ];
  const rows = fills.map((f) => [
    f.fillId,
    f.orderId,
    new Date(f.timestamp).toISOString(),
    f.symbol,
    f.side.toUpperCase(),
    f.orderType.toUpperCase(),
    f.liquidity.toUpperCase(),
    f.price.toFixed(4),
    f.qty.toFixed(4),
    f.notionalUsd.toFixed(2),
    f.slippageBps.toFixed(2),
    f.feeUsd.toFixed(4),
    f.realizedPnlUsd.toFixed(2),
  ]);
  return buildCsvWithBom(headers, rows);
}

export function exportBacktestTradesToCsv(result: BacktestResult): string {
  const headers = [
    'Trade #',
    'Symbol',
    'Strategy',
    'Side',
    'Entry Bar',
    'Exit Bar',
    'Entry Price',
    'Exit Price',
    'Qty',
    'Notional',
    'Gross PnL',
    'Fee Paid',
    'Net PnL',
    'Return %',
    'Exit Reason',
  ];
  const rows = result.trades.map((t) => [
    t.id,
    result.config.symbol,
    result.config.strategy,
    t.side.toUpperCase(),
    t.entryBar,
    t.exitBar,
    t.entryPrice.toFixed(4),
    t.exitPrice.toFixed(4),
    t.qty.toFixed(6),
    t.notional.toFixed(2),
    t.grossPnl.toFixed(2),
    t.feePaid.toFixed(2),
    t.netPnl.toFixed(2),
    t.returnPct.toFixed(2),
    t.exitReason,
  ]);
  return buildCsvWithBom(headers, rows);
}

export function generateTearSheetMarkdown(result: BacktestResult, locale: Locale): string {
  const curr = result.config.capitalCurrency;
  const fmtMoney = (v: number) =>
    curr === 'VND'
      ? `${Math.round(v).toLocaleString('en-US')} VND`
      : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const title =
    locale === 'vi'
      ? '# HELIOS QUANT TERMINAL — BÁO CÁO PHÂN TÍCH CHIẾN LƯỢC (QUANT TEAR-SHEET)'
      : '# HELIOS QUANT TERMINAL — INSTITUTIONAL QUANT TEAR-SHEET';

  const body = [
    title,
    '',
    `- **Market**: ${result.config.symbol}`,
    `- **Strategy**: ${result.config.strategy}`,
    `- **Bars Evaluated**: ${result.candlesCount} (${result.executionTimeMs} ms)`,
    `- **Parameters**: Fast=${result.config.fastPeriod}, Slow=${result.config.slowPeriod}, SL=${result.config.stopLossPct}%, TP=${result.config.takeProfitPct}%, Leverage=${result.config.leverage}x`,
    `- **Initial Capital**: ${fmtMoney(result.config.initialCapital)}`,
    '',
    '## Performance Summary',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Final Equity | ${fmtMoney(result.finalEquity)} |`,
    `| Strategy Net Return | ${result.totalReturnPct.toFixed(2)}% |`,
    `| Buy & Hold Benchmark | ${result.buyAndHoldReturnPct.toFixed(2)}% |`,
    `| Excess Alpha | ${result.alphaPct.toFixed(2)}% |`,
    `| Sharpe Ratio | ${result.sharpeRatio.toFixed(2)} |`,
    `| Sortino Ratio | ${result.sortinoRatio.toFixed(2)} |`,
    `| Calmar Ratio | ${result.calmarRatio.toFixed(2)} |`,
    `| Max Drawdown | -${result.maxDrawdownPct.toFixed(2)}% (${result.maxDrawdownDurationBars} bars) |`,
    `| Win Rate | ${result.winRatePct.toFixed(1)}% (${result.winningTrades}W / ${result.losingTrades}L) |`,
    `| Profit Factor | ${result.profitFactor.toFixed(2)} |`,
    '',
    '## Value at Risk (VaR) Risk Profile',
    '',
    '| VaR Model | Confidence | Loss % | Capital Exposure |',
    '| --- | --- | --- | --- |',
    `| Parametric Gaussian VaR | 95% | -${result.parametricVaR95Pct.toFixed(3)}% | ${fmtMoney(result.parametricVaR95Amount)} |`,
    `| Parametric Gaussian VaR | 99% | -${result.parametricVaR99Pct.toFixed(3)}% | ${fmtMoney(result.parametricVaR99Amount)} |`,
    `| Historical Empirical VaR | 95% | -${result.historicalVaR95Pct.toFixed(3)}% | ${fmtMoney(result.historicalVaR95Amount)} |`,
    `| Historical Empirical VaR | 99% | -${result.historicalVaR99Pct.toFixed(3)}% | ${fmtMoney(result.historicalVaR99Amount)} |`,
    '',
    '---',
    '_Generated deterministically by HELIOS QUANT TERMINAL — TVT Studio (github.com/tvt987)_',
  ].join('\r\n');

  return `${UTF8_BOM}${body}\r\n`;
}

export function getLicensePriceVnd(tier: LicenseTier): number {
  return tier === 'enterprise'
    ? MBBANK_CONFIG.enterprisePriceVnd
    : MBBANK_CONFIG.standardPriceVnd;
}

export function buildTransferReference(tier: LicenseTier, orgName: string): string {
  const cleanOrg = orgName
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 14);
  const tierCode = tier === 'enterprise' ? 'ENT' : 'STD';
  return cleanOrg ? `HELIOS ${tierCode} ${cleanOrg}` : `HELIOS ${tierCode} DESK`;
}

/**
 * Generates live MBBank (970422) VietQR image URL for Account 0325456574 / TRUONG VAN TINH.
 */
export function buildVietQrUrl(tier: LicenseTier, orgName = ''): string {
  const amount = getLicensePriceVnd(tier);
  const addInfo = buildTransferReference(tier, orgName);
  const params = new URLSearchParams({
    amount: String(amount),
    addInfo,
    accountName: MBBANK_CONFIG.accountHolder,
  });
  return `https://img.vietqr.io/image/${MBBANK_CONFIG.bankBin}-${MBBANK_CONFIG.accountNumber}-compact2.png?${params.toString()}`;
}

export function generateCommercialQuoteMarkdown(
  tier: LicenseTier,
  orgName: string,
  locale: Locale,
): string {
  const amount = getLicensePriceVnd(tier);
  const ref = buildTransferReference(tier, orgName);
  const tierLabel =
    tier === 'enterprise'
      ? 'Full Source + FIX 4.4 / WebSocket Adapter (+30%)'
      : 'Standard Institutional Desk Deploy';

  const lines = [
    locale === 'vi'
      ? '# BÁO GIÁ BẢN QUYỀN DOANH NGHIỆP — HELIOS QUANT TERMINAL'
      : '# INSTITUTIONAL COMMERCIAL QUOTE — HELIOS QUANT TERMINAL',
    '',
    `- **Client / Organization**: ${orgName.trim() || 'Institutional Trading Desk'}`,
    `- **License Tier**: ${tierLabel}`,
    `- **Contract Value**: ${amount.toLocaleString('en-US')} VND`,
    `- **Provider**: Truong Van Tinh — TVT Studio (github.com/tvt987)`,
    `- **Contact**: tinhkun102@gmail.com | +84 931 467 024`,
    '',
    '## Included Capabilities',
    '- Deterministic Price-Time Priority (FIFO) L2 Limit Order Book Engine (6 Multi-Asset Markets incl. VN30F1M)',
    '- HiDPI Canvas 2D Candlestick Engine with EMA 9/21, Bollinger Bands (20,2), VWAP, RSI (14), MACD (12,26,9)',
    '- Execution Suite: Market, Limit, Stop-Limit, TWAP Multi-Slice, Iceberg + Maker/Taker Fee & Liquidation Engine',
    '- Quantitative 500-Bar Algorithmic Backtester (4 Strategies) + Parametric/Historical VaR 95%/99% Analytics',
    tier === 'enterprise'
      ? '- **Enterprise Add-On**: Full TypeScript Source Code Ownership + FIX 4.4 / WebSocket Exchange Adapter Blueprint + Priority Architecture Integration'
      : '- Production Build Deployment + Custom Institutional Branding + 90-Day SLA',
    '',
    '## Official Wire / VietQR Settlement Details',
    `- **Bank**: ${MBBANK_CONFIG.bankName} (BIN: ${MBBANK_CONFIG.bankBin})`,
    `- **Account Number**: ${MBBANK_CONFIG.accountNumber}`,
    `- **Account Holder**: ${MBBANK_CONFIG.accountHolder}`,
    `- **Amount**: ${amount.toLocaleString('en-US')} VND`,
    `- **Transfer Reference**: ${ref}`,
    `- **VietQR URL**: ${buildVietQrUrl(tier, orgName)}`,
  ];

  return `${UTF8_BOM}${lines.join('\r\n')}\r\n`;
}

export function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function saveDeskSnapshot(account: DeskAccountState): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(DESK_STORAGE_KEY, JSON.stringify({ v: 1, account }));
  } catch {
    // Ignore storage quota or private mode errors gracefully
  }
}

export function loadDeskSnapshot(): DeskAccountState | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(DESK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { v?: number; account?: DeskAccountState };
    if (parsed?.v === 1 && parsed.account && typeof parsed.account.cashBalanceUsd === 'number') {
      return parsed.account;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearDeskSnapshot(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(DESK_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
