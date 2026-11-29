// Walk-through of the OFFICIAL EvenHub simulator (0.9.5) in Demo mode: setup, glance with the
// fake head sensor, reply, the confirm page and the QR login preview. Screenshots of the real
// glasses framebuffer (576x288) at each step, plus the whole Xvfb screen for two steps.
// Needs: systemd --user newparadigm-dev (5174) and newparadigm-sim (tools/sim.sh: automation API
// 9898, WebKit inspector 9333). Usage: node tools/official-walk.mjs [outdir]   (exit 0 = all passed)
// Input = the simulator automation API (/api/input), head = the /dev/pose bus, state = the app's
// window.__npGlasses copy (read through the inspector). No Telegram call: Demo mode only.
import { writeFileSync, mkdirSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const out = process.argv[2] || '/tmp/np-official';
mkdirSync(out, { recursive: true });
const APP = process.env.NP_BASE || 'http://127.0.0.1:5174';
const SIM = process.env.SIM_API || 'http://127.0.0.1:9898';
const INSPECTOR = process.env.SIM_INSPECTOR || '127.0.0.1:9333';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
let shotN = 0;

// ---------- the app page, through the WebKit inspector ----------
async function appEval(code) {
  const html = await (await fetch(`http://${INSPECTOR}/`)).text();
  const m = [...html.matchAll(/targeturl">([^<]*)<[\s\S]*?socket\/(\d+)\/(\d+)\/WebPage/g)].find((x) => x[1].startsWith(APP));
  if (!m) throw new Error('app page not found in the simulator inspector');
  return new Promise((res, rej) => {
    const ws = new WebSocket(`ws://${INSPECTOR}/socket/${m[2]}/${m[3]}/WebPage`);
    const to = setTimeout(() => { ws.close(); rej(new Error('inspector timeout')); }, 8000);
    let sent = false;
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.method === 'Target.targetCreated' && msg.params.targetInfo.type === 'page' && !sent) {
        sent = true;
        const inner = { id: 100, method: 'Runtime.evaluate', params: { expression: `JSON.stringify((() => { ${code} })())`, returnByValue: true } };
        ws.send(JSON.stringify({ id: 1, method: 'Target.sendMessageToTarget', params: { targetId: msg.params.targetInfo.targetId, message: JSON.stringify(inner) } }));
      } else if (msg.method === 'Target.dispatchMessageFromTarget') {
        const inner = JSON.parse(msg.params.message);
        if (inner.id !== 100) return;
        clearTimeout(to); ws.close();
        const r = inner.result;
        if (r?.wasThrown) rej(new Error('app eval: ' + JSON.stringify(r.result).slice(0, 200)));
        else { const v = r?.result?.value; res(v === undefined ? undefined : JSON.parse(v)); }
      }
    };
    ws.onerror = () => { clearTimeout(to); rej(new Error('inspector socket error')); };
  });
}
const glasses = async () => (await appEval('return window.__npGlasses || null')) || { page: '', texts: {}, lists: [], all: '' };
const appLog = () => appEval("return document.getElementById('log').textContent");

async function waitFor(pred, ms = 5000, what = '') {
  const t0 = Date.now();
  let g;
  while (Date.now() - t0 < ms) {
    g = await glasses().catch(() => null);
    if (g && pred(g)) return g;
    await sleep(250);
  }
  throw new Error(`timeout (${ms} ms) waiting for ${what}; glasses: ${JSON.stringify(g?.all ?? '').slice(0, 300)}`);
}
const waitText = (re, ms) => waitFor((g) => re.test(g.all), ms, String(re));

// ---------- input: simulator touchpad and the head-pose bus ----------
const press = async (action, after = 700) => {
  const r = await fetch(SIM + '/api/input', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
  if (!r.ok) throw new Error(`input ${action}: HTTP ${r.status}`);
  await sleep(after);
};
let pose = { x: 0, y: 0 }, quietUntil = 0;
const poster = setInterval(() => {   // the app drops a remote pose older than 1.5 s: keep it fresh
  if (Date.now() < quietUntil) return;   // a newer pose would cut off a nod or shake that plays
  fetch(APP + '/dev/pose', { method: 'POST', body: JSON.stringify({ x: pose.x, y: pose.y, z: 0 }) }).catch(() => {});
}, 200);
const head = async (pitch, yaw, settle = 1600) => { pose = { x: pitch, y: yaw }; await sleep(settle); };
const gesture = async (act, after = 2400) => { quietUntil = Date.now() + 2000; await fetch(APP + '/dev/pose', { method: 'POST', body: JSON.stringify({ act }) }); await sleep(after); };
/** Pick the list item that matches re. The simulator resets the selection to 0 on a new page. */
async function choose(re) {
  const g = await glasses();
  const items = g.lists[0];
  if (!items) throw new Error('no list on the glasses page');
  const idx = items.findIndex((x) => re.test(x));
  if (idx < 0) throw new Error(`no list item ${re} in ${JSON.stringify(items)}`);
  for (let i = 0; i < idx; i++) await press('down', 350);
  await press('click', 900);
}

// ---------- screenshots ----------
async function shot(name) {
  const r = await fetch(SIM + '/api/screenshot/glasses');
  const f = `${out}/${String(++shotN).padStart(2, '0')}-${name}.png`;
  // The framebuffer is green with the drawing in the alpha channel: flatten it on black (as on the lens).
  writeFileSync(f + '.rgba.png', Buffer.from(await r.arrayBuffer()));
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=576x288', '-i', f + '.rgba.png',
    '-filter_complex', '[0][1]overlay', '-frames:v', '1', f]);
  unlinkSync(f + '.rgba.png');
  return f;
}
function screen(name) {   // the whole simulator window (phone page + glasses + room) from the Xvfb
  const f = `${out}/${String(++shotN).padStart(2, '0')}-${name}-screen.png`;
  try { execFileSync('bash', [new URL('./shot.sh', import.meta.url).pathname, f], { stdio: 'pipe' }); } catch (e) { console.log('  screen shot failed: ' + String(e.stderr || e).slice(0, 120)); }
  return f;
}

