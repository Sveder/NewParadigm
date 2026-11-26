// G2 browser simulator page. URL parameters:
//   app=/          the app URL, loaded in the phone iframe (same dev server or any origin)
//   ppd=12         glasses display pixels per degree (world scale; passed on to the app)
//   world=3d|photo|off   glb=URL&glbScale=1&eye=x,y,z   (3D model instead of the procedural room)
//   imu=0          do not send IMU events      posebus=0   do not POST the pose to /dev/pose
import { Glasses, W, H, type Action } from './glasses';
import { createWorld, type World } from './world3d';
import { attachMouseLook } from './mouselook';

// Static demo build (vite.demo.config.ts): no dev server, so no /dev/pose bus.
const DEMO = import.meta.env.VITE_DEMO === '1';

const q = new URLSearchParams(location.search);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const ppd = Number(q.get('ppd')) || 12;
const stage = $('stage'), gcv = $<HTMLCanvasElement>('glasses'), frame = $('frame'), photo = $<HTMLImageElement>('photo');
const phone = $<HTMLIFrameElement>('phone'), logEl = $('log');
const imuBox = $<HTMLInputElement>('imu'), busBox = $<HTMLInputElement>('posebus');
imuBox.checked = q.get('imu') !== '0'; busBox.checked = !DEMO && q.get('posebus') !== '0';
if (DEMO) {
  busBox.parentElement!.style.display = 'none';
  // No speech server in the demo build: the voice reply always gives the test clip's words.
  const mic = document.getElementById('micsel')?.parentElement;
  if (mic) mic.style.display = 'none';
}

const log = (s: string) => { logEl.textContent = (s + '\n' + logEl.textContent).slice(0, 6000); };

// ---------- glasses <-> app bridge (postMessage to the shim in the app iframe) ----------
const glasses = new Glasses(gcv, (payload) => phone.contentWindow?.postMessage({ g2sim: 'event', payload }, '*'));
// ---------- microphone: test clip (default) or the computer microphone, as 16 kHz s16le chunks ----------
const micSel = document.getElementById('micsel') as HTMLSelectElement | null;
let micStop: (() => void) | null = null;
const toPcm16 = (f: Float32Array) => {
  const out = new Uint8Array(f.length * 2), v = new DataView(out.buffer);
  for (let i = 0; i < f.length; i++) v.setInt16(i * 2, Math.max(-1, Math.min(1, f[i])) * 0x7fff, true);
  return out;
};
async function micOn() {
  const mode = micSel?.value ?? 'clip';
  if (mode === 'clip') {
    // Play the test sentence as if spoken into the glasses: 100 ms chunks in real time.
    const buf = await (await fetch(q.get('clip') || '../sim-voice-test.wav')).arrayBuffer();
    const ctx = new OfflineAudioContext(1, 16000 * 30, 16000);
    const dec = await ctx.decodeAudioData(buf);
    const f = dec.getChannelData(0);
    let i = 0;
    const t = setInterval(() => {
      if (i >= f.length) { clearInterval(t); return; }
      glasses.emitAudio(toPcm16(f.subarray(i, i + 1600))); i += 1600;
    }, 100);
    micStop = () => clearInterval(t);
    log('mic: test clip ' + (f.length / 16000).toFixed(1) + ' s');
  } else {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true } });
    const ctx = new AudioContext({ sampleRate: 16000 });
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(2048, 1, 1);
    proc.onaudioprocess = (e) => glasses.emitAudio(toPcm16(e.inputBuffer.getChannelData(0)));
    src.connect(proc); proc.connect(ctx.destination);
    micStop = () => { proc.disconnect(); src.disconnect(); stream.getTracks().forEach((x) => x.stop()); ctx.close(); };
    log('mic: computer microphone');
  }
}
glasses.onAudio = (on) => {
  micStop?.(); micStop = null;
  if (on) micOn().catch((e) => log('mic error: ' + e));
  return true;
};
glasses.onCall = (m, d) => { if (m !== 'textContainerUpgrade') log(`${m} ${JSON.stringify(d).slice(0, 110)}`); };
window.addEventListener('message', async (e) => {
  const m = e.data;
  if (e.source !== phone.contentWindow || m?.g2sim !== 'call') return;
  try { phone.contentWindow!.postMessage({ g2sim: 'ret', id: m.id, result: await glasses.call(m.msg) }, '*'); }
  catch (err) { phone.contentWindow!.postMessage({ g2sim: 'ret', id: m.id, error: String((err as Error).message ?? err) }, '*'); }
});
const appUrl = new URL(q.get('app') || '../', location.href);
if (!appUrl.searchParams.has('ppd')) appUrl.searchParams.set('ppd', String(ppd));
phone.src = appUrl.href;

