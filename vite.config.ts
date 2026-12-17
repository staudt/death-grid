import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

// For GitHub Pages set BASE_PATH=/<repo-name>/ at build time.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'tools/**/*.test.ts'],
  },
});
