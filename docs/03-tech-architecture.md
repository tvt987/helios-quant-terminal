# 03. Công Nghệ Bên Trong / Tech Stack & Architecture

> **Verified Against Live Source Code (`package.json`, `vite.config.ts`, `heliosWebgl2HybridEngine.ts`, `backend/helios_api/`, `nginx.conf`)**

---

## 1. Ngăn Xếp Công Nghệ Chính Xác / Exact Verified Stack

### 1.1 Frontend Workstation (`package.json` v5.0.0 / UI v6.0 Hybrid)
| Thành Phần / Layer | Công Nghệ & Phiên Bản Thực Tế | Vai Trò Trong Hệ Thống |
| :--- | :--- | :--- |
| **UI Runtime** | `react` `^19.2.0`, `react-dom` `^19.2.0` | Kiến trúc component thuần, `React.lazy` + `Suspense`, `createPortal` cho modal/drawer. |
| **Language** | `typescript` `^5.8.3` (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) | Khóa an toàn kiểu dữ liệu tuyệt đối từ cấu trúc L2, Greeks, HDR BigInt tới WebGL2 uniform. |
| **Build & Bundler** | `vite` `^6.3.5`, `@vitejs/plugin-react` `^4.4.1` | Biên dịch nhanh, `base: './'`, chuẩn hóa đường dẫn Windows/Linux trong `manualChunks`. |
| **Styling** | `tailwindcss` `^4.1.4`, `@tailwindcss/vite` `^4.1.4` | CSS tokens biến chủ đề Obsidian Dark & Daylight Paper Light, in A4 chuẩn `@media print`. |
| **3D & 2D Graphics** | **Raw WebGL2 (GLSL ES 3.00)** + **HiDPI Canvas 2D** | Không phụ thuộc Three.js cồng kềnh; tự quản lý 4 shader program, 5 texture, 5 VAO và instancing. |
| **Testing** | `vitest` `^3.1.2` (chạy runtime `v3.2.7`) | 249+ bài kiểm thử toán học, đối soát Golden Vector, HDR latency, Living World và Docs. |

### 1.2 Backend Quant API & Hạ Tầng (`backend/requirements.txt`, `docker-compose.yml`)
| Thành Phần / Layer | Công Nghệ & Phiên Bản Thực Tế | Vai Trò Trong Hệ Thống |
| :--- | :--- | :--- |
| **API Framework** | Python 3.12 + `fastapi>=0.115.0,<1.0.0` + `uvicorn[standard]>=0.30.0` | Cung cấp 10 endpoint REST định lượng chuẩn OpenAPI 3.1 (`docs/openapi.yaml`). |
| **Validation & Test** | `pydantic>=2.8.0,<3.0.0`, `httpx>=0.27.0`, `pytest>=8.3.0` | Kiểm duyệt đầu vào chặt chẽ (trả HTTP `422` trước khi chạm sổ lệnh) + 84 bài test Pytest. |
| **Edge Proxy** | `Nginx 1.27 Alpine` (`nginx.conf`) | Phục vụ file tĩnh cache `1y immutable`, nén gzip, reverse proxy `/api/` và gắn OWASP Headers. |
| **Data & Streaming** | `timescale/timescaledb:latest-pg16` + `redis:7-alpine` | Thiết kế hạ tầng lưu trữ chuỗi thời gian OHLCV/Fills và bộ đệm L2 snapshot (`allkeys-lru`). |

---

## 2. Kiến Trúc Mô-Đun / Modular Architecture Breakdown

