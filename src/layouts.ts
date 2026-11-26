// Saved layouts: named sets of anchors ("Bus", "Train", "Desk", "TV"), one list per chat source.
import type { Anchor } from './anchors';
import { getJson, setJson } from './store';

export type Layouts = Record<string, Anchor[]>;
const key = (kind: string) => 'newparadigm.layouts.' + kind;

export const loadLayouts = async (kind: string) => getJson<Layouts>(key(kind), {});
export async function saveLayout(kind: string, name: string, anchors: Anchor[]) {
  const all = await loadLayouts(kind);
  all[name.trim().slice(0, 24)] = anchors.map((a) => ({ ...a }));
  await setJson(key(kind), all);
  return all;
}
export async function deleteLayout(kind: string, name: string) {
  const all = await loadLayouts(kind);
  delete all[name];
  await setJson(key(kind), all);
  return all;
}
