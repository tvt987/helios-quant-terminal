import React from 'react';

interface IconProps {
  className?: string;
}

export const HeliosLogoIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <rect width="32" height="32" rx="6" fill="currentColor" fillOpacity="0.1" />
    <path
      d="M7 7h4v7h10V7h4v18h-4v-7H11v7H7V7Z"
      fill="currentColor"
    />
    <rect x="7" y="27" width="9" height="2.4" rx="1" fill="#10b981" />
    <rect x="17.5" y="27" width="7.5" height="2.4" rx="1" fill="#f59e0b" />
  </svg>
);

export const CandlestickIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
    <path d="M6 4v3m0 10v3M12 3v5m0 8v5M18 6v3m0 8v3" strokeLinecap="round" />
    <rect x="4" y="7" width="4" height="10" rx="0.8" />
    <rect x="10" y="8" width="4" height="8" rx="0.8" />
    <rect x="16" y="9" width="4" height="8" rx="0.8" />
  </svg>
);

export const CpuBacktestIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
    <rect x="6" y="6" width="12" height="12" rx="2" />
    <path d="M9 1v3m6-3v3M9 20v3m6-3v3M1 9h3m-3 6h3M20 9h3m-3 6h3" strokeLinecap="round" />
    <path d="M9.5 14.5 11.5 11l2 2 2-3.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const ShieldRiskIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
    <path d="M12 3 4 6.5V12c0 4.8 3.4 8.2 8 9.5 4.6-1.3 8-4.7 8-9.5V6.5L12 3Z" strokeLinejoin="round" />
    <path d="M9 12.2 11 14l4.2-4.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const BoltIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
    <path d="M13 2 4 14h7l-1 8 10-12h-7l0-8Z" strokeLinejoin="round" />
  </svg>
);

export const TrendDownIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
    <path d="M3 7l6 6 4-4 8 8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M16 17h5v-5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const TrendUpIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
    <path d="M3 17l6-6 4 4 8-8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M16 7h5v5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const RefreshIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
    <path d="M21 12a9 9 0 1 1-2.64-6.36" strokeLinecap="round" />
    <path d="M21 3v6h-6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const PlayIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M6 4.5 19.5 12 6 19.5V4.5Z" />
  </svg>
);

export const PauseIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <rect x="6" y="4" width="4" height="16" rx="1" />
    <rect x="14" y="4" width="4" height="16" rx="1" />
  </svg>
);

export const SunIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41" strokeLinecap="round" />
  </svg>
);

export const MoonIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
    <path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11Z" strokeLinejoin="round" />
  </svg>
);

export const GlobeIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18" />
  </svg>
);

export const KeyLicenseIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
    <circle cx="8.5" cy="12" r="4.5" />
    <path d="M13 12h8m-3 0v3m3-3v2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const DownloadIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
    <path d="M12 3v12m0 0-4-4m4 4 4-4M4 18v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const PrinterIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
    <path d="M6 9V4h12v5M6 18H4a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-2" />
    <rect x="6" y="14" width="12" height="6" rx="1" />
  </svg>
);

export const CloseIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
    <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
  </svg>
);

export const CopyIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
  </svg>
);

export const CheckIcon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className={className} aria-hidden="true">
    <path d="M5 12.5 9.5 17 19 7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const GridHeatmapIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" fill="currentColor" fillOpacity="0.28" />
    <rect x="3" y="14" width="7" height="7" rx="1" fill="currentColor" fillOpacity="0.18" />
    <rect x="14" y="14" width="7" height="7" rx="1" />
  </svg>
);

export const TargetOptimalIcon: React.FC<IconProps> = ({ className = 'w-3 h-3' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="8" />
    <circle cx="12" cy="12" r="3" fill="currentColor" />
    <path d="M12 2v3m0 14v3M2 12h3m14 0h3" strokeLinecap="round" />
  </svg>
);

export const OptionsSurfaceIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
    <path d="M3 18h18" strokeLinecap="round" />
    <path d="M3 16c4 0 5-10 9-10s5 8 9 8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M3 14h6l6-8h6" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="2.5 2" />
  </svg>
);

export const SmartRouterIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
    <circle cx="4.5" cy="12" r="2.2" />
    <circle cx="19.5" cy="5.5" r="2" />
    <circle cx="19.5" cy="12" r="2" />
    <circle cx="19.5" cy="18.5" r="2" />
    <path d="M6.7 12h4.3l6.5-6.2M11 12h6.5M11 12l6.5 6.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const VarVolatilityIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
    <path d="M3 19h18" strokeLinecap="round" />
    <path d="M4 18c2.2 0 3.2-12 8-12s5.8 12 8 12" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8.5 7v12" strokeLinecap="round" strokeDasharray="2 2" />
  </svg>
);

export const PointerToolIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
    <path d="M5 4l6.5 16 2.5-5.5L20 12 5 4Z" strokeLinejoin="round" />
  </svg>
);

export const TrendlineToolIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
    <circle cx="5.5" cy="17.5" r="2" />
    <circle cx="18.5" cy="6.5" r="2" />
    <path d="M7.1 16.1 16.9 7.9" strokeLinecap="round" />
  </svg>
);

export const HorizontalRayIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
    <circle cx="6" cy="12" r="2" />
    <path d="M8 12h13" strokeLinecap="round" />
    <path d="M16 9l3 3-3 3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const FibonacciToolIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
    <path d="M4 5h16M4 10h16M4 14.5h16M4 19h16" strokeLinecap="round" />
    <circle cx="7" cy="5" r="1.4" fill="currentColor" />
    <circle cx="17" cy="19" r="1.4" fill="currentColor" />
  </svg>
);

export const RiskRewardLongIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
    <rect x="4" y="4" width="16" height="9" rx="1" fill="#10b981" fillOpacity="0.28" stroke="#10b981" />
    <rect x="4" y="13" width="16" height="7" rx="1" fill="#f43f5e" fillOpacity="0.28" stroke="#f43f5e" />
    <path d="M4 13h16" stroke="currentColor" strokeWidth="1.8" />
  </svg>
);

export const RiskRewardShortIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
    <rect x="4" y="4" width="16" height="7" rx="1" fill="#f43f5e" fillOpacity="0.28" stroke="#f43f5e" />
    <rect x="4" y="11" width="16" height="9" rx="1" fill="#10b981" fillOpacity="0.28" stroke="#10b981" />
    <path d="M4 11h16" stroke="currentColor" strokeWidth="1.8" />
  </svg>
);

export const TrashClearIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
    <path d="M4 7h16M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7m-8.5 0 .9 12.2A1.8 1.8 0 0 0 9.2 21h5.6a1.8 1.8 0 0 0 1.8-1.8L17.5 7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const BattleArenaIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
    <path d="M5 19 19 5M14 5h5v5M5 5l6 6m2 2 6 6M5 14v5h5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const ResetViewIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="12" cy="12" r="2.2" />
  </svg>
);
