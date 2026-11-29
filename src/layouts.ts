// Saved layouts: named sets of anchors ("Bus", "Train", "Desk", "TV"), one list per chat source.
// A layout can also hold the phone position where it was saved, for "auto-load by location".
import type { Anchor } from './anchors';
import type { LatLon } from './location';
import { getJson, setJson } from './store';

export type Layouts = Record<string, Anchor[]>;
export type LayoutPlaces = Record<string, LatLon>;
const key = (kind: string) => 'newparadigm.layouts.' + kind;
const placeKey = (kind: string) => 'newparadigm.layoutplaces.' + kind;
const clean = (name: string) => name.trim().slice(0, 24);

export const loadLayouts = async (kind: string) => getJson<Layouts>(key(kind), {});
export const loadLayoutPlaces = async (kind: string) => getJson<LayoutPlaces>(placeKey(kind), {});
export async function saveLayout(kind: string, name: string, anchors: Anchor[], at?: LatLon | null) {
  const all = await loadLayouts(kind);
  all[clean(name)] = anchors.map((a) => ({ ...a }));
  await setJson(key(kind), all);
  const places = await loadLayoutPlaces(kind);
  if (at) places[clean(name)] = { lat: at.lat, lon: at.lon }; else delete places[clean(name)];
  await setJson(placeKey(kind), places);
  return all;
}
export async function deleteLayout(kind: string, name: string) {
  const all = await loadLayouts(kind);
  delete all[name];
  await setJson(key(kind), all);
  const places = await loadLayoutPlaces(kind);
  delete places[name];
  await setJson(placeKey(kind), places);
  return all;
}
