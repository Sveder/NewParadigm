// Desk cat: a small 2D ASCII cat pinned near the floor. It sleeps until you look at it 3 times,
// then it looks at you. Nod = pet (it purrs). Shake = it walks off and sleeps in a new spot.
// Pure state machine: no DOM, no bridge. main.ts calls look() / nod() / shake() / tick() and
// draws frame(). The time is passed in, so tests can drive it.
//
// The G2 font is proportional (not monospace). The art uses few leading spaces and keeps the
// face lines symmetric, so a narrow space does not bend the cat much.

export type CatState = 'sleep' | 'waking' | 'awake' | 'purr' | 'leaving';

export const CAT_ID = 'cat:desk';
export const CAT_PITCH = -22;            // near the floor: look down to see it
export const LOOKS_TO_WAKE = 3;
const LOOK_WINDOW_MS = 60000;            // the 3 looks must fall inside 1 minute
const WAKING_MS = 1800;
const AWAKE_MS = 45000;                  // no look for this long: back to sleep
const PURR_MS = 5000;
export const LEAVING_MS = 2400;
const FRAME_MS = 600;                    // art frame period (sleep breathing, blink, hearts)

// ---------- art (5 rows each; the 6th row is the hint) ----------
const BED = ' (__)(__)____)~';
const SLEEP = [
  ['          z', '   /\\_/\\', '  ( -.- )___', '  (  u  )    \\', BED],
  ['        z Z', '   /\\_/\\', '  ( -.- )____', '  (  u  )     \\', BED],
  ['      Z  z', '   /\\_/\\', '  ( -.- )___', '  (  u  )    \\', BED],
];
const WAKING = [
  ['      ?', '   /\\_/\\', '  ( -.o )___', '  (  u  )    \\', BED],
  ['      !', '   /\\_/\\', '  ( o.o )___', '  (  ^  )    \\', BED],
];
const AWAKE = [
  ['   /\\_/\\', '= ( o.o ) =', '    > ^ <', '   /|   |\\', '  (_|   |_)~'],
  ['   /\\_/\\', '= ( o.o ) =', '    > ^ <', '   /|   |\\', '  (_|   |_) ~'],
  ['   /\\_/\\', '= ( -.- ) =', '    > ^ <', '   /|   |\\', '  (_|   |_)~'],   // blink
  ['   /\\_/\\', '= ( o.o ) =', '    > ^ <', '   /|   |\\', '  (_|   |_)  ~'],
];
const PURR = [
  ['   /\\_/\\   <3', '= ( ^.^ ) =', '    > w <', '   /|   |\\', '  (_|   |_)~'],
  ['   /\\_/\\     <3', '= ( ^.^ ) =  <3', '    > w <', '   /|   |\\', '  (_|   |_) ~'],
  ['   /\\_/\\  <3 <3', '= ( ^.^ ) =', '    > w <', '   /|   |\\', '  (_|   |_)~'],
];
// Walking away to the right: the cat turns, and the lines move right by 2 spaces a frame.
const WALK = [
  ['   /\\_/\\', '  ( o.o)_______', '   (  _______  )~', '    ||       ||', ''],
  ['   /\\_/\\', '  ( o.o)_______', '   (  _______  )~', '    //       //', ''],
];

export type CatHint = { text: string };

export class DeskCat {
  state: CatState = 'sleep';
  private since = 0;           // when the state began
  private looks: number[] = [];
  private lastLook = 0;
  yaw: number;
  pitch: number;
  constructor(yaw = 0, pitch = CAT_PITCH) { this.yaw = yaw; this.pitch = pitch; }

  private go(s: CatState, now: number) { this.state = s; this.since = now; }

  /** The gaze entered the cat zone. Returns true when this look woke the cat. */
  look(now: number): boolean {
    this.lastLook = now;
    if (this.state !== 'sleep') return false;
    this.looks = this.looks.filter((t) => now - t < LOOK_WINDOW_MS);
    this.looks.push(now);
    if (this.looks.length >= LOOKS_TO_WAKE) { this.looks = []; this.go('waking', now); return true; }
    return false;
  }

  /** Looks counted so far toward waking (0..2). */
  lookCount(now: number) { return this.looks.filter((t) => now - t < LOOK_WINDOW_MS).length; }

  /** Nod while looking at the cat = pet. Only an awake cat purrs. */
  nod(now: number) {
    if (this.state === 'awake' || this.state === 'purr') { this.go('purr', now); this.lastLook = now; return true; }
    return false;
  }

  /** Shake while looking at the cat = shoo. An awake cat walks off. */
  shake(now: number) {
    if (this.state === 'awake' || this.state === 'purr' || this.state === 'waking') { this.go('leaving', now); return true; }
    return false;
  }

  /** Advance timed changes. Returns 'moved' when the cat finished leaving (the caller picks a new spot). */
  tick(now: number, looking: boolean): 'moved' | '' {
    if (looking) this.lastLook = now;
    const t = now - this.since;
    if (this.state === 'waking' && t >= WAKING_MS) this.go('awake', now);
    else if (this.state === 'purr' && t >= PURR_MS) this.go('awake', now);
    else if (this.state === 'awake' && now - this.lastLook >= AWAKE_MS) this.go('sleep', now);
    else if (this.state === 'leaving' && t >= LEAVING_MS) { this.go('sleep', now); this.looks = []; return 'moved'; }
    return '';
  }

  /** The panel text: 5 art rows, plus one hint row when looking. */
  frame(now: number, looking: boolean): string {
    const t = now - this.since, i = Math.floor(now / FRAME_MS);
    let art: string[];
    let hint = '';
    switch (this.state) {
      case 'sleep': art = SLEEP[i % SLEEP.length]; hint = `Look ${LOOKS_TO_WAKE}x to wake (${this.lookCount(now)}/${LOOKS_TO_WAKE})`; break;
      case 'waking': art = WAKING[t < WAKING_MS / 2 ? 0 : 1]; break;
      case 'awake': art = AWAKE[i % AWAKE.length]; hint = 'Nod = pet, shake = shoo'; break;
      case 'purr': art = PURR[i % PURR.length]; hint = 'purr... purr...'; break;
      case 'leaving': {
        const step = Math.min(5, Math.floor(t / (LEAVING_MS / 6)));
        const pad = ' '.repeat(step * 2);
        art = WALK[step % 2].map((l) => (l ? pad + l : l));
        hint = 'The cat walks off.';
        break;
      }
    }
    return art.join('\n') + ((looking || this.state === 'purr') && hint ? '\n' + hint : '');
  }
}

/** A new yaw for the cat after it leaves: 70-110 degrees away, and at least 25 degrees from
 *  every other anchor. rnd is injectable for tests. */
export function newCatYaw(oldYaw: number, others: number[], rnd = Math.random): number {
  const wrap = (d: number) => ((d + 540) % 360) - 180;
  for (let k = 0; k < 20; k++) {
    const y = Math.round(wrap(oldYaw + (rnd() < 0.5 ? -1 : 1) * (70 + rnd() * 40)));
    if (others.every((o) => Math.abs(wrap(y - o)) >= 25)) return y;
  }
  return Math.round(wrap(oldYaw + 180));
}
