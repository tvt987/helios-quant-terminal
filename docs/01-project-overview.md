# 01. Tổng Quan Dự Án / Project Overview — HELIOS QUANT TERMINAL v6.0

> **Bilingual Engineering Dossier (VI / EN)** · Author: **Truong Van Tinh (TVT Studio)**  
> Repository: `helios-quant-terminal` · Edition: **v6.0 Single-Canvas WebGL2 Hybrid + Wave 18 Living Quant Desk**

---

## 1. Bài Toán Thực Tế / Real-World Domain Problem

### Tiếng Việt
Các bàn giao dịch phái sinh và quỹ định lượng (prop trading desks, options market makers, risk teams) thường bị phân mảnh công cụ nghiêm trọng:

1. **Đứt gãy giữa Vi cấu trúc Sổ lệnh (L2 Microstructure) và Bề mặt Biến động (3D Implied Volatility):** Nhà giao dịch phải mở riêng màn hình Bookmap L2, công cụ định giá Black-Scholes, phần mềm quản trị rủi ro VaR/CVaR và công cụ giám sát độ trễ SRE — làm mất tương quan tức thời khi thanh khoản sụp đổ hoặc xuất hiện sóng đẩy Gamma.
2. **Thiếu tính tái lập (Determinism) giữa Frontend và Backend:** Nhiều dashboard định lượng chỉ dùng số liệu ngẫu nhiên phía trình duyệt, không thể đối soát bit-for-bit với dịch vụ định lượng phía server (Python FastAPI) khi kiểm toán lệnh khớp hoặc chạy lại kịch bản khủng hoảng.
3. **Độ trễ khung hình khi mô phỏng 3D + Sổ lệnh trực tiếp trên trình duyệt:** Việc ghép nhiều WebGL context hoặc dùng nhiều đèn động (PointLights) khiến trình duyệt bị tụt FPS trên máy tính văn phòng hoặc môi trường SwiftShader CI.

### English
Institutional derivatives desks, options market makers, and quantitative risk teams routinely suffer from severe tool fragmentation:

1. **Disconnected L2 Microstructure & 3D Implied Volatility Surfaces:** Traders juggle separate windows for L2 Bookmap heatmaps, Black-Scholes Greeks surfaces, portfolio VaR/CVaR stress testing, and execution-engine SRE latency telemetry, breaking situational awareness during liquidity vacuums or gamma squeezes.
2. **Non-Deterministic Browser vs. Server Math:** Typical web demos rely on ad-hoc client random numbers that cannot reproduce exact fills, VWAP, slippage (bps), Put-Call parity, or Monte Carlo tail losses against a server-side quantitative engine.
3. **Rendering Contention on Commodity Hardware:** Stacking multiple WebGL contexts, heavy post-processing filters, or unthrottled tick loops causes frame drops and main-thread stalls on business laptops and headless software renderers.

---

## 2. Mục Tiêu Hệ Thống / System Goals

| Trục Mục Tiêu / Pillar | Tiêu Chuẩn Kỹ Thuật Thực Tế / Verified Engineering Target |
| :--- | :--- |
| **Single-Canvas WebGL2 Hybrid** | Hợp nhất 2 góc nhìn **L2 Bookmap GPU Heatmap** và **Bề mặt Biến động 3D Black-Scholes (`64x48`, 5.922 tam giác)** trong duy nhất 1 thẻ `<canvas>` WebGL2 thông qua `gl.scissor`, giữ tổng draw calls ở mức tối ưu (`<= 12` draw calls/khung). |
| **Deterministic Quant Parity** | Dùng chung bộ sinh số giả ngẫu nhiên **Mulberry32** + **Box-Muller** và bộ vector đối chiếu `tests/golden_vectors.json` giữa TypeScript (trình duyệt) và Python 3.12 FastAPI (`1e-6` slippage bps, `1e-8` Put-Call parity). |
| **Zero-Lag Living Desk Choreography** | Hệ thống **Wave 18 QuantActivityDirector** điều phối thế giới định lượng sống động với 4 pha chế độ thị trường, các thực thể tạo lập thị trường và chuyên gia chiến lược, không cấp phát bộ nhớ trên từng khung hình (zero per-frame GC). |
| **Institutional SRE & Latency Rigor** | Tích hợp biểu đồ độ trễ **Gil Tene HDR Bitwise** (`2.560` khe vi giây `BigUint64Array`, sai số lượng tử hóa `<= 0.78125%`) cùng bộ tiêm lỗi Chaos 4 chiều, cảnh báo Multi-Window SLO Burn Rate (`2x / 6x / 14.4x`) và đo MTTR chính xác theo mili-giây nguyên. |
| **Lean Initial Load & Hardened Security** | Giữ gói tải ban đầu T=0 ở đúng `3` eager chunks (`index`, `vendor-react`, `quant-stage`), tách rời toàn bộ Deep Workbench và Tài liệu qua `React.lazy`, áp dụng OWASP Strict CSP và tuyệt đối `0` `dangerouslySetInnerHTML`. |

