// Turns a chat into a small recap: names, scores and emojis. No message text goes in, because this
// is what the shared link carries. People are stored as positions in `p`.

const EMOJI = /(?:\p{Regional_Indicator}{2}|[#*0-9]\ufe0f?\u20e3|\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?(?:\u200d\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?)*)/gu;
const LAUGH = /(?:^|[^\p{L}])(?:a?ha(?:ha)+h?|h[eé](?:h[eé])+|hi(?:hi)+|m+d+r+|p+t+d+r+|lo+l+|lmf?ao+|rofl|xpt+d+r+|ja(?:ja)+|k{3,}|mort de rire)(?![\p{L}])|[😂🤣😹]/iu;
const LINK = /https?:\/\/\S+/gi;
// Count every skin tone together, and ask for the colour version of old symbols such as the heart.
const plainEmoji = e => { const bare = e.replace(/\ufe0f|\p{Emoji_Modifier}/gu, ''); return /^\p{Emoji_Presentation}/u.test(bare) || [...bare].length > 1 ? bare : bare + '\ufe0f'; };
const HOUR = 3600, SILENCE = 6 * HOUR;

// Each title goes to one person: someone clearly above the group's average on it.
export const TITLES = ['megaphone', 'night', 'early', 'novelist', 'telegraph', 'icebreaker', 'emoji', 'questions', 'photos', 'podcast', 'links', 'eraser', 'laugh', 'caps', 'cheer', 'loved', 'weekend', 'few'];

export const years = chat => [...new Set(chat.messages.map(m => new Date(m.t * 1000).getFullYear()))].sort((a, b) => b - a);

// What to call each person before anyone edits the names, because a shared link shows them.
// Phone numbers are hidden. Someone with one or two messages is left out: it can be a WhatsApp notice or a pasted line, not a person.
const NUMBER = /^[+(]?\d[\d\s().-]{5,}$/;
export function suggestNames(chat) {
  const per = chat.people.map(() => 0); for (const m of chat.messages) per[m.by]++;
  const names = Array(per.length).fill(''); let unknown = 0;
  for (const i of per.map((_, i) => i).sort((a, b) => per[b] - per[a])) if (per[i] >= 3) names[i] = NUMBER.test(chat.people[i]) ? `Unknown ${++unknown}` : chat.people[i].slice(0, 60);
  return names;
}
export const suggestTitle = chat => NUMBER.test(chat.title) ? 'Our group' : chat.title.slice(0, 100);

// names: what to call each person, in the order of chat.people. Empty leaves that person out.
// Two people given the same name are counted as one.
export function makeRecap(chat, names, year = null) {
  const p = [], to = names.map(n => { const name = n.trim(); if (!name) return -1; const i = p.indexOf(name); return i >= 0 ? i : p.push(name) - 1; });
  const list = chat.messages.filter(m => to[m.by] >= 0 && (!year || new Date(m.t * 1000).getFullYear() === year));
  if (!list.length || !p.length) return null;
  const S = p.map(() => ({ n: 0, night: 0, early: 0, weekend: 0, words: 0, written: 0, start: 0, emoji: 0, ask: 0, photos: 0, voice: 0, secs: 0, links: 0, gone: 0, laugh: 0, caps: 0, given: 0, got: 0, mine: new Map() }));
  const hours = Array(24).fill(0), days = new Map(), emojis = new Map(), rxEmojis = new Map(), fans = new Map(), answers = new Map();
  const add = (map, k, n = 1) => map.set(k, (map.get(k) || 0) + n);
  let last = null, silence = null;
  for (const m of list) {
    const i = to[m.by], s = S[i], d = new Date(m.t * 1000), h = d.getHours();
    s.n++; hours[h]++; add(days, new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 1000);
    if (h < 5) s.night++; else if (h < 8) s.early++;
    if (d.getDay() % 6 === 0) s.weekend++;
    if (last !== null) {
      const gap = m.t - last;
      if (gap >= SILENCE) s.start++;
      if (!silence || gap > silence[1]) silence = [last, gap, i];
    }
    last = m.t;
    if (m.kind === 'image' || m.kind === 'video') s.photos++;
    if (m.kind === 'audio') { s.voice++; s.secs += m.secs || 0; }
    if (m.kind === 'deleted') s.gone++;
    if (m.text) {
      if (LINK.test(m.text)) s.links++;
      LINK.lastIndex = 0;
      const text = m.text.replace(LINK, ' '), found = text.match(EMOJI) || [], words = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || [];
      if (words.length) { s.written++; s.words += words.length; }
      for (const e of new Set(found.map(plainEmoji))) { if (!/^[©®™\d#*]/.test(e)) { s.emoji++; add(emojis, e); add(s.mine, e); } }
      if (text.includes('?')) s.ask++;
      if (LAUGH.test(text)) s.laugh++;
      const letters = text.replace(/[^\p{L}]/gu, '');
      if (letters.length >= 6 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) s.caps++;
    }
    for (const [who, e] of m.rx || []) {
      const from = to[who]; if (from < 0 || from === i) continue;
      S[from].given++; s.got++; add(rxEmojis, plainEmoji(e)); add(fans, from * 1000 + i);
    }
    if (m.re !== undefined && to[m.re] >= 0 && to[m.re] !== i) add(answers, i * 1000 + to[m.re]);
  }
  const total = list.length, enough = Math.max(20, total * 0.005), regular = S.map(s => s.n >= enough);
  const top = (map, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n);
  // A ranking is kept only if it says something: at least three people and a leader with real evidence.
  const rank = (score, evidence, least = 5) => {
    const rows = S.map((s, i) => [i, score(s), evidence(s)]).filter(([i, v]) => regular[i] && v > 0).sort((a, b) => b[1] - a[1]);
    return rows.length >= 3 && rows[0][2] >= least ? rows.slice(0, 8).map(([i, v]) => [i, Math.round(v * 10) / 10]) : undefined;
  };
  const per100 = k => s => 100 * s[k] / s.n;
  const pairs = map => { const r = top(map, 5); return r.length >= 3 && r[0][1] >= 3 ? r.map(([k, n]) => [Math.floor(k / 1000), k % 1000, n]) : undefined; };
  const signature = S.map((s, i) => {
    const best = [...s.mine].filter(([, n]) => n >= 3).map(([e, n]) => [e, n, n * n / emojis.get(e)]).sort((a, b) => b[2] - a[2])[0];
    return regular[i] && best ? [i, best[0], best[1]] : null;
  }).filter(Boolean).sort((a, b) => b[2] - a[2]).slice(0, 8);
  const busiest = top(days, 1)[0];

  // Titles
  const measures = {
    megaphone: [s => s.n, s => s.n], night: [per100('night'), s => s.night], early: [per100('early'), s => s.early], weekend: [per100('weekend'), s => s.weekend],
    novelist: [s => s.words / (s.written || 1), s => s.written], telegraph: [s => s.written ? 1 / (s.words / s.written) : 0, s => s.written],
    icebreaker: [s => s.start, s => s.start], emoji: [per100('emoji'), s => s.emoji], questions: [per100('ask'), s => s.ask], photos: [per100('photos'), s => s.photos],
    podcast: [per100('voice'), s => s.voice], links: [per100('links'), s => s.links], eraser: [per100('gone'), s => s.gone], laugh: [per100('laugh'), s => s.laugh], caps: [per100('caps'), s => s.caps],
    cheer: [s => s.given, s => s.given], loved: [per100('got'), s => s.got],
  };
  const claims = [];
  for (const [title, [score, evidence]] of Object.entries(measures)) {
    const all = S.filter((_, i) => regular[i]).map(score), mean = all.reduce((a, b) => a + b, 0) / (all.length || 1);
    if (mean > 0) S.forEach((s, i) => { if (regular[i] && evidence(s) >= 5 && score(s) > mean) claims.push([score(s) / mean, i, title]); });
  }
  const titles = new Map(), used = new Set();
  for (const [, i, title] of claims.sort((a, b) => b[0] - a[0])) if (!titles.has(i) && !used.has(title)) { titles.set(i, title); used.add(title); }
  const order = S.map((s, i) => i).sort((a, b) => S[b].n - S[a].n);

  return onlyShown({
    v: 1, g: chat.title, y: year, p, n: S.filter(s => s.n).length,
    total, from: list[0].t, to: list.at(-1).t, active: days.size,
    who: order.filter(i => regular[i]).slice(0, 10),
    talk: rank(s => s.n, s => s.n), hours, busiest, silence: silence && silence[1] >= 24 * HOUR ? [silence[0], Math.round(silence[1] / HOUR), silence[2]] : undefined,
    start: rank(s => s.start, s => s.start), night: rank(per100('night'), s => s.night), laugh: rank(per100('laugh'), s => s.laugh), ask: rank(per100('ask'), s => s.ask),
    long: rank(s => s.words / (s.written || 1), s => s.written, 20), photos: rank(s => s.photos, s => s.photos), gone: rank(s => s.gone, s => s.gone),
    voice: rank(s => s.voice, s => s.voice), emoji: top(emojis, 5).length >= 3 ? top(emojis, 5) : undefined, mine: signature.length >= 3 ? signature : undefined,
    rx: top(rxEmojis, 5).length >= 3 ? top(rxEmojis, 5) : undefined, given: rank(s => s.given, s => s.given), loved: rank(per100('got'), s => s.got), fans: pairs(fans), answers: pairs(answers),
    titles: order.filter(i => S[i].n).slice(0, 24).map(i => [i, titles.get(i) || 'few']),
  });
}
const RANKS = ['talk', 'start', 'night', 'laugh', 'ask', 'long', 'photos', 'gone', 'voice', 'given', 'loved'];
// Drops empty cards, then every name that no card shows, so the link holds nobody it doesn't need.
function onlyShown(recap) {
  const r = Object.fromEntries(Object.entries(recap).filter(([, v]) => v !== undefined && v !== null)), shown = [];
  const at = i => { const k = shown.indexOf(i); return k >= 0 ? k : shown.push(i) - 1; };
  r.who = r.who.map(at);
  if (r.silence) r.silence = [r.silence[0], r.silence[1], at(r.silence[2])];
  for (const k of [...RANKS, 'mine', 'titles']) if (r[k]) r[k] = r[k].map(([i, ...rest]) => [at(i), ...rest]);
  for (const k of ['fans', 'answers']) if (r[k]) r[k] = r[k].map(([i, j, n]) => [at(i), at(j), n]);
  return { ...r, p: shown.map(i => recap.p[i]) };
}

// ---- The link. Everything sits after the #, which browsers never send to a server. ----
const squeeze = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
export async function toLink(recap) {
  const packed = await squeeze(new TextEncoder().encode(JSON.stringify(recap)), new CompressionStream('deflate-raw'));
  return btoa(String.fromCharCode(...packed)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function fromLink(text) {
  if (text.length > 20000) throw new Error('too long');
  const packed = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const raw = await squeeze(packed, new DecompressionStream('deflate-raw'));
  if (raw.length > 100000) throw new Error('too long');
  return checked(JSON.parse(new TextDecoder().decode(raw)));
}

// A link can be written by anyone, so accept only the exact shape we make.
export function checked(r) {
  const fail = () => { throw new Error('not a recap'); };
  const num = x => typeof x === 'number' && Number.isFinite(x) && x >= 0, str = (x, n) => typeof x === 'string' && x.length > 0 && x.length <= n;
  if (r?.v !== 1 || !str(r.g, 100) || !Array.isArray(r.p) || !r.p.length || r.p.length > 1100 || !r.p.every(n => str(n, 60))) fail();
  const who = i => Number.isInteger(i) && i >= 0 && i < r.p.length, icon = e => str(e, 40) && !/[\p{L}]/u.test(e);
  const shape = {
    n: num, total: num, from: num, to: num, active: num, y: num, who: a => a.length <= 10 && a.every(who),
    hours: a => a.length === 24 && a.every(num), busiest: a => a.length === 2 && a.every(num), silence: a => a.length === 3 && num(a[0]) && num(a[1]) && who(a[2]),
    emoji: a => a.length <= 5 && a.every(([e, n]) => icon(e) && num(n)), rx: a => a.length <= 5 && a.every(([e, n]) => icon(e) && num(n)), mine: a => a.length <= 8 && a.every(([i, e, n]) => who(i) && icon(e) && num(n)),
    fans: a => a.length <= 5 && a.every(([i, j, n]) => who(i) && who(j) && num(n)), titles: a => a.length <= 24 && a.every(([i, t]) => who(i) && TITLES.includes(t)),
  };
  for (const k of RANKS) shape[k] = a => a.length > 0 && a.length <= 8 && a.every(([i, n]) => who(i) && num(n));
  shape.answers = shape.fans;
  for (const k of ['total', 'from', 'to', 'who', 'hours', 'titles']) if (!(k in r)) fail();
  const out = { v: 1, g: r.g, p: r.p };
  for (const k in shape) if (k in r) { if (!shape[k](r[k])) fail(); out[k] = r[k]; }
  return out;
}
