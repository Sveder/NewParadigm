// Static demo build of the browser simulator: `npm run build:demo` -> demo-dist/.
// No dev server, no Telegram, no keys: mock chats, Claude suggestions recorded at build time
// (public file demo-suggestions.json), a fixed voice transcript. Serve demo-dist/ with any static
// server and open /sim/ . Local only: do not deploy it to a public host.
import { readFileSync, rmSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

/** The simulator bridge shim, inlined into every page (the dev server serves it as /sim/shim.js). */
function inlineShim(): Plugin {
  const code = readFileSync('sim/shim.js', 'utf8');
  return {
    name: 'demo-inline-shim',
    transformIndexHtml: (html) => ({
      html: html.replace('runs on the Vite dev server', 'static demo build: mock chats, no Telegram, made by <a href="https://sveder.com" style="color:inherit">Sveder</a>'),
      tags: [{ tag: 'script', children: code, injectTo: 'head-prepend' }],
    }),
    // public/dev-tools is the official simulator add-on; it needs the dev server, so drop it here.
    closeBundle: () => rmSync('demo-dist/dev-tools', { recursive: true, force: true }),
  };
}

export default defineConfig({
  base: './',
  publicDir: 'public',
  plugins: [nodePolyfills({ include: ['buffer', 'os', 'util', 'path', 'crypto', 'stream', 'events', 'process', 'net'] }), inlineShim()],
  define: {
    // No Telegram api_id in the demo build: the app starts in Demo mode and never logs in.
    'import.meta.env.VITE_TG_API_ID': JSON.stringify(''),
    'import.meta.env.VITE_TG_API_HASH': JSON.stringify(''),
    'import.meta.env.VITE_DEMO': JSON.stringify('1'),
  },
  build: {
    outDir: 'demo-dist', emptyOutDir: true,
    rollupOptions: { input: { main: 'index.html', sim: 'sim/index.html' } },
  },
});
