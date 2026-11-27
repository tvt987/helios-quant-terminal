import { describe, expect, it } from 'vitest';
import { DEFAULT_BACKTEST_CONFIG, runBacktest } from '../../engines/backtester';
import { TRANSLATIONS } from '../../i18n/translations';
import type { FillRecord } from '../../types/quant';
import {
  MBBANK_CONFIG,
  UTF8_BOM,
  buildCsvWithBom,
  buildTransferReference,
  buildVietQrUrl,
  exportBacktestTradesToCsv,
  exportLiveFillsToCsv,
  generateCommercialQuoteMarkdown,
  generateTearSheetMarkdown,
  getLicensePriceVnd,
  sanitizeCsvCell,
} from '../exportAndPayment';

describe('Security, CSV UTF-8 BOM, Translations & MBBank VietQR Utilities', () => {
  it('neutralizes all OWASP CSV formula injection prefixes (=, +, -, @, tab, CR)', () => {
    expect(sanitizeCsvCell('=SUM(A1:A10)')).toBe("'=SUM(A1:A10)");
    expect(sanitizeCsvCell('+cmd|"/C calc"!A0')).toBe("\"'+\"\"\"\"".includes('x') ? '' : `"'${'+cmd|""/C calc""!A0'}"`);
    expect(sanitizeCsvCell('-2+3')).toBe("'-2+3");
    expect(sanitizeCsvCell('@HYPERLINK("http://evil.com")')).toBe(`"'@HYPERLINK(""http://evil.com"")"`);
    expect(sanitizeCsvCell('\t=1+1')).toBe("'\t=1+1");
    expect(sanitizeCsvCell('\r=1+1')).toBe(`"'\r=1+1"`);
  });

  it('escapes RFC-4180 commas, quotes, and newlines safely without corrupting normal values', () => {
    expect(sanitizeCsvCell('BTC/USDT')).toBe('BTC/USDT');
    expect(sanitizeCsvCell('Desk, Alpha')).toBe('"Desk, Alpha"');
    expect(sanitizeCsvCell('He said "Fill"')).toBe('"He said ""Fill"""');
    expect(sanitizeCsvCell(null)).toBe('');
    expect(sanitizeCsvCell(undefined)).toBe('');
  });

  it('prepends UTF-8 BOM (0xEF 0xBB 0xBF / \\uFEFF) to buildCsvWithBom and Live Fill Blotter CSV', () => {
    const csv = buildCsvWithBom(['ColA', 'ColB'], [['=1+1', 'Safe']]);
    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    expect(csv).toContain("'=1+1,Safe");

    const sampleFills: FillRecord[] = [
      {
        fillId: 'FILL-1',
        orderId: 'ORD-1',
        symbol: 'VN30F1M',
        side: 'buy',
        orderType: 'market',
        liquidity: 'taker',
        price: 1342.5,
        qty: 5,
        notionalUsd: 26850,
        feeRate: 0.0005,
        feeUsd: 13.425,
        slippageBps: 1.2,
        realizedPnlUsd: 0,
        timestamp: 1_795_680_000_000,
      },
    ];
    const blotterCsv = exportLiveFillsToCsv(sampleFills);
    expect(blotterCsv.startsWith(UTF8_BOM)).toBe(true);
    expect(blotterCsv).toContain('VN30F1M');
    expect(blotterCsv).toContain('TAKER');
  });

  it('exports Backtest Trade Blotter CSV and Quant Tear-Sheet Markdown with UTF-8 BOM in EN & VI', () => {
    const res = runBacktest(DEFAULT_BACKTEST_CONFIG);
    const btCsv = exportBacktestTradesToCsv(res);
    expect(btCsv.startsWith(UTF8_BOM)).toBe(true);
    expect(btCsv).toContain('ema-crossover');

    const mdEn = generateTearSheetMarkdown(res, 'en');
    const mdVi = generateTearSheetMarkdown(res, 'vi');
    expect(mdEn.startsWith(UTF8_BOM)).toBe(true);
    expect(mdVi.startsWith(UTF8_BOM)).toBe(true);
    expect(mdEn).toContain('Parametric Gaussian VaR');
    expect(mdVi).toContain('BÁO CÁO PHÂN TÍCH CHIẾN LƯỢC');
  });

  it('builds exact MBBank (970422) / 0325456574 / TRUONG VAN TINH VietQR URL for Standard (28.9M) & Enterprise (+30%) tiers', () => {
    expect(MBBANK_CONFIG.bankBin).toBe('970422');
    expect(MBBANK_CONFIG.accountNumber).toBe('0325456574');
    expect(MBBANK_CONFIG.accountHolder).toBe('TRUONG VAN TINH');
    expect(getLicensePriceVnd('standard')).toBe(28_900_000);
    expect(getLicensePriceVnd('enterprise')).toBe(37_570_000);

    const stdUrl = buildVietQrUrl('standard', 'Saigon Quant');
    expect(stdUrl.startsWith('https://img.vietqr.io/image/970422-0325456574-compact2.png?')).toBe(true);
    expect(stdUrl).toContain('amount=28900000');
    expect(stdUrl).toContain('accountName=TRUONG+VAN+TINH');
    expect(stdUrl).toContain('addInfo=HELIOS+STD+SAIGONQUANT');

    const entUrl = buildVietQrUrl('enterprise', 'Hanoi Capital!@#');
    expect(entUrl).toContain('amount=37570000');
    expect(entUrl).toContain('addInfo=HELIOS+ENT+HANOICAPITAL');
  });

  it('sanitizes transfer references and generates UTF-8 BOM Commercial Quotes', () => {
    expect(buildTransferReference('standard', '')).toBe('HELIOS STD DESK');
    expect(buildTransferReference('enterprise', 'alpha-fund 99')).toBe('HELIOS ENT ALPHAFUND99');

    const quoteEn = generateCommercialQuoteMarkdown('enterprise', 'Alpha Desk', 'en');
    const quoteVi = generateCommercialQuoteMarkdown('standard', 'Alpha Desk', 'vi');
    expect(quoteEn.startsWith(UTF8_BOM)).toBe(true);
    expect(quoteEn).toContain('37,570,000 VND');
    expect(quoteEn).toContain('0325456574');
    expect(quoteVi.startsWith(UTF8_BOM)).toBe(true);
    expect(quoteVi).toContain('28,900,000 VND');
  });

  it('verifies 1:1 EN/VI translation key parity and enforces zero UI emojis', () => {
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    const viKeys = Object.keys(TRANSLATIONS.vi).sort();
    expect(enKeys).toEqual(viKeys);

    const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    const allStrings = JSON.stringify(TRANSLATIONS);
    expect(emojiRegex.test(allStrings)).toBe(false);
  });
});
