// Stable draw pose for the world-pinned panels.
//
// The raw head pose drives the nod / shake detector. The panels are drawn from a separate,
// "held" pose, so a nod does not make them jump around:
//
// 1. Gesture freeze. A fast pitch motion (a nod) or a yaw motion that reverses (a shake)
//    freezes the draw pose at the pose from before the motion. The freeze ends SETTLE_MS after
//    the head is still again. When the head came back near the held pose (a gesture), the
//    panels never moved. When it did not (a real look up or down), they glide to the new pose.
//    A plain fast yaw turn does NOT freeze: sliding for head turns works as before.
// 2. Focus lock with hysteresis. While a chat is focused, head motion inside DEAD_DEG of the
//    lock pose does not move the panels. From DEAD_DEG to RELEASE_DEG the panels follow only
//    the part past DEAD_DEG (a rubber band, no jump). Past RELEASE_DEG the lock lets go.
// 3. Low-pass. The draw pose follows its target with time constant TAU_MS and does not move
//    for changes under MIN_STEP_DEG, so the 5 fps redraw does not jitter.
//
// Values tuned in the browser simulator with the fake head sensor (10 samples/s).
// NOT measured on real G2 glasses: the real IMU noise and rate can need other values.

export type Pose = { p: number; y: number };

export const STABLE = {
  FAST_DEG_S: 45,     // angular speed that starts a motion episode
  YAW_SNAP_DEG_S: 120, // a yaw motion faster than this can be a shake: hold up to CANDIDATE_MS
  CANDIDATE_MS: 500,  // no reversal in this time = a real fast turn, so the panels follow
  STILL_DEG_S: 12,    // below this the head counts as still
  SETTLE_MS: 300,     // still this long = the episode (gesture) ended
  DEAD_DEG: 7,        // focus lock: head motion inside this does not move the panels
  RELEASE_DEG: 15,    // focus lock: past this the lock lets go
  TAU_MS: 120,        // low-pass time constant of the draw pose
  MIN_STEP_DEG: 0.3,  // a smaller change of the draw pose is not drawn (4 px snap = 0.33 deg)
};

const dist = (a: Pose, b: Pose) => Math.hypot(a.p - b.p, a.y - b.y);

export class StablePose {
  /** The pose the panels are drawn from. */
  draw: Pose = { p: 0, y: 0 };
  /** Freeze state: 'free', or 'hold' while a gesture is in progress or settling. */
  state: 'free' | 'hold' = 'free';
  /** Focus lock pose, or null when no chat is locked. */
  lock: Pose | null = null;
  private lockId = '';
  private lockWait = false;   // a chat is focused; lock when the head is still
  private hold: Pose = { p: 0, y: 0 };
  private prev: { s: Pose; t: number } | null = null;
  private last: Pose = { p: 0, y: 0 };      // the latest raw pose
  private before: Pose = { p: 0, y: 0 };    // the raw pose before the current fast motion
  private episode = false;
  private candUntil = 0;
  private candUsed = false;     // > 0: a fast yaw motion is held until this time, as a possible shake
  private yawSign = 0;
  private stillSince = 0;
  private drawAt = 0;
  private started = false;

  private cfg: typeof STABLE;
  constructor(cfg = STABLE) { this.cfg = cfg; }

