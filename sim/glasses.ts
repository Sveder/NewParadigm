// G2 browser simulator: the glasses side of the Even Hub bridge.
// It answers the SDK calls of the app (page containers, text updates, images, storage, IMU),
// draws the 576x288 green display on a canvas, and turns touch input into SDK events.
//
// The event payloads copy what the official simulator 0.9.5 sends (checked on its console):
//   tap on a text page     -> sysEvent  {eventSource: 1}
//   tap on a list          -> listEvent {containerID, containerName, currentSelectItemIndex}
//   swipe on a text page   -> textEvent {containerID, containerName, eventType: 1 (up) | 2 (down)}
//   swipe on a list        -> moves the selection, no event
//   double tap             -> sysEvent  {eventType: 3, eventSource: 1}
//   long press / release   -> sysEvent  {eventType: 9} / {eventType: 10}
// Zero values are left out, as protobuf does on the wire.
// The drawing is an approximation (font, list spacing measured from screenshots), not LVGL.

export const W = 576, H = 288;
const LINE = 27, ASC = 21;            // text line height and first baseline (measured)
const LIST_ROW = 40, LIST_PAD_X = 12; // list row height and text inset (measured)
const DIM = 8;                         // level of list items that are not selected (measured ~131/255)
const FONT = '300 20px "Noto Sans", "Helvetica Neue", Arial, sans-serif';

type Base = { containerID?: number; containerName?: string; xPosition?: number; yPosition?: number; width?: number; height?: number;
  borderWidth?: number; borderColor?: number; borderRadius?: number; paddingLength?: number; isEventCapture?: number };
type TextC = Base & { content?: string; textColor?: number };
type ListC = Base & { itemContainer?: { itemCount?: number; itemName?: string[]; itemWidth?: number; isItemSelectBorderEn?: number } };
type ImageC = Base;
type Page = { containerTotalNum?: number; textObject?: TextC[]; listObject?: ListC[]; imageObject?: ImageC[] };

export type Action = 'up' | 'down' | 'click' | 'double_click' | 'long_press' | 'long_press_release';
export type Emit = (payload: unknown) => void;

export class Glasses {
  private page: Page | null = null;
  private sel = new Map<number, number>();              // list containerID -> selected index
  private images = new Map<number, ImageBitmap | HTMLCanvasElement>();
  private ctx: CanvasRenderingContext2D;
  private imuTimer = 0;
  /** The head pose the IMU events report (pitch x, yaw y, roll z, in degrees). */
  pose = { x: 0, y: 0, z: 0 };
  imuEnabled = true;
  /** true: an internal timer sends IMU events. false: the host calls tickImu() for every sample. */
  autoImu = true;
  private imuOn = false;
  onCall?: (method: string, data: unknown, result: unknown) => void;
  /** Microphone on / off (audioControl). The host then calls emitAudio() with PCM chunks. */
  onAudio?: (on: boolean, data: unknown) => boolean;

  constructor(private canvas: HTMLCanvasElement, private emit: Emit, private storagePrefix = 'g2sim:') {
    canvas.width = W; canvas.height = H;
    this.ctx = canvas.getContext('2d')!;
    this.draw();
  }

