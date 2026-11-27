// A 3D room for glasses simulators: the "world behind the lens", driven by the head pose.
// Procedural geometry only (no downloaded assets), so it carries no licence terms beyond
// this repo and three.js (MIT). Optionally loads a glTF/GLB file instead (use CC0 models).
//
// Layout around the viewer (yaw 0 = straight ahead, + = right):
//   ahead: desk with 2 screens and a lamp      right (+70): window, second desk with a laptop
//   left (-70): bookshelf and a plant            up: ceiling light, a wall clock above the screens
//   behind: door and whiteboard
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type World = {
  /** Head pose in degrees: pitch + = up, yaw + = right, roll + = tilt right. */
  setPose(p: number, y: number, z?: number): void;
  /** Scale: canvas CSS pixels per degree at the view centre (same as the glasses display scale). */
  setPxPerDeg(k: number): void;
  /** Replace the procedural room with a glTF/GLB model. */
  loadGlb(url: string, opts?: { scale?: number; eye?: [number, number, number] }): Promise<void>;
  resize(): void;
  dispose(): void;
};

const EYE = new THREE.Vector3(0, 1.2, 0.2);   // seated eye height, metres

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// A small seeded random, so the room looks the same every time.
function rng(seed: number) { return () => ((seed = (seed * 16807) % 2147483647) / 2147483647); }

const codeScreen = (seed: number, title: string) => canvasTex(512, 320, (c) => {
  const r = rng(seed);
  c.fillStyle = '#1b1f27'; c.fillRect(0, 0, 512, 320);
  c.fillStyle = '#2b3140'; c.fillRect(0, 0, 512, 22);
  c.fillStyle = '#c8d0e0'; c.font = '14px monospace'; c.fillText(title, 10, 16);
  const cols = ['#7ee08a', '#e0c07e', '#7eb6e0', '#d08ae0', '#c8d0e0'];
  for (let y = 40; y < 316; y += 15) {
    let x = 14 + Math.floor(r() * 4) * 18;
    const n = 1 + Math.floor(r() * 5);
    for (let i = 0; i < n && x < 490; i++) {
      const w = 20 + r() * 80;
      c.fillStyle = cols[Math.floor(r() * cols.length)];
      c.fillRect(x, y - 8, Math.min(w, 500 - x), 7);
      x += w + 8;
    }
  }
});

const windowView = () => canvasTex(512, 512, (c) => {
  const g = c.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#5d8fd0'); g.addColorStop(0.6, '#bcd6ee'); g.addColorStop(1, '#e8eef2');
  c.fillStyle = g; c.fillRect(0, 0, 512, 512);
  const r = rng(7);
  for (let i = 0; i < 5; i++) {   // clouds
    c.fillStyle = 'rgba(255,255,255,.7)';
    const x = r() * 512, y = 40 + r() * 160;
    for (let k = 0; k < 5; k++) { c.beginPath(); c.arc(x + k * 18, y + (k % 2) * 6, 16 + r() * 10, 0, 7); c.fill(); }
  }
  for (let x = 0; x < 512;) {     // city blocks
    const w = 30 + r() * 60, h = 80 + r() * 200;
    c.fillStyle = `hsl(215, 12%, ${30 + r() * 25}%)`; c.fillRect(x, 512 - h, w, h);
    c.fillStyle = 'rgba(255,240,180,.55)';
    for (let wy = 512 - h + 10; wy < 500; wy += 16) for (let wx = x + 5; wx < x + w - 8; wx += 12) if (r() > 0.55) c.fillRect(wx, wy, 6, 8);
    x += w + 4;
  }
});

