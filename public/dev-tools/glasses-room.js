// Injected into the official simulator's glasses panel (glasses.html) by tools/sim.sh (Linux)
// or public/dev-tools/sim-win.mjs (Windows). It adds:
//  1. A 3D room (sim/world.html in an iframe) behind the green glasses layers. The room photo
//     is the fallback when WebGL does not work here, or with window.__ROOM_MODE = 'photo'.
//  2. Click look: click the glasses display to capture the mouse (Pointer Lock; drag when the
//     webview refuses the lock). Mouse = head yaw and pitch. Esc = release.
//     Keys: Left / Right = turn 5 degrees, N = nod, M = shake, C = centre.
//     The pose goes to the dev server's /dev/pose bus, which the app reads, so the panels slide.
// Settings (set before the script): __ROOM_BASE (dev server URL), __ROOM_PPD (pixels per degree, 12).
(() => {
  const BASE = window.__ROOM_BASE || 'http://127.0.0.1:5174';
  const PPD = window.__ROOM_PPD || 12;
  const SENS = 0.15, PITCH_MAX = 60;   // degrees per mouse pixel, pitch limit
  const box = document.querySelector('.container');
  if (!box) return 'no .container';
  document.getElementById('g2-room')?.remove();
  document.getElementById('g2-look')?.remove();
  clearInterval(window.__g2RoomTimer);
  clearInterval(window.__g2PoseTimer);
  window.__g2LookOff?.();

  // ---------- 1. world behind the display ----------
  const room = document.createElement('div');
  room.id = 'g2-room';
  room.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none';
  const gl = (() => { try { return !!document.createElement('canvas').getContext('webgl'); } catch (e) { return false; } })();
  let setWorldPose = () => {};
  let mode;
  if (window.__ROOM_MODE !== 'photo' && gl) {
    const f = document.createElement('iframe');
    f.src = BASE + '/sim/world.html?ppd=' + PPD + '&dispw=576&pose=' + encodeURIComponent(BASE + '/dev/pose');
    f.style.cssText = 'position:absolute;inset:0;width:576px;height:288px;border:0;opacity:.6';
    room.appendChild(f);
    // Direct pose messages: the room follows the mouse at once, not at the 10 Hz bus poll.
    setWorldPose = (p, y, z) => f.contentWindow?.postMessage({ type: 'g2sim-pose', p, y, z }, '*');
    mode = '3D room';
  } else {
    const img = document.createElement('img');
    img.src = BASE + '/world-desk.jpg';
    img.style.cssText = 'position:absolute;left:0;top:0;width:2400px;height:auto;opacity:.6;will-change:transform';
    room.appendChild(img);
    // Same scale as the app's sliding panels: PPD display pixels per degree.
    setWorldPose = (p, y, z) => {
      const iw = img.clientWidth, ih = img.clientHeight;
      if (!iw) return;
      let tx = 288 - iw / 2 - y * PPD, ty = 144 - ih / 2 + p * PPD;
      tx = Math.min(0, Math.max(576 - iw, tx)); ty = Math.min(0, Math.max(288 - ih, ty));   // the photo ends here
      img.style.transform = `translate(${tx}px, ${ty}px) rotate(${-z / 3}deg)`;
    };
    img.onload = () => setWorldPose(pose.p, pose.y, 0);
    mode = 'room photo';
  }
  box.insertBefore(room, box.firstChild);   // behind the 4 green layers

  // ---------- 2. click look ----------
  const pose = { p: 0, y: 0 };
  let active = false, dragging = false, dirty = false, lastLocal = 0, lastAct = 0;
  const wrap = (d) => ((d + 540) % 360) - 180;
  const post = (o) => fetch(BASE + '/dev/pose', { method: 'POST', body: JSON.stringify(o) }).catch(() => {});

  const look = document.createElement('div');
  look.id = 'g2-look';
  look.tabIndex = -1;
  look.style.cssText = 'position:absolute;inset:0;z-index:10;cursor:crosshair;outline:none';
  const tip = document.createElement('div');
  tip.style.cssText = 'position:absolute;left:6px;bottom:4px;font:11px system-ui,sans-serif;color:#9a9;' +
    'background:rgba(0,0,0,.45);padding:1px 6px;border-radius:3px;pointer-events:none;transition:opacity .3s';
  look.appendChild(tip);
  box.appendChild(look);
  const showTip = () => {
    tip.textContent = active
      ? (dragging ? 'Drag = turn the head. Esc = stop' : 'Mouse = head. Esc = release') + `   p${Math.round(pose.p)} y${Math.round(pose.y)}`
      : 'Click = mouse look   ← → turn   N nod   M shake   C centre';
    tip.style.opacity = active ? '.9' : '.75';
  };

  const turn = (dx, dy) => {
    pose.y = wrap(pose.y + dx);
    pose.p = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, pose.p + dy));
    lastLocal = Date.now();
    dirty = true;
    setWorldPose(pose.p, pose.y, 0);
    showTip();
  };
  const start = async () => {
    if (active) return;
    active = true;
    // Ask for the lock first, inside the click (a browser needs the user gesture).
    try { const r = look.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* no pointer lock */ }
    look.focus();
    // No lock after 300 ms: the webview refused it. Drag instead.
    setTimeout(() => { if (active && document.pointerLockElement !== look) dragging = true; showTip(); }, 300);
    showTip();
    // Start from the current pose on the bus (the app or another view may have moved it).
    try {
      const s = await (await fetch(BASE + '/dev/pose', { cache: 'no-store' })).json();
      if (Date.now() - lastLocal > 1500) { pose.p = +s.x || 0; pose.y = +s.y || 0; }
    } catch (e) { /* keep */ }
  };
  const stop = () => {
    active = false; dragging = false; held = false;
    if (document.pointerLockElement === look) document.exitPointerLock();
    showTip();
  };
  let held = false;
  look.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (!active) start(); else if (dragging) held = true;
  });
  const onUp = () => { held = false; };
  const onMove = (e) => {
    if (!active) return;
    if (document.pointerLockElement === look) turn(e.movementX * SENS, -e.movementY * SENS);
    else if (dragging && held) turn(-e.movementX * SENS, e.movementY * SENS);   // drag the room
  };
  const onLock = () => { if (document.pointerLockElement !== look && active && !dragging) stop(); };
  const onKey = (e) => {
    const k = e.key.toLowerCase();
    if (k === 'escape') { stop(); return; }
    if (k === 'arrowleft') turn(-5, 0);
    else if (k === 'arrowright') turn(5, 0);
    else if (k === 'n' || k === 'm') { lastAct = Date.now(); post({ act: k === 'n' ? 'nod' : 'shake' }); }
    else if (k === 'c') { pose.p = 0; pose.y = 0; turn(0, 0); }
  };
  document.addEventListener('mouseup', onUp);
  document.addEventListener('mousemove', onMove);
  document.addEventListener('pointerlockchange', onLock);
  document.addEventListener('keydown', onKey);
  window.addEventListener('blur', onUp);
  window.__g2LookOff = () => {
    document.removeEventListener('mouseup', onUp);
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('pointerlockchange', onLock);
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('blur', onUp);
  };
  showTip();

  // The bus: send the local pose (max 20 per second, plus a keep-alive while looking, because
  // the app drops a view pose older than 1.5 s; no keep-alive while a nod or shake plays);
  // else follow the bus (app sliders, other views).
  let lastSend = 0, lastPoll = 0;
  window.__g2PoseTimer = setInterval(async () => {
    const now = Date.now();
    if (dirty || (active && now - lastSend > 700 && now - lastAct > 1600)) {
      dirty = false; lastSend = now;
      post({ x: pose.p, y: pose.y, z: 0 });
      return;
    }
    if (active || now - lastLocal < 1500 || now - lastPoll < 100) return;
    lastPoll = now;
    try {
      const s = await (await fetch(BASE + '/dev/pose', { cache: 'no-store' })).json();
      pose.p = +s.x || 0; pose.y = +s.y || 0;
      setWorldPose(pose.p, pose.y, +s.z || 0);
    } catch (e) { /* dev server down */ }
  }, 50);
  return mode + ' + click look on, base ' + BASE;
})();
