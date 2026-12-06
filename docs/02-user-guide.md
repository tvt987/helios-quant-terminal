# 02. Hướng Dẫn Sử Dụng / Interactive User Guide

> **Step-by-Step Operational Walkthrough (VI / EN)**  
> Applies to: **HELIOS QUANT TERMINAL v6.0** (`HeliosHybridStage`, `DeskRightRail`, `QuantLivingOverlay`, `DeepQuantWorkbench`)

---

## 1. Khởi Động Nhanh & Bố Cục Màn Hình / Quick Orientation & Layout

Khi mở terminal, màn hình được chia làm 4 khu vực trực quan theo chuẩn bàn giao dịch tổ chức (Institutional Desk Layout):

1. **Thanh Tiêu Đề Masthead (Top Header):** Chuyển nhanh giữa `Desk`, `Deep Workbench`, `Backtest`, `Options`, `Router`; theo dõi tức thời `Eq` (Vốn chủ sở hữu) và `uPnL`; nút `Live / Pause` + tốc độ tick `1x / 3x`; chuyển đổi ngôn ngữ **EN / VI**; nút mở **Docs & Tech** (tài liệu bạn đang đọc); và cổng bản quyền `License`.
2. **Dải Ticker 6 Thị Trường (6-Market Ticker Strip):** Chọn nhanh giữa `BTC/USDT`, `ETH/USDT`, `SOL/USDT`, `VN30F1M`, `XAU/USD`, và `NVDA/USD` kèm giá khớp gần nhất, biến động 24h, chênh lệch mua-bán (`Spread bps`) và khối lượng 24h.
3. **Khu Vực Chính Trên Nếp Gấp (Above-the-Fold — >= 70% Stage + 370px Right Rail):**
   - **Bên trái:** `HeliosHybridStage` — Sân khấu WebGL2 hợp nhất L2 Bookmap + Bề mặt 3D Black-Scholes IV cùng lớp biên đạo Living World.
   - **Bên phải:** `DeskRightRail` — Phiếu đặt lệnh đa loại (`Ticket`), bảng phân tích nút 3D đang chọn (`Greeks`) và thang thanh khoản thu gọn (`Ladder`).
4. **Bàn Định Lượng Chuyên Sâu Dưới Nếp Gấp (Below-the-Fold Deep Quant Workbench):** Tự động nạp lười (lazy-mount) khi bạn cuộn xuống quá `24px` hoặc nhấn `Deep Workbench` trên thanh tiêu đề.

---

## 2. Điều Khiển Sân Khấu WebGL2 / Mastering the WebGL2 Hybrid Stage

### 2.1 Chuyển Đổi 3 Chế Độ Khung Hình (Canvas View Modes)
Tại thanh công cụ phía trên sân khấu, chọn 1 trong 3 bố cục:

- **Split (Song Song):** Nửa trái hiển thị bản đồ nhiệt thanh khoản **L2 Bookmap GPU** (kèm đường VWAP vàng, giá giữa cyan đứt nét, bọt khối lượng và radar phát hiện Spoof Pull); nửa phải hiển thị **Bề mặt 3D Black-Scholes IV (`64x48`)** cùng 30 tháp thanh khoản L2 và dải tia Order-Flow Imbalance (OFI).
- **3D IV Macro (3D IV Vĩ Mô):** Phóng đại bề mặt biến động 3D ra toàn bộ sân khấu với camera cận cảnh (`distance = 2.95`), giữ một cửa sổ phụ Bookmap ở góc dưới trái.
- **Bookmap (Bookmap L2):** Phóng đại bản đồ nhiệt L2 ra toàn sân khấu để soi tường thanh khoản cá voi, giữ một cửa sổ thu nhỏ 3D IV ở góc dưới phải.