const woodFloor = () => {
  const t = canvasTex(512, 512, (c) => {
    const r = rng(3);
    for (let y = 0; y < 512; y += 32) {
      for (let x = -(y % 64) * 2; x < 512; x += 256) {
        c.fillStyle = `hsl(30, 35%, ${32 + r() * 12}%)`; c.fillRect(x, y, 254, 30);
        c.fillStyle = 'rgba(0,0,0,.12)';
        for (let k = 0; k < 6; k++) c.fillRect(x, y + r() * 30, 254, 1);
      }
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 4);
  return t;
};

const clockFace = () => canvasTex(256, 256, (c) => {
  c.fillStyle = '#f4f1ea'; c.beginPath(); c.arc(128, 128, 124, 0, 7); c.fill();
  c.strokeStyle = '#222'; c.lineWidth = 8; c.stroke();
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    c.fillStyle = '#222'; c.fillRect(128 + Math.sin(a) * 100 - 4, 128 - Math.cos(a) * 100 - 4, 8, 8);
  }
  c.lineCap = 'round'; c.lineWidth = 10; c.beginPath(); c.moveTo(128, 128); c.lineTo(128 + 50, 128 - 30); c.stroke();
  c.lineWidth = 6; c.beginPath(); c.moveTo(128, 128); c.lineTo(128 - 20, 128 - 85); c.stroke();
});

const whiteboard = () => canvasTex(512, 320, (c) => {
  c.fillStyle = '#f7f7f5'; c.fillRect(0, 0, 512, 320);
  c.strokeStyle = '#2a5bd0'; c.lineWidth = 4;
  c.strokeRect(30, 40, 120, 60); c.strokeRect(200, 40, 120, 60); c.strokeRect(370, 40, 110, 60);
  c.beginPath(); c.moveTo(150, 70); c.lineTo(200, 70); c.moveTo(320, 70); c.lineTo(370, 70); c.stroke();
  const notes = ['#f5e663', '#f59fb0', '#8fe0a8', '#8fc6f5'];
  notes.forEach((n, i) => { c.fillStyle = n; c.fillRect(40 + i * 115, 170, 90, 90); });
  c.fillStyle = '#c03030'; c.font = 'bold 26px sans-serif'; c.fillText('SPRINT 12', 30, 150);
});

function box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); parent.add(m);
  return m;
}

function desk(parent: THREE.Object3D, top: THREE.Material, leg: THREE.Material) {
  const g = new THREE.Group();
  box(1.6, 0.04, 0.75, top, 0, 0.74, 0, g);
  for (const [x, z] of [[-0.75, -0.33], [0.75, -0.33], [-0.75, 0.33], [0.75, 0.33]]) box(0.04, 0.72, 0.04, leg, x, 0.36, z, g);
  parent.add(g);
  return g;
}

function monitor(parent: THREE.Object3D, screen: THREE.Texture, frame: THREE.Material) {
  const g = new THREE.Group();
  box(0.62, 0.38, 0.03, frame, 0, 0.3, 0, g);
  const s = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.34), new THREE.MeshBasicMaterial({ map: screen }));
  s.position.set(0, 0.3, 0.016); g.add(s);
  box(0.05, 0.12, 0.05, frame, 0, 0.06, -0.02, g);
  box(0.22, 0.01, 0.16, frame, 0, 0.005, -0.02, g);
  parent.add(g);
  return g;
}

