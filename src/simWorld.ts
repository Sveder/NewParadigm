// Simulator-only "world behind the lens": a desk photo drawn on the glasses display
// itself, as 4 image tiles of 288x144 under the text. It pans with head pitch/yaw.
// Real G2 glasses are see-through, so this is OFF on real hardware (?world=0 turns it off).
import { ImageContainerProperty, ImageRawDataUpdate, type EvenAppBridge } from '@evenrealities/even_hub_sdk';

export const TILE_IDS = [10, 11, 12, 13];
export function tileContainers() {
  return TILE_IDS.map((id, i) => new ImageContainerProperty({
    xPosition: (i % 2) * 288, yPosition: Math.floor(i / 2) * 144, width: 288, height: 144,
    containerID: id, containerName: 'world' + i, zOrderIndex: 1 + i,
  }));
}

const W = 576, H = 288;
// Measured in the simulator: grey 0-8 = off, 9-25 = level 5, 26-35 = level 7 (levels 1-4 do not exist).
// So the photo is dithered over 2 dim steps (off and level 5), far below the text (level 15).
const STEPS = [0, 17];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

export async function startSimWorld(bridge: EvenAppBridge, photoUrl: string, overlay?: { png: Uint8Array; x: number; y: number }) {
  const photo = new Image();
  photo.src = photoUrl;
  await photo.decode();
  const over = overlay ? await createImageBitmap(new Blob([overlay.png as BlobPart], { type: 'image/png' })) : null;

  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d', { willReadFrequently: true })!;
  const tile = document.createElement('canvas'); tile.width = 288; tile.height = 144;
  const tc = tile.getContext('2d')!;

  // The photo is shown 2.2 display-widths wide, so yaw +-90 and pitch +-45 can pan over it.
  const pw = W * 2.2, ph = pw * photo.naturalHeight / photo.naturalWidth;
  let tgt = { p: 0, y: 0 }, cur = { p: 0, y: 0 }, drawn = { p: 999, y: 999 }, busy = false;

  const render = async () => {
    const fx = (cur.y + 90) / 180, fy = (45 - cur.p) / 90;
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    c.drawImage(photo, -(pw - W) * fx, -(ph - H) * fy, pw, ph);
    const d = c.getImageData(0, 0, W, H), a = d.data;
    for (let i = 0; i < a.length; i += 4) {
      const px = (i / 4) % W, py = Math.floor(i / 4 / W);
      const lum = (0.3 * a[i] + 0.59 * a[i + 1] + 0.11 * a[i + 2]) / 255;   // 0..1
      const v = lum * (STEPS.length - 1);                                     // 0..2
      const lo = Math.floor(v), frac = v - lo;
      const step = Math.min(STEPS.length - 1, lo + (frac > BAYER[(py % 4) * 4 + (px % 4)] ? 1 : 0));
      a[i] = a[i + 1] = a[i + 2] = STEPS[step]; a[i + 3] = 255;
    }
    c.putImageData(d, 0, 0);
    if (over && overlay) {
      // 'lighten' keeps the photo where the Earth image is black, so no black square.
      c.globalCompositeOperation = 'lighten';
      c.drawImage(over, overlay.x, overlay.y);
      c.globalCompositeOperation = 'source-over';
    }
    for (let i = 0; i < 4; i++) {
      tc.drawImage(cv, (i % 2) * 288, Math.floor(i / 2) * 144, 288, 144, 0, 0, 288, 144);
      const blob: Blob = await new Promise((r) => tile.toBlob((b) => r(b!), 'image/png'));
      const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
      await bridge.updateImageRawData(new ImageRawDataUpdate({
        containerID: TILE_IDS[i], containerName: 'world' + i, imageData: bytes,
      }));
    }
  };

  // Ease towards the head pose and redraw about 6 times a second while it moves.
  setInterval(async () => {
    if (busy) return;
    cur.p += (tgt.p - cur.p) * 0.45; cur.y += (tgt.y - cur.y) * 0.45;
    if (Math.abs(cur.p - drawn.p) < 0.5 && Math.abs(cur.y - drawn.y) < 0.5) return;
    busy = true;
    drawn = { ...cur };
    try { await render(); } finally { busy = false; }
  }, 150);

  return (p: number, y: number) => {
    tgt = { p: Math.max(-45, Math.min(45, p)), y: Math.max(-90, Math.min(90, y)) };
  };
}
