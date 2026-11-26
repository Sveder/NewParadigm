// Anchors: a chat pinned to a head direction (pitch, yaw in degrees).
export type Anchor = { chatId: string; name: string; pitch: number; yaw: number };
const KEY = 'newparadigm.anchors';
export const MAX_ANCHORS = 4;
export const ZONE_DEG = 20;      // inside this angle, the chat shows
export const ZONE_EXIT_DEG = 26; // hysteresis: the chat stays until this angle

type Store = { setLocalStorage?(k: string, v: string): Promise<boolean>; getLocalStorage?(k: string): Promise<string> };

export async function loadAnchors(bridge: Store): Promise<Anchor[]> {
  let raw = '';
  try { raw = (await bridge.getLocalStorage?.(KEY)) || ''; } catch { /* no bridge storage */ }
  if (!raw) raw = window.localStorage.getItem(KEY) || '';
  try { const a = JSON.parse(raw); return Array.isArray(a) ? a : []; } catch { return []; }
}

export async function saveAnchors(bridge: Store, a: Anchor[]) {
  const v = JSON.stringify(a);
  window.localStorage.setItem(KEY, v);
  try { await bridge.setLocalStorage?.(KEY, v); } catch { /* no bridge storage */ }
}

/** Angular distance between two head directions, in degrees (small-angle form, yaw wraps). */
export function angDist(p1: number, y1: number, p2: number, y2: number) {
  let dy = y1 - y2;
  dy = ((dy + 540) % 360) - 180;
  return Math.hypot(p1 - p2, dy);
}