function buildRoom(scene: THREE.Scene) {
  const room = new THREE.Group();
  const std = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
  const wall = std('#d9d4ca'), wood = std('#8a5a3b', { roughness: 0.6 }), metal = std('#30333a', { roughness: 0.4, metalness: 0.5 });
  const dark = std('#1d1f24', { roughness: 0.5 });

  // Floor, ceiling, walls (room 8 x 7 m, 3 m high, viewer near the middle).
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 7), std('#ffffff', { map: woodFloor(), roughness: 0.7 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, -0.5); room.add(floor);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(8, 7), std('#eeeeea'));
  ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 3, -0.5); room.add(ceil);
  const wallAt = (w: number, x: number, z: number, ry: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 3), wall); m.position.set(x, 1.5, z); m.rotation.y = ry; room.add(m); return m;
  };
  wallAt(8, 0, -4, 0);              // front
  wallAt(8, 0, 3, Math.PI);         // back
  wallAt(7, -4, -0.5, Math.PI / 2); // left
  // Right wall with a window hole: 4 pieces around a 2.4 x 1.4 m opening.
  const rw = new THREE.Group(); rw.position.set(4, 0, -0.5); rw.rotation.y = -Math.PI / 2; room.add(rw);
  const piece = (w: number, h: number, x: number, y: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wall); m.position.set(x, y, 0); rw.add(m); };
  piece(7, 0.9, 0, 0.45); piece(7, 0.7, 0, 2.65); piece(2.3, 1.4, -2.35, 1.6); piece(2.3, 1.4, 2.35, 1.6);
  const view = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.4), new THREE.MeshBasicMaterial({ map: windowView() }));
  view.position.set(0, 1.6, -0.3); rw.add(view);
  const frameMat = std('#f2f2f2');
  for (const [w, h, x, y] of [[2.5, 0.06, 0, 0.9], [2.5, 0.06, 0, 2.3], [0.06, 1.4, -1.22, 1.6], [0.06, 1.4, 1.22, 1.6], [0.04, 1.4, 0, 1.6]] as const)
    box(w, h, 0.08, frameMat, x, y, 0, rw);
  box(2.6, 0.04, 0.2, frameMat, 0, 0.88, 0.1, rw);   // sill

  // Ahead: main desk, two screens, keyboard, lamp, chair.
  const d1 = desk(room, wood, metal); d1.position.set(0, 0, -1.3);
  const m1 = monitor(d1, codeScreen(11, 'main.ts'), dark); m1.position.set(-0.34, 0.76, -0.15); m1.rotation.y = 0.18;
  const m2 = monitor(d1, codeScreen(29, 'chat.log'), dark); m2.position.set(0.34, 0.76, -0.15); m2.rotation.y = -0.18;
  box(0.44, 0.02, 0.14, dark, 0, 0.77, 0.18, d1);
  box(0.07, 0.02, 0.11, dark, 0.32, 0.77, 0.2, d1);
  const lampMat = std('#e0b040', { roughness: 0.4 });
  box(0.12, 0.02, 0.12, metal, -0.68, 0.77, 0.0, d1);
  box(0.02, 0.4, 0.02, metal, -0.68, 0.97, 0.0, d1);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.12, 20, 1, true), lampMat);
  shade.position.set(-0.64, 1.18, 0.02); shade.rotation.z = -0.5; d1.add(shade);
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.1, 16), std('#c04848'));
  mug.position.set(0.62, 0.81, 0.1); d1.add(mug);

  // Right: second desk under the window, with a laptop.
  const d2 = desk(room, wood, metal); d2.position.set(3.2, 0, -0.5); d2.rotation.y = -Math.PI / 2;
  box(0.34, 0.015, 0.24, metal, 0, 0.77, 0.08, d2);
  const lid = new THREE.Group(); lid.position.set(0, 0.775, -0.04); lid.rotation.x = -0.3; d2.add(lid);
  box(0.34, 0.22, 0.01, metal, 0, 0.11, 0, lid);
  const ls = new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.19), new THREE.MeshBasicMaterial({ map: codeScreen(5, 'notes.md') }));
  ls.position.set(0, 0.11, 0.006); lid.add(ls);
  box(0.25, 0.3, 0.2, std('#3c6e48'), 0.55, 0.9, -0.1, d2);    // plant box on desk 2

  // Left: bookshelf with books, and a plant.
  const shelf = new THREE.Group(); shelf.position.set(-3.8, 0, -1.0); shelf.rotation.y = Math.PI / 2; room.add(shelf);
  box(1.6, 2.0, 0.04, wood, 0, 1.0, -0.17, shelf);
  for (const x of [-0.8, 0.8]) box(0.04, 2.0, 0.36, wood, x, 1.0, 0, shelf);
  const r = rng(42);
  for (let k = 0; k < 5; k++) {
    const y = 0.02 + k * 0.48;
    box(1.6, 0.03, 0.36, wood, 0, y, 0, shelf);
    if (k === 4) break;
    for (let x = -0.76; x < 0.7;) {
      const w = 0.03 + r() * 0.05, h = 0.22 + r() * 0.16;
      box(w, h, 0.24, std(`hsl(${Math.floor(r() * 360)}, 45%, ${35 + r() * 25}%)`), x + w / 2, y + 0.015 + h / 2, 0.02, shelf);
      x += w + 0.005 + (r() > 0.9 ? 0.12 : 0);
    }
  }
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.4, 20), std('#b06a40'));
  pot.position.set(-3.4, 0.2, 0.6); room.add(pot);
  const leaves = std('#2f7a3a');
  for (let i = 0; i < 7; i++) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), leaves);
    s.position.set(-3.4 + Math.sin(i) * 0.15, 0.6 + i * 0.12, 0.6 + Math.cos(i * 2) * 0.12); s.scale.set(1, 0.7, 1); room.add(s);
  }

  // Up: ceiling light; a wall clock above the screens, to the left (the space above the screens stays free for a panel).
  const panel = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.04, 0.6), new THREE.MeshBasicMaterial({ color: '#fffbe8' }));
  panel.position.set(0, 2.97, -1.0); room.add(panel);
  const clock = new THREE.Mesh(new THREE.CircleGeometry(0.25, 40), new THREE.MeshBasicMaterial({ map: clockFace() }));
  clock.position.set(-1.5, 2.25, -3.98); room.add(clock);

  // Behind: door and whiteboard.
  box(0.95, 2.1, 0.05, std('#6b4a33'), -2.2, 1.05, 2.97, room);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), metal); knob.position.set(-1.85, 1.0, 2.93); room.add(knob);
  const wb = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.1), new THREE.MeshBasicMaterial({ map: whiteboard() }));
  wb.position.set(1.2, 1.6, 2.97); wb.rotation.y = Math.PI; room.add(wb);

  scene.add(room);
  return room;
}