async function step(name, f) {
  try { await f(); results.push([true, name]); console.log('PASS ' + name); }
  catch (e) {
    results.push([false, name]); console.log('FAIL ' + name + ': ' + String(e.message || e).split('\n')[0]);
    await shot('FAIL-' + name.replace(/\W+/g, '-').slice(0, 30)).catch(() => {});
    await appLog().then((l) => writeFileSync(`${out}/FAIL-${name.replace(/\W+/g, '-').slice(0, 30)}.log`, l)).catch(() => {});
  }
}

try {
  if ((await (await fetch(SIM + '/api/ping')).text()).trim() !== 'pong') throw new Error('no simulator automation API on ' + SIM);

  // A clean start: demo mode, no anchors, cat off. The app keeps its settings in the bridge
  // storage first (localStorage is only a copy), so the phone page buttons do the reset.
  // The host session stays, so the np-startup flag in sessionStorage stays too.
  await head(0, 0, 200);
  await appEval(`localStorage.setItem('newparadigm.source', 'demo'); setTimeout(() => location.reload(), 50); return 1;`);
  await sleep(5000);
  const reset = await appEval(`const c = document.getElementById('catOn');
    if (c && c.checked) { c.checked = false; c.dispatchEvent(new Event('change')); }
    document.getElementById('reset').click();
    return /source: demo/.test(document.getElementById('log').textContent)`);
  if (!reset) throw new Error('the app did not start in Demo mode');
  await sleep(1500);

  await step('setup: viewfinder on first start', async () => {
    await waitText(/Look at a spot/, 20000);
    await shot('viewfinder');
  });

  await step('setup: pin Family left and Work right (fake head sensor), Done', async () => {
    await head(0, -30);
    await press('click'); await waitText(/Pick a chat for 30° left/, 4000);
    await shot('pick-chat');
    await choose(/^Family$/); await waitText(/Family is pinned here/, 4000);
    await choose(/Place another/); await waitText(/Look at a spot/, 4000);
    await head(0, 30);
    await press('click'); await waitText(/Pick a chat for 30° right/, 4000);
    await choose(/^Work$/); await waitText(/Work is pinned here/, 4000);
    await shot('pinned');
    await choose(/^Done$/);
    await head(0, 0);
    const st = await appEval("return document.getElementById('status').textContent");
    if (!/Anchors \(2\/4\)/.test(st)) throw new Error('phone page does not list 2 anchors: ' + st.slice(0, 120));
  });

  await step('glance: turn the head to Family, the panel shows "Nod = reply"', async () => {
    await head(0, -30, 2000);
    await waitFor((g) => Object.values(g.texts).some((t) => /^Family\n[\s\S]*Nod = reply/.test(t)), 5000, 'Family focus panel');
    await shot('glance-family');
    screen('glance-family');
  });

  await step('glance: turn to Work, the Work panel takes the focus', async () => {
    await head(0, 30, 2000);
    await waitFor((g) => Object.values(g.texts).some((t) => /^Work\n[\s\S]*Nod = reply/.test(t)), 5000, 'Work focus panel');
    await shot('glance-work');
  });

  await step('reply: nod opens the reply list for Work', async () => {
    await gesture('nod', 300);
    await waitText(/Reply to Work/, 5000);
    await waitText(/Reply to Work \(AI\)/, 20000).catch(() => console.log('  (no Claude suggestions in 20 s; the local list stays)'));
    await shot('reply-list');
  });

  await step('confirm: pick a reply; a nod does not send; a tap sends', async () => {
    await choose(/./);
    await waitText(/Send to Work:/, 4000);
    await sleep(800);
    await gesture('nod', 1800);
    await waitText(/Send to Work:/, 500);
    await shot('confirm');
    if (/sent to Work/.test(await appLog())) throw new Error('sent before the confirm tap');
    await press('click', 1200);
    await waitText(/Sent to Work\./, 3000);
    if (!/sent to Work/.test(await appLog())) throw new Error('no "sent to Work" in the app log');
    await shot('sent');
  });

  await step('confirm: shake cancels without a send', async () => {
    await head(0, -30, 2500);
    await gesture('nod', 300);
    await waitText(/Reply to Family/, 5000);
    await choose(/./); await waitText(/Send to Family:/, 4000);
    await gesture('shake', 2400);
    await waitFor((g) => !/Send to Family:/.test(g.all), 3000, 'confirm page to close');
    if (/sent to Family/.test(await appLog())) throw new Error('shake sent the message');
  });

  await step('auto-load layout by location: save at Train and Desk, move to Train, Train loads; switch off, nothing loads', async () => {
    const PLACES = { Desk: { lat: 32.0745, lon: 34.7920 }, Train: { lat: 32.0838, lon: 34.7976 } };   // public places, as in src/location.ts
    const goTo = async (name, after = 1500) => { await fetch(APP + '/dev/loc', { method: 'POST', body: JSON.stringify(PLACES[name]) }); await sleep(after); };
    const saveAs = async (name) => {
      const ok = await appEval(`document.getElementById('lname').value = '${name}'; document.getElementById('lsave').click(); return 1`);
      await sleep(800);
      const html = await appEval("return document.getElementById('status').innerHTML");
      if (!new RegExp('<b>' + name + '</b> \\(.*?at \\d').test(html)) throw new Error(`layout ${name} not saved with a place`);
      return ok;
    };
    const toasts = async (ms) => {
      const seen = new Set(), t0 = Date.now();
      while (Date.now() - t0 < ms) { const g = await glasses().catch(() => null); const m = g?.all.match(/Layout: (\w+)/); if (m) seen.add(m[1]); await sleep(200); }
      return [...seen];
    };
    await head(0, 0, 1200);
    await appEval(`const c = document.getElementById('autoloc'); if (!c.checked) { c.checked = true; c.dispatchEvent(new Event('change')); } return 1`);
    await goTo('Train'); await saveAs('Train');
    await goTo('Desk'); await saveAs('Desk');
    if ((await toasts(2500)).length) throw new Error('a layout loaded at the place where it was saved');
    await goTo('Train', 0);
    await waitText(/Layout: Train/, 5000);
    await shot('autoload-train');
    if (!/auto-load: at "Train"/.test(await appLog())) throw new Error('no auto-load line in the app log');
    await waitFor((g) => !/Layout: /.test(g.all), 6000, 'the Train toast to close');
    await appEval(`const c = document.getElementById('autoloc'); c.checked = false; c.dispatchEvent(new Event('change')); return 1`);
    await goTo('Desk', 0);
    const off = await toasts(4500);
    if (off.length) throw new Error('setting off, but a layout loaded: ' + off.join(','));
    await appEval(`const c = document.getElementById('autoloc'); c.checked = true; c.dispatchEvent(new Event('change')); return 1`);
  });

  await step('QR login preview on the glasses (demo, no Telegram)', async () => {
    await head(0, 0, 1800);
    await appEval("document.getElementById('qrdemo').click(); return 1");
    await waitText(/Telegram login\n\n[\s\S]*Double tap = back/, 4000);
    await sleep(2500);   // the QR tiles are image containers; give them time to draw
    await shot('qr-login');
    screen('qr-login');
    await press('click', 600);   // a tap does nothing in the preview
    await waitText(/Double tap = back/, 500);
    await press('double_click', 1200);
    await waitFor((g) => !/Telegram login/.test(g.all), 4000, 'preview to close');
  });
} catch (e) {
  results.push([false, 'start: ' + String(e.message || e)]);
  console.log('FAIL start: ' + String(e.message || e));
} finally {
  clearInterval(poster);
  await fetch(APP + '/dev/loc', { method: 'POST', body: JSON.stringify({ off: 1 }) }).catch(() => {});
  await fetch(APP + '/dev/pose', { method: 'POST', body: JSON.stringify({ x: 0, y: 0, z: 0 }) }).catch(() => {});
}
const ok = results.filter((r) => r[0]).length;
console.log(`\n${ok}/${results.length} passed. Screenshots: ${out}`);
process.exit(ok === results.length && results.length > 0 ? 0 : 1);