  /** One SDK call from the app: {type: 'call_even_app_method', method, data}. */
  async call(msg: { method: string; data?: any }): Promise<unknown> {
    const d = msg.data ?? {};
    let r: unknown;
    switch (msg.method) {
      case 'createStartUpPageContainer': r = this.setPage(d) ? 0 : 1; break;   // StartUpPageCreateResult
      case 'rebuildPageContainer': r = this.setPage(d); break;
      case 'textContainerUpgrade': r = this.upgradeText(d); break;
      // Host int codes (BleEhSendImageResult): 0 = success, 1 = imageException.
      case 'updateImageRawData': r = (await this.updateImage(d)) ? 0 : 1; break;
      case 'shutDownPageContainer': this.page = null; this.draw(); r = true; break;
      case 'setLocalStorage': localStorage.setItem(this.storagePrefix + d.key, String(d.value ?? '')); r = true; break;
      case 'getLocalStorage': r = localStorage.getItem(this.storagePrefix + d.key) ?? ''; break;
      case 'getUserInfo': r = { uid: 1, name: 'Simulator', avatar: '', country: 'IL' }; break;
      case 'getGlassesInfo': case 'getDeviceInfo': r = { model: 'g2', sn: 'SIM-0000', status: { connectType: 'connected', isWearing: true, batteryLevel: 80, isCharging: false } }; break;
      case 'imuControl': r = this.imu(d); break;
      // The host page (sim.ts) feeds PCM: a test clip or the computer microphone.
      case 'audioControl': r = this.onAudio ? this.onAudio(!!(d.isOpen ?? d.open ?? d.isOn ?? d.enable), d) : true; break;
      default: r = Promise.reject(new Error('g2sim: method not simulated: ' + msg.method));
    }
    this.onCall?.(msg.method, d, r);
    return r;
  }

  // ---------- page state ----------
  private setPage(p: Page) {
    const all = [...(p.textObject ?? []), ...(p.listObject ?? []), ...(p.imageObject ?? [])];
    const errs: string[] = [];
    if (all.length < 1 || all.length > 12) errs.push(`${all.length} containers (1-12 allowed)`);
    if ((p.textObject?.length ?? 0) > 8) errs.push('more than 8 text containers');
    if (all.filter((c) => c.isEventCapture).length !== 1) errs.push('exactly one container should have isEventCapture: 1');
    // Same list limits as the official simulator (it refuses the whole page): 20 items, 63 UTF-8 bytes each.
    let listBad = false;
    for (const l of (p.listObject ?? []) as ListC[]) {
      const names = l.itemContainer?.itemName ?? [];
      if (names.length > 20) { errs.push(`list item count ${names.length} exceeds limit of 20`); listBad = true; }
      for (const n of names) { const b = new TextEncoder().encode(n).length; if (b > 63) { errs.push(`list item text length ${b} exceeds limit of 63 bytes`); listBad = true; } }
    }
    if (errs.length) console.warn('[g2sim] page check: ' + errs.join('; '));
    if (all.length < 1 || all.length > 12 || listBad) return false;
    const keep = new Set((p.imageObject ?? []).map((c) => c.containerID!));
    for (const id of [...this.images.keys()]) if (!keep.has(id)) this.images.delete(id);
    this.sel.clear();
    this.page = JSON.parse(JSON.stringify(p));
    this.draw();
    return true;
  }

  private find<T extends Base>(list: T[] | undefined, d: { containerID?: number; containerName?: string }) {
    return list?.find((c) => (d.containerID != null && c.containerID === d.containerID) || (d.containerName && c.containerName === d.containerName));
  }

  private upgradeText(d: { containerID?: number; containerName?: string; content?: string; contentOffset?: number; contentLength?: number }) {
    const t = this.find(this.page?.textObject, d);
    if (!t) return false;
    if (d.contentOffset != null || d.contentLength != null) {
      const old = t.content ?? '', off = d.contentOffset ?? 0, len = d.contentLength ?? old.length - off;
      t.content = old.slice(0, off) + (d.content ?? '') + old.slice(off + len);
    } else t.content = d.content ?? '';
    this.draw();
    return true;
  }

  private async updateImage(d: { containerID?: number; containerName?: string; imageData?: number[] | string }) {
    const c = this.find(this.page?.imageObject, d);
    if (!c || d.imageData == null) return false;
    const bytes = typeof d.imageData === 'string'
      ? Uint8Array.from(atob(d.imageData), (ch) => ch.charCodeAt(0)) : Uint8Array.from(d.imageData);
    const w = c.width ?? 0, h = c.height ?? 0;
    let img: ImageBitmap | HTMLCanvasElement;
    if (bytes.length === w * h || bytes.length === Math.ceil(w * h / 2)) {
      // Raw Gray8 (1 byte a pixel) or packed Gray4 (2 pixels a byte, high nibble first: assumption).
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const id = cv.getContext('2d')!.createImageData(w, h);
      for (let i = 0; i < w * h; i++) {
        const v = bytes.length === w * h ? bytes[i] : ((bytes[i >> 1] >> (i & 1 ? 0 : 4)) & 15) * 17;
        id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255;
      }
      cv.getContext('2d')!.putImageData(id, 0, 0);
      img = cv;
    } else {
      img = await createImageBitmap(new Blob([bytes as BlobPart]));   // PNG / JPEG / BMP
    }
    this.images.set(c.containerID!, img);
    this.draw();
    return true;
  }

