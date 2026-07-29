import { defineConfig } from 'vite';

// GitHub Pages serves project sites from /<repo>/, so the base must match the
// repository name or every asset URL resolves against the user-site root.
// Override with BASE_PATH=/ for local static hosting or a custom domain.
const base = process.env.BASE_PATH ?? '/heat/';

export default defineConfig({
  base,
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: true,
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
