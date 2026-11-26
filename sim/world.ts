// Standalone 3D world page, for an iframe behind a glasses display.
// URL parameters:
//   ppd=12      glasses display pixels per degree (same as the app)
//   dispw=576   CSS pixels that the 576-px glasses display covers on the parent page
//   pose=/dev/pose   URL to poll for the head pose ({x: pitch, y: yaw, z: roll}); 'none' = off
//   glb=URL  glbScale=1  eye=x,y,z   load a glTF/GLB model instead of the procedural room
// The parent page can also send poses and scale with postMessage:
//   {type: 'g2sim-pose', p, y, z}   {type: 'g2sim-scale', dispw}
import { createWorld } from './world3d';

const q = new URLSearchParams(location.search);
const ppd = Number(q.get('ppd')) || 12;
let dispw = Number(q.get('dispw')) || 576;
const canvas = document.getElementById('c') as HTMLCanvasElement;
let world;
try { world = createWorld(canvas); } catch (e) {
  document.getElementById('err')!.textContent = 'No WebGL: ' + e;
  throw e;
}
const w = world;
const scale = () => w.setPxPerDeg(ppd * dispw / 576);
scale();

const glb = q.get('glb');
if (glb) w.loadGlb(glb, { scale: Number(q.get('glbScale')) || 1, eye: q.get('eye')?.split(',').map(Number) as [number, number, number] | undefined })
  .catch((e) => { document.getElementById('err')!.textContent = 'GLB load failed: ' + e; });

let lastMsg = 0;
window.addEventListener('message', (e) => {
  const m = e.data;
  if (m?.type === 'g2sim-pose') { lastMsg = Date.now(); w.setPose(m.p, m.y, m.z || 0); }
  if (m?.type === 'g2sim-scale' && m.dispw) { dispw = m.dispw; scale(); }
});
const poseUrl = q.get('pose') ?? '/dev/pose';
if (poseUrl !== 'none') setInterval(async () => {
  if (Date.now() - lastMsg < 1000) return;   // the parent drives the pose
  try { const s = await (await fetch(poseUrl, { cache: 'no-store' })).json(); w.setPose(s.x, s.y, s.z); } catch { /* no dev server */ }
}, 100);