  private imu(d: { iMUReportEn?: number; reportFrq?: number }) {
    clearInterval(this.imuTimer);
    this.imuOn = !!d.iMUReportEn && this.imuEnabled;
    if (this.imuOn && this.autoImu) this.imuTimer = window.setInterval(() => this.tickImu(), Math.max(50, d.reportFrq ?? 100));
    return this.imuOn;
  }

  /** Send one IMU sample with the current pose (when the app has turned the IMU on). */
  tickImu() {
    if (this.imuOn && this.imuEnabled) this.emitEvent('sysEvent', { eventType: 8, imuData: { ...this.pose } });
  }

  // ---------- input ----------
  private capture() {
    const p = this.page;
    const l = p?.listObject?.find((c) => c.isEventCapture);
    if (l) return { kind: 'list' as const, c: l };
    const t = p?.textObject?.find((c) => c.isEventCapture);
    if (t) return { kind: 'text' as const, c: t };
    const i = p?.imageObject?.find((c) => c.isEventCapture);
    return i ? { kind: 'image' as const, c: i } : null;
  }

  /** One PCM chunk (16 kHz, s16le, mono) as an audioEvent, like the glasses microphone. */
  emitAudio(pcm: Uint8Array) {
    this.emit({ type: 'ListenEvenAppData', method: 'evenHubEvent', data: ['audioEvent', { audioPcm: Array.from(pcm), source: 'glasses' }] });
  }

  private emitEvent(type: string, data: Record<string, unknown>) {
    for (const k of Object.keys(data)) if (data[k] === 0 || data[k] == null) delete data[k];
    this.emit({ type: 'ListenEvenAppData', method: 'evenHubEvent', data: [type, data] });
  }

  input(a: Action) {
    const cap = this.capture();
    if (!cap) return false;   // like the official simulator: no listener, no event
    const id = { containerID: cap.c.containerID, containerName: cap.c.containerName };
    if (a === 'up' || a === 'down') {
      if (cap.kind === 'list') {
        const n = (cap.c as ListC).itemContainer?.itemCount ?? 0, cur = this.sel.get(cap.c.containerID!) ?? 0;
        this.sel.set(cap.c.containerID!, Math.max(0, Math.min(n - 1, cur + (a === 'down' ? 1 : -1))));
        this.draw();
      } else this.emitEvent('textEvent', { ...id, eventType: a === 'up' ? 1 : 2 });
    } else if (a === 'click') {
      if (cap.kind === 'list') this.emitEvent('listEvent', { ...id, currentSelectItemIndex: this.sel.get(cap.c.containerID!) ?? 0 });
      else this.emitEvent('sysEvent', { eventSource: 1 });
    } else if (a === 'double_click') this.emitEvent('sysEvent', { eventType: 3, eventSource: 1 });
    else if (a === 'long_press') this.emitEvent('sysEvent', { eventType: 9 });
    else if (a === 'long_press_release') this.emitEvent('sysEvent', { eventType: 10 });
    return true;
  }

  // ---------- drawing ----------
  private col(level: number) { return `rgba(0,255,0,${Math.max(0, Math.min(15, level)) / 15})`; }

  private frame(c: Base) {
    const x = c.xPosition ?? 0, y = c.yPosition ?? 0, w = c.width ?? 0, h = c.height ?? 0;
    const bw = c.borderWidth ?? 0, ctx = this.ctx;
    if (bw > 0 && (c.borderColor ?? 0) > 0) {
      ctx.strokeStyle = this.col(c.borderColor!); ctx.lineWidth = bw;
      ctx.beginPath(); ctx.roundRect(x + bw / 2, y + bw / 2, w - bw, h - bw, c.borderRadius ?? 0); ctx.stroke();
    }
    const inset = bw + (c.paddingLength ?? 0);
    return { x: x + inset, y: y + inset, w: w - 2 * inset, h: h - 2 * inset };
  }

