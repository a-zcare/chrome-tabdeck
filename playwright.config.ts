import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests',
  testMatch: '*.spec.ts',
  workers: 1,
  timeout: 65000,
  use: { acceptDownloads: true },
  reporter: 'list',
})
