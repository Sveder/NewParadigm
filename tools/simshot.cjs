// Drive the browser simulator (/sim/) with headless Chrome and take screenshots.
// Usage: NODE_PATH=<dir with puppeteer> node tools/simshot.cjs <outdir> '<steps json>'
// Steps: {"wait":ms} {"key":"Space"} {"keydown":"l"} {"keyup":"l"} {"shot":"name"} {"eval":"js in the sim page"} {"appeval":"js in the app iframe"}
//        {"ls":{"k":"v"}} (localStorage before load) {"url":"/sim/?..."}
const puppeteer = require('puppeteer');
const [out, stepsJson] = process.argv.slice(2);
const steps = JSON.parse(stepsJson || '[]');
const base = process.env.BASE || 'http://127.0.0.1:5174';
(async () => {
  const b = await puppeteer.launch({ headless: 'new', executablePath: process.env.CHROME || require('fs').readdirSync(require('os').homedir() + '/.cache/puppeteer/chrome').map((d) => require('os').homedir() + '/.cache/puppeteer/chrome/' + d + '/chrome-linux64/chrome')[0], args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1500, height: 900 });
  p.on('console', (m) => { const t = m.text(); if (!/three|WebGL|GPU/.test(t)) console.log('[page]', t.slice(0, 200)); });
  p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)));
  let url = '/sim/';
  const ls = steps.find((s) => s.ls);
  if (ls) {
    await p.goto(base + '/dev/pose', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await p.evaluate((kv) => { for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v); }, ls.ls);
  }
  const u = steps.find((s) => s.url); if (u) url = u.url;
  await p.goto(base + url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const app = () => p.frames().find((f) => f.name() === 'g2sim-app');
  for (const s of steps) {
    if (s.wait) await new Promise((r) => setTimeout(r, s.wait));
    if (s.key) { await p.keyboard.press(s.key); await new Promise((r) => setTimeout(r, s.after ?? 600)); }
    if (s.down) { await p.keyboard.down(s.down); await new Promise((r) => setTimeout(r, s.hold ?? 900)); await p.keyboard.up(s.down); await new Promise((r) => setTimeout(r, 600)); }
    if (s.keydown) { await p.keyboard.down(s.keydown); await new Promise((r) => setTimeout(r, s.after ?? 300)); }
    if (s.keyup) { await p.keyboard.up(s.keyup); await new Promise((r) => setTimeout(r, s.after ?? 600)); }
    if (s.eval) console.log('[eval]', JSON.stringify(await p.evaluate(s.eval)).slice(0, 400));
    if (s.appeval) console.log('[appeval]', JSON.stringify(await app().evaluate(s.appeval)).slice(0, 600));
    if (s.click) { await app().click(s.click); await new Promise((r) => setTimeout(r, s.after ?? 600)); }
    if (s.type) { await app().type(s.type[0], s.type[1]); }
    if (s.canvas) { const d = await p.evaluate(() => document.getElementById('glasses').toDataURL()); require('fs').writeFileSync(`${out}/${s.canvas}.png`, Buffer.from(d.split(',')[1], 'base64')); }
    if (s.shot) await p.screenshot({ path: `${out}/${s.shot}.png` });
    if (s.appshot) { const f = app(); const el = await f.$('body'); await el.screenshot({ path: `${out}/${s.appshot}.png` }); }
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
