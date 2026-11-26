// Key-value storage. The Even app WebView does not keep localStorage reliably, so the bridge
// storage (bridge.setLocalStorage) is the real store. localStorage is a second copy for the
// dev server and the simulators only, except for secrets (see secret = true).
type Bridge = { setLocalStorage?(k: string, v: string): Promise<boolean>; getLocalStorage?(k: string): Promise<string> };

let bridge: Bridge | null = null;
export const setStoreBridge = (b: Bridge) => { bridge = b; };

/** Read a value. secret = true: localStorage is used only on the dev server. */
export async function getItem(key: string, secret = false): Promise<string> {
  let v = '';
  try { v = (await bridge?.getLocalStorage?.(key)) || ''; } catch { /* no bridge storage */ }
  if (!v && (!secret || import.meta.env.DEV)) { try { v = localStorage.getItem(key) || ''; } catch { /* */ } }
  return v;
}

export async function setItem(key: string, value: string, secret = false) {
  if (!secret || import.meta.env.DEV) { try { localStorage.setItem(key, value); } catch { /* */ } }
  try { await bridge?.setLocalStorage?.(key, value); } catch { /* no bridge storage */ }
}

export async function getJson<T>(key: string, dflt: T): Promise<T> {
  try { const v = await getItem(key); return v ? (JSON.parse(v) as T) : dflt; } catch { return dflt; }
}
export const setJson = (key: string, v: unknown) => setItem(key, JSON.stringify(v));