```text
helios-quant-terminal/
├── src/
│   ├── App.tsx                             # Shell chính, tick engine 1400ms/650ms, phím tắt, lazy mounts
│   ├── components/
│   │   ├── HeliosHybridStage.tsx           # Sân khấu WebGL2 + thanh Living Desk + raycast callout
│   │   ├── QuantLivingOverlay.tsx          # Lớp Canvas 2D Living World (0% GPU khi ẩn/pause)
│   │   ├── DeskRightRail.tsx               # Phiếu lệnh, Greeks nút 3D, thang thanh khoản nhanh
│   │   ├── DeepQuantWorkbench.tsx          # Gói lazy 6 phòng thí nghiệm định lượng & SRE HDR Chaos
│   │   └── ProjectDocsDrawer.tsx           # Trình đọc tài liệu 4 tab thuần JSX (lazy-loaded)
│   ├── graphics/
│   │   ├── heliosWebgl2HybridEngine.ts     # Động cơ WebGL2 thuần: 4 GLSL shaders, 5 textures, raycast
│   │   ├── quantLivingRenderer.ts          # Bộ vẽ 2D Strategist, Whale Shuttles, Drones, Reticle
│   │   └── clientPerfTelemetryGuard.ts     # Bộ đo FPS Rule 3 + Rule 14 (skipFirstN=5, ring buffer)
│   └── engines/
│       ├── matchingEngine.ts               # Sổ lệnh FIFO Price-Time, VWAP, trượt giá, ký quỹ
│       ├── bookmapBattleEngine.ts          # Ma trận nhiệt thanh khoản L2 & phát hiện Spoof Pull
│       ├── optionsGreeksEngine.ts          # Black-Scholes-Merton A&S 26.2.17 + 5 Greeks + Payoff
│       ├── smartRouterEngine.ts            # Tối ưu lồi KKT chia lệnh 4 sàn thanh khoản
│       ├── riskVarEngine.ts                # Cholesky 5x5 Monte Carlo VaR/CVaR + Crisis + SABR IV
│       ├── chaosSloStressEngine.ts         # Gil Tene 2.560-slot HDR Histogram + 4-vector Chaos SRE
│       ├── backtester.ts & gridSearchEngine.ts # Backtest 500 nến + lưới 6x6 (<25ms)
│       ├── correlationEngine.ts            # Ma trận tương quan Pearson trượt 6 tài sản + OFI%
│       ├── quantActivityDirector.ts        # Bộ máy trạng thái Wave 18 (pool cố định, 0 allocation)
│       └── goldenParityEngine.ts           # Hàm lõi đối chiếu chéo với backend Python
└── backend/helios_api/
    ├── main.py                             # 10 routes FastAPI (/health, /api/v1/*)
    ├── models.py                           # Pydantic v2 strict contracts
    ├── quant_engine.py                     # FIFOOrderBook, Mulberry32, Backtester, Grid-Search
    ├── options_sor_engine.py               # Black-Scholes (kèm dividend_yield q) & KKT SOR
    └── risk_var_engine.py                  # Cholesky MC VaR/CVaR, Crisis Stress & SABR parity
```

---

## 3. Động Cơ Đồ Họa WebGL2 Thuần & Chi Tiết Shader / Raw WebGL2 Engine

`HeliosWebgl2HybridEngine` (`src/graphics/heliosWebgl2HybridEngine.ts`) chạy toàn bộ khung cảnh 2D Bookmap và 3D IV trên **1 WebGL2 context duy nhất**, sử dụng `gl.enable(gl.SCISSOR_TEST)` để tách 2 viewport độc lập mà không tốn thêm framebuffer hay context switch.

### 3.1 Bốn Chương Trình GLSL ES 3.00 Tùy Biến (`#version 300 es`)
1. **`IMPLIED_VOL_SMILE` (`64x48` lưới = `5.922` tam giác):**
   - Vertex shader tạo dao động vi mô điều hòa dọc sống lưng ATM (`exp(-pow((aUv.x - 0.5) * 8.5, 2.0))`).
   - Fragment shader kết hợp normal map vi lưới kim loại (`normalScale = 0.18`), roughness bất đẳng hướng, đường đồng mức iso-volatility khử răng cưa bằng `fwidth(...)`, sống lưng ATM đổi màu theo dòng lệnh `uOfiNorm`, và vòng xung beacon vàng tại nút `uSelectedUv`.
2. **`BOOKMAP_HEAT` (Quad GPU L2):**
   - Đọc trực tiếp texture động `uBookmapDepthTex` (`128x64` RGBA: `R` = mật độ Bid, `G` = mật độ Ask, `B` = mặt nạ tường cá voi Whale Wall, `A` = lớp phủ).
   - Vẽ lưới tọa độ khử răng cưa `fwidth`, đường `VWAP` vàng, đường `Mid-Price` cyan nét đứt và vòng sóng radar phát hiện `Spoof Pull`.
