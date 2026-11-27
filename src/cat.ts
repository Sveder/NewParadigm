// Desk cat: a small 2D ASCII cat pinned near the floor. It sleeps until you look at it 3 times,
// then it looks at you. While you look at it, it looks around the room and turns to you
// once in a while (an asleep cat peeks at you with one eye). Nod = pet (it purrs). Shake = it walks off and sleeps in a new spot.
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
// Awake and not looking at you: the cat looks around the room (left, right, up).
const AWAY = [
  ['   /\\_/\\', '= ( <.< ) =', '    > ^ <', '   /|   |\\', '  (_|   |_)~'],
  ['   /\\_/\\', '= ( <.< ) =', '    > ^ <', '   /|   |\\', '  (_|   |_) ~'],
  ['   /\\_/\\', '= ( -.- ) =', '    > ^ <', '   /|   |\\', '  (_|   |_)~'],   // blink
  ['   /\\_/\\', '= ( >.> ) =', '    > ^ <', '   /|   |\\', '  (_|   |_)  ~'],
  ['   /\\_/\\', '= ( >.> ) =', '    > ^ <', '   /|   |\\', '  (_|   |_) ~'],
  ['   /\\_/\\', "= ( '.' ) =", '    > ^ <', '   /|   |\\', '  (_|   |_)~'],   // looks up
];
// The cat turns to you: wide eyes, ears up.
const AT_YOU = [
  ['   /\\_/\\   !', '= ( O.O ) =', '    > ^ <', '   /|   |\\', '  (_|   |_)~'],
  ['   /\\_/\\', '= ( O.O ) =', '    > ^ <', '   /|   |\\', '  (_|   |_)~'],
];
// Asleep, but it opens one eye to check on you.
const PEEK = ['          z', '   /\\_/\\', '  ( -.o )___', '  (  u  )    \\', ' (__)(__)____)~'];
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


// ---------- the dog (side view, 7 rows; Michael 27/11: "a side view looks better") ----------
export type Species = 'cat' | 'dog';
type ArtSet = { sleep: string[][]; peek: string[]; waking: string[][]; awake: string[][]; away: string[][];
  atYou: string[][]; purr: string[][]; walk: string[][]; walkStep: number };
const D_LEGS = ' (_/   (_/  (_/', D_LEGS2 = '  \\_)   \\_)  \\_)';
const dogStand = (eye = '@', top = '', tail = '~', tongue = ' ', nose = 'O', legs = D_LEGS) => [top,
  '         / \\__',
  '        (    ' + eye + '\\___',
  '  ' + tail + '_____/         ' + nose,
  '   /    /   (_____/',
  '  /|___|_____/ ' + tongue,
  legs];
const dogLie = (eye = '-', top = '            z Z') => [top, '',
  '             / \\__',
  '            (    ' + eye + '\\___',
  '  ~_________/        O',
  ' (___________(_____/',
  '   (__)(__)    (__)'];
const DOG: ArtSet = {
  sleep: [dogLie('-', '             z'), dogLie('-', '            z Z'), dogLie('-', '           Z  z')],
  peek: dogLie('o', '              z'),
  waking: [dogLie('o', '               ?'), dogStand('@', '              !')],
  awake: [dogStand(), dogStand('@', '', '~ '), dogStand('-'), dogStand('@', '', ' ~')],
  // Looking around: sniffs the air, blinks, turns an ear.
  away: [dogStand(), dogStand('@', '', '~', ' ', 'o'), dogStand('-'), dogStand('@', '', '~', ' ', 'o'),
         dogStand('@', '              ?'), dogStand()],
  atYou: [dogStand('O', '              !'), dogStand('O')],
  purr: [dogStand('^', '     <3      <3', '\\', 'U'), dogStand('^', '        <3', '/', 'U'),
         dogStand('^', '   <3     <3', '\\', 'U')],
  // Walking away to the right: the legs move and the lines shift right a little each frame.
  walk: [dogStand('@', '', '~', ' ', 'O', D_LEGS), dogStand('@', '', '~', ' ', 'O', D_LEGS2)],
  walkStep: 1,
};
const CAT: ArtSet = { sleep: SLEEP, peek: PEEK, waking: WAKING, awake: AWAKE, away: AWAY, atYou: AT_YOU, purr: PURR, walk: WALK, walkStep: 2 };
const ARTS: Record<Species, ArtSet> = { cat: CAT, dog: DOG };
const NAMES: Record<Species, { pet: string; purr: string }> = {
  cat: { pet: 'cat', purr: 'purr... purr...' },
  dog: { pet: 'dog', purr: 'wag wag wag...' },
};

