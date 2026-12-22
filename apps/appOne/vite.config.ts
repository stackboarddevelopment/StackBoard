import { defineConfig } from 'vite';
import path from 'path';

const viteConfig = defineConfig({
  build: {
    chunkSizeWarningLimit: 700,
    copyPublicDir: true,
    cssCodeSplit: true,
    cssMinify: true,
    emptyOutDir: true,
    minify: 'esbuild',
    outDir: 'dist/client',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/client/i18n/locales/') || id.includes('\\client\\i18n\\locales\\')) {
            return 'i18n-locales';
          }
          return undefined;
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
    fs: {
      allow: ['../..'],
    },
    port: 5174,
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
});

export default viteConfig;
