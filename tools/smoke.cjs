// End-to-end smoke test of the browser simulator (/sim/) in Demo mode.
// It walks every main flow, checks the glasses page after each step, and saves screenshots.
// Usage: NODE_PATH=<dir with puppeteer> node tools/smoke.cjs [outdir]
//   BASE=http://127.0.0.1:5174  SKIP_AI=1 (do not wait for the Claude suggestions)  SKIP_VOICE=1
// Exit 0 = every check passed. Needs the dev server (systemd --user newparadigm-dev).
const puppeteer = require('puppeteer');
const fs = require('fs'), os = require('os');
const out = process.argv[2] || '/tmp/np-smoke';
const base = process.env.BASE || 'http://127.0.0.1:5174';
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
let p, shotN = 0;

// ---------- reading the glasses page ----------
// window.g2sim.glasses holds the page the app sent (containers with their text and list items).
const pageState = () => p.evaluate(() => {
  const g = window.g2sim.glasses, pg = g.page || {};
  const texts = (pg.textObject || []).map((t) => ({ id: t.containerID, name: t.containerName, x: t.xPosition, y: t.yPosition, w: t.width, h: t.height, border: t.borderWidth || 0, content: t.content || '' }));
  const lists = (pg.listObject || []).map((l) => ({ id: l.containerID, name: l.containerName, items: (l.itemContainer && l.itemContainer.itemName) || [], sel: g.sel.get(l.containerID) || 0 }));
  const images = (pg.imageObject || []).map((i) => ({ id: i.containerID, name: i.containerName, loaded: g.images.has(i.containerID) }));
  return { texts, lists, images, all: texts.map((t) => t.content).join('\n') + '\n' + lists.flatMap((l) => l.items).join('\n') };
});
const appLog = () => p.frames().find((f) => f.name() === 'g2sim-app').evaluate(() => document.getElementById('log').textContent);
const app = () => p.frames().find((f) => f.name() === 'g2sim-app');

async function waitFor(pred, ms = 5000, what = '') {
  const t0 = Date.now();
  let s;
  while (Date.now() - t0 < ms) {
    s = await pageState();
    if (pred(s)) return s;
    await sleep(150);
  }
  throw new Error(`timeout (${ms} ms) waiting for ${what}; glasses show: ${JSON.stringify(s.all).slice(0, 300)}`);
}
const waitText = (re, ms) => waitFor((s) => re.test(s.all), ms, String(re));

// ---------- input ----------
const key = async (k, after = 250) => { await p.keyboard.press(k); await sleep(after); };
const tap = (after = 500) => key('Space', after);
const dtap = (after = 600) => key('d', after);
const head = async (pitch, yaw, settle = 1400) => { await p.evaluate((a, b) => window.g2sim.setHead(a, b), pitch, yaw); await sleep(settle); };
const gesture = async (g, after = 2200) => { await p.evaluate((x) => window.g2sim.headAct(x), g); await sleep(after); };
/** Move the list selection to the item that matches re, then tap. */
async function choose(re) {
  const s = await pageState();
  const l = s.lists[0];
  if (!l) throw new Error('no list on the glasses page');
  const idx = l.items.findIndex((x) => re.test(x));
  if (idx < 0) throw new Error(`no list item ${re} in ${JSON.stringify(l.items)}`);
  for (let i = l.sel; i < idx; i++) await key('s', 150);
  for (let i = l.sel; i > idx; i--) await key('w', 150);
  await tap();
}
const phoneClick = async (sel, after = 600) => { await app().click(sel); await sleep(after); };
async function shot(name) {
  const f = `${out}/${String(++shotN).padStart(2, '0')}-${name}.png`;
  await p.screenshot({ path: f });
  const d = await p.evaluate(() => document.getElementById('glasses').toDataURL());
  fs.writeFileSync(f.replace(/\.png$/, '-glasses.png'), Buffer.from(d.split(',')[1], 'base64'));
  return f;
}
async function step(name, f) {
  const t0 = Date.now();
  try { const note = await f(); results.push({ name, ok: true, ms: Date.now() - t0, note }); console.log(`PASS ${name}${note ? ' - ' + note : ''}`); }
  catch (e) {
    await appLog().then((l) => fs.writeFileSync(`${out}/FAIL-${name.replace(/\W+/g, '-')}.log`, l)).catch(() => {});
    const tail = await appLog().then((l) => l.split('\n').slice(0, 12).reverse().join(' / ')).catch(() => '');
    e = new Error(String(e.message || e) + '\n     app log (old -> new): ' + tail);
    results.push({ name, ok: false, ms: Date.now() - t0, note: String(e.message || e) });
    console.log(`FAIL ${name} - ${String(e.message || e).slice(0, 400)}`);
    await shot('FAIL-' + name.replace(/\W+/g, '-')).catch(() => {});
  }
}
const panelOf = (s, re) => s.texts.find((t) => /^p\d$/.test(t.name) && re.test(t.content));

