// Injected into the simulator's glasses panel (glasses.html): a colour room photo behind
// the green glasses layers. It pans with the fake head pose from the dev server.
(() => {
  const BASE = window.__ROOM_BASE || 'http://127.0.0.1:5173';
  const box = document.querySelector('.container');
  if (!box) return 'no .container';
  document.getElementById('g2-room')?.remove();
  const room = document.createElement('div');
  room.id = 'g2-room';
  room.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none';
  const img = document.createElement('img');
  img.src = BASE + '/world-desk.jpg';
  img.style.cssText = 'position:absolute;left:0;top:0;width:1267px;height:auto;opacity:.6;' +
    'transition:transform .3s ease-out;will-change:transform';
  room.appendChild(img);
  box.insertBefore(room, box.firstChild);   // behind the 4 green layers
  const pan = (p, y, z) => {
    p = Math.max(-45, Math.min(45, p)); y = Math.max(-90, Math.min(90, y));
    const iw = img.clientWidth, ih = img.clientHeight;
    if (!iw) return;
    img.style.transform = `translate(${-(iw - 576) * (y + 90) / 180}px, ${-(ih - 288) * (45 - p) / 90}px) rotate(${-z / 3}deg)`;
  };
  img.onload = () => pan(0, 0, 0);
  clearInterval(window.__g2RoomTimer);
  window.__g2RoomTimer = setInterval(async () => {
    try { const s = await (await fetch(BASE + '/dev/pose', { cache: 'no-store' })).json(); pan(s.x, s.y, s.z); } catch (e) { /* dev server down */ }
  }, 100);
  return 'room view on, base ' + BASE;
})();
