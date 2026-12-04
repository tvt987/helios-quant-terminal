import React, { useState } from 'react';
import type { Translations } from '../i18n/translations';
import type { LicenseTier, Locale } from '../types/quant';
import {
  MBBANK_CONFIG,
  buildTransferReference,
  buildVietQrUrl,
  generateCommercialQuoteMarkdown,
  getLicensePriceVnd,
  triggerTextDownload,
} from '../utils/exportAndPayment';
import { CheckIcon, CloseIcon, CopyIcon, DownloadIcon, KeyLicenseIcon } from './Icons';

interface LicenseModalProps {
  open: boolean;
  locale: Locale;
  t: Translations;
  onClose: () => void;
}

export const LicenseModal: React.FC<LicenseModalProps> = ({
  open,
  locale,
  t,
  onClose,
}) => {
  const [tier, setTier] = useState<LicenseTier>('standard');
  const [orgName, setOrgName] = useState<string>('Saigon Alpha Desk');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const amountVnd = getLicensePriceVnd(tier);
  const transferRef = buildTransferReference(tier, orgName);
  const qrUrl = buildVietQrUrl(tier, orgName);

  const handleCopyAccount = async () => {
    try {
      await navigator.clipboard.writeText(MBBANK_CONFIG.accountNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadQuote = () => {
    const md = generateCommercialQuoteMarkdown(tier, orgName, locale);
    triggerTextDownload(`HELIOS-QUANT-QUOTE-${tier.toUpperCase()}.md`, md, 'text/markdown');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={t.licenseTitle}
      data-testid="license-modal"
    >
      <div
        className="panel-card rounded-xl w-full max-w-2xl overflow-hidden my-auto"
        style={{ borderColor: 'var(--border-strong)' }}
      >
        {/* Modal Header */}
        <div
          className="flex items-start justify-between gap-3 px-4 py-3.5 border-b"
          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}
        >
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--accent-amber-soft)', color: 'var(--accent-amber)' }}
            >
              <KeyLicenseIcon className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-sm sm:text-base font-bold">{t.licenseTitle}</h2>
              <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {t.licenseSubtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="close-license-modal"
            onClick={onClose}
            className="p-1.5 rounded-md border cursor-pointer"
            style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
            aria-label={t.close}
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Left Column: Tiers + Organization + Bank Details */}
          <div className="flex flex-col gap-3">
            {/* Tier Cards */}
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                data-testid="tier-standard-btn"
                onClick={() => setTier('standard')}
                className="p-3 rounded-lg border text-left transition-all cursor-pointer"
                style={{
                  borderColor: tier === 'standard' ? 'var(--accent-amber)' : 'var(--border-hairline)',
                  backgroundColor: tier === 'standard' ? 'var(--bg-elevated)' : 'var(--bg-canvas)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold">{t.tierStandard}</span>
                  <span className="font-mono-num text-xs font-bold" style={{ color: 'var(--accent-amber)' }}>
                    28.900.000 VND
                  </span>
                </div>
                <p className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                  {t.tierStandardDesc}
                </p>
              </button>

              <button
                type="button"
                data-testid="tier-enterprise-btn"
                onClick={() => setTier('enterprise')}
                className="p-3 rounded-lg border text-left transition-all cursor-pointer"
                style={{
                  borderColor: tier === 'enterprise' ? 'var(--bid-color)' : 'var(--border-hairline)',
                  backgroundColor: tier === 'enterprise' ? 'var(--bg-elevated)' : 'var(--bg-canvas)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold">{t.tierEnterprise}</span>
                  <span className="font-mono-num text-xs font-bold" style={{ color: 'var(--bid-color)' }}>
                    37.570.000 VND
                  </span>
                </div>
                <p className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                  {t.tierEnterpriseDesc}
                </p>
              </button>
            </div>

            {/* Client Org Name */}
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                {t.orgLabel}
              </span>
              <input
                type="text"
                value={orgName}
                data-testid="license-org-input"
                onChange={(e) => setOrgName(e.target.value)}
                placeholder={t.orgPlaceholder}
                className="px-2.5 py-1.5 rounded border text-xs focus:outline-none"
                style={{
                  borderColor: 'var(--border-strong)',
                  backgroundColor: 'var(--bg-canvas)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>

            {/* Official MBBank Wire Card */}
            <div
              className="rounded-lg p-3 border font-mono-num text-[11px] space-y-1.5"
              style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
            >
              <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent-cyan)' }}>
                {t.bankDetails}
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Bank / BIN:</span>
                <span>MBBank ({MBBANK_CONFIG.bankBin})</span>
              </div>
              <div className="flex justify-between items-center">
                <span style={{ color: 'var(--text-muted)' }}>{t.accountNo}:</span>
                <span className="font-bold flex items-center gap-1.5">
                  {MBBANK_CONFIG.accountNumber}
                  <button
                    type="button"
                    onClick={handleCopyAccount}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] border cursor-pointer"
                    style={{ borderColor: 'var(--border-strong)', color: 'var(--accent-amber)' }}
                  >
                    {copied ? <CheckIcon className="w-3 h-3" /> : <CopyIcon className="w-3 h-3" />}
                    {copied ? t.copied : t.copyAccount}
                  </button>
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>{t.accountHolder}:</span>
                <span className="font-bold">{MBBANK_CONFIG.accountHolder}</span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-muted)' }}>{t.transferRef}:</span>
                <span style={{ color: 'var(--accent-amber)' }}>{transferRef}</span>
              </div>
            </div>

            <button
              type="button"
              data-testid="download-quote-btn"
              onClick={handleDownloadQuote}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-md text-xs font-bold cursor-pointer"
              style={{ backgroundColor: 'var(--accent-amber)', color: '#06080d' }}
            >
              <DownloadIcon className="w-4 h-4" />
              {t.downloadQuote}
            </button>
          </div>

          {/* Right Column: Live MBBank VietQR */}
          <div
            className="rounded-lg p-3 border flex flex-col items-center justify-center gap-2.5 text-center"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}
          >
            <div className="bg-white rounded-lg p-2 shadow-sm max-w-[260px] w-full">
              <img
                src={qrUrl}
                alt={`MBBank VietQR ${MBBANK_CONFIG.accountNumber} ${MBBANK_CONFIG.accountHolder}`}
                data-testid="mbbank-vietqr-img"
                className="w-full h-auto block rounded"
                loading="eager"
                decoding="async"
              />
            </div>
            <div className="font-mono-num text-sm font-bold" style={{ color: 'var(--bid-color)' }}>
              {amountVnd.toLocaleString('en-US')} VND
            </div>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {t.scanVietQr}
            </p>
            <div className="text-[10px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
              TVT Studio • tinhkun102@gmail.com • 0931 467 024
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default LicenseModal;
