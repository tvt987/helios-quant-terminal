import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    sourcemap: false,
    modulePreload: {
      resolveDependencies(_filename, deps) {
        return deps.filter(
          (dep) =>
            !dep.includes('ProjectDocsDrawer') &&
            !dep.includes('workbench-deep') &&
            !dep.includes('GridSearchHeatmapPanel'),
        );
      },
    },
    rollupOptions: {
      output: {
        manualChunks(rawId) {
          // Rule 5: Normalize Windows backslashes so Rollup chunking works identically on Windows & Linux CI
          const id = rawId.split('\\').join('/');

          if (
            id.includes('vite/preload-helper') ||
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }

          // Group ALL deferred below-the-fold labs & modals into ONE single `workbench-deep` chunk
          if (
            id.includes('/src/components/DeepQuantWorkbench') ||
            id.includes('/src/engines/chaosSloStressEngine') ||
            id.includes('/src/engines/backtester') ||
            id.includes('/src/engines/gridSearchEngine') ||
            id.includes('/src/engines/indicators') ||
            id.includes('/src/engines/smartRouterEngine') ||
            id.includes('/src/engines/riskVarEngine') ||
            id.includes('/src/components/AlgoBacktestLab') ||
            id.includes('/src/components/GridSearchHeatmapPanel') ||
            id.includes('/src/components/OptionsGreeksLab') ||
            id.includes('/src/components/SmartOrderRouterPanel') ||
            id.includes('/src/components/RiskVarVolatilityLab') ||
            id.includes('/src/components/RiskMatrixView') ||
            id.includes('/src/components/OrderBookPanel') ||
            id.includes('/src/components/DepthChartSvg') ||
            id.includes('/src/components/PositionsBlotterDock') ||
            id.includes('/src/components/LicenseModal')
          ) {
            return 'workbench-deep';
          }

          // Eager WebGL2 Hybrid Stage + Core L2/BSM Quant Engines + Wave 18 Living World + Wave 19H Foley & shared UI utils
          if (
            id.includes('/src/graphics/') ||
            id.includes('/src/components/HeliosHybridStage') ||
            id.includes('/src/components/QuantLivingOverlay') ||
            id.includes('/src/components/Icons') ||
            id.includes('/src/utils/exportAndPayment') ||
            id.includes('/src/utils/studioMotion') ||
            id.includes('/src/data/markets') ||
            id.includes('/src/engines/matchingEngine') ||
            id.includes('/src/engines/optionsGreeksEngine') ||
            id.includes('/src/engines/correlationEngine') ||
            id.includes('/src/engines/bookmapBattleEngine') ||
            id.includes('/src/engines/quantActivityDirector') ||
            id.includes('/src/engines/quantAudioFoley') ||
            id.includes('/src/i18n/translations')
          ) {
            return 'quant-stage';
          }

          return undefined;
        },
      },
    },
  },
});
