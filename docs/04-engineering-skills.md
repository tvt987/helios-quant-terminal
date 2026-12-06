# 04. Kỹ Năng Kỹ Thuật Đã Dùng / Engineering Skills Matrix

> **Solution Architect & Principal Engineering Competencies Demonstrated in `helios-quant-terminal`**  
> Author: **Truong Van Tinh (TVT Studio)** — Grounded 100% in verified modules, algorithms, shaders, and automated test suites.

---

## 1. Ma Trận Năng Lực Tổng Thể / Executive Competency Matrix

| Lĩnh Vực / Domain | Cấp Độ / Level | Minh Chứng Cụ Thể Trong Codebase / Concrete Codebase Evidence |
| :--- | :--- | :--- |
| **Quantitative Finance & Numerical Math** | Principal / Quant Eng | `optionsGreeksEngine.ts`, `riskVarEngine.ts`, `smartRouterEngine.ts`, `correlationEngine.ts`, `backend/helios_api/` |
| **Low-Latency Matching & SRE Telemetry** | Solution Architect | `matchingEngine.ts`, `chaosSloStressEngine.ts` (Gil Tene HDR Bitwise), `ADR-001`, `ADR-002` |
| **Raw WebGL2 & Real-Time 3D/2D Graphics** | Senior+ Graphics Eng | `heliosWebgl2HybridEngine.ts` (4 GLSL ES 3.00 shaders, 5 PBR textures, raycast), `quantLivingRenderer.ts` |
| **60 FPS Performance & Memory Engineering** | Principal Frontend | `clientPerfTelemetryGuard.ts`, `quantActivityDirector.ts` (zero-GC pools), `vite.config.ts` (3 eager chunks) |
| **Cross-Stack Parity & API Design** | Solution Architect | TypeScript 5.8 <-> Python 3.12 FastAPI, `docs/openapi.yaml` (OpenAPI 3.1), `tests/golden_vectors.json` |
| **Security, Testing & DevOps Automation** | Senior+ Full-Stack | Strict OWASP CSP, pure-JSX Markdown engine, 249+ Vitest + 84 Pytest + Playwright QA, Docker Compose |

---

## 2. Toán Tài Chính Định Lượng & Giải Tích Số / Quantitative Finance & Numerical Methods

1. **Định Giá Quyền Chọn Black-Scholes-Merton Chuẩn Xác (`optionsGreeksEngine.ts` & `options_sor_engine.py`):**
   - Cài đặt xấp xỉ phân phối chuẩn tích lũy **Abramowitz-Stegun 26.2.17** đạt sai số `< 7.5e-8`, hỗ trợ cổ tức liên tục (`dividendYield q`), đảm bảo đẳng thức **Put-Call Parity** ($C - P = S e^{-qT} - K e^{-rT}$) tới độ chính xác `1e-8`.
   - Tính trọn bộ 5 đạo hàm nhạy cảm bậc 1 & bậc 2 (**Delta, Gamma, Vega, Theta, Rho**), điểm hòa vốn giải tích và xác suất sinh lời trung hòa rủi ro (`PoP %`) cho 4 chiến lược đa chân.
2. **Tối Ưu Lồi KKT Cho Smart Order Router (`smartRouterEngine.ts`):**
   - Giải bài toán phân bổ thanh khoản đa sàn bằng phương pháp **Karush-Kuhn-Tucker (KKT) Water-Filling** tối thiểu hóa tổng chi phí trượt giá (tác động thị trường phi tuyến + vượt spread + phí sàn), chứng minh bằng bất biến kiểm thử toán học rằng chi phí SOR luôn `<=` mọi phương án quét đơn sàn.
3. **Phân Rã Cholesky & Mô Phỏng Monte Carlo VaR / CVaR (`riskVarEngine.ts` & `risk_var_engine.py`):**
   - Tự xây dựng thuật toán phân rã **Cholesky** trên ma trận hiệp phương sai xác định dương `5x5`, kết hợp biến đổi **Box-Muller** trên bộ sinh số **Mulberry32** để mô phỏng 1.000 kịch bản lỗ lãi tương quan.
   - Tính **Parametric VaR**, **Monte Carlo 95%/99% VaR**, **99% Expected Shortfall (CVaR)**, và phân bổ **Euler Component VaR** thỏa mãn định lý tổng đúng bằng VaR danh mục, cùng mô hình nụ cười biến động **SABR** đa kỳ hạn.
4. **Thống Kê Chuỗi Thời Gian & Tối Ưu Lưới (`backtester.ts`, `gridSearchEngine.ts`, `correlationEngine.ts`):**
   - Tối ưu thuật toán cửa sổ trượt $O(N)$ cho Bollinger Bands, tính ma trận tương quan Pearson trượt dựa trên lợi suất logarit $r_t = \ln(C_t / C_{t-1})$ có khóa chống chia cho 0 (`denom <= 1e-15`), thực thi trọn vẹn lưới `6x6` (36 x 500 nến) dưới `25ms`.

---

## 3. Kỹ Thuật Hệ Thống Độ Trễ Thấp & SRE / Low-Latency Systems & SRE Engineering

1. **Sổ Lệnh Khớp FIFO Price-Time Quyết Định (`matchingEngine.ts` & `quant_engine.py`):**
   - Cấu trúc hàng đợi ưu tiên Giá-Thời gian nghiêm ngặt (Price Map + FIFO Queue per tick), đồng hồ logic đơn điệu theo nano-giây (`_clock_ns`), xử lý chính xác khớp một phần (partial fill giữ nguyên thứ tự hàng đợi đầu), lệnh nghỉ (resting limit), TWAP nhiều lát cắt và Iceberg ẩn khối lượng.
   - Tính chính xác **VWAP**, **Adverse Slippage (bps)** so với mức giá chạm trước giao dịch và **Depth-Weighted OFI %** 15 tầng.
