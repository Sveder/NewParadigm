// World-pinned panels: place a chat panel on the 576x288 display from the head pose.
// A chat is pinned to a head direction (pitch, yaw). When the head turns right, the
// panel moves left on the display, so it looks fixed in the room.
//
// Assumption (not measured on real G2 glasses): PX_PER_DEG display pixels per degree.
// 12 px/deg gives a 48 x 24 degree display, which is wider than the real field of view,
// but it keeps the panels readable in the simulator. Override with ?ppd=N in the URL.

export const DISP_W = 576, DISP_H = 288;
const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
export const PX_PER_DEG = Number(q.get('ppd')) || 12;
/** 'hard' (default): send negative / overflowing positions and let the display clip.
 *  'soft': shrink the container to the visible part and drop cut-off lines and columns. */
export const CLIP_MODE: 'hard' | 'soft' = q.get('clip') === 'soft' ? 'soft' : 'hard';

export const PANEL_W = 330, PANEL_H = 176;
const PANEL_W0 = PANEL_W, PANEL_H0 = PANEL_H;
const LINE_PX = 27, CHAR_PX = 11;   // measured on the simulator font (approximate)
const MIN_VISIBLE = 48;             // less than this many pixels in view = off screen

export type Rect = { x: number; y: number; w: number; h: number };
export type Placed = Rect & { content: string; onScreen: boolean; cx: number; cy: number };

const wrapYaw = (d: number) => ((d + 540) % 360) - 180;

/** Centre of the pinned direction on the display, in display pixels. */
export function project(pitch: number, yaw: number, head: { p: number; y: number }) {
  return { cx: DISP_W / 2 + wrapYaw(yaw - head.y) * PX_PER_DEG, cy: DISP_H / 2 - (pitch - head.p) * PX_PER_DEG };
}

/** The panel rectangle for a pinned chat, clipped to the display. */
export function place(pitch: number, yaw: number, head: { p: number; y: number }, content: string, PANEL_W = PANEL_W0, PANEL_H = PANEL_H0): Placed {
  const { cx, cy } = project(pitch, yaw, head);
  let x = Math.round(cx - PANEL_W / 2), y = Math.round(cy - PANEL_H / 2);
  // Snap to 4 px, so a tiny head tremor does not rebuild the page.
  x -= x % 4; y -= y % 4;
  const x0 = Math.max(0, x), y0 = Math.max(0, y);
  const x1 = Math.min(DISP_W, x + PANEL_W), y1 = Math.min(DISP_H, y + PANEL_H);
  const vw = x1 - x0, vh = y1 - y0;
  const onScreen = vw >= MIN_VISIBLE && vh >= MIN_VISIBLE;
  if (CLIP_MODE === 'hard' || !onScreen) return { x, y, w: PANEL_W, h: PANEL_H, content, onScreen, cx, cy };
  // Soft clip: cut the text at line and character steps.
  const dropLines = Math.ceil((y0 - y) / LINE_PX), dropCols = Math.ceil((x0 - x) / CHAR_PX);
  const cut = content.split('\n').slice(dropLines).map((l) => l.slice(dropCols)).join('\n');
  return { x: x0, y: y0, w: vw, h: vh, content: cut, onScreen, cx, cy };
}

/** Edge arrow toward a point that is off the display. */
export function edgeHint(cx: number, cy: number, name: string) {
  const dx = cx - DISP_W / 2, dy = cy - DISP_H / 2;
  // Compare in display units, so the arrow points to the nearer edge.
  if (Math.abs(dx) / DISP_W >= Math.abs(dy) / DISP_H) return dx > 0 ? { side: 'hr', text: `  >>\n${name}` } : { side: 'hl', text: `<<\n${name}` };
  return dy < 0 ? { side: 'ht', text: `^ ${name} ^` } : { side: 'hb', text: `v ${name} v` };
}
