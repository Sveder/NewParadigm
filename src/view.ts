// Viewer: the colour room photo behind the live glasses display of the server simulator.
import { startFakeImu, type ImuSample } from './fakeImu';
import { PX_PER_DEG, DISP_W } from './slide';
import { attachMouseLook } from '../sim/mouselook';

const room = document.getElementById('room') as HTMLImageElement;
const lens = document.getElementById('lens') as HTMLImageElement;
const stage = document.getElementById('stage')!;
const opacity = document.getElementById('opacity') as HTMLInputElement;
const world3d = document.getElementById('world3d') as HTMLIFrameElement;
const sel = document.getElementById('worldsel') as HTMLSelectElement;
const setOpacity = () => {
  room.style.opacity = world3d.style.opacity = String(+opacity.value / 100);
  document.getElementById('opv')!.textContent = opacity.value + '%';
};
opacity.addEventListener('input', setOpacity);
setOpacity();

// Pan the room with the head, at the same scale as the app's sliding panels:
// PX_PER_DEG display pixels per degree, times the lens size on this page.
const pan = (s: ImuSample) => {
  const vw = stage.clientWidth, vh = stage.clientHeight, iw = room.clientWidth, ih = room.clientHeight;
  if (!iw) return;
  const k = PX_PER_DEG * lens.clientWidth / DISP_W;       // stage px per degree
  const lx = vw / 2, ly = vh / 2;                       // lens centre (see #lens in view.html)
  let tx = lx - iw / 2 - s.y * k, ty = ly - ih / 2 + s.x * k;
  tx = Math.min(0, Math.max(vw - iw, tx)); ty = Math.min(0, Math.max(vh - ih, ty));   // the photo ends here
  room.style.transform = `translate(${tx}px, ${ty}px) rotate(${-s.z / 3}deg)`;
};

// World: the 3D room (iframe, sim/world.html) or the room photo. ?world=photo picks the photo.
const scaleMsg = () => ({ type: 'g2sim-scale', dispw: lens.clientWidth || 576 });
const setWorld = (w: string) => {
  sel.value = w;
  const is3d = w === '3d';
  room.style.display = is3d ? 'none' : '';
  world3d.style.display = is3d ? 'block' : 'none';
  if (is3d && !world3d.src) world3d.src = `/sim/world.html?pose=none&ppd=${PX_PER_DEG}&dispw=${lens.clientWidth || 576}`;
};
sel.addEventListener('change', () => setWorld(sel.value));
setWorld(new URLSearchParams(location.search).get('world') === 'photo' ? 'photo' : '3d');
new ResizeObserver(() => world3d.contentWindow?.postMessage(scaleMsg(), '*')).observe(lens);

// Every fake sensor sample: move the world here, and send it to the app in the simulator.
let lastPost = 0, lastKey = '';
const imu = startFakeImu(document.getElementById('fakeimu')!, (s) => {
  pan(s);
  world3d.contentWindow?.postMessage({ type: 'g2sim-pose', p: s.x, y: s.y, z: s.z }, '*');
  // Post only a changed pose from a visible tab, so a still or hidden view does not hold the bus.
  const now = Date.now(), key = `${s.x.toFixed(1)},${s.y.toFixed(1)},${s.z.toFixed(1)}`;
  if (now - lastPost < 90 || key === lastKey || document.hidden) return;
  lastPost = now; lastKey = key;
  fetch('/dev/pose', { method: 'POST', body: JSON.stringify(s) }).catch(() => {});
});

// Mouse look: click the room, move the mouse, Esc = release. It moves the same fake pose.
const lockNote = document.getElementById('lock')!;
attachMouseLook(stage, () => { const b = imu.getBase(); return { p: b.x, y: b.y }; },
  (p, y) => imu.setBase({ ...imu.getBase(), x: p, y }),
  { pitchLimit: 60, yawLimit: 180, onLockChange: (on) => {
    lockNote.textContent = on ? 'Mouse look ON. Esc = release.' : 'Click the room for mouse look (Esc = release). Drag also works.';
  } });
room.addEventListener('load', () => pan({ x: 0, y: 0, z: 0 }));

// Live glasses display: the simulator screenshot is RGBA, with alpha = brightness,
// so it lies on the photo like light on a lens.
let busy = false;
setInterval(async () => {
  if (busy) return;
  busy = true;
  try {
    const r = await fetch('/dev/sim/screenshot/glasses', { cache: 'no-store' });
    if (r.ok) {
      const url = URL.createObjectURL(await r.blob());
      const old = lens.src;
      lens.src = url;
      if (old.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(old), 1000);
    }
  } catch { /* simulator not running */ }
  busy = false;
}, 120);

document.querySelectorAll<HTMLButtonElement>('button[data-in]').forEach((b) =>
  b.addEventListener('click', () => fetch('/dev/sim/input', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: b.dataset.in }),
  })));