---

## 3. Các Năng Lực Cốt Lõi / Flagship Capabilities

### 3.1 Sân Khấu Lai WebGL2 Đơn Kênh (`HeliosHybridStage.tsx` + `heliosWebgl2HybridEngine.ts`)
- **3 Chế độ hiển thị tức thì:** `Split` (Song Song L2 + 3D IV), `3D IV Macro` (Toàn màn hình bề mặt Black-Scholes 3D kèm dải Bookmap), và `Bookmap` (Toàn màn hình nhiệt thanh khoản L2 kèm cửa sổ 3D IV).
- **4 Chế độ Biến động (Volatility Regimes):** `Normal`, `Vol +15%`, `Crash -8%`, và `OpEx Pin` biến dạng trực tiếp bề mặt 3D theo thời gian thực.
- **Tương tác Raycast Trực tiếp trên 5.922 Tam giác:** Nhấp lên bề mặt 3D để chọn cặp `(Strike K, DTE)` bằng thuật toán giao tia-tam giác chính xác (`intersectRayTriangle`), tự động cập nhật bộ 5 chỉ số Greeks (`Delta, Gamma, Vega, Theta, Rho`); nhấp lên vùng Bookmap L2 để nạp ngay giá giới hạn (Limit Quote) vào phiếu đặt lệnh.
- **2 Bảng Ánh Sáng Doanh Nghiệp:** Chuyển đổi liền mạch giữa **Obsidian Desk** (Tối chuyên sâu) và **Daylight Paper** (Sáng giấy Thụy Sĩ in ấn).

### 3.2 Hệ Sinh Thái 6 Thị Trường Toàn Cầu (`src/data/markets.ts`)
| Mã / Symbol | Tên Tài Sản / Instrument | Sàn / Venue | Tick / Lot | Đòn Bẩy Tối Đa | Độ Sâu Gốc USD |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `BTC/USDT` | Bitcoin Perpetual | `HELIOS-PERP` | `0.5` / `0.001` | `20x` | `$4.80M` |
| `ETH/USDT` | Ethereum Perpetual | `HELIOS-PERP` | `0.1` / `0.01` | `20x` | `$3.10M` |
| `SOL/USDT` | Solana Perpetual | `HELIOS-PERP` | `0.05` / `0.1` | `20x` | `$1.90M` |
| `VN30F1M` | VN30 Index Futures (HNX) | `HNX-DERIV` | `0.1` / `1` | `10x` | `$2.60M` |
| `XAU/USD` | Spot Gold Institutional | `LBMA-ECN` | `0.1` / `0.1` | `20x` | `$5.40M` |
| `NVDA/USD` | NVIDIA Corp ECN | `NASDAQ-ECN` | `0.01` / `1` | `10x` | `$3.75M` |

### 3.3 Bàn Định Lượng Chuyên Sâu 6 Mô-Đun (`DeepQuantWorkbench.tsx`)
1. **Gil Tene HDR Latency & SLO Burn Lab (`chaosSloStressEngine.ts`):** Mô phỏng hàng nghìn lệnh khớp vi giây, tiêm 4 loại lỗi (Packet Loss, Thermal Throttle, Noisy Neighbor, Network Partition), đo p50/p95/p99/p99.9, tỷ lệ đốt Error Budget và MTTR.
2. **15-Level FIFO DOM & Fill Blotter (`OrderBookPanel.tsx`, `PositionsBlotterDock.tsx`):** Sổ lệnh 15 tầng Bid/Ask ưu tiên Giá-Thời gian (FIFO), đặt lệnh Limit 1 chạm, quản lý vị thế mở với tài khoản ký quỹ `$250,000.00` và xuất sổ lệnh CSV chuẩn UTF-8 BOM.
3. **500-Bar Vectorized Backtest & 6x6 Grid-Search (`AlgoBacktestLab.tsx`, `gridSearchEngine.ts`):** 4 chiến lược thuật toán (`EMA Crossover`, `Bollinger Mean Reversion`, `VWAP Breakout`, `RSI Momentum`), tối ưu lưới 36 ô (`6x6`) dưới `25ms`, tính Sharpe/Sortino/Calmar và hỗ trợ in Tear-Sheet khổ A4.
4. **Multi-Leg Black-Scholes Payoff Lab (`OptionsGreeksLab.tsx`, `optionsGreeksEngine.ts`):** Công thức Black-Scholes-Merton chuẩn Abramowitz-Stegun 26.2.17 (`< 7.5e-8`), biểu đồ lời lỗ `T+0`, `T/2` và ngày đáo hạn cho `Long Call`, `Bull Call Spread`, `Iron Condor`, và `Delta-Neutral Straddle`.
5. **KKT Convex Smart Order Router (`SmartOrderRouterPanel.tsx`, `smartRouterEngine.ts`):** Bộ tối ưu lồi KKT (water-filling) chia lệnh tổ chức (`$250K - $10M`) qua 4 sàn (`Binance Institutional`, `Coinbase Prime`, `CME Globex`, `VN30F1M HOSE Dark Pool`), chứng minh chi phí trượt giá (Implementation Shortfall) luôn `<=` quét đơn sàn.
6. **Cholesky Monte Carlo VaR/CVaR & SABR IV Studio (`RiskVarVolatilityLab.tsx`, `riskVarEngine.ts`):** Mô phỏng 1.000 quỹ đạo tương quan `5x5` qua phân rã Cholesky, tái hiện 4 cú sốc lịch sử (2008 GFC, 2020 COVID, 2022 Rate Hike, VN30F1M Limit-Down), nút **Auto-Deleverage Hedge** 1 chạm, và đồ thị nụ cười SABR 4 kỳ hạn (`7D / 30D / 90D / 180D`).

