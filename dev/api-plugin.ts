// Dev-only HTTP endpoints on the Vite dev server. Keys come from the server environment and
// never reach the app bundle. Filled in by later items (suggestions, speech to text, quotes).
import type { Plugin } from 'vite';

export function devApi(_env: Record<string, string>): Plugin {
  return { name: 'np-dev-api', apply: 'serve', configureServer() { /* routes added below */ } };
}
