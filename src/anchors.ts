// Anchors: a panel (chat, quotes, calendar) pinned to a head direction (pitch, yaw in degrees).
import { getJson, setJson } from './store';

export type Anchor = { chatId: string; name: string; pitch: number; yaw: number };
const KEY = 'newparadigm.anchors';
export const MAX_ANCHORS = 4;
export const ZONE_DEG = 20;      // inside this angle, the chat shows
export const ZONE_EXIT_DEG = 26; // hysteresis: the chat stays until this angle

/** Anchors of one chat source ('demo' or 'telegram'): chat ids differ between sources. */
const key = (kind: string) => (kind === 'demo' ? KEY : KEY + '.' + kind);

export async function loadAnchors(kind: string): Promise<Anchor[]> {
  const a = await getJson<Anchor[]>(key(kind), []);
  return Array.isArray(a) ? a : [];
}

export const saveAnchors = (kind: string, a: Anchor[]) => setJson(key(kind), a);

/** Angular distance between two head directions, in degrees (small-angle form, yaw wraps). */
export function angDist(p1: number, y1: number, p2: number, y2: number) {
  let dy = y1 - y2;
  dy = ((dy + 540) % 360) - 180;
  return Math.hypot(p1 - p2, dy);
}