---

## 4. Thế Giới Sống Động Wave 18 / Living World 3D & 2D Actors

Khác với các giao diện biểu đồ tĩnh, `QuantActivityDirector` (`src/engines/quantActivityDirector.ts`) và `QuantLivingOverlay` (`src/components/QuantLivingOverlay.tsx` + `src/graphics/quantLivingRenderer.ts`) vận hành một **Đạo Diễn Sàn Giao Dịch Sống Động** đồng bộ trực tiếp với bề mặt 3D WebGL2:

| Thực Thể / Actor | Số Lượng Cố Định (Pool) | Vai Trò Định Lượng & Hành Vi Trực Quan |
| :--- | :--- | :--- |
| **Senior Derivatives Quant Strategist** | `1` Vignette HUD góc trên-trái | Chuyên gia chiến lược định lượng với nhịp thở, chớp mắt tự nhiên, đảo mắt theo bề mặt IV, thay đổi sắc thái khuôn mặt (`focused`, `alert-bullish`, `defensive`, `triumphant`) và màn hình mini hiển thị `Net Delta`, `Gamma Impulse`, `Vega Shield`, `Sharpe Ratio`. |
| **Institutional Whale Shuttles** | `5` Shuttles (`WHALE_POOL_SIZE = 5`) | Đại diện các lệnh tổ chức khối lượng lớn (`$42M CALL`, `$28M SWEEP`, `$19M BLOCK`, `$24M PUT`, `$35M GAMMA`) bay theo quỹ đạo kèm vệt đuôi vòng đệm `Float32Array(10)` và cơ chế chống đè nhãn. |
| **Autonomous MM Delta-Hedge Drones** | `6` Drones (`DRONE_POOL_SIZE = 6`) | 6 drone tạo lập thị trường (`bid-mm`, `ask-mm`, `vega-guard`) quay cánh quạt song song, bắn tia laser cân bằng Delta về trục trung hòa hoặc kích hoạt vòng khiên bảo vệ Vega khi vào pha `Vol Shock`. |
| **Risk-Parity Sweep Beam & IV Reticle** | `1` Laser + `1` Reticle | Mành quét quét dọc toàn sân khấu (tự động cắt clip né khung Strategist) và tâm ngắm xoay đồng bộ bám đúng tọa độ `(Strike, DTE)` của pha đang chạy. |
| **Gamma & Liquidity Shockwave Rings** | `8` Rings (`SHOCKWAVE_POOL_SIZE = 8`) | Các vòng sóng đồng tâm lan tỏa khi chuyển pha hoặc khi cá voi quét lệnh mạnh, kèm huy hiệu xác thực **SHARPE VERIFIED · ALPHA LOCK** trong pha `Alpha Locked`. |

---

## 5. Giá Trị Kinh Doanh & Hiệu Quả Kỹ Thuật / Business & Engineering ROI

- **Zero-Install Live Evaluation + Enterprise Backend Path:** Khách hàng và hội đồng kỹ thuật có thể kiểm thử toàn bộ toán học định lượng tức thì trên trình duyệt tĩnh (GitHub Pages) mà không cần cài đặt, đồng thời triển khai trọn bộ Docker Compose (`web + FastAPI + TimescaleDB PG16 + Redis 7`) qua 1 lệnh duy nhất cho môi trường nội bộ.
- **Giảm Thời Gian Chẩn Đoán Rủi Ro & Độ Trễ:** Kết nối trực tiếp thao tác đặt lệnh trên Execution Desk với bộ đếm độ trễ HDR và sổ vị thế ký quỹ giúp kỹ sư hệ thống và nhà giao dịch đánh giá đồng thời tác động giá (market impact) lẫn sức khỏe hạ tầng (SLO burn rate).
- **Bảo Chứng Chất Lượng Bằng Kiểm Thử Tự Động:** Hơn `249` bài kiểm thử frontend Vitest và `84` bài kiểm thử backend Pytest (bao gồm bộ `tests/golden_vectors.json` đối soát chéo TS/Python) đảm bảo không có sai số âm thầm khi mở rộng tính năng.