(async () => {
  const chrome = process.env.CHROME || fs.readdirSync(os.homedir() + '/.cache/puppeteer/chrome').map((d) => os.homedir() + '/.cache/puppeteer/chrome/' + d + '/chrome-linux64/chrome')[0];
  const b = await puppeteer.launch({ headless: 'new', executablePath: chrome, args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream'] });
  p = await b.newPage();
  await p.setViewport({ width: 1500, height: 900 });
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  p.on('console', (m) => { if (m.type() === 'error' && !/WebGL|GPU|favicon|404/.test(m.text())) errors.push(m.text().slice(0, 300)); });
  // A clean start: demo mode, no anchors, no layouts, cat off (it has its own test), shiver on.
  await p.goto(base + '/dev/pose', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await p.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('g2sim:newparadigm.')) localStorage.removeItem(k);
    sessionStorage.clear();
    localStorage.setItem('g2sim:newparadigm.source', 'demo');
    localStorage.setItem('g2sim:newparadigm.cat', '0');
    localStorage.setItem('g2sim:newparadigm.shiver', '1');
  });
  await p.goto(base + '/sim/?posebus=0', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForFunction(() => window.g2sim && window.g2sim.glasses.page, { timeout: 30000 });
  await head(0, 0, 500);

  await step('setup: viewfinder on first start', async () => { await waitText(/Look at a spot/, 15000); await shot('viewfinder'); });

  await step('setup: pin Family left, Work right, Stocks up, Calendar down', async () => {
    await head(0, -30);
    await tap(); await waitText(/Pick a chat for 30° left/);
    await shot('pick');
    await choose(/^Family$/); await waitText(/Family is pinned here/);
    await choose(/Place another/); await waitText(/Look at a spot/);
    await head(0, 30);
    await tap(); await waitText(/Pick a chat for 30° right/);
    await choose(/^Work$/); await waitText(/Work is pinned here/);
    await choose(/Place another/); await waitText(/Look at a spot/);
    await head(25, 0);
    await tap(); await waitText(/Pick a chat for 25° up/);
    await choose(/^Stocks \(panel\)$/); await waitText(/Stocks is pinned here/);
    await choose(/Place another/); await waitText(/Look at a spot/);
    await head(-25, 0);
    await tap(); await waitText(/Pick a chat for 25° down/);
    await choose(/^Calendar \(panel\)$/); await waitText(/Calendar is pinned here/);
    await shot('pinned');
    await choose(/^Done$/);
    await head(0, 0);
    const st = await app().evaluate(() => document.getElementById('status').textContent);
    if (!/Anchors \(4\/4\)/.test(st)) throw new Error('phone page does not list 4 anchors: ' + st.slice(0, 120));
  });

  await step('glance: Family panel shows with "Nod = reply"', async () => {
    await head(0, -30);
    const s = await waitFor((s) => !!panelOf(s, /^Family\n[\s\S]*Nod = reply/), 4000, 'Family focus panel');
    const pl = panelOf(s, /^Family/);
    if (pl.border !== 2) throw new Error('focus panel border is ' + pl.border);
    await shot('glance-family');
  });

  await step('sliding: the panel moves against the head turn', async () => {
    const x0 = panelOf(await pageState(), /^Family/).x;
    await head(0, -25, 900);
    const x1 = panelOf(await waitFor((s) => { const pl = panelOf(s, /^Family/); return pl && pl.x !== x0; }, 3000, 'Family panel to move'), /^Family/).x;
    if (!(x1 < x0)) throw new Error(`head turned right, panel x went ${x0} -> ${x1} (expected smaller)`);
    return `x ${x0} -> ${x1}`;
  });

  await step('stocks panel shows lines', async () => {
    await head(25, 0);
    const s = await waitFor((s) => !!panelOf(s, /^Stocks/), 4000, 'Stocks panel');
    const pl = panelOf(s, /^Stocks/);
    if (pl.content.split('\n').length < 2) throw new Error('Stocks panel has no lines: ' + pl.content);
    await shot('stocks');
    return JSON.stringify(pl.content.split('\n')[1]);
  });

  await step('calendar panel shows lines', async () => {
    await head(-25, 0);
    const s = await waitFor((s) => !!panelOf(s, /^Calendar/), 4000, 'Calendar panel');
    const pl = panelOf(s, /^Calendar/);
    if (pl.content.split('\n').length < 2) throw new Error('Calendar panel has no lines: ' + pl.content);
    await shot('calendar');
    return JSON.stringify(pl.content.split('\n')[1]);
  });

  await step('unread: edge arrow with count + shiver', async () => {
    // Look up at Stocks: Family and Work are then off the display, so the arrow points to them.
    await head(25, 0);
    await phoneClick('#fakemsg', 0);
    // The shiver moves the arrow 8 px left and right for 1.2 s; sample its x.
    const xs = new Set();
    let label = '';
    for (let i = 0; i < 10; i++) {
      const s = await pageState();
      for (const t of s.texts) if (['hl', 'hr', 'ht', 'hb'].includes(t.name) && /\(\d+\)/.test(t.content)) { xs.add(t.x); label = t.content; }
      await sleep(100);
    }
    if (!label) throw new Error('no edge arrow with an unread count');
    await shot('unread-arrow');
    if (xs.size < 2) throw new Error('arrow did not shiver (x values ' + [...xs].join(',') + ')');
    return JSON.stringify(label) + ', x ' + [...xs].join('/');
  });

  await step('priority alert: Sam (no anchor) shows on top, nod = reply to Sam', async () => {
    await phoneClick('#fakeprio', 300);
    await waitText(/! Sam: I am outside/, 3000);
    await shot('priority');
    await gesture('nod', 300);
    await waitText(/Reply to Sam/, 4000);
  });

  await step('suggestions: Claude replies arrive (AI)', async () => {
    if (process.env.SKIP_AI) return 'skipped';
    const s = await waitText(/Reply to Sam \(AI\)/, 20000);
    await shot('suggestions');
    return JSON.stringify(s.lists[0].items.slice(0, 3));
  });

  await step('send safety: nod and a fast tap do not send; a later tap sends', async () => {
    await waitText(/Reply to Sam/);
    // Tap the first suggestion, then tap again inside the page the moment the confirm page shows
    // (well under the 600 ms guard). That second tap must not send.
    const armed = p.evaluate(() => new Promise((res) => {
      const t0 = performance.now();
      const iv = setInterval(() => {
        const pg = window.g2sim.glasses.page;
        if (pg && (pg.textObject || []).some((t) => /Send to Sam:/.test(t.content || ''))) { clearInterval(iv); window.g2sim.press('click'); res(performance.now() - t0); }
        else if (performance.now() - t0 > 4000) { clearInterval(iv); res(-1); }
      }, 10);
    }));
    await choose(/./);
    if ((await armed) < 0) throw new Error('confirm page did not show');
    await sleep(300);
    await gesture('nod', 1800);              // a nod never sends
    await waitText(/Send to Sam:/, 500);
    await shot('confirm');
    const log0 = await appLog();
    if (/sent to Sam/.test(log0)) throw new Error('sent before the confirm tap');
    await tap(300);
    await waitText(/Sent to Sam\./, 2000);
    if (!/sent to Sam/.test(await appLog())) throw new Error('no "sent to Sam" in the app log');
  });

  await step('shake on confirm cancels without a send', async () => {
    await sleep(1600);                       // toast ends
    await head(0, 30);
    await waitFor((s) => !!panelOf(s, /^Work\n[\s\S]*Nod = reply/), 4000, 'Work focus');
    await tap(); await waitText(/Reply to Work/);
    await choose(/./); await waitText(/Send to Work:/);
    await gesture('shake', 2200);
    await waitFor((s) => !/Send to Work/.test(s.all), 3000, 'confirm to close');
    if (/sent to Work/.test(await appLog())) throw new Error('shake sent the message');
  });

  await step('voice: test clip -> faster-whisper -> confirm, double tap cancels', async () => {
    if (process.env.SKIP_VOICE) return 'skipped';
    await head(0, -30);
    await waitFor((s) => !!panelOf(s, /^Family\n[\s\S]*Nod = reply/), 4000, 'Family focus');
    await tap(); await waitText(/Reply to Family/);
    await choose(/^Voice/);
    await waitText(/Listening/, 4000);
    await sleep(5500);
    await shot('voice-listening');
    await tap(200);
    const s = await waitText(/Send to Family:|Voice: /, 60000);
    await shot('voice-result');
    if (!/Send to Family:/.test(s.all)) throw new Error('no transcript: ' + s.all.slice(0, 120));
    const said = (s.all.match(/"([^"]*)"/) || [])[1] || '';
    if (said.length < 3) throw new Error('empty transcript');
    await dtap(800);
    await waitFor((s) => !/Send to Family/.test(s.all), 3000, 'confirm to close');
    if (/sent to Family/.test(await appLog())) throw new Error('double tap sent the voice message');
    return JSON.stringify(said);
  });

  await step('layouts: save on phone, swipe menu on glasses, load', async () => {
    await head(0, 0);
    await app().evaluate(() => { document.getElementById('lname').value = 'Desk'; });
    await phoneClick('#lsave');
    const st = await app().evaluate(() => document.getElementById('status').textContent);
    if (!/Desk/.test(st)) throw new Error('layout not listed on the phone page');
    await key('w', 600);
    await waitText(/Layouts: swipe, tap = load/);
    await shot('layouts');
    await choose(/^Desk$/);
    await waitText(/Layout: Desk/, 2000);
  });

  await step('re-centre: double tap in the glance view', async () => {
    await sleep(1600);
    await head(0, 20);
    await dtap(400);
    await waitText(/Re-centred/, 2000);
    await shot('recentre');
    const st = await app().evaluate(() => document.getElementById('status').textContent);
    if (!/Yaw offset \(re-centre\): 20°/.test(st)) throw new Error('offset not 20: ' + (st.match(/Yaw offset[^\n]*/) || [''])[0]);
    // Family was at yaw -30; with the new zero at 20, it is at head yaw -10.
    await sleep(1600);
    await head(0, -10);
    await waitFor((s) => !!panelOf(s, /^Family\n[\s\S]*Nod = reply/), 4000, 'Family at the re-centred yaw');
    await head(0, 0, 300); await dtap(400);   // back to offset 0
  });

  await step('QR login preview on the glasses (demo, no Telegram)', async () => {
    await sleep(1600);
    await phoneClick('#qrdemo', 300);
    await waitText(/Telegram login\n\(sample code\)/, 3000);
    await waitFor((s) => s.images.length === 2 && s.images.every((i) => i.loaded), 5000, 'two QR tiles');
    await shot('qr-login');
    await tap(400);                          // a tap does nothing in the preview
    await waitText(/sample code/, 500);
    await dtap(800);
    await waitFor((s) => !/Telegram login/.test(s.all), 3000, 'preview to close');
    if (/Login error|telegram/i.test((await appLog()).split('\n').slice(0, 6).join('\n')) && !/source: demo/.test(await appLog())) throw new Error('unexpected Telegram call');
  });

  await step('forward by look: Family -> Work', async () => {
    await head(0, -30);
    await waitFor((s) => !!panelOf(s, /^Family\n[\s\S]*Nod = reply/), 4000, 'Family focus');
    await p.keyboard.down('l'); await sleep(900);
    await waitText(/Carrying /, 2000);
    await head(0, 30, 1600);
    await waitText(/Release = forward here/, 3000);
    await p.keyboard.up('l'); await sleep(900);
    await waitText(/^Forward to Work|Forward .* to Work/m, 2000);
    await shot('forward-confirm');
    await tap(1200);
    await waitText(/Forwarded to Work\./, 2000);
  });

  await step('no page errors', async () => { if (errors.length) throw new Error(errors.join(' | ')); });

  await b.close();
  const failed = results.filter((r) => !r.ok);
  fs.writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 1));
  console.log(`\n${results.length - failed.length}/${results.length} passed. Screenshots: ${out}`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
