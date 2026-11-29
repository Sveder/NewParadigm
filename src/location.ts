// Phone position for "auto-load layout by location".
// Sources, first match wins:
//   1. A fake position (simulator and dev server: the phone-page panel or POST /dev/loc).
//   2. The Even app bridge (getAppLocation / onAppLocationChanged, SDK 0.0.16).
//   3. navigator.geolocation in the app WebView.
// The simulators have no GPS, so the fake position is the only source there.
import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';
import { AppLocationAccuracy } from '@evenrealities/even_hub_sdk';
import { DEMO } from './demo';

export type LatLon = { lat: number; lon: number };

/** Neutral public places for the simulator presets. */
export const PRESETS: Record<string, LatLon> = {
  Desk: { lat: 32.0745, lon: 34.7920 },    // Azrieli Center office towers, Tel Aviv
  Train: { lat: 32.0838, lon: 34.7976 },   // Tel Aviv Savidor Center railway station
};

/** Great-circle distance in metres. */
export function distM(a: LatLon, b: LatLon) {
  const r = Math.PI / 180, R = 6371000;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** The nearest place within radius m, or null. */
export function nearest(here: LatLon, places: Record<string, LatLon>, radius: number) {
  let best: { name: string; d: number } | null = null;
  for (const [name, at] of Object.entries(places)) {
    const d = distM(here, at);
    if (d <= radius && (!best || d < best.d)) best = { name, d };
  }
  return best;
}

const valid = (p: Partial<LatLon> | null | undefined): p is LatLon =>
  !!p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat!) <= 90 && Math.abs(p.lon!) <= 180 && !(p.lat === 0 && p.lon === 0);

/** Start all position sources. onPos gets every new position; current() returns the last one. */
export function startLocation(bridge: EvenAppBridge, panel: HTMLElement | null, onPos: (p: LatLon, src: string) => void, log: (m: string) => void) {
  let real: LatLon | null = null, fake: LatLon | null = null, fakeT = 0;
  const current = () => fake ?? real;
  const emit = (src: string) => { const p = current(); if (p) onPos(p, src); };

  const setFake = (p: LatLon | null, post = true) => {
    fake = p; fakeT = Date.now(); render(); emit('fake');
    if (post && !DEMO) fetch('/dev/loc', { method: 'POST', body: JSON.stringify(p ? { ...p, t: fakeT } : { off: 1 }) }).catch(() => {});
  };

  // ---------- fake position panel (dev) ----------
  function render() {
    if (!panel) return;
    const name = fake ? Object.entries(PRESETS).find(([, v]) => v.lat === fake!.lat && v.lon === fake!.lon)?.[0] : '';
    const shown = current();
    panel.innerHTML = `<h2>Fake location (dev)</h2>` +
      `<p class="keys">The simulator has no GPS. Pick a place to test "Auto-load layout by location".</p>` +
      `<div class="btns">${Object.keys(PRESETS).map((n) => `<button data-loc="${n}"${name === n ? ' class="primary"' : ''}>${n}</button>`).join('')}<button data-loc="off">Real position</button></div>` +
      `<div class="row"><input id="flat" placeholder="lat" value="${fake ? fake.lat : ''}" size="9"><input id="flon" placeholder="lon" value="${fake ? fake.lon : ''}" size="9"><button id="fset">Set</button></div>` +
      `<p class="keys" id="locnow">Position: ${shown ? `${shown.lat.toFixed(4)}, ${shown.lon.toFixed(4)} (${fake ? 'fake' + (name ? ': ' + name : '') : 'real'})` : 'unknown'}</p>`;
    panel.querySelectorAll<HTMLButtonElement>('button[data-loc]').forEach((b) => b.addEventListener('click', () =>
      setFake(b.dataset.loc === 'off' ? null : { ...PRESETS[b.dataset.loc!] })));
    panel.querySelector('#fset')!.addEventListener('click', () => {
      const p = { lat: parseFloat((panel.querySelector('#flat') as HTMLInputElement).value), lon: parseFloat((panel.querySelector('#flon') as HTMLInputElement).value) };
      if (valid(p)) setFake(p); else log('fake location: bad lat/lon');
    });
  }
  render();

  // ---------- dev bus: /dev/loc (official simulator walk, video recorder) ----------
  if (!DEMO) setInterval(async () => {
    try {
      const r = await (await fetch('/dev/loc', { cache: 'no-store' })).json();
      if (!r.t || r.t <= fakeT) return;
      fakeT = r.t; fake = r.off ? null : valid(r) ? { lat: r.lat, lon: r.lon } : fake;
      render(); emit('fake');
    } catch { /* no dev server */ }
  }, 500);

  // ---------- real position: the Even bridge first, then the WebView ----------
  const setReal = (p: Partial<LatLon> | null, src: string) => {
    if (!valid(p)) return;
    real = { lat: p.lat, lon: p.lon };
    if (!fake) { render(); emit(src); }
  };
  (async () => {
    try {
      const opts = { accuracy: AppLocationAccuracy.Medium, distanceFilter: 25, intervalMs: 15000, timeoutMs: 8000 };
      const first = await bridge.getAppLocation(opts);
      if (first) {
        setReal({ lat: first.latitude, lon: first.longitude }, 'even');
        bridge.onAppLocationChanged((l) => setReal({ lat: l.latitude, lon: l.longitude }, 'even'));
        await bridge.startAppLocationUpdates(opts);
        log('location: Even app');
        return;
      }
    } catch { /* not in this host */ }
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.watchPosition(
        (g) => setReal({ lat: g.coords.latitude, lon: g.coords.longitude }, 'web'),
        (e) => log('location: ' + e.message), { enableHighAccuracy: false, maximumAge: 30000 });
    } else log('location: none in this host');
  })();

  return { current, setFake };
}
