// Unit test for the stable draw pose (gesture freeze, focus lock, low-pass).
// Run: node tools/test-stable.ts  (Node 24 strips the types)
import assert from 'node:assert/strict';
import { StablePose, STABLE, type Pose } from '../src/stable.ts';

const S = 100;   // the fake head sensor sends a sample every 100 ms
/** The fake sensor nod / shake: amp * sin, 2 cycles in 12 samples. */
const wave = (base: Pose, axis: 'p' | 'y', amp: number) =>
  Array.from({ length: 12 }, (_, i) => ({ ...base, [axis]: base[axis] + amp * Math.sin((i / 12) * 4 * Math.PI) }));

/** Feed samples and redraw at 5 fps; return the draw poses seen. */
function run(sp: StablePose, samples: Pose[], t0: number) {
  const out: Pose[] = [];
  let t = t0;
  for (const s of samples) { t += S; sp.sample(s, t); if ((t / S) % 2 === 0) out.push({ ...sp.update(t) }); }
  return { out, t };
}
const still = (s: Pose, n: number) => Array.from({ length: n }, () => ({ ...s }));
const maxDev = (out: Pose[], ref: Pose) => Math.max(...out.map((o) => Math.hypot(o.p - ref.p, o.y - ref.y)));

// 1. A nod with no focus: the draw pose does not move (the raw pitch swings 25 degrees).
{
  const sp = new StablePose(); const b = { p: 0, y: 10 };
  let r = run(sp, still(b, 10), 0);
  r = run(sp, [...wave(b, 'p', 25), ...still(b, 8)], r.t);
  assert.ok(maxDev(r.out, b) < 0.01, 'nod: panels hold still, dev ' + maxDev(r.out, b));
  assert.equal(sp.state, 'free', 'nod: the hold ends after the settle time');
}
// 2. A shake: the panels do not move at all (the fast first swing is held, the reversal confirms).
{
  const sp = new StablePose(); const b = { p: 5, y: 0 };
  let r = run(sp, still(b, 10), 0);
  const w = run(sp, wave(b, 'y', 30), r.t);
  assert.equal(sp.state, 'hold', 'shake: frozen during the shake');
  r = run(sp, still(b, 8), w.t);
  assert.ok(maxDev([...w.out, ...r.out], b) < 0.01, 'shake: panels hold still, dev ' + maxDev([...w.out, ...r.out], b));
  assert.equal(sp.state, 'free');
}
// 3. A fast yaw turn (fake "Turn right": a 20 degree step, 200 deg/s) is held for at most
//    CANDIDATE_MS (500 ms) as a possible shake, then the panels slide there.
{
  const sp = new StablePose(); const b = { p: 0, y: 0 };
  let r = run(sp, still(b, 10), 0);
  r = run(sp, still({ p: 0, y: 20 }, 1), r.t);
  assert.equal(sp.state, 'hold', 'fast turn: held as a possible shake');
  r = run(sp, still({ p: 0, y: 20 }, 7), r.t);
  assert.equal(sp.state, 'free', 'fast turn: no reversal, so no freeze');
  assert.ok(r.out[r.out.length - 1].y > 15, 'fast turn: the panels slide after the hold, y ' + r.out[r.out.length - 1].y);
  r = run(sp, still({ p: 0, y: 20 }, 4), r.t);
  assert.ok(Math.abs(r.out[r.out.length - 1].y - 20) < 0.01, 'turn: arrives');
}
// 4. A slow mouse-look turn (30 degrees/s) follows the head with only the low-pass lag.
{
  const sp = new StablePose();
  let r = run(sp, still({ p: 0, y: 0 }, 5), 0);
  r = run(sp, Array.from({ length: 20 }, (_, i) => ({ p: 0, y: (i + 1) * 3 })), r.t);
  const last = r.out[r.out.length - 1];
  assert.ok(Math.abs(last.y - 60) < 6, 'slow turn: follows, y ' + last.y);
}
// 5. A real look up (fast pitch step that does not come back): held, then glides there.
{
  const sp = new StablePose(); const b = { p: 0, y: 0 };
  let r = run(sp, still(b, 10), 0);
  r = run(sp, still({ p: 15, y: 0 }, 2), r.t);
  assert.equal(sp.state, 'hold'); assert.ok(maxDev(r.out, b) < 0.01, 'look up: held at first');
  r = run(sp, still({ p: 15, y: 0 }, 10), r.t);
  assert.equal(sp.state, 'free');
  assert.ok(Math.abs(r.out[r.out.length - 1].p - 15) < 0.01, 'look up: arrives after the settle time');
}
// 6. Focus lock: small head motions (< DEAD_DEG) do not move the focused panel.
{
  const sp = new StablePose(); const b = { p: 0, y: 30 };
  let r = run(sp, still(b, 10), 0);
  sp.focus('family');
  r = run(sp, still(b, 2), r.t);
  assert.deepEqual(sp.lock, b, 'lock: set when the head is still');
  // Slow drift of 5 degrees, below the fast threshold.
  r = run(sp, Array.from({ length: 10 }, (_, i) => ({ p: 0, y: 30 + (i + 1) * 0.5 })), r.t);
  assert.ok(maxDev(r.out, b) < 0.01, 'lock: dead zone holds, dev ' + maxDev(r.out, b));
  // 10 degrees: rubber band, the panel follows only the part past the dead zone (3 degrees).
  r = run(sp, still({ p: 0, y: 40 }, 10), r.t);
  const rb = r.out[r.out.length - 1].y;
  assert.ok(Math.abs(rb - (30 + 10 - STABLE.DEAD_DEG)) < 0.05, 'lock: rubber band, y ' + rb);
  assert.ok(sp.lock, 'lock: still locked at 10 degrees');
  // Past RELEASE_DEG: the lock lets go and the panel follows the head.
  r = run(sp, Array.from({ length: 10 }, (_, i) => ({ p: 0, y: 40 + (i + 1) * 1 })), r.t);
  r = run(sp, still({ p: 0, y: 50 }, 6), r.t);
  assert.equal(sp.lock, null, 'lock: released past ' + STABLE.RELEASE_DEG);
  assert.ok(Math.abs(r.out[r.out.length - 1].y - 50) < 0.01, 'lock: follows the head after the release');
}
// 7. A nod on a focused panel: nothing moves, before or after.
{
  const sp = new StablePose(); const b = { p: 2, y: -30 };
  let r = run(sp, still(b, 10), 0);
  sp.focus('work'); r = run(sp, still(b, 2), r.t);
  r = run(sp, [...wave(b, 'p', 25), ...still({ p: 4, y: -31 }, 8)], r.t);
  assert.ok(maxDev(r.out, b) < 0.01, 'nod on focus: steady, dev ' + maxDev(r.out, b));
}
// 8. Low-pass: a 0.2 degree tremor does not change the draw pose.
{
  const sp = new StablePose(); const b = { p: 0, y: 0 };
  let r = run(sp, still(b, 6), 0);
  r = run(sp, Array.from({ length: 20 }, (_, i) => ({ p: (i % 2) * 0.2, y: (i % 3) * 0.1 })), r.t);
  assert.ok(new Set(r.out.map((o) => `${o.p},${o.y}`)).size === 1, 'tremor: no redraw');
}
// 9. A long fast yaw turn (150 deg/s for 1 s) is held once, then follows to the end.
{
  const sp = new StablePose();
  let r = run(sp, still({ p: 0, y: 0 }, 6), 0);
  r = run(sp, Array.from({ length: 10 }, (_, i) => ({ p: 0, y: (i + 1) * 15 })), r.t);
  assert.equal(sp.state, 'free', 'long fast turn: not held again');
  assert.ok(r.out[r.out.length - 1].y > 120, 'long fast turn: follows, y ' + r.out[r.out.length - 1].y);
}
console.log('test-stable: 9 groups ok');
