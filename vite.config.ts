import { defineConfig } from 'vite';

// GitHub Pages serves from /<repo>/, so assets need a relative base.
export default defineConfig({
  base: './',
  build: { target: 'es2022', outDir: 'dist' },
});
