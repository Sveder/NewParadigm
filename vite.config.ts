import { defineConfig } from 'vite';

import { g2Sim } from './sim/vite-plugin';

export default defineConfig({
  // g2Sim: browser simulator (/sim/), bridge shim, and the /dev/pose head-pose bus. Dev server only.
  plugins: [g2Sim()],
  server: {
    host: '0.0.0.0', port: 5174, strictPort: true, allowedHosts: true,
    // The simulator automation API on this server: glasses screenshot and touch input.
    proxy: { '/dev/sim': { target: 'http://127.0.0.1:9898', rewrite: (p) => p.replace(/^\/dev\/sim/, '/api') } },
  },
  build: { rollupOptions: { input: { main: 'index.html', view: 'view.html' } } },
});
