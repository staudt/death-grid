import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:5188';

export default defineConfig({
  testDir: './tools/browser',
  workers: 1,
  timeout: 15_000,
  reporter: 'list',
  use: {
    baseURL,
    viewport: { width: 960, height: 540 },
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5188 --strictPort --bypass-lock --mode editor-test',
    url: baseURL,
    timeout: 15_000,
  },
});
