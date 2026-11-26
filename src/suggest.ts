// Reply suggestions. The glasses code talks only to SuggestionSource.
// DevServerSuggestions asks the dev server (/dev/api/suggest), which calls Claude with a key that
// stays on the server. With no key (or no dev server) the canned replies are used.
import { cacheKey, type Message } from './chats';

export type SuggestCtx = { chat: string; me: string; messages: Message[] };
export type Suggestions = { replies: string[]; source: string; note?: string };

export interface SuggestionSource {
  suggest(ctx: SuggestCtx): Promise<Suggestions>;
}

export const CANNED = ['On my way.', 'Yes, OK.', 'Later, I am busy.'];

export class CannedSuggestions implements SuggestionSource {
  async suggest(): Promise<Suggestions> { return { replies: CANNED.slice(), source: 'canned' }; }
}

export class DevServerSuggestions implements SuggestionSource {
  constructor(private url = '/dev/api/suggest', private timeoutMs = 8000) {}
  async suggest(ctx: SuggestCtx): Promise<Suggestions> {
    try {
      const r = await fetch(this.url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(this.timeoutMs),
        body: JSON.stringify({ chat: ctx.chat, me: ctx.me, messages: ctx.messages.slice(-8).map((m) => ({ from: m.mine ? 'me' : m.from, text: m.text })) }),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = (await r.json()) as Suggestions;
      const replies = (j.replies ?? []).filter((s) => typeof s === 'string' && s.trim()).slice(0, 3);
      if (replies.length < 3) replies.push(...CANNED.filter((c) => !replies.includes(c)).slice(0, 3 - replies.length));
      return { replies, source: j.source ?? 'server', note: j.note };
    } catch (e) {
      return { replies: CANNED.slice(), source: 'canned', note: 'no dev server: ' + String((e as Error).message ?? e).slice(0, 60) };
    }
  }
}


/**
 * Static demo build: Claude suggestions recorded at build time (tools/demo-suggestions.ts writes
 * demo-suggestions.json). Lookup by chat + last message, then by chat, else the canned replies.
 */
export class CachedSuggestions implements SuggestionSource {
  private table: Promise<Record<string, string[]>>;
  constructor(url = './demo-suggestions.json') {
    this.table = fetch(url).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  }
  async suggest(ctx: SuggestCtx): Promise<Suggestions> {
    const t = await this.table;
    const hit = t[cacheKey(ctx.chat, ctx.messages)] ?? t[ctx.chat + '|'];
    return hit?.length ? { replies: hit.slice(0, 3), source: 'cached' } : { replies: CANNED.slice(), source: 'canned', note: 'not in the demo cache' };
  }
}