export type CatHint = { text: string };

const NOTICE_MS = 1300;   // when your gaze arrives, the cat looks at you this long
const GAZE_MS = 1500;     // a later look at you lasts this long
const PEEK_MS = 900;      // a sleeping cat keeps one eye open this long

/** Small stable hash, so the gaps between glances vary but stay the same for a given time. */
function jitter(n: number): number { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); }

/** Is the cat looking at you now? Once at the start of your look, then every 4-7 s for 1.5 s. */
export function gazeAtYou(sinceLook: number): boolean {
  if (sinceLook < NOTICE_MS) return true;
  let t = NOTICE_MS, k = 0;
  while (t <= sinceLook) {
    const gap = 4000 + jitter(k++) * 3000;
    if (sinceLook < t + gap) return false;
    t += gap;
    if (sinceLook < t + GAZE_MS) return true;
    t += GAZE_MS;
  }
  return false;
}

/** A sleeping cat that you look at peeks at you about every 5 s. */
export function peekAtYou(sinceLook: number): boolean {
  if (sinceLook < 2500) return false;
  return (sinceLook - 2500) % 5000 < PEEK_MS;
}

export class DeskCat {
  state: CatState = 'sleep';
  private since = 0;           // when the state began
  private looks: number[] = [];
  private lastLook = 0;
  private lookSince = -1;     // when your current look at the cat began (-1 = not looking)
  yaw: number;
  pitch: number;
  species: Species;
  constructor(yaw = 0, pitch = CAT_PITCH, species: Species = 'cat') { this.yaw = yaw; this.pitch = pitch; this.species = species; }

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
    this.trackLook(now, looking);
    if (looking) this.lastLook = now;
    const t = now - this.since;
    if (this.state === 'waking' && t >= WAKING_MS) this.go('awake', now);
    else if (this.state === 'purr' && t >= PURR_MS) this.go('awake', now);
    else if (this.state === 'awake' && now - this.lastLook >= AWAKE_MS) this.go('sleep', now);
    else if (this.state === 'leaving' && t >= LEAVING_MS) { this.go('sleep', now); this.looks = []; return 'moved'; }
    return '';
  }

  private trackLook(now: number, looking: boolean) {
    if (!looking) this.lookSince = -1;
    else if (this.lookSince < 0) this.lookSince = now;
  }

  /** True when the frame shows the cat looking at you (for tests and logs). */
  watching(now: number, looking: boolean): boolean {
    this.trackLook(now, looking);
    if (!looking) return false;
    const since = now - this.lookSince;
    if (this.state === 'awake') return gazeAtYou(since);
    if (this.state === 'sleep') return peekAtYou(since);
    return false;
  }

  /** The panel text: 5 art rows, plus one hint row when looking. */
  frame(now: number, looking: boolean): string {
    const watch = this.watching(now, looking);
    const t = now - this.since, i = Math.floor(now / FRAME_MS);
    let art: string[];
    let hint = '';
    const A = ARTS[this.species], N = NAMES[this.species];
    switch (this.state) {
      case 'sleep': art = watch ? A.peek : A.sleep[i % A.sleep.length]; hint = `Look ${LOOKS_TO_WAKE}x to wake (${this.lookCount(now)}/${LOOKS_TO_WAKE})`; break;
      case 'waking': art = A.waking[t < WAKING_MS / 2 ? 0 : 1]; break;
      case 'awake': art = watch ? A.atYou[i % A.atYou.length] : looking ? A.away[i % A.away.length] : A.awake[i % A.awake.length]; hint = 'Nod = pet, shake = shoo'; break;
      case 'purr': art = A.purr[i % A.purr.length]; hint = N.purr; break;
      case 'leaving': {
        const step = Math.min(5, Math.floor(t / (LEAVING_MS / 6)));
        const pad = ' '.repeat(step * A.walkStep);
        art = A.walk[step % 2].map((l) => (l ? pad + l : l));
        hint = `The ${N.pet} walks off.`;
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
