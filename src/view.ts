// Viewer: the colour room photo behind the live glasses display of the server simulator.
import { startFakeImu, type ImuSample } from './fakeImu';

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

// Pan the room with the head: pitch +45 = look up, yaw +90 = look right.
const pan = (s: ImuSample) => {
  const p = Math.max(-45, Math.min(45, s.x)), y = Math.max(-90, Math.min(90, s.y));
  const vw = stage.clientWidth, vh = stage.clientHeight, iw = room.clientWidth, ih = room.clientHeight;
  if (!iw) return;
  const tx = -(iw - vw) * (y + 90) / 180, ty = -(ih - vh) * (45 - p) / 90;
  room.style.transform = `translate(${tx}px, ${ty}px) rotate(${-s.z / 3}deg)`;
};

// Every fake sensor sample: move the photo here, and send it to the app in the simulator.
let lastPost = 0;
startFakeImu(document.getElementById('fakeimu')!, (s) => {
  pan(s);
  const now = Date.now();
  if (now - lastPost < 90) return;
  lastPost = now;
  fetch('/dev/pose', { method: 'POST', body: JSON.stringify(s) }).catch(() => {});
});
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