export function createWorld(canvas: HTMLCanvasElement): World {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#202226');
  scene.add(new THREE.HemisphereLight('#fff8ee', '#5a5048', 1.6));
  const sun = new THREE.DirectionalLight('#fff4dd', 1.6); sun.position.set(5, 4, 1); scene.add(sun);
  const lamp = new THREE.PointLight('#ffd890', 2.5, 4, 1.5); lamp.position.set(-0.64, 1.0, -1.3); scene.add(lamp);
  let room: THREE.Object3D = buildRoom(scene);

  const camera = new THREE.PerspectiveCamera(60, 2, 0.05, 50);
  camera.position.copy(EYE);
  camera.rotation.order = 'YXZ';
  let k = 12;
  const cur = { p: 0, y: 0, z: 0 }, tgt = { p: 0, y: 0, z: 0 };

  const resize = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Focal length in pixels from the scale at the centre: k px per degree.
    camera.fov = 2 * Math.atan((h / 2) / (k * 180 / Math.PI)) * 180 / Math.PI;
    camera.updateProjectionMatrix();
  };
  resize();
  const ro = new ResizeObserver(resize); ro.observe(canvas);

  let raf = 0, last = performance.now();
  const tick = () => {
    // Ease to the pose (same speed at any frame rate); take the short way round for yaw.
    const t = performance.now(), a = 1 - Math.exp(-(t - last) / 60);
    last = t;
    const dy = ((tgt.y - cur.y + 540) % 360) - 180;
    cur.y += dy * a; cur.p += (tgt.p - cur.p) * a; cur.z += (tgt.z - cur.z) * a;
    camera.rotation.set(cur.p * Math.PI / 180, -cur.y * Math.PI / 180, -cur.z * Math.PI / 180);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(tick);
  };
  tick();

  return {
    setPose(p, y, z = 0) { tgt.p = p; tgt.y = y; tgt.z = z; },
    setPxPerDeg(v) { k = v; resize(); },
    async loadGlb(url, opts = {}) {
      const gltf = await new GLTFLoader().loadAsync(url);
      scene.remove(room);
      room = gltf.scene;
      if (opts.scale) room.scale.setScalar(opts.scale);
      scene.add(room);
      if (opts.eye) camera.position.set(...opts.eye);
    },
    resize,
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); renderer.dispose(); },
  };
}