3. **`OFI_BEAM` (`96x6` dải ruy-băng = `950` tam giác):**
   - Dòng năng lượng 3D uốn lượn kết nối trực quan sổ lệnh với bề mặt IV, đổi hướng dòng hạt và màu sắc (lục bảo khi OFI dương, đỏ hồng khi OFI âm).
4. **`PLINTH_AND_INSTANCED` (Instanced 3D & 2D Sprites):**
   - Vẽ phần bệ đỡ kiến trúc có bóng tiếp xúc radial Contact AO (`role = 0`), `15` tháp Bid + `15` tháp Ask + kim dò `Probe` (`33` khối hộp vát chia lưới `300` tam giác/khối = `9.900` tam giác) chỉ trong 4 lệnh `gl.drawElementsInstanced`, đồng thời tái sử dụng cùng shader cho nến 2D (`role = 2`) và bọt khối lượng giao dịch (`role = 3`).

### 3.2 Năm Texture Thủ Tục (Zero External Image Assets)
Mọi texture đều được tổng hợp bằng toán học trực tiếp trong RAM trình duyệt (không tải ảnh ngoài, không vi phạm CSP):
1. `uMetallicGridNormalTex` — Normal map lưới kim loại lặp vô hạn (`gl.REPEAT`).
2. `uRoughnessAnisoTex` — Bản đồ độ nhám chải xước bất đẳng hướng.
3. `uEnvSpecLutTex` — Bảng tra cứu phản xạ môi trường IBL cho cả chế độ Obsidian và Daylight.
4. `uIsoContourLutTex` (`256x1`) — Bảng màu định lượng 5 điểm dừng (`indigo -> cyan -> emerald -> amber -> crimson`).
5. `uBookmapDepthTex` (`128x64`) — Texture động cập nhật bằng `gl.texSubImage2D` theo cờ dirty-key.

### 3.3 Chính Sách Ánh Sáng 0 PointLights (Zero Dynamic PointLights)
- Động cơ sử dụng **0 PointLights** và **0 Shadow Map đa lượt nặng nề**.
- Toàn bộ ánh sáng 3D được tính giải tích trong fragment shader bằng **2 nguồn sáng định hướng chuẩn hóa** (`L1 = normalize(0.52, 0.84, 0.44)` và `L2 = normalize(-0.62, 0.48, -0.55)`), kết hợp **Blinn-Phong specular**, **Fresnel rim**, **IBL LUT (`uEnvSpecLutTex`)** và **Radial Contact AO** trên bệ đỡ. Nhờ đó chi phí fragment shader gần như hằng số và không bị rò rỉ GPU trên SwiftShader.

---

## 4. Chiến Lược 60 FPS & Chống Lag Trên SwiftShader / 60 FPS Anti-Lag Engineering

