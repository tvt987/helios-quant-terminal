import type { Locale, ShockRegime, StrategyId } from '../types/quant';

export interface Translations {
  brandTitle: string;
  brandSubtitle: string;
  navDesk: string;
  navBacktest: string;
  navOptions: string;
  navRouter: string;
  navVarVol: string;
  navRisk: string;
  licenseBtn: string;
  engineLive: string;
  enginePaused: string;
  speed: string;
  equity: string;
  unrealizedPnl: string;
  marginUsed: string;
  freeMargin: string;
  spread: string;
  midPrice: string;
  vol24h: string;
  highLow24h: string;
  change24h: string;
  orderBook: string;
  depthChart: string;
  splitView: string;
  price: string;
  size: string;
  cumTotal: string;
  bidDepth: string;
  askDepth: string;
  imbalance: string;
  clickToQuote: string;
  orderTicket: string;
  buyLong: string;
  sellShort: string;
  market: string;
  limit: string;
  stopLimit: string;
  twap: string;
  iceberg: string;
  limitPrice: string;
  triggerPrice: string;
  quantity: string;
  leverage: string;
  twapSlices: string;
  icebergPeak: string;
  estVwap: string;
  estSlippage: string;
  estFee: string;
  reqMargin: string;
  estLiq: string;
  makerLabel: string;
  takerLabel: string;
  executeBuy: string;
  executeSell: string;
  shockLabTitle: string;
  flashCrash: string;
  shortSqueeze: string;
  whaleSweep: string;
  restoreLiquidity: string;
  liquidityHealth: string;
  regimeLabels: Record<ShockRegime, string>;
  tabPositions: string;
  tabResting: string;
  tabBlotter: string;
  tabRiskSummary: string;
  symbol: string;
  side: string;
  entryPrice: string;
  markPrice: string;
  pnlRoe: string;
  liqPrice: string;
  action: string;
  closeMarket: string;
  cancel: string;
  exportCsv: string;
  noPositions: string;
  noResting: string;
  noFills: string;
  recentTape: string;
  backtestTitle: string;
  backtestSubtitle: string;
  runBacktest: string;
  fastPeriod: string;
  slowPeriod: string;
  stopLoss: string;
  takeProfit: string;
  initialCapital: string;
  netReturn: string;
  buyHold: string;
  alpha: string;
  sharpe: string;
  sortino: string;
  calmar: string;
  maxDrawdown: string;
  winRate: string;
  profitFactor: string;
  totalTrades: string;
  varPanelTitle: string;
  parametricVar: string;
  historicalVar: string;
  equityVsBh: string;
  underwaterDd: string;
  returnDist: string;
  exportTearSheet: string;
  printA4: string;
  strategies: Record<StrategyId, { name: string; desc: string }>;
  riskTitle: string;
  riskSubtitle: string;
  correlationMatrix: string;
  stressMatrixTitle: string;
  resetDesk: string;
  licenseTitle: string;
  licenseSubtitle: string;
  tierStandard: string;
  tierStandardDesc: string;
  tierEnterprise: string;
  tierEnterpriseDesc: string;
  orgLabel: string;
  orgPlaceholder: string;
  bankDetails: string;
  accountNo: string;
  accountHolder: string;
  transferRef: string;
  copyAccount: string;
  copied: string;
  downloadQuote: string;
  scanVietQr: string;
  close: string;
  gridSearchTitle: string;
  gridSearchSubtitle: string;
  applyOptimal: string;
  clickCellHint: string;
  rollingWindow: string;
  ofiLabel: string;
  microPriceLabel: string;
  depthFlowTitle: string;
  diversificationLabel: string;
  optionsTitle: string;
  optionsSubtitle: string;
  sorTitle: string;
  sorSubtitle: string;
  varVolTitle: string;
  varVolSubtitle: string;
}

