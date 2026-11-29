// Telegram user client (MTProto through GramJS), inside the app page. No server, no bot.
// The session string is stored only through bridge.setLocalStorage (and localStorage on the dev
// server). It is never logged and never sent anywhere except to Telegram itself.
import { TelegramClient, Api } from 'telegram';
import { StringSession } from 'telegram/sessions';
import { NewMessage, type NewMessageEvent } from 'telegram/events';
import { Raw } from 'telegram/events';
import type { Chat, ChatSource, Me, Message } from './chats';
import { getItem, setItem } from './store';
import { loginUrl } from './qr';

const SESSION_KEY = 'newparadigm.tg.session';

export type TgConfig = { apiId: number; apiHash: string };
/** api_id / api_hash from the build config (VITE_TG_API_ID, VITE_TG_API_HASH). Null = not set. */
export function tgConfig(): TgConfig | null {
  const id = Number(import.meta.env.VITE_TG_API_ID), hash = String(import.meta.env.VITE_TG_API_HASH || '');
  return id && hash ? { apiId: id, apiHash: hash } : null;
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((res) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); res(); }, { once: true });
});

export type QrHandlers = {
  /** A new tg://login URL. ttlMs = time until Telegram drops the token. */
  onQr(url: string, ttlMs: number): void;
  /** 2FA: ask the user for the cloud password (on the phone page). */
  password(hint: string): Promise<string>;
  onPasswordError?(e: Error): void;
  signal?: AbortSignal;
};

export class TelegramLogin {
  readonly client: TelegramClient;
  private constructor(private cfg: TgConfig, session: string) {
    this.client = new TelegramClient(new StringSession(session), cfg.apiId, cfg.apiHash, {
      connectionRetries: 3, useWSS: true, deviceModel: 'NewParadigms (Even G2)', appVersion: '0.4', systemVersion: 'G2',
    });
    this.client.setLogLevel('none' as never);   // GramJS logs can carry auth data: keep them off
  }

  /** Make a client from the stored session (empty session when none). */
  static async create(cfg: TgConfig) {
    return new TelegramLogin(cfg, await getItem(SESSION_KEY, true));
  }

  /** True when the stored session still works. */
  async resume(): Promise<boolean> {
    if (!(await getItem(SESSION_KEY, true))) return false;
    await this.client.connect();
    return this.client.checkAuthorization();
  }

  private async saveSession() {
    await setItem(SESSION_KEY, (this.client.session as StringSession).save(), true);
  }

  static async forget() { await setItem(SESSION_KEY, '', true); }

  /** 2FA step, shared by the QR and the phone-number flows. */
  private async withPassword(h: Pick<QrHandlers, 'password' | 'onPasswordError'>) {
    await this.client.signInWithPassword(this.cfg, {
      password: async (hint?: string) => h.password(hint ?? ''),
      onError: async (e: Error) => { h.onPasswordError?.(e); return false; },   // false = ask again
    });
  }

  /** QR login: auth.exportLoginToken -> tg://login?token=... Refreshes the token before it expires. */
  async qrLogin(h: QrHandlers): Promise<void> {
    const c = this.client;
    await c.connect();
    let scanned = false;
    const wake = new AbortController();
    const handler = (u: unknown) => { if (u instanceof Api.UpdateLoginToken) { scanned = true; wake.abort(); } };
    c.addEventHandler(handler, new Raw({}));
    try {
      for (;;) {
        if (h.signal?.aborted) throw new Error('cancelled');
        let r: Api.auth.TypeLoginToken;
        try {
          r = await c.invoke(new Api.auth.ExportLoginToken({ apiId: this.cfg.apiId, apiHash: this.cfg.apiHash, exceptIds: [] }));
        } catch (e) {
          if ((e as { errorMessage?: string }).errorMessage === 'SESSION_PASSWORD_NEEDED') { await this.withPassword(h); break; }
          throw e;
        }
        if (r instanceof Api.auth.LoginTokenMigrateTo) {
          // The account lives on another data centre: switch, then import the token there.
          await c._switchDC(r.dcId);
          try {
            r = await c.invoke(new Api.auth.ImportLoginToken({ token: r.token }));
          } catch (e) {
            if ((e as { errorMessage?: string }).errorMessage === 'SESSION_PASSWORD_NEEDED') { await this.withPassword(h); break; }
            throw e;
          }
        }
        if (r instanceof Api.auth.LoginTokenSuccess) break;
        if (r instanceof Api.auth.LoginToken) {
          if (scanned) continue;   // scanned between two calls: export again for the result
          // expires is a unix time on the server clock. Refresh 5 s early; clamp for clock skew.
          const ttl = Math.min(60000, Math.max(10000, r.expires * 1000 - Date.now()));
          h.onQr(loginUrl(r.token), ttl);
          await sleep(ttl - 5000, AbortSignal.any([wake.signal, ...(h.signal ? [h.signal] : [])]));
        }
      }
    } finally {
      c.removeEventHandler(handler, new Raw({}));
    }
    await this.saveSession();
  }

