// Windows: start the official EvenHub simulator with the 3D room and click look in its glasses panel.
// Needs Node.js 22 or newer (built-in WebSocket). No repo needed; the dev server sends the rest:
//   curl.exe -o sim-win.mjs http://localhost:5174/dev-tools/sim-win.mjs
//   node sim-win.mjs                       (or: node sim-win.mjs http://<dev server>:5174)
// How: the simulator's WebView2 gets a debug port (127.0.0.1:9333) through the environment
// variable WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS. This script uses the port to run
// glasses-room.js (fetched from the dev server each time) in the glasses panel, and runs it
// again whenever the glasses panel reloads. Nothing in the simulator package is changed.
import { spawn } from 'node:child_process';

const BASE = (process.argv[2] || process.env.G2_BASE || 'http://localhost:5174').replace(/\/$/, '');
const PORT = Number(process.env.G2_DEBUG_PORT) || 9333;
const SIM = process.env.G2_SIM_VERSION || '0.9.5';
if (typeof WebSocket === 'undefined') { console.error('Node.js 22 or newer is needed (built-in WebSocket).'); process.exit(1); }

try { await fetch(BASE + '/dev/pose'); } catch { console.error(`No dev server at ${BASE}. Start it with: npm run dev`); process.exit(1); }

if (!process.env.G2_NO_SPAWN) {   // G2_NO_SPAWN=1: only inject (tests, or a simulator started by hand)
  console.log(`[room] starting the simulator ${SIM} for ${BASE}/ (debug port ${PORT})`);
  const sim = spawn('npx', ['-y', `@evenrealities/evenhub-simulator@${SIM}`, BASE + '/'], {
    stdio: 'inherit', shell: true,
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
  });
  sim.on('exit', (c) => process.exit(c ?? 0));
}

const roomJs = async () => `window.__ROOM_BASE=${JSON.stringify(BASE)};\n` +
  await (await fetch(BASE + '/dev-tools/glasses-room.js', { cache: 'no-store' })).text();

function evaluate(wsUrl, expression) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const t = setTimeout(() => { ws.close(); reject(new Error('timeout')); }, 5000);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === 1) {
        clearTimeout(t); ws.close();
        if (m.result?.exceptionDetails) reject(new Error(m.result.exceptionDetails.exception?.description || 'script error'));
        else resolve(m.result?.result?.value);
      }
    };
    ws.onerror = () => { clearTimeout(t); reject(new Error('websocket error')); };
  });
}

const started = Date.now();
let seen = false, warned = false;
setInterval(async () => {
  try {
    const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    const g = targets.find((t) => (t.url || '').includes('glasses.html'));
    if (!g) return;
    seen = true;
    const on = await evaluate(g.webSocketDebuggerUrl, "!!document.getElementById('g2-look')");
    if (!on) console.log('[room]', await evaluate(g.webSocketDebuggerUrl, await roomJs()));
  } catch (e) {
    if (!seen && !warned && Date.now() - started > 60000) {
      warned = true;
      console.error(`[room] no debug port on 127.0.0.1:${PORT} after 60 s (${e.message}). ` +
        'The simulator runs, but without the 3D room. Is another program on that port? Try: set G2_DEBUG_PORT=9444');
    }
  }
}, 3000);