export const TRANSLATIONS: Record<Locale, Translations> = {
  en: {
    brandTitle: 'HELIOS QUANT',
    brandSubtitle: 'INSTITUTIONAL L2 TERMINAL',
    navDesk: 'Execution Desk',
    navBacktest: 'Algo Backtest',
    navOptions: 'Options Greeks',
    navRouter: 'Smart Router',
    navVarVol: 'VaR & Vol Smile',
    navRisk: 'Risk & Corr',
    licenseBtn: '28.9M License',
    engineLive: 'LIVE TICK',
    enginePaused: 'PAUSED',
    speed: 'SPEED',
    equity: 'Desk Equity',
    unrealizedPnl: 'Unrealized PnL',
    marginUsed: 'Margin Ratio',
    freeMargin: 'Free Margin',
    spread: 'Spread',
    midPrice: 'Mid',
    vol24h: '24h Vol',
    highLow24h: '24h H / L',
    change24h: '24h Chg',
    orderBook: 'L2 Book',
    depthChart: 'Depth',
    splitView: 'Split',
    price: 'Price',
    size: 'Size',
    cumTotal: 'Cum',
    bidDepth: 'Bid Depth',
    askDepth: 'Ask Depth',
    imbalance: 'Imbalance',
    clickToQuote: 'Click price to quote',
    orderTicket: 'Execution Ticket',
    buyLong: 'BUY / LONG',
    sellShort: 'SELL / SHORT',
    market: 'Market',
    limit: 'Limit',
    stopLimit: 'Stop-Lmt',
    twap: 'TWAP',
    iceberg: 'Iceberg',
    limitPrice: 'Limit Price',
    triggerPrice: 'Stop Trigger',
    quantity: 'Quantity',
    leverage: 'Leverage',
    twapSlices: 'TWAP Slices',
    icebergPeak: 'Visible Peak Qty',
    estVwap: 'Est. VWAP Fill',
    estSlippage: 'Est. Slippage',
    estFee: 'Est. Fee',
    reqMargin: 'Required Margin',
    estLiq: 'Est. Liq. Price',
    makerLabel: 'MAKER 0.02%',
    takerLabel: 'TAKER 0.05%',
    executeBuy: 'EXECUTE BUY LONG',
    executeSell: 'EXECUTE SELL SHORT',
    shockLabTitle: 'LIQUIDITY STRESS SHOCK LAB',
    flashCrash: 'Flash Crash (-10%)',
    shortSqueeze: 'Short Squeeze (+12%)',
    whaleSweep: 'Whale $50M Sweep',
    restoreLiquidity: 'Restore Liquidity',
    liquidityHealth: 'Book Health',
    regimeLabels: {
      normal: 'NORMAL FLOW',
      'flash-crash': 'FLASH CRASH',
      'short-squeeze': 'SHORT SQUEEZE',
      'whale-impact': 'WHALE SWEEP',
    },
    tabPositions: 'Open Positions',
    tabResting: 'Resting Orders',
    tabBlotter: 'Live Fill Blotter',
    tabRiskSummary: 'Desk Risk Telemetry',
    symbol: 'Market',
    side: 'Side',
    entryPrice: 'Entry',
    markPrice: 'Mark',
    pnlRoe: 'Unrealized PnL (ROE%)',
    liqPrice: 'Liq. Price (Dist)',
    action: 'Action',
    closeMarket: 'Close MKT',
    cancel: 'Cancel',
    exportCsv: 'Export CSV (BOM)',
    noPositions: 'No open positions. Execute an order on the ticket or click an L2 book price.',
    noResting: 'No active resting Limit, Stop-Limit, TWAP, or Iceberg orders.',
    noFills: 'No fills recorded yet. Submit a Market or marketable Limit order to populate the tape.',
    recentTape: 'Institutional Tape',
    backtestTitle: 'Quantitative Algorithmic Strategy Backtester',
    backtestSubtitle: 'Deterministic 500-bar vectorized execution engine with Institutional VaR Risk Analytics',
    runBacktest: 'Re-Run 500-Bar Backtest',
    fastPeriod: 'Fast Period',
    slowPeriod: 'Slow Period',
    stopLoss: 'Stop-Loss %',
    takeProfit: 'Take-Profit %',
    initialCapital: 'Initial Capital',
    netReturn: 'Strategy Return',
    buyHold: 'Buy & Hold',
    alpha: 'Excess Alpha',
    sharpe: 'Sharpe Ratio',
    sortino: 'Sortino Ratio',
    calmar: 'Calmar Ratio',
    maxDrawdown: 'Max Drawdown',
    winRate: 'Win Rate',
    profitFactor: 'Profit Factor',
    totalTrades: 'Closed Trades',
    varPanelTitle: 'Value at Risk (VaR) — Parametric vs Historical Tail Risk',
    parametricVar: 'Parametric Gaussian VaR',
    historicalVar: 'Historical Empirical VaR',
    equityVsBh: 'Equity Curve vs Buy-and-Hold Benchmark',
    underwaterDd: 'Underwater Drawdown Curve (%)',
    returnDist: 'Trade Return Distribution',
    exportTearSheet: 'Export Tear-Sheet (.md)',
    printA4: 'Print A4 Report',
    strategies: {
      'ema-crossover': {
        name: 'EMA Momentum Crossover',
        desc: 'Captures sustained trend regimes when Fast EMA crosses Slow EMA with dynamic SL/TP risk guards.',
      },
      'bb-reversion': {
        name: 'Bollinger Mean Reversion',
        desc: 'Fades 2-sigma statistical extremes beyond upper/lower Bollinger Bands back to equilibrium mean.',
      },
      'vwap-scalper': {
        name: 'VWAP Institutional Scalper',
        desc: 'Executes institutional mean-reversion entries combining Session VWAP deviation & RSI exhaustion.',
      },
      'grid-mm': {
        name: 'Symmetric Grid Market-Maker',
        desc: 'Harvests micro-volatility bid/ask spread oscillations around dynamic equilibrium grid anchors.',
      },
    },
    riskTitle: 'Portfolio Risk Matrix & Cross-Asset Stress Engine',
    riskSubtitle: 'Real-time margin telemetry, 6-asset correlation heatmap, and multi-sigma price shock PnL simulator',
    correlationMatrix: '6x6 Cross-Asset Correlation Matrix',
    stressMatrixTitle: 'Portfolio Price-Shock Stress Scenarios (-15% to +15%)',
    resetDesk: 'Reset $250K Desk Account',
    licenseTitle: 'HELIOS QUANT TERMINAL — Institutional Desk License',
    licenseSubtitle: 'Deploy this full L2 Matching Engine, HiDPI Chart Suite & Quant Backtester on your proprietary desk.',
    tierStandard: 'Standard Deploy',
    tierStandardDesc: 'Production bundle, custom institutional branding, local persistence & 90-day priority SLA.',
    tierEnterprise: 'Full Source + FIX/WS Adapter (+30%)',
    tierEnterpriseDesc: 'Complete TypeScript source ownership, FIX 4.4 / WebSocket exchange adapter blueprint & architecture handover.',
    orgLabel: 'Institution / Desk Name',
    orgPlaceholder: 'e.g. Saigon Alpha Capital',
    bankDetails: 'Official MBBank VietQR Settlement',
    accountNo: 'Account Number',
    accountHolder: 'Account Holder',
    transferRef: 'Transfer Reference',
    copyAccount: 'Copy Account',
    copied: 'Copied',
    downloadQuote: 'Download Commercial Quote (.md)',
    scanVietQr: 'Scan MBBank VietQR to lock license',
    close: 'Close',
    gridSearchTitle: '2D Strategy Parameter Grid-Search Sharpe Heatmap (6×6)',
    gridSearchSubtitle: 'Deterministic 36-cell sweep over active 500-bar OHLCV series — click any cell to apply parameters directly into the Backtester',
    applyOptimal: 'Apply Optimal Cell',
    clickCellHint: 'Click any cell to apply Fast / Slow parameters live',
    rollingWindow: 'Rolling Window',
    ofiLabel: 'Order-Flow Imbalance (OFI)',
    microPriceLabel: 'Microprice',
    depthFlowTitle: 'Live Cumulative Market Depth & Order-Flow Imbalance (OFI %)',
    diversificationLabel: 'Diversification Score',
    optionsTitle: 'Black-Scholes Options Pricing, IV Smile & Greeks Surface Lab',
    optionsSubtitle: 'Exact Abramowitz-Stegun (7.5e-8) BSM pricing, 5-Greek sensitivity matrix, and multi-leg institutional payoff analytics',
    sorTitle: 'Multi-Venue Smart Order Router (SOR) & Implementation Shortfall Analyzer',
    sorSubtitle: 'KKT convex liquidity allocator across Binance Institutional, Coinbase Prime, CME Globex & VN30F1M HOSE Dark Pool',
    varVolTitle: 'Institutional VaR / CVaR Historical-Shock Stress Studio & SABR IV Smile',
    varVolSubtitle: '1,000-path Cholesky-correlated Monte Carlo VaR/Expected Shortfall, 4 historical crisis replays with Auto-Deleverage Hedge & multi-tenor SABR vol surface',
  },
  vi: {
    brandTitle: 'HELIOS QUANT',
    brandSubtitle: 'TRẠM GIAO DỊCH L2 TỔ CHỨC',
    navDesk: 'Bàn Khớp Lệnh',
    navBacktest: 'Backtest Algo',
    navOptions: 'Quyền Chọn Greeks',
    navRouter: 'Định Tuyến SOR',
    navVarVol: 'VaR & Biến Động',
    navRisk: 'Rủi Ro & Tương Quan',
    licenseBtn: 'Bản Quyền 28.9M',
    engineLive: 'KHỚP THỰC',
    enginePaused: 'TẠM DỪNG',
    speed: 'TỐC ĐỘ',
    equity: 'Tài Sản Ròng',
    unrealizedPnl: 'Lãi/Lỗ Tạm Tính',
    marginUsed: 'Tỷ Lệ Ký Quỹ',
    freeMargin: 'Ký Quỹ Khả Dụng',
    spread: 'Chênh Lệch',
    midPrice: 'Giá Giữa',
    vol24h: 'KL 24h',
    highLow24h: 'Cao / Thấp 24h',
    change24h: 'Biến Động 24h',
    orderBook: 'Sổ Lệnh L2',
    depthChart: 'Độ Sâu',
    splitView: 'Song Song',
    price: 'Giá',
    size: 'Khối Lượng',
    cumTotal: 'Tích Lũy',
    bidDepth: 'Lực Mua',
    askDepth: 'Lực Bán',
    imbalance: 'Cán Cân',
    clickToQuote: 'Nhấp giá để điền lệnh',
    orderTicket: 'Phiếu Đặt Lệnh Chuyên Nghiệp',
    buyLong: 'MUA / LONG',
    sellShort: 'BÁN / SHORT',
    market: 'Thị Trường',
    limit: 'Giới Hạn',
    stopLimit: 'Dừng-GH',
    twap: 'TWAP',
    iceberg: 'Tảng Băng',
    limitPrice: 'Giá Giới Hạn',
    triggerPrice: 'Giá Kích Hoạt',
    quantity: 'Khối Lượng',
    leverage: 'Đòn Bẩy',
    twapSlices: 'Số Lát TWAP',
    icebergPeak: 'KL Hiển Thị Đỉnh',
    estVwap: 'Giá VWAP Dự Kiến',
    estSlippage: 'Trượt Giá Dự Kiến',
    estFee: 'Phí Giao Dịch',
    reqMargin: 'Ký Quỹ Yêu Cầu',
    estLiq: 'Giá Thanh Lý Dự Kiến',
    makerLabel: 'MAKER 0.02%',
    takerLabel: 'TAKER 0.05%',
    executeBuy: 'THỰC THI MUA LONG',
    executeSell: 'THỰC THI BÁN SHORT',
    shockLabTitle: 'PHÒNG GIẢ LẬP SỐC THANH KHOẢN',
    flashCrash: 'Sập Nhanh (-10%)',
    shortSqueeze: 'Ép Bán (+12%)',
    whaleSweep: 'Cá Voi Quét $50M',
    restoreLiquidity: 'Phục Hồi Thanh Khoản',
    liquidityHealth: 'Sức Khỏe Sổ',
    regimeLabels: {
      normal: 'THANH KHOẢN ỔN ĐỊNH',
      'flash-crash': 'SỐC SẬP NHANH',
      'short-squeeze': 'ÉP VỊ THẾ SHORT',
      'whale-impact': 'CÁ VOI QUÉT SỔ',
    },
    tabPositions: 'Vị Thế Đang Mở',
    tabResting: 'Lệnh Đang Chờ',
    tabBlotter: 'Nhật Ký Khớp Lệnh',
    tabRiskSummary: 'Giám Sát Rủi Ro Bàn',
    symbol: 'Thị Trường',
    side: 'Chiều',
    entryPrice: 'Giá Vốn',
    markPrice: 'Giá Đánh Dấu',
    pnlRoe: 'Lãi/Lỗ Tạm Tính (ROE%)',
    liqPrice: 'Giá Thanh Lý (KC)',
    action: 'Thao Tác',
    closeMarket: 'Đóng MKT',
    cancel: 'Hủy',
    exportCsv: 'Xuất CSV (UTF-8 BOM)',
    noPositions: 'Chưa có vị thế mở. Đặt lệnh ở phiếu bên phải hoặc nhấp mức giá trên sổ lệnh L2.',
    noResting: 'Chưa có lệnh Limit, Stop-Limit, TWAP hoặc Iceberg nào đang chờ.',
    noFills: 'Chưa phát sinh lệnh khớp. Thực thi lệnh Thị trường hoặc Giới hạn để ghi nhật ký.',
    recentTape: 'Băng Khớp Tổ Chức',
    backtestTitle: 'Phòng Kiểm Thử Chiến Lược Thuật Toán Định Lượng',
    backtestSubtitle: 'Động cơ kiểm thử 500 nến tất định (<5ms) kèm phân tích rủi ro VaR tổ chức',
    runBacktest: 'Chạy Lại Backtest 500 Nến',
    fastPeriod: 'Chu Kỳ Nhanh',
    slowPeriod: 'Chu Kỳ Chậm',
    stopLoss: 'Cắt Lỗ %',
    takeProfit: 'Chốt Lời %',
    initialCapital: 'Vốn Ban Đầu',
    netReturn: 'Lợi Nhuận Chiến Lược',
    buyHold: 'Mua & Nắm Giữ',
    alpha: 'Alpha Vượt Trội',
    sharpe: 'Chỉ Số Sharpe',
    sortino: 'Chỉ Số Sortino',
    calmar: 'Chỉ Số Calmar',
    maxDrawdown: 'Sụt Giảm Tối Đa',
    winRate: 'Tỷ Lệ Thắng',
    profitFactor: 'Hệ Số Lợi Nhuận',
    totalTrades: 'Tổng Số Lệnh',
    varPanelTitle: 'Giá Trị Rủi Ro (VaR) — Tham Số Chuẩn vs Lịch Sử Thực Nghiệm',
    parametricVar: 'VaR Tham Số Gaussian',
    historicalVar: 'VaR Lịch Sử Thực Nghiệm',
    equityVsBh: 'Đường Cong Tài Sản vs Mua & Nắm Giữ',
    underwaterDd: 'Biểu Đồ Sụt Giảm Dưới Đỉnh (%)',
    returnDist: 'Phân Phối Lợi Nhuận Từng Lệnh',
    exportTearSheet: 'Xuất Báo Cáo (.md)',
    printA4: 'In Báo Cáo A4',
    strategies: {
      'ema-crossover': {
        name: 'Giao Cắt Động Lượng EMA',
        desc: 'Nắm bắt sóng xu hướng khi EMA nhanh cắt EMA chậm kết hợp quản trị cắt lỗ / chốt lời động.',
      },
      'bb-reversion': {
        name: 'Đảo Chiều Dải Bollinger',
        desc: 'Giao dịch hồi quy về giá trung bình khi giá vượt ngưỡng lệch chuẩn 2-sigma trên/dưới.',
      },
      'vwap-scalper': {
        name: 'Lướt Sóng Tổ Chức VWAP',
        desc: 'Kết hợp độ lệch khỏi đường VWAP phiên và vùng quá mua/quá bán RSI(14) để vào lệnh chính xác.',
      },
      'grid-mm': {
        name: 'Tạo Lập Thị Trường Lưới Đối Xứng',
        desc: 'Thu lợi nhuận từ biên độ dao động vi mô xung quanh trục cân bằng lưới tự động.',
      },
    },
    riskTitle: 'Ma Trận Rủi Ro Danh Mục & Kiểm Thử Sốc Đa Tài Sản',
    riskSubtitle: 'Giám sát ký quỹ thời gian thực, bản đồ tương quan 6 tài sản và mô phỏng lãi/lỗ theo kịch bản sốc giá',
    correlationMatrix: 'Ma Trận Tương Quan 6x6 Đa Tài Sản',
    stressMatrixTitle: 'Kịch Bản Sốc Giá Danh Mục (-15% đến +15%)',
    resetDesk: 'Đặt Lại Tài Khoản $250K',
    licenseTitle: 'HELIOS QUANT TERMINAL — Bản Quyền Bàn Giao Dịch Tổ Chức',
    licenseSubtitle: 'Triển khai trọn bộ L2 Matching Engine, Biểu đồ HiDPI & Phòng Backtest Định Lượng cho quỹ/công ty của bạn.',
    tierStandard: 'Triển Khai Tiêu Chuẩn',
    tierStandardDesc: 'Bản build production tối ưu, gắn thương hiệu tổ chức, lưu trạng thái nội bộ & bảo hành SLA 90 ngày.',
    tierEnterprise: 'Full Source + FIX/WebSocket (+30%)',
    tierEnterpriseDesc: 'Bàn giao toàn bộ mã nguồn TypeScript, kiến trúc adapter FIX 4.4 / WebSocket sàn giao dịch & chuyển giao kỹ thuật.',
    orgLabel: 'Tên Quỹ / Doanh Nghiệp',
    orgPlaceholder: 'VD: Saigon Alpha Capital',
    bankDetails: 'Thông Tin Thanh Toán MBBank VietQR Chính Thức',
    accountNo: 'Số Tài Khoản',
    accountHolder: 'Chủ Tài Khoản',
    transferRef: 'Nội Dung Chuyển Khoản',
    copyAccount: 'Sao Chép STK',
    copied: 'Đã Chép',
    downloadQuote: 'Tải Báo Giá Thương Mại (.md)',
    scanVietQr: 'Quét MBBank VietQR để chốt bản quyền',
    close: 'Đóng',
    gridSearchTitle: 'Bản Đồ Nhiệt Grid-Search 2D Chỉ Số Sharpe (6×6)',
    gridSearchSubtitle: 'Quét tất định 36 tổ hợp tham số trên chuỗi 500 nến OHLCV — nhấp bất kỳ ô nào để nạp trực tiếp vào bộ Backtest',
    applyOptimal: 'Áp Dụng Ô Tối Ưu',
    clickCellHint: 'Nhấp bất kỳ ô nào để nạp trực tiếp tham số Nhanh / Chậm',
    rollingWindow: 'Cửa Sổ Trượt',
    ofiLabel: 'Mất Cân Bằng Dòng Lệnh (OFI)',
    microPriceLabel: 'Giá Vi Mô',
    depthFlowTitle: 'Độ Sâu Sổ Lệnh Tích Lũy & Mất Cân Bằng Dòng Lệnh (OFI %)',
    diversificationLabel: 'Điểm Đa Dạng Hóa',
    optionsTitle: 'Định Giá Quyền Chọn Black-Scholes, IV Smile & Bề Mặt Greeks',
    optionsSubtitle: 'Mô hình BSM chuẩn xác Abramowitz-Stegun (7.5e-8), ma trận 5 hệ số Greeks và đồ thị Payoff đa chân tổ chức',
    sorTitle: 'Bộ Định Tuyến Lệnh Thông Minh Đa Sàn (SOR) & Phân Tích Trượt Giá',
    sorSubtitle: 'Tối ưu lồi KKT phân bổ lệnh qua Binance Institutional, Coinbase Prime, CME Globex & VN30F1M HOSE Dark Pool',
    varVolTitle: 'Phòng Kiểm Thử VaR / CVaR Sốc Lịch Sử & Bề Mặt Biến Động SABR',
    varVolSubtitle: 'Mô phỏng 1.000 kịch bản Monte Carlo Cholesky 5×5, 4 cú sốc khủng hoảng kèm Tự Động Hạ Đòn Bẩy & Đường Cong IV Smile đa kỳ hạn',
  },
};
