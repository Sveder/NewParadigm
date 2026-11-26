// Dev: hold a fake head pose for the app in the simulator.
// node tools/pose.mjs <pitch> <yaw> [seconds]   |   node tools/pose.mjs nod|shake
const base = process.env.NP_BASE || 'http://127.0.0.1:5174';
const [a, b, c] = process.argv.slice(2);
const post = (o) => fetch(base + '/dev/pose', { method: 'POST', body: JSON.stringify(o) });
if (a === 'nod' || a === 'shake') await post({ act: a });
else {
  const end = Date.now() + (+c || 1.5) * 1000;
  while (Date.now() < end) { await post({ x: +a, y: +b, z: 0 }); await new Promise((r) => setTimeout(r, 200)); }
}
