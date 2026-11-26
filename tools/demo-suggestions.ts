// Record Claude reply suggestions for the demo chats: node tools/demo-suggestions.ts [dev server URL]
// Asks the dev server (/dev/api/suggest, small Claude calls) once for each demo chat state: the
// start messages, and each "extra" message the demo can add. Writes public/demo-suggestions.json,
// keyed like CachedSuggestions (chat name | last message text). About 16 calls.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { MOCK, ME, cacheKey, type Message } from '../src/chats.ts';

const base = process.argv[2] || 'http://127.0.0.1:5174';
const FILE = 'public/demo-suggestions.json';
// Keep the keys of an earlier run: a key that gets no AI answer this time keeps its old replies.
const out: Record<string, string[]> = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
const msg = ([from, text]: [string, string]): Message => ({ from, text, t: 0 });
let calls = 0, misses = 0;   // calls include retries; misses = states with no AI answer after 3 tries
for (const c of Object.values(MOCK)) {
  const states = [c.msgs.map(msg), ...c.extra.map((e) => [...c.msgs.map(msg), msg(e)])];
  for (const messages of states) {
    let r: Response, j: { replies?: string[]; source?: string; note?: string } = {};
    for (let tryN = 0; ; tryN++) {   // the model sometimes answers with no JSON: try 3 times
      r = await fetch(base + '/dev/api/suggest', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat: c.name, me: ME.firstName, messages: messages.map((m) => ({ from: m.from, text: m.text })) }),
      });
      j = await r.json();
      calls++;
      if ((r.ok && j.source !== 'canned') || tryN >= 2) break;
    }
    if (!r.ok || j.source === 'canned' || !j.replies?.length) { misses++; console.error('no AI answer:', c.name, j.note ?? r.status); continue; }
    out[cacheKey(c.name, messages)] = j.replies;
    if (messages.length === c.msgs.length) out[c.name + '|'] = j.replies;   // fallback for the chat
    console.log(cacheKey(c.name, messages), '->', j.replies.join(' / '));
  }
}
writeFileSync(FILE, JSON.stringify(out, null, 1) + '\n');
console.log(`${calls} calls, ${misses} without an AI answer, ${Object.keys(out).length} keys -> ${FILE}`);
if (misses && Object.keys(out).length < 16) process.exit(1);
