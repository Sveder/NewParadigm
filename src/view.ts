// Viewer: the colour room photo behind the live glasses display of the server simulator.
import { startFakeImu, type ImuSample } from './fakeImu';
import { PX_PER_DEG, DISP_W } from './slide';
import { attachMouseLook } from '../sim/mouselook';

const room = document.getElementById('room') as HTMLImageElement;
const lens = document.getElementById('lens') as HTMLImageElement;
const stage = document.getElementById('stage')!;
const opacity = document.getElementById('opacity') as HTMLInputElement;
const setOpacity = () => {
  room.style.opacity = String(+opacity.value / 100);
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
  const lx = vw / 2, ly = vh * 0.4;                       // lens centre (see #lens in view.html)
  let tx = lx - iw / 2 - s.y * k, ty = ly - ih / 2 + s.x * k;
  tx = Math.min(0, Math.max(vw - iw, tx)); ty = Math.min(0, Math.max(vh - ih, ty));   // the photo ends here
  room.style.transform = `translate(${tx}px, ${ty}px) rotate(${-s.z / 3}deg)`;
};

// Every fake sensor sample: move the photo here, and send it to the app in the simulator.
let lastPost = 0;
const imu = startFakeImu(document.getElementById('fakeimu')!, (s) => {
  pan(s);
  const now = Date.now();
  if (now - lastPost < 90) return;
  lastPost = now;
  fetch('/dev/pose', { method: 'POST', body: JSON.stringify(s) }).catch(() => {});
});

// Mouse look: click the room, move the mouse, Esc = release. It moves the same fake pose.
const lockNote = document.getElementById('lock')!;
attachMouseLook(stage, () => { const b = imu.getBase(); return { p: b.x, y: b.y }; },
  (p, y) => imu.setBase({ ...imu.getBase(), x: p, y }),
  { pitchLimit: 45, yawLimit: 90, onLockChange: (on) => {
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
