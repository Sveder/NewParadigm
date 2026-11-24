// Windows: start the EvenHub simulator and add the colour room photo to its glasses panel.
// Needs Node.js 22 or newer (built-in WebSocket). Run:  node sim-win.mjs
// The simulator's WebView2 opens a debug port (127.0.0.1:9333); this script uses it
// to add the room photo, and adds it again whenever the glasses panel reloads.
import { spawn } from 'node:child_process';

const BASE = process.env.G2_BASE || 'http://localhost:5173';
const PORT = 9333;
if (typeof WebSocket === 'undefined') { console.error('Node.js 22 or newer is needed (built-in WebSocket).'); process.exit(1); }

const sim = spawn('npx', ['-y', '@evenrealities/evenhub-simulator@0.9.5', BASE + '/'], {
  stdio: 'inherit', shell: true,
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
});
sim.on('exit', (c) => process.exit(c ?? 0));

const roomJs = async () => `window.__ROOM_BASE=${JSON.stringify(BASE)};\n` +
  await (await fetch(BASE + '/dev-tools/glasses-room.js', { cache: 'no-store' })).text();

function evaluate(wsUrl, expression) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const t = setTimeout(() => { ws.close(); reject(new Error('timeout')); }, 5000);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === 1) { clearTimeout(t); ws.close(); resolve(m.result?.result?.value); }
    };
    ws.onerror = () => { clearTimeout(t); reject(new Error('websocket error')); };
  });
}

setInterval(async () => {
  try {
    const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    const g = targets.find((t) => (t.url || '').includes('glasses.html'));
    if (!g) return;
    const on = await evaluate(g.webSocketDebuggerUrl, "!!document.getElementById('g2-room')");
    if (!on) console.log('[room]', await evaluate(g.webSocketDebuggerUrl, await roomJs()));
  } catch { /* simulator still starting */ }
}, 3000);
