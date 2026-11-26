import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

import { g2Sim } from './sim/vite-plugin';
import { devApi } from './dev/api-plugin';

/** KEY=VALUE lines of a gitignored file; {} when it does not exist. */
function readEnvFile(path: string): Record<string, string> {
  try {
    return Object.fromEntries(readFileSync(path, 'utf8').split('\n')
      .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)).filter((m): m is RegExpMatchArray => !!m)
      .map((m) => [m[1], m[2].replace(/^['"]|['"]$/g, '')]));
  } catch { return {}; }
}

export default defineConfig(({ mode }) => {
  // Telegram api_id / api_hash: .env.local (VITE_TG_API_ID, VITE_TG_API_HASH) or .telegram.env
  // (TG_API_ID, TG_API_HASH). Both files are gitignored. A client-side MTProto app must ship these
  // two values in its bundle (every Telegram web client does); they are not a user secret.
  const env = { ...readEnvFile('.telegram.env'), ...loadEnv(mode, process.cwd(), '') };
  const tgId = env.VITE_TG_API_ID || env.TG_API_ID || '';
  const tgHash = env.VITE_TG_API_HASH || env.TG_API_HASH || '';
  return {
    // g2Sim: browser simulator (/sim/), bridge shim, and the /dev/pose head-pose bus. Dev server only.
    // devApi: /dev/api/* (reply suggestions, speech to text, quotes). Dev server only; keys stay on the server.
    plugins: [nodePolyfills({ include: ['buffer', 'os', 'util', 'path', 'crypto', 'stream', 'events', 'process', 'net'] }), g2Sim(), devApi(env)],
    define: {
      'import.meta.env.VITE_TG_API_ID': JSON.stringify(tgId),
      'import.meta.env.VITE_TG_API_HASH': JSON.stringify(tgHash),
    },
    server: {
      host: '0.0.0.0', port: 5174, strictPort: true, allowedHosts: true,
      // The simulator automation API on this server: glasses screenshot and touch input.
      proxy: { '/dev/sim': { target: 'http://127.0.0.1:9898', rewrite: (p: string) => p.replace(/^\/dev\/sim/, '/api') } },
    },
    build: { rollupOptions: { input: { main: 'index.html', view: 'view.html' } } },
  };
});
