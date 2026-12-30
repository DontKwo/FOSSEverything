import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import stylex from '@stylexjs/unplugin';

export default defineConfig({
  base: './',
  plugins: [
    stylex.vite({
      useCSSLayers: false,
      dev: process.env.NODE_ENV !== 'production',
    }),
    react(),
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
});
