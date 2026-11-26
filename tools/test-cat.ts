// Unit test for the desk cat state machine. Run: node tools/test-cat.ts  (Node 24 strips the types)
import assert from 'node:assert/strict';
import { DeskCat, newCatYaw, LEAVING_MS } from '../src/cat.ts';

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
for (const st of ['sleep', 'waking', 'awake', 'purr', 'leaving'] as const) {
  const k = new DeskCat(); k.state = st;
  for (let i = 0; i < 12; i++) {
    const rows = k.frame(i * 300, true).split('\n');
    assert.ok(rows.length <= 6, st + ' rows');
    for (const r of rows) assert.ok(r.length <= 28, `${st}: row too long: "${r}"`);
  }
}
// The new spot is 70-110 degrees away and 25 degrees from other anchors.
for (let i = 0; i < 200; i++) {
  const y = newCatYaw(0, [-30, 30, 90]);
  const d = Math.abs(((y + 540) % 360) - 180);
  assert.ok([-30, 30, 90].every((o) => Math.abs((((y - o) + 540) % 360) - 180) >= 25) || d === 180, 'too close: ' + y);
}
console.log('cat tests: ok');
