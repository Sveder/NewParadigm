// Fake head sensor for the simulator, which sends no IMU data.
// Assumption (not verified on real glasses): x = pitch (nod), y = yaw (turn), z = roll, in degrees.
export type ImuSample = { x: number; y: number; z: number };

export function startFakeImu(panel: HTMLElement, onSample: (s: ImuSample) => void) {
  const base = { x: 0, y: 0, z: 0 };
  let pattern: ImuSample[] = [];

  panel.innerHTML = `
    <h2>Fake head sensor (dev)</h2>
    <div class="btns">
      <button data-p="nod">Nod (yes)</button>
      <button data-p="shake">Shake (no)</button>
      <button data-p="up">Look up</button>
      <button data-p="down">Look down</button>
      <button data-p="left">Turn left</button>
      <button data-p="right">Turn right</button>
      <button data-p="centre">Centre</button>
    </div>
    <label>Pitch (x) <input type="range" min="-45" max="45" value="0" data-a="x"> <span data-v="x">0</span></label>
    <label>Yaw (y) <input type="range" min="-90" max="90" value="0" data-a="y"> <span data-v="y">0</span></label>
    <label>Roll (z) <input type="range" min="-45" max="45" value="0" data-a="z"> <span data-v="z">0</span></label>
    <p class="keys">Keys: arrows = look, N = nod, S = shake, C = centre</p>`;

  const sliders = panel.querySelectorAll<HTMLInputElement>('input[type=range]');
  const syncSliders = () => sliders.forEach((s) => {
    const a = s.dataset.a as keyof ImuSample;
    s.value = String(base[a]);
    panel.querySelector(`[data-v=${a}]`)!.textContent = String(Math.round(base[a]));
  });
  sliders.forEach((s) => s.addEventListener('input', () => {
    base[s.dataset.a as keyof ImuSample] = Number(s.value);
    syncSliders();
  }));

  // A nod: pitch down 25 degrees and back, twice, in about 1.2 s at 10 samples a second.
  const wave = (axis: 'x' | 'y', amp: number) => {
    const out: ImuSample[] = [];
    for (let i = 0; i < 12; i++) {
      const s = { ...base };
      s[axis] = base[axis] + amp * Math.sin((i / 12) * 4 * Math.PI);
      out.push(s);
    }
    return out;
  };
  const act = (p: string) => {
    if (p === 'nod') pattern = wave('x', 25);
    else if (p === 'shake') pattern = wave('y', 30);
    else if (p === 'up') base.x = Math.min(45, base.x + 15);
    else if (p === 'down') base.x = Math.max(-45, base.x - 15);
    else if (p === 'left') base.y = Math.max(-90, base.y - 20);
    else if (p === 'right') base.y = Math.min(90, base.y + 20);
    else if (p === 'centre') { base.x = 0; base.y = 0; base.z = 0; }
    syncSliders();
  };
  panel.querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
    b.addEventListener('click', () => act(b.dataset.p!)));
  window.addEventListener('keydown', (e) => {
    // Typing in a text box on the phone page must not move the fake head (N, S, C, arrows).
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const k: Record<string, string> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left',
      ArrowRight: 'right', n: 'nod', N: 'nod', s: 'shake', S: 'shake', c: 'centre', C: 'centre' };
    if (k[e.key]) { act(k[e.key]); e.preventDefault(); }
  });

  setInterval(() => onSample(pattern.length ? pattern.shift()! : { ...base }), 100);
  // Fractions are kept: mouse look moves the pose in steps smaller than 1 degree.
  const setBase = (s: ImuSample) => { base.x = s.x; base.y = s.y; base.z = s.z; syncSliders(); };
  const getBase = (): ImuSample => ({ ...base });
  return { act, setBase, getBase };
}

// Gesture detector over the last 1.2 s of samples.
export function makeGestureDetector(onGesture: (g: 'nod' | 'shake') => void) {
  const buf: ImuSample[] = [];
  let quietUntil = 0;
  return (s: ImuSample) => {
    if (Date.now() < quietUntil) return; // ignore the rest of a gesture we already reported
    buf.push(s);
    if (buf.length > 12) buf.shift();
    if (buf.length < 8) return;
    const range = (k: keyof ImuSample) =>
      Math.max(...buf.map((b) => b[k])) - Math.min(...buf.map((b) => b[k]));
    // A nod or shake goes away and comes back; a plain look-up does not come back.
    const back = (k: keyof ImuSample) => Math.abs(buf[buf.length - 1][k] - buf[0][k]) < 8;
    const rx = back('x') ? range('x') : 0, ry = back('y') ? range('y') : 0;
    if (rx > 20 && ry < 10 && range('y') < 10) { onGesture('nod'); quietUntil = Date.now() + 1500; buf.length = 0; }
    else if (ry > 20 && rx < 10 && range('x') < 10) { onGesture('shake'); quietUntil = Date.now() + 1500; buf.length = 0; }
  };
}
