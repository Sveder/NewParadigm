// QR code for the glasses display: light modules on a dark (off) background.
// The G2 display has no "black": an off pixel is transparent. So the code is drawn inverted,
// and the phone camera sees light modules on whatever is behind the lens.
// An image container is at most 288 x 144 px, so a 288 px tall code is two stacked tiles.
import qrcode from 'qrcode-generator';

export const QR_TILE_W = 288, QR_TILE_H = 144;

/** Module matrix for a text (byte mode, error correction M). */
export function qrMatrix(text: string): boolean[][] {
  const q = qrcode(0, 'M');
  q.addData(text, 'Byte');
  q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)));
}

/** Draw the code into a size x size canvas, light modules on black, 2-module quiet zone. */
export function qrCanvas(text: string, size: number, opts: { light?: string; dark?: string; quiet?: number } = {}) {
  const m = qrMatrix(text), n = m.length, quiet = opts.quiet ?? 2;
  const px = Math.floor(size / (n + 2 * quiet));
  const off = Math.floor((size - px * n) / 2);
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d')!;
  c.fillStyle = opts.dark ?? '#000'; c.fillRect(0, 0, size, size);
  c.fillStyle = opts.light ?? '#fff';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (m[r][k]) c.fillRect(off + k * px, off + r * px, px, px);
  return { canvas: cv, modules: n, px };
}

/** Two PNG tiles (top, bottom) of 288 x 144 that hold a 288 px code. */
export async function qrTiles(text: string, darkOnLight = false): Promise<{ tiles: number[][]; modules: number; px: number }> {
  // darkOnLight: the whole square is lit and the modules are off (the usual print look). For a
  // phone scanner that does not read inverted codes. It is brighter and uses more battery.
  const { canvas, modules, px } = qrCanvas(text, QR_TILE_W, darkOnLight ? { light: '#000', dark: '#fff', quiet: 3 } : {});
  const tile = document.createElement('canvas');
  tile.width = QR_TILE_W; tile.height = QR_TILE_H;
  const tc = tile.getContext('2d')!;
  const tiles: number[][] = [];
  for (let i = 0; i < 2; i++) {
    tc.drawImage(canvas, 0, i * QR_TILE_H, QR_TILE_W, QR_TILE_H, 0, 0, QR_TILE_W, QR_TILE_H);
    const blob: Blob = await new Promise((r) => tile.toBlob((b) => r(b!), 'image/png'));
    tiles.push(Array.from(new Uint8Array(await blob.arrayBuffer())));
  }
  return { tiles, modules, px };
}

/** tg://login URL for an auth.exportLoginToken token (base64url, no padding). */
export function loginUrl(token: Uint8Array) {
  let s = '';
  token.forEach((b) => (s += String.fromCharCode(b)));
  return 'tg://login?token=' + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
