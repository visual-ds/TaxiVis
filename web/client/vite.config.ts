import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // `npm run dev` serves the client; the C++ server answers the queries.
  server: { proxy: { '/api': 'http://127.0.0.1:8080' } },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 2500 }, // the map libraries, loaded from this computer
});