| Cơ Chế / Mechanism | Vị Trí Cài Đặt / File | Tác Dụng Thực Tế |
| :--- | :--- | :--- |
| **Nhận diện GPU phần mềm (`SOFTWARE_GPU_RE`)** | `heliosWebgl2HybridEngine.ts` | Kiểm tra `WEBGL_debug_renderer_info` phát hiện `SwiftShader / llvmpipe / softpipe / swrast` để tự chuyển sang tầng `balanced-swiftshader`. |
| **Khóa tỷ lệ điểm ảnh (DPR Cap)** | `heliosWebgl2HybridEngine.ts:resize()` | Giới hạn `dpr <= 1.0` trên SwiftShader và `dpr <= 2.0` trên GPU phần cứng; chỉ cấp phát lại framebuffer khi kích thước thực sự đổi. |
| **Đồng bộ không khóa luồng (`gl.fenceSync`)** | `heliosWebgl2HybridEngine.ts:drawFrame()` | Trên SwiftShader (từ khung thứ 6 trở đi), dùng `gl.fenceSync(SYNC_GPU_COMMANDS_COMPLETE)` + lịch nhịp `138ms` để tránh dồn hàng đợi GPU và giữ main-thread phản hồi tức thì. |
| **Cập nhật theo cờ bẩn (Dirty-Key Caching)** | `rebuildIvMeshIfDirty()`, `rebuildBookmapAndInstancesIfDirty()` | Chỉ tính lại lưới 64x48 và upload VBO khi `(symbol, spot, baseVol, volRegime)` thay đổi; giữ bộ đệm `Float32Array` tái sử dụng cố định. |
| **Pool cố định Zero-GC trong Living World** | `quantActivityDirector.ts` | Cấp phát sẵn đúng `5` whales (`Float32Array(10)` trail), `6` drones, `8` shockwaves; khóa `dt <= 0.05s` chống giật khi chuyển tab. |
| **Đo FPS chuẩn Rule 3 + Rule 14** | `clientPerfTelemetryGuard.ts` | Bỏ qua `5` khung warmup biên dịch shader (`skipFirstN: 5`), lưu vòng đệm `Float32Array(16)`, cập nhật DOM mỗi `4` khung và khóa chặt `fps <= min(60, ceil(1000 / ms))`. |
| **Tạm dừng 0% GPU thông minh** | `IntersectionObserver`, `visibilitychange`, `tvt:pause-bg-webgl` | Khi cuộn khỏi khung nhìn, ẩn tab trình duyệt, hoặc mở **Docs Drawer**, cả `HeliosWebgl2HybridEngine` và `QuantLivingOverlay` đều ngắt vòng `requestAnimationFrame` ngay lập tức (0% GPU/CPU). |
| **Tách Tick Engine khỏi rAF** | `App.tsx` (`setInterval` `1400ms` / `650ms`) | Tuyệt đối không đặt `setState` của thị trường vào trong vòng `requestAnimationFrame`; tự bỏ qua tick khi `document.hidden === true`. |

---

## 5. Kiến Trúc Tách Gói (Bundle Budget) & Bảo Mật OWASP Strict CSP

### 5.1 Kỷ Luật T=0 Eager Chunks (`vite.config.ts`)
- `manualChunks` chuẩn hóa dấu gạch chéo (`rawId.split('\\').join('/')`) để đầu ra Rollup giống hệt nhau giữa Windows và Linux CI.
- **Đúng 3 Eager Chunks lúc T=0:** `index` (shell ứng dụng siêu gọn), `vendor-react` (`react`, `react-dom`, `scheduler`), và `quant-stage` (WebGL2 + lõi L2/BSM + Living World).
- **Deferred Lazy Chunks:** Toàn bộ 6 phòng thí nghiệm chuyên sâu + License Modal gom vào đúng 1 gói `workbench-deep` (chỉ tải khi cuộn hoặc bấm `Deep Workbench`); trình đọc tài liệu `ProjectDocsDrawer` cùng 4 file Markdown `?raw` tách riêng thành lazy chunk chỉ nạp khi người dùng mở Docs.

### 5.2 Phòng Thủ Bảo Mật Chuẩn OWASP (`index.html` & `nginx.conf`)
- **Strict Content-Security-Policy:**
  ```text
  default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
  font-src 'self' data:; img-src 'self' data: blob: https://img.vietqr.io;
  connect-src 'self' data: blob:; object-src 'none'; base-uri 'self';
  ```
- **Security Headers tại Nginx:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- **Zero DOM XSS Surface:** Toàn bộ mã nguồn (kể cả bộ render Markdown trong `ProjectDocsDrawer.tsx`) sử dụng **100% React JSX thuần**, tuyệt đối `0` `dangerouslySetInnerHTML`, `0` `innerHTML`, `0` `eval`, và chỉ cho phép giao thức an toàn (`https://`, `http://`, anchor `#`, đường dẫn tương đối) qua hàm `sanitizeDocHref`.
- **Zero `backdrop-filter`:** Tránh hoàn toàn `backdrop-blur` trên lớp phủ để bảo toàn tốc độ kết xuất ổn định trên mọi GPU tích hợp và SwiftShader.
