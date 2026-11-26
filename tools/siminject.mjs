// Run JavaScript inside the simulator's glasses panel (tauri://localhost/glasses.html)
// through the WebKitGTK remote inspector. Start the simulator with
// WEBKIT_INSPECTOR_HTTP_SERVER=127.0.0.1:9333. Usage: node siminject.mjs <file.js | -e "code">
import { readFileSync } from 'node:fs';

const host = process.env.SIM_INSPECTOR || '127.0.0.1:9333';
const code = process.argv[2] === '-e' ? process.argv[3] : readFileSync(process.argv[2], 'utf8');
const html = await (await fetch(`http://${host}/`)).text();
const m = [...html.matchAll(/targeturl">([^<]*)<[\s\S]*?socket\/(\d+)\/(\d+)\/WebPage/g)]
  .find((x) => x[1].includes(process.env.SIM_TARGET || 'glasses.html'));
if (!m) { console.error('glasses.html target not found'); process.exit(2); }

const ws = new WebSocket(`ws://${host}/socket/${m[2]}/${m[3]}/WebPage`);
let sent = false;
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === 'Target.targetCreated' && msg.params.targetInfo.type === 'page' && !sent) {
    sent = true;
    const inner = { id: 100, method: 'Runtime.evaluate', params: { expression: code, returnByValue: true } };
    ws.send(JSON.stringify({ id: 1, method: 'Target.sendMessageToTarget',
      params: { targetId: msg.params.targetInfo.targetId, message: JSON.stringify(inner) } }));
  } else if (msg.method === 'Target.dispatchMessageFromTarget') {
    const inner = JSON.parse(msg.params.message);
    if (inner.id === 100) {
      const r = inner.result;
      console.log(r?.wasThrown ? 'ERROR ' + JSON.stringify(r.result) : JSON.stringify(r?.result?.value ?? r));
      process.exit(r?.wasThrown ? 1 : 0);
    }
  }
};
setTimeout(() => { console.error('timeout'); process.exit(3); }, 8000);
