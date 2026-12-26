import { defineConfig } from '@playwright/test';

// Uses the installed Google Chrome, the built client and the bundled sample. Questions in words are read by a
// program that stands in for the language model: nothing leaves this computer.
export default defineConfig({
  testDir: 'tests',
  timeout: 15_000,
  fullyParallel: true,
  workers: 3,
  use: { channel: 'chrome', baseURL: 'http://127.0.0.1:8099', viewport: { width: 1400, height: 900 } },
  webServer: [
    {
      command: '../../build/web/server/taxivis_server ../../data/sample_merged_1.kdtrip --port 8099 --client dist --neighborhoods ../../data/neighborhoods.txt --streets ../../data/manhattan_with_weights.txt --weather ../../data/weather_central_park.csv --ask ../tests/fake_ask.py',
      url: 'http://127.0.0.1:8099/api/meta',
    },
    // The same trips as if they were one in 24 of the real ones, for what is shown of a sample.
    {
      command: '../../build/web/server/taxivis_server ../../data/sample_merged_1.kdtrip --port 8098 --client dist --neighborhoods ../../data/neighborhoods.txt --sample 24',
      url: 'http://127.0.0.1:8098/api/meta',
    },
  ],
});