  private wrap(text: string, width: number) {
    const ctx = this.ctx, out: string[] = [];
    for (const para of text.split('\n')) {
      let line = '';
      for (const word of para.split(/(\s+)/)) {
        if (ctx.measureText(line + word).width <= width || !line) { line += word; continue; }
        out.push(line.trimEnd()); line = word.trimStart();
        while (ctx.measureText(line).width > width && line.length > 1) {   // a word wider than the box
          let k = line.length - 1;
          while (k > 1 && ctx.measureText(line.slice(0, k)).width > width) k--;
          out.push(line.slice(0, k)); line = line.slice(k);
        }
      }
      out.push(line);
    }
    return out;
  }

  draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    const p = this.page;
    if (!p) return;
    ctx.font = FONT; ctx.textBaseline = 'alphabetic';
    const clip = (c: Base, f: () => void) => {
      ctx.save(); ctx.beginPath(); ctx.rect(c.xPosition ?? 0, c.yPosition ?? 0, c.width ?? 0, c.height ?? 0); ctx.clip(); f(); ctx.restore();
    };
    for (const c of p.imageObject ?? []) clip(c, () => {
      const img = this.images.get(c.containerID!);
      if (!img) return;
      // Cover + centre crop (as the simulator 0.9.3), then grey to green brightness.
      const x = c.xPosition ?? 0, y = c.yPosition ?? 0, w = c.width ?? 0, h = c.height ?? 0;
      const s = Math.max(w / img.width, h / img.height), dw = img.width * s, dh = img.height * s;
      const tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h;
      const t = tmp.getContext('2d')!;
      t.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
      const d = t.getImageData(0, 0, w, h);
      for (let i = 0; i < d.data.length; i += 4) {
        const g = Math.round((0.299 * d.data[i] + 0.587 * d.data[i + 1] + 0.114 * d.data[i + 2]) / 17);   // 4-bit
        d.data[i] = 0; d.data[i + 1] = 255; d.data[i + 2] = 0; d.data[i + 3] = g * 17;
      }
      t.putImageData(d, 0, 0);
      ctx.drawImage(tmp, x, y);
    });
    for (const c of p.textObject ?? []) clip(c, () => {
      const b = this.frame(c);
      ctx.fillStyle = this.col(c.textColor ?? 15);
      this.wrap(c.content ?? '', b.w).forEach((l, i) => ctx.fillText(l, b.x, b.y + ASC + i * LINE));
    });
    for (const c of p.listObject ?? []) clip(c, () => {
      const b = this.frame(c);
      const it = c.itemContainer ?? {}, names = it.itemName ?? [], n = it.itemCount ?? names.length;
      const sel = this.sel.get(c.containerID!) ?? 0;
      // Centre the rows when they fit, else scroll so the selected row is in view.
      const total = n * LIST_ROW;
      let top = total <= b.h ? b.y + (b.h - total) / 2 : b.y - Math.max(0, Math.min(total - b.h, (sel + 1) * LIST_ROW - b.h));
      top = Math.round(top);
      for (let i = 0; i < n; i++) {
        const y = top + i * LIST_ROW;
        ctx.fillStyle = this.col(i === sel ? 15 : DIM);
        ctx.fillText(names[i] ?? '', b.x + LIST_PAD_X, y + LIST_ROW / 2 + 7);
        if (i === sel && it.isItemSelectBorderEn) {
          ctx.strokeStyle = this.col(15); ctx.lineWidth = 2;
          ctx.beginPath(); ctx.roundRect(b.x + 2, y + 2, (it.itemWidth || b.w) - 4, LIST_ROW - 4, 6); ctx.stroke();
        }
      }
    });
  }
}