2. **Biểu Đồ Độ Trễ Bitwise Gil Tene HDR (`chaosSloStressEngine.ts`):**
   - Tự cài đặt HDR Histogram không dùng thư viện ngoài bằng thao tác dịch bit `Math.clz32` trên `2.560` khe `BigUint64Array` (dải `0 .. 60.000.000 us`), triệt tiêu hoàn toàn sai số trôi dấu phẩy động của `Math.log` và đạt sai số lượng tử hóa `<= 0.78125%`.
   - Hỗ trợ gộp histogram chống tràn số nguyên `UINT64` (`0xffff_ffff_ffff_ffffn`), tính phân vị bằng số nguyên lớn `BigInt` (`p50`, `p95`, `p99`, `p99.9`), kết hợp bộ tiêm lỗi **SplitMix32** 4 chiều, cảnh báo đa cửa sổ Google SRE Burn Rate (`TICKET_2X`, `PAGE_6X`, `CRITICAL_14.4X`) và đo **MTTR** theo mili-giây nguyên.

---

## 4. Kỹ Thuật Đồ Họa WebGL2 Thuần & Hiệu Năng 60 FPS / Graphics & Performance Engineering

1. **Lập Trình WebGL2 & GLSL ES 3.00 Không Phụ Thuộc Engine Ngoài:**
   - Tự viết bộ toán học ma trận 4x4 (`perspectiveMat4`, `lookAtMat4`, `multiplyMat4`, `invertMat4`), quản lý đầy đủ vòng đời VAO/VBO/IBO/Texture/Program và giải phóng sạch tài nguyên GPU trong `dispose()`.
   - Tích hợp 4 shader GLSL ES 3.00, 5 texture thủ tục PBR/LUT, khử răng cưa đạo hàm màn hình `fwidth()`, và kết xuất phần cứng Instanced Rendering (`drawElementsInstanced`) giữ nguyên khung cảnh 17.000+ tam giác trong `<= 12` draw calls.
2. **Giao Tia 3D Chính Xác (Ray-Triangle Picking):**
   - Chuyển ngược tọa độ con trỏ qua ma trận nghịch đảo `invViewProjMat` và duyệt giao tia **Möller-Trumbore (`intersectRayTriangle`)** trên toàn bộ `5.922` tam giác của mặt cong 3D IV kèm phép nội suy tọa độ trọng tâm `(u, v)` và fallback mặt phẳng biên.
3. **Kỹ Thuật Chống Giật & Tối Ưu Hóa Bộ Nhớ Thực Chiến:**
   - Thiết kế bộ điều phối `QuantActivityDirector` theo mô hình **Zero-Allocation Hot Path** (mảng tĩnh + vòng đệm `Float32Array`), kẹp delta thời gian `dt <= 0.05s`.
   - Phối hợp `ClientPerfTelemetryGuard` (`skipFirstN = 5`, Ring Buffer `Float32Array(16)`, Rule 14 FPS derivation), `gl.fenceSync` cho SwiftShader, `IntersectionObserver`, và sự kiện `tvt:pause-bg-webgl` để đạt `0%` tải GPU khi người dùng đọc tài liệu hoặc chuyển tab.

---

## 5. Kiến Trúc Toàn Ngăn Xếp, Bảo Mật & Kiểm Định Chất Lượng / Architecture, Security & QA Rigor

1. **Đối Soát Đa Ngôn Ngữ Bằng Golden Vectors (`tests/golden_vectors.json`):**
   - Định nghĩa chuẩn dữ liệu kiểm chứng độc lập ngôn ngữ (JSON Golden Vectors) chạy song song trong cả Vitest (TypeScript) và Pytest (Python FastAPI), đảm bảo tính nhất quán tuyệt đối giữa tính toán tại biên (Edge/Browser) và lõi máy chủ (Backend API).
2. **Kỷ Luật Thiết Kế Kiến Trúc & Ghi Chép ADR:**
   - Lập hồ sơ quyết định kiến trúc chuẩn công nghiệp (`docs/ADR-001-Deterministic-FIFO-Matching-Engine.md`, `docs/ADR-002-Sub5ms-Quant-Backtest-GridSearch.md`), đặc tả hợp đồng API **OpenAPI 3.1.0** (`docs/openapi.yaml`), và triển khai container đa tầng Docker (`Node 22 -> Nginx 1.27`, `Python 3.12-slim non-root`).
3. **An Toàn Ứng Dụng Web (OWASP AppSec) & Khả Năng Tiếp Cận UI/UX:**
   - Thiết lập chính sách **Strict CSP** chặn inline script và object embedding; tự xây dựng bộ phân tích Markdown sang React JSX thuần (`ProjectDocsDrawer.tsx`) loại trừ 100% rủi ro XSS (`0` `dangerouslySetInnerHTML`, lọc trắng giao thức URI an toàn bằng `sanitizeDocHref`).
   - Hỗ trợ song ngữ đầy đủ **EN / VI**, 2 chế độ sáng/tối độ tương phản cao, điều hướng bàn phím chuẩn ARIA (`role="dialog"`, `aria-modal="true"`, `Escape`), tôn trọng `prefers-reduced-motion`, và kiểm định bố cục không tràn ngang (`0px` overflow) trên cả Desktop (`1440x900`) và Mobile (`390x844`) bằng Playwright tự động.
