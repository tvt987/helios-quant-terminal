import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (
            id.includes('/src/engines/matchingEngine') ||
            id.includes('/src/engines/indicators') ||
            id.includes('/src/engines/bookmapBattleEngine') ||
            id.includes('/src/components/chartRenderer') ||
            id.includes('/src/data/markets')
          ) {
            return 'quant-core';
          }
          if (id.includes('/src/i18n/translations')) {
            return 'i18n-locale';
          }
          if (id.includes('/src/components/Icons') || id.includes('\\src\\components\\Icons')) {
            return 'ui-icons';
          }
          return undefined;
        },
      },
    },
  },
});
