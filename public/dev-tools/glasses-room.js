// Injected into the simulator's glasses panel (glasses.html): a 3D room (or a colour room photo) behind
// the green glasses layers. It pans with the fake head pose from the dev server.
(() => {
  const BASE = window.__ROOM_BASE || 'http://127.0.0.1:5174';
  const box = document.querySelector('.container');
  if (!box) return 'no .container';
  document.getElementById('g2-room')?.remove();
  const room = document.createElement('div');
  room.id = 'g2-room';
  room.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none';
  // World: the 3D room (sim/world.html in an iframe) when WebGL works here, else the room photo.
  // window.__ROOM_MODE = 'photo' forces the photo.
  const gl = (() => { try { return !!document.createElement('canvas').getContext('webgl'); } catch (e) { return false; } })();
  if (window.__ROOM_MODE !== 'photo' && gl) {
    const f = document.createElement('iframe');
    f.src = BASE + '/sim/world.html?ppd=' + (window.__ROOM_PPD || 12) + '&dispw=576&pose=' + encodeURIComponent(BASE + '/dev/pose');
    f.style.cssText = 'position:absolute;inset:0;width:576px;height:288px;border:0;opacity:.6';
    room.appendChild(f);
    box.insertBefore(room, box.firstChild);
    clearInterval(window.__g2RoomTimer);
    return '3D room view on, base ' + BASE;
  }
  const img = document.createElement('img');
  img.src = BASE + '/world-desk.jpg';
  img.style.cssText = 'position:absolute;left:0;top:0;width:2400px;height:auto;opacity:.6;' +
    'transition:transform .12s linear;will-change:transform';
  room.appendChild(img);
  box.insertBefore(room, box.firstChild);   // behind the 4 green layers
  // Same scale as the app's sliding panels: PPD display pixels per degree (default 12).
  const PPD = window.__ROOM_PPD || 12;
  const pan = (p, y, z) => {
    const iw = img.clientWidth, ih = img.clientHeight;
    if (!iw) return;
    let tx = 288 - iw / 2 - y * PPD, ty = 144 - ih / 2 + p * PPD;
    tx = Math.min(0, Math.max(576 - iw, tx)); ty = Math.min(0, Math.max(288 - ih, ty));   // the photo ends here
    img.style.transform = `translate(${tx}px, ${ty}px) rotate(${-z / 3}deg)`;
  };
  img.onload = () => pan(0, 0, 0);
  clearInterval(window.__g2RoomTimer);
  window.__g2RoomTimer = setInterval(async () => {
    try { const s = await (await fetch(BASE + '/dev/pose', { cache: 'no-store' })).json(); pan(s.x, s.y, s.z); } catch (e) { /* dev server down */ }
  }, 100);
  return 'room photo on (no WebGL or __ROOM_MODE=photo), base ' + BASE;
})();
