import { defineConfig } from '@playwright/test';

// Uses the installed Google Chrome, the built client and the bundled sample.
export default defineConfig({
  testDir: 'tests',
  timeout: 15_000,
  fullyParallel: true,
  workers: 3,
  use: { channel: 'chrome', baseURL: 'http://127.0.0.1:8099', viewport: { width: 1400, height: 900 } },
  webServer: {
    command: '../../build/web/server/taxivis_server ../../data/sample_merged_1.kdtrip --port 8099 --client dist --neighborhoods ../../data/neighborhoods.txt --streets ../../data/manhattan_with_weights.txt',
    url: 'http://127.0.0.1:8099/api/meta',
  },
});