  /** Feed one raw head sample. t in ms. */
  sample(s: Pose, t: number) {
    if (!this.started) { this.started = true; this.draw = { ...s }; this.hold = { ...s }; this.before = { ...s }; }
    const c = this.cfg;
    let vp = 0, vy = 0;
    if (this.prev) {
      const dt = Math.max(1, t - this.prev.t) / 1000;
      vp = (s.p - this.prev.s.p) / dt; vy = (s.y - this.prev.s.y) / dt;
    }
    const speed = Math.hypot(vp, vy);
    if (speed >= c.FAST_DEG_S) {
      if (!this.episode) {
        this.episode = true; this.yawSign = 0; this.candUsed = false;
        this.before = this.prev ? { ...this.prev.s } : { ...s };
      }
      this.stillSince = 0;
      // Nod: the pitch part dominates. Freeze at once, at the pose before the motion.
      const pitchy = Math.abs(vp) > Math.abs(vy);
      // Shake: a fast yaw motion that reverses its direction inside the episode.
      let reversed = false;
      if (!pitchy) {
        const sg = Math.sign(vy);
        if (this.yawSign && sg && sg !== this.yawSign) reversed = true;
        if (!this.yawSign) this.yawSign = sg;
      }
      if (reversed) this.candUntil = 0;   // a real shake: hold until the head is still
      const cand = !pitchy && !reversed && Math.abs(vy) >= c.YAW_SNAP_DEG_S && this.state !== 'hold' && !this.candUsed;
      if (cand) { this.candUntil = t + c.CANDIDATE_MS; this.candUsed = true; }   // once per motion
      if ((pitchy || reversed || cand) && this.state !== 'hold') {
        this.state = 'hold';
        // The panels stay where they were drawn before the motion started.
        this.hold = this.lock && dist(this.before, this.lock) < c.RELEASE_DEG ? { ...this.draw } : { ...this.before };
        this.draw = { ...this.hold };
      }
    }
    // A fast yaw motion with no reversal in CANDIDATE_MS is a real turn: follow the head.
    if (this.candUntil && t >= this.candUntil) { this.candUntil = 0; this.state = 'free'; }
    if (speed >= c.FAST_DEG_S) { /* handled above */ } else if (speed < c.STILL_DEG_S || !this.prev) {
      if (!this.stillSince) this.stillSince = t;
      if (this.episode && t - this.stillSince >= c.SETTLE_MS) {
        this.episode = false; this.yawSign = 0; this.candUntil = 0;
        if (this.state === 'hold') {
          this.state = 'free';
          // Came back near the held pose: it was a gesture, so nothing moves.
          // Did not come back: a real look, so the draw pose glides there (low-pass).
          if (dist(s, this.hold) < c.DEAD_DEG && !this.lock) this.draw = { ...this.hold };
        }
      }
    } else this.stillSince = 0;
    // Set the focus lock only when the head is still, so a turn toward a chat ends on target.
    if (this.lockWait && !this.episode && this.prev && speed < c.STILL_DEG_S) { this.lockWait = false; this.lock = { ...s }; }
    this.prev = { s: { ...s }, t };
    this.last = { ...s };
  }

  /** Jump to a pose with no glide (after a re-centre). */
  reset(s: Pose) {
    this.draw = { ...s }; this.hold = { ...s }; this.before = { ...s }; this.last = { ...s };
    this.prev = null; this.lock = this.lock ? { ...s } : null; this.state = 'free'; this.episode = false; this.candUntil = 0;
  }

  /** Tell which chat is focused ('' = none). A new focus sets the lock at the current draw pose. */
  focus(id: string) {
    if (id === this.lockId) return;
    this.lockId = id;
    this.lock = null;
    this.lockWait = !!id;
  }

  /** The pose the panels should follow now (before the low-pass). */
  target(): Pose {
    if (this.state === 'hold') return this.hold;
    const h = this.last;
    if (!this.lock) return h;
    const d = dist(h, this.lock);
    if (d > this.cfg.RELEASE_DEG) { this.lock = null; return h; }   // released: follow the head
    if (d <= this.cfg.DEAD_DEG) return this.lock;
    // Rubber band: follow only the part past the dead zone.
    const k = (d - this.cfg.DEAD_DEG) / d;
    return { p: this.lock.p + (h.p - this.lock.p) * k, y: this.lock.y + (h.y - this.lock.y) * k };
  }

  /** Advance the draw pose toward the target. Call once per redraw. t in ms. */
  update(t: number): Pose {
    const tg = this.target();
    const dt = this.drawAt ? Math.max(0, t - this.drawAt) : 1e9;
    this.drawAt = t;
    if (this.state === 'hold') { this.draw = { ...tg }; return this.draw; }
    if (dist(tg, this.draw) < this.cfg.MIN_STEP_DEG) return this.draw;   // a tremor: no redraw
    const a = 1 - Math.exp(-dt / this.cfg.TAU_MS);
    const n = { p: this.draw.p + (tg.p - this.draw.p) * a, y: this.draw.y + (tg.y - this.draw.y) * a };
    // Snap the last small step, and skip changes too small to see.
    if (dist(n, tg) < this.cfg.MIN_STEP_DEG) { this.draw = { ...tg }; return this.draw; }
    if (dist(n, this.draw) >= this.cfg.MIN_STEP_DEG) this.draw = n;
    return this.draw;
  }
}
