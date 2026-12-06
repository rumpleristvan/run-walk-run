import { defineConfig } from 'vitest/config';

// GitHub Pages serves the site under /run-walk-run/
export default defineConfig({
  base: process.env.BASE_PATH ?? '/run-walk-run/',
  build: { target: 'es2020' },
  test: { include: ['tests/**/*.test.ts'] },
});