// ---------- display size and world scale ----------
let world: World | null = null, zoom = 1;
const layout = () => {
  zoom = Math.min(stage.clientWidth * 0.7 / W, stage.clientHeight * 0.75 / H);
  for (const el of [gcv, frame]) { el.style.width = W * zoom + 'px'; el.style.height = H * zoom + 'px'; }
  world?.setPxPerDeg(ppd * zoom);
};
new ResizeObserver(layout).observe(stage);

// ---------- head pose ----------
const head = { p: 0, y: 0, z: 0 };
// A nod or shake is a list of 12 offsets, one for each 100 ms sample (down and back, twice).
// One step is used per sample, so a slow machine still sends the whole gesture to the app.
let wave: { axis: 'p' | 'y'; steps: number[] } | null = null;
const makeWave = (axis: 'p' | 'y', amp: number) => ({ axis, steps: Array.from({ length: 12 }, (_, i) => amp * Math.sin((i / 12) * 4 * Math.PI)) });
let waveOff = { p: 0, y: 0 };
const poseNow = () => ({ p: head.p + waveOff.p, y: head.y + waveOff.y, z: head.z });
let lastPost = 0, lastKey = '';
const applyPose = () => {
  const o = poseNow();
  glasses.pose = { x: o.p, y: o.y, z: o.z };
  world?.setPose(o.p, o.y, o.z);
  // Photo: same scale as the display (ppd), clamped at the photo edges.
  if (photo.style.display !== 'none' && photo.clientWidth) {
    const k = ppd * zoom, vw = stage.clientWidth, vh = stage.clientHeight, iw = photo.clientWidth, ih = photo.clientHeight;
    const tx = Math.min(0, Math.max(vw - iw, vw / 2 - iw / 2 - o.y * k)), ty = Math.min(0, Math.max(vh - ih, vh / 2 - ih / 2 + o.p * k));
    photo.style.transform = `translate(${tx}px, ${ty}px)`;
  }
  $('pose').textContent = `pitch ${o.p.toFixed(0)}°, yaw ${o.y.toFixed(0)}°`;
  // Post only a changed pose from a visible tab: a still or hidden simulator must not hold the
  // shared bus at its pose while another view (the official simulator's click look) moves it.
  const key = `${o.p.toFixed(1)},${o.y.toFixed(1)},${o.z.toFixed(1)}`;
  if (!DEMO && busBox.checked && key !== lastKey && !document.hidden && performance.now() - lastPost > 90) {
    lastPost = performance.now(); lastKey = key;
    fetch('/dev/pose', { method: 'POST', body: JSON.stringify(glasses.pose) }).catch(() => {});
  }
};
glasses.autoImu = false;
setInterval(() => {
  waveOff = { p: 0, y: 0 };
  if (wave) { waveOff[wave.axis] = wave.steps.shift()!; if (!wave.steps.length) wave = null; }
  applyPose();
  glasses.tickImu();
}, 100);
const setHead = (p: number, y: number) => { head.p = p; head.y = y; applyPose(); };
const ml = attachMouseLook(stage, () => head, setHead, {
  pitchLimit: 60, yawLimit: 180,
  onLockChange: (on) => { $('hint').textContent = on ? 'Mouse look ON. Esc = release. Keys work.' : 'Click = mouse look, Esc = release'; },
});
const headAct = (a: string) => {
  if (a === 'nod') wave = makeWave('p', -25);
  else if (a === 'shake') wave = makeWave('y', 30);
  else if (a === 'centre') setHead(0, 0);
};

