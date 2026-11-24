// A copy of what the glasses show, drawn on the phone page over a first-person photo.
// The simulator panel cannot be changed, so this is our own "through the glasses" view.
type Text = { x: number; y: number; w: number; h: number; content: string };
type List = { x: number; y: number; w: number; h: number; items: string[]; sel: number };
type Img = { x: number; y: number; w: number; h: number; bmp?: ImageBitmap };

export class HudMirror {
  texts = new Map<number, Text>();
  lists = new Map<number, List>();
  imgs = new Map<number, Img>();
  private ctx: CanvasRenderingContext2D;
  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }
  setText(id: number, content: string) {
    const t = this.texts.get(id); if (t) { t.content = content; this.draw(); }
  }
  select(id: number, idx: number) {
    const l = this.lists.get(id); if (l) { l.sel = idx; this.draw(); }
  }
  async setImage(id: number, png: Uint8Array) {
    const i = this.imgs.get(id); if (!i) return;
    i.bmp = await createImageBitmap(new Blob([png as BlobPart], { type: 'image/png' }));
    this.draw();
  }
  draw() {
    const c = this.ctx;
    c.clearRect(0, 0, 576, 288);
    c.textBaseline = 'top';
    c.font = '20px sans-serif';
    c.shadowColor = 'rgba(0,0,0,0.9)';
    c.shadowBlur = 4; // keeps the green text readable over a bright photo
    for (const t of this.texts.values()) {
      c.fillStyle = '#3cff5a';
      c.fillText(t.content, t.x + 2, t.y + 6, t.w - 4);
    }
    for (const l of this.lists.values()) {
      const rowH = 40;
      l.items.slice(0, Math.floor(l.h / rowH)).forEach((it, i) => {
        c.fillStyle = i === l.sel ? '#3cff5a' : 'rgba(60,255,90,0.6)';
        c.fillText(it, l.x + 10, l.y + i * rowH + 10, l.w - 20);
      });
    }
    for (const i of this.imgs.values()) {
      if (!i.bmp) continue;
      // Draw grey as green: grey image, then multiply with green.
      c.save();
      c.shadowBlur = 0;
      c.drawImage(i.bmp, i.x, i.y, i.w, i.h);
      c.globalCompositeOperation = 'multiply';
      c.fillStyle = '#3cff5a';
      c.fillRect(i.x, i.y, i.w, i.h);
      c.restore();
    }
  }
}

// Moves the photo behind the glasses view as the head turns.
// pitch +45 = look up, yaw +90 = look right (degrees, our guess for the real sensor).
export function makeWorldView(world: HTMLElement, img: HTMLImageElement) {
  let pitch = 0, yaw = 0;
  const place = () => {
    const vw = world.clientWidth, vh = world.clientHeight;
    const iw = img.clientWidth, ih = img.clientHeight;
    if (!iw || !ih) return;
    const fx = (yaw + 90) / 180;   // 0 = far left, 1 = far right
    const fy = (45 - pitch) / 90;  // 0 = top (look up), 1 = bottom (look down)
    const tx = -(iw - vw) * fx, ty = -(ih - vh) * fy;
    img.style.transform = `translate(${tx}px, ${ty}px)`;
  };
  img.addEventListener('load', place);
  window.addEventListener('resize', place);
  return (p: number, y: number) => { pitch = Math.max(-45, Math.min(45, p)); yaw = Math.max(-90, Math.min(90, y)); place(); };
}
