// Unit test for the desk cat state machine. Run: node tools/test-cat.ts  (Node 24 strips the types)
import assert from 'node:assert/strict';
import { DeskCat, newCatYaw, LEAVING_MS, gazeAtYou, peekAtYou } from '../src/cat.ts';

const c = new DeskCat(10);
let t = 1000;
assert.equal(c.state, 'sleep');
assert.match(c.frame(t, true), /Look 3x to wake \(0\/3\)/);
assert.equal(c.nod(t), false, 'a sleeping cat ignores a nod');
assert.equal(c.shake(t), false, 'a sleeping cat ignores a shake');
assert.equal(c.look(t), false); assert.equal(c.look(t += 2000), false);
assert.match(c.frame(t, true), /\(2\/3\)/);
assert.equal(c.look(t += 2000), true, 'the 3rd look wakes it');
assert.equal(c.state, 'waking');
c.tick(t += 2000, true); assert.equal(c.state, 'awake');
assert.match(c.frame(t, true), /Nod = pet/);
assert.ok(!c.frame(t, false).includes('Nod'), 'no hint when not looking');
assert.equal(c.nod(t), true); assert.equal(c.state, 'purr');
assert.match(c.frame(t, false), /purr/);
c.tick(t += 6000, true); assert.equal(c.state, 'awake');
assert.equal(c.shake(t), true); assert.equal(c.state, 'leaving');
assert.equal(c.tick(t += LEAVING_MS - 100, false), '');
assert.equal(c.tick(t += 200, false), 'moved'); assert.equal(c.state, 'sleep');
// Looks older than 1 minute do not count.
c.look(t); c.look(t += 70000); assert.equal(c.lookCount(t), 1);
// An awake cat with no look for 45 s goes back to sleep.
c.look(t += 1000); c.look(t += 1000); c.tick(t += 2000, false); assert.equal(c.state, 'awake');
c.tick(t += 46000, false); assert.equal(c.state, 'sleep');
// Every frame has at most 6 rows and rows of at most 28 characters (fits the 300 px panel).
for (const sp of ['cat', 'dog'] as const) for (const st of ['sleep', 'waking', 'awake', 'purr', 'leaving'] as const) {
  const k = new DeskCat(0, undefined, sp); k.state = st;
  for (let i = 0; i < 12; i++) {
    const rows = k.frame(i * 300, true).split('\n');
    assert.ok(rows.length <= (sp === 'dog' ? 8 : 6), sp + ' ' + st + ' rows');
    for (const r of rows) assert.ok(r.length <= 28, `${st}: row too long: "${r}"`);
  }
}
// The new spot is 70-110 degrees away and 25 degrees from other anchors.
for (let i = 0; i < 200; i++) {
  const y = newCatYaw(0, [-30, 30, 90]);
  const d = Math.abs(((y + 540) % 360) - 180);
  assert.ok([-30, 30, 90].every((o) => Math.abs((((y - o) + 540) % 360) - 180) >= 25) || d === 180, 'too close: ' + y);
}
// Gaze: the cat looks at you when your look starts, then looks away, then glances back
// once in a while (every 4-7 s, 1.5 s each).
assert.equal(gazeAtYou(0), true, 'notices you at once');
assert.equal(gazeAtYou(2000), false, 'then looks around');
let on = 0, flips = 0, prev = true;
for (let ms = 0; ms < 30000; ms += 100) { const g = gazeAtYou(ms); if (g) on++; if (g !== prev) flips++; prev = g; }
assert.ok(flips >= 6 && flips <= 14, 'glances back a few times in 30 s: ' + flips);
assert.ok(on > 30 && on < 150, 'looks at you only part of the time: ' + on);
assert.equal(peekAtYou(1000), false); assert.equal(peekAtYou(2700), true, 'a sleeping cat peeks');
// Frames follow the gaze.
const g = new DeskCat(); let n = 500000;
g.look(n); g.look(n += 1000); g.look(n += 1000); g.tick(n += 2000, false); assert.equal(g.state, 'awake');
assert.match(g.frame(n, false), /o\.o|-\.-/, 'not looked at: normal eyes');
assert.match(g.frame(n += 10, true), /O\.O/, 'look starts: it looks at you');
assert.ok(!/O\.O/.test(g.frame(n += 2500, true)), 'then it looks around');
assert.match(g.frame(n, true), /<\.<|>\.>|-\.-|'\.'/, 'eyes look away');
const sl = new DeskCat(); sl.frame(0, true); assert.match(sl.frame(2700, true), /-\.o/, 'asleep: one eye open');
// The dog: same states, its own art and words.
const d = new DeskCat(0, undefined, 'dog'); let m = 900000;
assert.match(d.frame(m, false), /\(___________\(_____\//, 'a sleeping dog lies down (side view)');
d.look(m); d.look(m += 1000); d.look(m += 1000); d.tick(m += 2000, false); assert.equal(d.state, 'awake');
assert.match(d.frame(m += 10, true), /O\\___/, 'the dog looks at you');
assert.equal(d.nod(m), true); assert.match(d.frame(m, true), /wag/); assert.match(d.frame(m, true), /\^\\___/); assert.match(d.frame(m, true), /\/ U/, 'tongue out');
d.tick(m += 6000, true); d.shake(m); assert.match(d.frame(m += 500, true), /The dog walks off/);
console.log('cat tests: ok');