### 2.2 Thao Tác Camera 3D, Zoom & Raycast Picking
| Thao Tác / Action | Cách Thực Hiện / How to Perform | Kết Quả / Result |
| :--- | :--- | :--- |
| **Xoay 3D (Orbit)** | Nhấn giữ chuột trái và kéo trực tiếp trên vùng 3D | Xoay mượt góc phương vị `Yaw [-1.35..+1.35]` và góc ngẩng `Pitch [0.18..1.12]` có giảm chấn. |
| **Thu Phóng (Zoom)** | Nhấn nút `+`, `-`, `1:1` trên thanh HUD, hoặc giữ **`Ctrl` / `Meta` / `Alt` + Lăn chuột** | Thu phóng camera `Distance [1.85..4.65]` mà **không khóa thao tác cuộn trang** khi lăn chuột thường. |
| **Đặt Lại Góc Nhìn** | Nhấn nút `1:1` hoặc phím tắt **`R`** | Trả camera về góc chuẩn của chế độ `Split` hoặc `3D IV Macro`. |
| **Chọn Nút 3D (Raycast)** | Nhấp đơn (click) lên bất kỳ điểm nào trên bề mặt 3D IV | Bắn tia giao 5.922 tam giác để ghim cặp `(Strike K, DTE)`, sáng vòng beacon vàng và cập nhật 5 chỉ số `Delta, Gamma, Vega, Theta, Rho` ở thanh dưới và Right Rail. |
| **Chấm Giá Bookmap** | Nhấp đơn lên bất kỳ mức giá nào trong vùng Bookmap L2 | Quy đổi tọa độ Y thành mức giá khớp bước nhảy (`tickSize`), tự động chuyển Right Rail sang lệnh `Limit` với chiều `Buy` (dưới Mid) hoặc `Sell` (trên Mid). |
| **Đổi Ánh Sáng (Theme)** | Nhấn nút **`Daylight · Light Mode`** / **`Obsidian · Institutional`** | Chuyển đồng thời cả giao diện UI và shader WebGL2 (`uDaylight`) giữa nền Obsidian tối và Daylight Paper sáng. |

### 2.3 Bốn Chế Độ Biến Động (Volatility Regimes)
Thanh chọn ngay bên cạnh View Mode cho phép tiêm tức thì 4 trạng thái bề mặt biến động:
- **Normal (Chuẩn):** Đường cong IV Smile cân bằng theo độ biến động chuẩn của tài sản.
- **Vol +15% (Biến Động +15%):** Nâng toàn bộ mặt cong IV lên cao, tăng mạnh độ lồi và biên độ biến động cánh.
- **Crash -8% (Sập -8%):** Dựng đứng cánh Put OTM (skew trái) mô phỏng nhu cầu mua bảo hiểm rủi ro sụp đổ.
- **OpEx Pin (Ghim Đáo Hạn):** Nén biến động quanh vùng ATM mô phỏng hiện tượng ghim giá ngày đáo hạn quyền chọn.

---

## 3. Biên Đạo Sàn Sống Động Wave 18 / Living Desk Choreography Phases

Thanh **`LIVING DESK` / `ĐẠO DIỄN SÀN SỐNG`** nằm ngay phía trên sân khấu điều khiển 4 pha nghiệp vụ của `QuantActivityDirector`. Mỗi pha tự động liên kết với chế độ biến động WebGL2 và tọa độ nút `(u, v)` tương ứng:

| Pha / Phase | Nhãn Tiếng Việt | Liên Kết WebGL2 Regime | Chuyển Động Thực Thể Chính |
| :--- | :--- | :--- | :--- |
| **1. Delta Hedge** | Phòng Hộ Delta Tự Động | `normal` (`uv: 0.50, 0.24`) | 6 drone tạo lập giữ thế đối xứng quanh trục cân bằng, bắn tia laser giữ `Net Delta -> 0.00`. Strategist ở trạng thái `focused`. |
| **2. Gamma Squeeze** | Sóng Đẩy Gamma Đột Biến | `vol-spike` (`uv: 0.72, 0.14`) | 5 tàu cá voi Call Sweep (`$42M CALL`, `$35M GAMMA`) lao chéo lên cánh Call, bắn vòng sóng vàng (`gold`), Strategist chuyển trạng thái `alert-bullish`. |
| **3. Vol Shock** | Cú Sốc Biến Động VIX | `flash-crash` (`uv: 0.24, 0.16`) | Mành quét chuyển hổ phách (`amber`), tàu Put-Hedge phòng thủ lao xuống cánh trái, toàn bộ 6 drone dựng vòng khiên **Vega Shield** (`>= 90%`), Strategist chuyển `defensive`. |
| **4. Alpha Locked** | Khóa Biên Lợi Nhuận Alpha | `opex-pin` (`uv: 0.50, 0.34`) | Toàn đội hình bay êm ái theo luồng thanh toán lục bảo (`emerald`), kích hoạt huy hiệu **SHARPE VERIFIED · SR 3.42**, Strategist chuyển `triumphant`. |

- **Tắt / Bật Tự Động Chuyển Pha (`Auto-Cycle: ON / OFF`):** Mặc định đạo diễn tự chuyển pha mỗi `9.0` giây. Khi bạn nhấp tay chọn một pha cụ thể, `Auto-Cycle` tự động tạm tắt để bạn quan sát sâu pha đó; nhấn lại nút `Auto-Cycle` để tiếp tục chu trình tự động.

---

## 4. Quy Trình Giao Dịch Trên Right Rail / Core Execution Workflows

Cột phải (`DeskRightRail.tsx`) cung cấp 3 tab tác chiến nhanh:

1. **Tab `Ticket` (Phiếu Đặt Lệnh):**
   - Chọn chiều **`Buy / Long`** hoặc **`Sell / Short`**.
   - Hỗ trợ đầy đủ 5 loại lệnh: `Market`, `Limit`, `Stop-Limit`, `TWAP` (4 lát cắt), và `Iceberg` (hiển thị 25% khối lượng đỉnh).
   - Điều chỉnh Khối lượng (`Qty`), Giá (`Price`), và Đòn bẩy (`Leverage`, tối đa `10x` hoặc `20x` tùy tài sản).
   - Xem trước tức thì `Est. VWAP`, `Slippage (bps)`, phí Maker/Taker (`2 bps / 5 bps`) và ký quỹ yêu cầu trước khi nhấn **Execute** hoặc nút **Quick Sweep** để quét thanh khoản tức thì.
   - Mọi lệnh thực thi thành công đều ghi nhận tự động vào tài khoản ký quỹ (lưu bền vào `localStorage`), cập nhật Bookmap và gửi 1 mẫu quan sát vi giây sang phòng thí nghiệm độ trễ HDR.
2. **Tab `Greeks` (Phân Tích Nút 3D):**
   - Kéo thanh trượt **ATM Base Volatility** (`18% - 95%`) hoặc chỉnh trực tiếp tọa độ Strike / Tenor để thấy bề mặt 3D biến dạng trực tiếp cùng bộ 5 chỉ số Black-Scholes Greeks.
3. **Tab `Ladder` (Thang Thanh Khoản Nhanh):**
   - Hiển thị các mức giá Ask/Bid sát tâm nhất; nhấp vào bất kỳ dòng giá nào để nạp nhanh vào `Ticket` dưới dạng lệnh Limit.

---

## 5. Khám Phá 6 Phòng Thí Nghiệm Chuyên Sâu / Deep Quant Workbench Guide

Cuộn trang xuống hoặc nhấn **`Deep Workbench`** (hoặc dùng phím số **`1` đến `6`**) để thao tác với 6 phòng thí nghiệm:

1. **Phím `1` — Gil Tene HDR Latency & SLO Burn Lab:**
   - Kéo 4 thanh trượt tiêm lỗi (`Packet Loss %`, `Thermal Throttle %`, `Noisy Neighbor %`, `Network Partition`) để kích hoạt mô phỏng 4.000 request/đợt.
   - Quan sát sự thay đổi của `p50`, `p95`, `p99`, `p99.9`, mức cảnh báo burn rate (`OK -> TICKET_2X -> PAGE_6X -> CRITICAL_14.4X`), sau đó tắt lỗi để chứng kiến hệ thống phục hồi và ghi nhận chỉ số **MTTR (ms)**.
2. **Phím `2` — 15-Level FIFO DOM & Fill Blotter:**
   - Quan sát sổ lệnh 15 tầng đầy đủ, bật chế độ **1-Click Limit** để đặt lệnh chờ ngay trên sổ lệnh, đóng nhanh vị thế mở (`Close Market`), hủy lệnh chờ (`Cancel`), xuất dữ liệu khớp lệnh ra CSV (`UTF-8 BOM`), hoặc nhấn `Reset Desk` để đưa tài khoản về lại `$250,000.00`.
3. **Phím `3` — 500-Bar Vectorized Backtest & 6x6 Grid:**
   - Chọn 1 trong 4 chiến lược, chạy Backtest 500 nến để xem biểu đồ Equity vs Buy-and-Hold, Drawdown, Sharpe/Sortino/Calmar, VaR 99%, và bấm vào bất kỳ ô nào trên ma trận nhiệt **`6x6` Grid-Search** để nạp tham số tối ưu trực tiếp vào Tear-Sheet (hỗ trợ in A4 sạch bằng `@media print`).
4. **Phím `4` — Multi-Leg Black-Scholes Payoff Lab:**
   - Chọn cấu trúc chiến lược (`Long Call`, `Bull Call Spread`, `Iron Condor`, `Delta-Neutral Straddle`), chỉnh DTE và ATM Volatility để soi đường cong Payoff `T+0`, `T/2`, đáo hạn, điểm hòa vốn (`Breakeven`) và xác suất có lãi (`PoP %`).
5. **Phím `5` — KKT Convex Smart Order Router:**
   - Nhập kích thước lệnh tổ chức (`$250K - $10M`) để bộ tối ưu KKT phân bổ tỷ trọng vào 4 sàn thanh khoản và so sánh rõ số `bps` + `USD` tiết kiệm được so với quét 1 sàn duy nhất.
6. **Phím `6` — Cholesky Monte Carlo VaR & 6x6 Correlation:**
   - Điều chỉnh quy mô danh mục, kỳ nắm giữ (`1d / 5d / 10d`), đòn bẩy (`1x - 5x`) để chạy 1.000 kịch bản Monte Carlo Cholesky; thử bấm 4 nút **Historical Crisis Stress** (2008 GFC, 2020 COVID, 2022 Rate Hike, VN30F1M Limit-Down) và nếu danh mục chạm `LIQUIDATION BREACH`, bấm **Auto-Deleverage Hedge** để tự động tái cân bằng về trạng thái `SURVIVES`.

---

## 6. Bảng Phím Tắt Nhanh / Keyboard Shortcuts

| Phím / Key | Chức Năng / Action |
| :--- | :--- |
| **`1` - `6`** | Mở nhanh và chuyển trực tiếp giữa 6 tab trong Deep Quant Workbench |
| **`Space`** | Chạy / Tạm dừng (Live / Pause) động cơ tick thị trường và sàn sống động |
| **`R`** | Đặt lại góc nhìn camera 3D về vị trí tiêu chuẩn |
| **`L`** | Chuyển đổi tức thì ngôn ngữ giao diện giữa Tiếng Anh (`EN`) và Tiếng Việt (`VI`) |
| **`?`** | Bật / Tắt bảng tra cứu phím tắt Desk Shortcuts |
| **`Esc`** | Đóng hộp thoại đang mở (Tài liệu Docs, License Modal hoặc bảng Phím tắt) |