  /** Phone number + code (+ 2FA) login. Fallback for a user with no second device. */
  async phoneLogin(phone: string, code: () => Promise<string>, h: Pick<QrHandlers, 'password' | 'onPasswordError'> & { onError(e: Error): void }) {
    await this.client.connect();
    await this.client.signInUser(this.cfg, {
      phoneNumber: phone,
      phoneCode: async () => code(),
      password: async (hint?: string) => h.password(hint ?? ''),
      onError: async (e: Error) => { h.onError(e); return true; },   // true = stop
    });
    await this.saveSession();
  }

  async logout() {
    try { await this.client.invoke(new Api.auth.LogOut()); } catch { /* offline */ }
    await TelegramLogin.forget();
  }
}

type Ent = Api.TypeInputPeer;
const senderName = (s: unknown) => {
  const o = s as { firstName?: string; title?: string } | undefined;
  return o?.firstName || o?.title || '?';
};

/** ChatSource on a logged-in Telegram client. */
export class TelegramChatSource implements ChatSource {
  readonly kind = 'telegram' as const;
  private ent = new Map<string, Ent>();
  private unreadN = new Map<string, number>();
  private meCache: Me | null = null;
  constructor(private c: TelegramClient) {}

  async me(): Promise<Me> {
    if (!this.meCache) {
      const u = (await this.c.getMe()) as Api.User;
      this.meCache = { firstName: u.firstName ?? '', username: u.username ?? undefined };
    }
    return this.meCache;
  }

  async listChats(): Promise<Chat[]> {
    const ds = await this.c.getDialogs({ limit: 40 });
    return ds.filter((d) => d.id && d.inputEntity).map((d) => {
      const id = d.id!.toString();
      this.ent.set(id, d.inputEntity);
      this.unreadN.set(id, d.unreadCount);
      return { id, name: d.title || d.name || id, unread: d.unreadCount };
    });
  }

  private async entity(chatId: string): Promise<Ent | string> {
    return this.ent.get(chatId) ?? chatId;
  }

  async lastMessages(chatId: string, n = 3): Promise<Message[]> {
    const ms = await this.c.getMessages(await this.entity(chatId), { limit: n });
    return ms.reverse().map((m) => ({
      id: m.id, from: m.out ? 'You' : senderName(m.sender), text: m.message || '[media]', t: m.date * 1000, mine: m.out,
      fromId: m.senderId?.toString(), mentioned: m.mentioned, closeFriend: !!(m.sender as Api.User | undefined)?.closeFriend,
    }));
  }

  async send(chatId: string, text: string) {
    await this.c.sendMessage(await this.entity(chatId), { message: text });
  }

  async forward(fromChatId: string, m: Message, toChatId: string) {
    const to = await this.entity(toChatId);
    if (m.id) await this.c.forwardMessages(to, { messages: [m.id], fromPeer: await this.entity(fromChatId) });
    else await this.c.sendMessage(to, { message: `Fwd ${m.from}: ${m.text}` });
  }

  unread(chatId: string) { return this.unreadN.get(chatId) ?? 0; }

  async markRead(chatId: string) {
    this.unreadN.set(chatId, 0);
    try { await this.c.markAsRead(await this.entity(chatId)); } catch { /* not critical */ }
  }

  onMessage(cb: (id: string, m: Message) => void) {
    const ev = new NewMessage({});
    const h = (e: NewMessageEvent) => {
      const m = e.message, id = m.chatId?.toString();
      if (!id) return;
      if (!m.out) this.unreadN.set(id, (this.unreadN.get(id) ?? 0) + 1);
      cb(id, {
        id: m.id, from: m.out ? 'You' : senderName(m.sender), text: m.message || '[media]', t: m.date * 1000, mine: m.out,
        fromId: m.senderId?.toString(), mentioned: m.mentioned, closeFriend: !!(m.sender as Api.User | undefined)?.closeFriend,
      });
    };
    this.c.addEventHandler(h, ev);
    return () => this.c.removeEventHandler(h, ev);
  }

  async close() { await this.c.disconnect(); }
}
