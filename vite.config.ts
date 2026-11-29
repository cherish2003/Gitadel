import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// the analysis server (npm run server); the app falls back to in-browser analysis when it is not running
const api = { '/api': { target: process.env.CODE_CITY_API ?? 'http://localhost:8787', changeOrigin: true } };

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  server: { proxy: api },
  preview: { proxy: api },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 120_000,
  },
});
