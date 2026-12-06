import { defineConfig } from 'vite';
import path from 'path';

const viteConfig = defineConfig({
  build: {
    copyPublicDir: true,
    cssCodeSplit: true,
    cssMinify: true,
    emptyOutDir: true,
    minify: 'esbuild',
    outDir: 'dist/client',
    rollupOptions: {
      output: {
        manualChunks: {
          popper: ['@popperjs/core'],
          qrcode: ['qr-code-styling'],
        },
      },
    },
    target: 'es2022',
  },
  publicDir: 'public',
  resolve: {
    alias: {
      '@client': path.resolve(import.meta.dirname, 'client'),
    },
  },
  server: {
    port: 5175,
    proxy: {
      '/api': 'http://localhost:3002',
    },
  },
});

export default viteConfig;