// ---------- input ----------
const press = (a: Action) => { glasses.input(a); log('input ' + a); };
document.querySelectorAll<HTMLButtonElement>('button[data-in]').forEach((b) => b.addEventListener('click', () => press(b.dataset.in as Action)));
document.querySelectorAll<HTMLButtonElement>('button[data-head]').forEach((b) => b.addEventListener('click', () => headAct(b.dataset.head!)));
const lp = $('lp');
lp.addEventListener('pointerdown', () => { lp.classList.add('on'); press('long_press'); });
lp.addEventListener('pointerup', () => { lp.classList.remove('on'); press('long_press_release'); });
let lHeld = false;
const onKeyDown = (key: string, repeat: boolean, prevent: () => void) => {
  const k = key.toLowerCase();
  const map: Record<string, () => void> = {
    w: () => press('up'), s: () => press('down'), ' ': () => press('click'), enter: () => press('click'),
    d: () => press('double_click'), n: () => headAct('nod'), h: () => headAct('shake'), c: () => headAct('centre'),
    arrowup: () => setHead(Math.min(60, head.p + 5), head.y), arrowdown: () => setHead(Math.max(-60, head.p - 5), head.y),
    arrowleft: () => setHead(head.p, ((head.y - 5 + 540) % 360) - 180), arrowright: () => setHead(head.p, ((head.y + 5 + 540) % 360) - 180),
  };
  if (k === 'l') { if (!lHeld) { lHeld = true; lp.classList.add('on'); press('long_press'); } prevent(); return; }
  if (map[k] && !repeat) { map[k](); prevent(); }
};
const onKeyUp = (key: string) => {
  if (key.toLowerCase() === 'l' && lHeld) { lHeld = false; lp.classList.remove('on'); press('long_press_release'); }
};
window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT') return;
  onKeyDown(e.key, e.repeat, () => e.preventDefault());
});
window.addEventListener('keyup', (e) => onKeyUp(e.key));
// Keys pressed while the phone iframe has the focus (shim.js sends them here).
window.addEventListener('message', (e) => {
  const m = e.data;
  if (e.source !== phone.contentWindow || m?.g2sim !== 'key') return;
  if (m.type === 'keydown') onKeyDown(String(m.key), !!m.repeat, () => {}); else onKeyUp(String(m.key));
});
imuBox.addEventListener('change', () => { glasses.imuEnabled = imuBox.checked; });
glasses.imuEnabled = imuBox.checked;

// ---------- world ----------
const sel = $<HTMLSelectElement>('worldsel');
const setWorld = async (w: string) => {
  sel.value = w;
  $('world').style.display = w === '3d' ? 'block' : 'none';
  photo.style.display = w === 'photo' ? 'block' : 'none';
  if (w === 'photo' && !photo.src) photo.src = q.get('photo') || '../world-desk.jpg';
  if (w === '3d' && !world) {
    try {
      world = createWorld($<HTMLCanvasElement>('world'));
      layout();
      const glb = q.get('glb');
      if (glb) await world.loadGlb(glb, { scale: Number(q.get('glbScale')) || 1, eye: q.get('eye')?.split(',').map(Number) as [number, number, number] | undefined });
    } catch (e) { log('3D world failed: ' + e + ' (photo instead)'); setWorld('photo'); }
  }
  applyPose();
};
sel.addEventListener('change', () => setWorld(sel.value));
$<HTMLInputElement>('showframe').addEventListener('change', (e) => { frame.style.display = (e.target as HTMLInputElement).checked ? '' : 'none'; });
layout();
setWorld(q.get('world') || '3d');
Object.assign(window, { g2sim: { glasses, head, setHead, headAct, press, releaseMouse: ml.release } });   // for test scripts
