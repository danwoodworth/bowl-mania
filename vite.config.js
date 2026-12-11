import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// The site bundles data/analysis.json at build time. DATA_DIR=data/test uses fake data.
export default defineConfig({
  plugins: [react()],
  base: './', // works on GitHub Pages under /<repo>/ and on any static host
  resolve: {
    alias: { '@data': path.resolve(import.meta.dirname, process.env.DATA_DIR ?? 'data') },
  },
});
