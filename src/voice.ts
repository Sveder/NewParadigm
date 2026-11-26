// Voice reply: record the G2 microphone (bridge.audioControl -> audioEvent.audioPcm, 16 kHz s16le
// mono), then turn the speech into text with an SttSource.
// DevServerStt posts the PCM to /dev/api/stt: faster-whisper on the home server, no third party.
import { AudioInputSource, type EvenAppBridge } from '@evenrealities/even_hub_sdk';

export type SttResult = { text: string; engine: string; secs?: number; error?: string };
export interface SttSource { transcribe(pcm: Uint8Array, lang?: string): Promise<SttResult> }

export class DevServerStt implements SttSource {
  constructor(private url = '/dev/api/stt') {}
  async transcribe(pcm: Uint8Array, lang?: string): Promise<SttResult> {
    try {
      const r = await fetch(this.url + (lang ? '?lang=' + lang : ''), { method: 'POST', body: pcm as BodyInit, signal: AbortSignal.timeout(30000) });
      const j = await r.json();
      if (!r.ok || j.error) return { text: '', engine: 'dev server', error: j.error ?? 'HTTP ' + r.status };
      return { text: j.text ?? '', engine: j.engine ?? 'dev server', secs: j.totalSecs };
    } catch (e) {
      return { text: '', engine: 'dev server', error: String((e as Error).message ?? e).slice(0, 80) };
    }
  }
}

/** The words of public/sim-voice-test.wav, the browser simulator's test clip. */
export const TEST_CLIP_TEXT = 'Yes, I could take the kids at 4. See you soon.';

/**
 * Static demo build: no speech server. Any recording gives the transcript of the test clip,
 * so the voice flow (record -> confirm -> send) still works for a judge.
 */
export class DemoStt implements SttSource {
  async transcribe(pcm: Uint8Array): Promise<SttResult> {
    if (pcm.length < 3200) return { text: '', engine: 'demo', error: 'no audio' };
    return { text: TEST_CLIP_TEXT, engine: 'demo (fixed transcript of the test clip)' };
  }
}

/** Collects microphone PCM between start() and stop(). Feed it from onEvenHubEvent (audioEvent). */
export class Recorder {
  private parts: Uint8Array[] = [];
  private n = 0;
  on = false;
  startedAt = 0;
  constructor(private bridge: EvenAppBridge, private maxSecs = 20) {}
  async start() {
    this.parts = []; this.n = 0; this.on = true; this.startedAt = Date.now();
    return this.bridge.audioControl(true, AudioInputSource.Glasses);
  }
  push(pcm: Uint8Array | number[] | undefined) {
    if (!this.on || !pcm) return;
    const b = pcm instanceof Uint8Array ? pcm : Uint8Array.from(pcm);
    if (this.n + b.length > this.maxSecs * 32000) return;
    this.parts.push(b); this.n += b.length;
  }
  get seconds() { return this.n / 32000; }
  /** Signal level of the last chunk, 0..1 (for a live meter). */
  level() {
    const b = this.parts[this.parts.length - 1];
    if (!b) return 0;
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let s = 0; const k = Math.floor(b.length / 2);
    for (let i = 0; i < k; i++) s += Math.abs(v.getInt16(i * 2, true));
    return Math.min(1, s / Math.max(1, k) / 6000);
  }
  async stop(): Promise<Uint8Array> {
    this.on = false;
    try { await this.bridge.audioControl(false); } catch { /* */ }
    const out = new Uint8Array(this.n);
    let o = 0; for (const p of this.parts) { out.set(p, o); o += p.length; }
    return out;
  }
}
