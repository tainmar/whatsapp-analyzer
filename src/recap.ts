// Turns a chat into a small recap: names, scores and emojis. No message text goes in, because this
// is what the shared link carries. People are stored as positions in `p`.

import type { Chat } from './read.ts';

const EMOJI = /(?:\p{Regional_Indicator}{2}|[#*0-9]\ufe0f?\u20e3|\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?(?:\u200d\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?)*)/gu;
const LAUGH = /(?:^|[^\p{L}])(?:a?ha(?:ha)+h?|h[eé](?:h[eé])+|hi(?:hi)+|m+d+r+|p+t+d+r+|lo+l+|lmf?ao+|rofl|xpt+d+r+|ja(?:ja)+|k{3,}|mort de rire)(?![\p{L}])|[😂🤣😹]/iu;
const LINK = /https?:\/\/\S+/gi;
// Count every skin tone together, and ask for the colour version of old symbols such as the heart.
const plainEmoji = (e: string): string => {
  const bare = e.replace(/\ufe0f|\p{Emoji_Modifier}/gu, '');
  return /^\p{Emoji_Presentation}/u.test(bare) || [...bare].length > 1 ? bare : bare + '\ufe0f';
};
const HOUR = 3600;
const SILENCE = 6 * HOUR;

// Each title goes to one person: someone clearly above the group's average on it.
export const TITLES = [
  'megaphone', 'night', 'early', 'novelist', 'telegraph', 'icebreaker',
  'emoji', 'questions', 'photos', 'podcast', 'links', 'eraser',
  'laugh', 'caps', 'cheer', 'loved', 'weekend', 'few',
] as const;

export type TitleKey = (typeof TITLES)[number];

export const RANKS = [
  'talk', 'start', 'night', 'laugh', 'ask', 'long',
  'photos', 'gone', 'voice', 'given', 'loved',
] as const;

export type RankKey = (typeof RANKS)[number];

export type RankEntry = [person: number, value: number];
export type EmojiCount = [emoji: string, count: number];
export type SignatureEntry = [person: number, emoji: string, count: number];
export type PairEntry = [from: number, to: number, count: number];
export type TitleEntry = [person: number, title: TitleKey];
export type SilenceEntry = [from: number, hours: number, breaker: number];
export type BusiestEntry = [day: number, count: number];

export interface Recap {
  v: 1;
  g: string;
  y?: number;
  p: string[];
  n?: number;
  total: number;
  from: number;
  to: number;
  active?: number;
  who: number[];
  talk?: RankEntry[];
  hours: number[];
  busiest?: BusiestEntry;
  silence?: SilenceEntry;
  start?: RankEntry[];
  night?: RankEntry[];
  laugh?: RankEntry[];
  ask?: RankEntry[];
  long?: RankEntry[];
  photos?: RankEntry[];
  gone?: RankEntry[];
  voice?: RankEntry[];
  emoji?: EmojiCount[];
  mine?: SignatureEntry[];
  rx?: EmojiCount[];
  given?: RankEntry[];
  loved?: RankEntry[];
  fans?: PairEntry[];
  answers?: PairEntry[];
  known?: [from: number, to: number];      // reactions and replies are only known for this part of the period
  titles: TitleEntry[];
}

interface RawRecap {
  v: 1;
  g: string;
  y: number | null;
  p: string[];
  n: number;
  total: number;
  from: number;
  to: number;
  active: number;
  who: number[];
  talk: RankEntry[] | undefined;
  hours: number[];
  busiest: BusiestEntry | undefined;
  silence: SilenceEntry | undefined;
  start: RankEntry[] | undefined;
  night: RankEntry[] | undefined;
  laugh: RankEntry[] | undefined;
  ask: RankEntry[] | undefined;
  long: RankEntry[] | undefined;
  photos: RankEntry[] | undefined;
  gone: RankEntry[] | undefined;
  voice: RankEntry[] | undefined;
  emoji: EmojiCount[] | undefined;
  mine: SignatureEntry[] | undefined;
  rx: EmojiCount[] | undefined;
  given: RankEntry[] | undefined;
  loved: RankEntry[] | undefined;
  fans: PairEntry[] | undefined;
  answers: PairEntry[] | undefined;
  known: [from: number, to: number] | undefined;
  titles: TitleEntry[];
}

interface PersonStats {
  n: number;
  known: number;
  night: number;
  early: number;
  weekend: number;
  words: number;
  written: number;
  start: number;
  emoji: number;
  ask: number;
  photos: number;
  voice: number;
  secs: number;
  links: number;
  gone: number;
  laugh: number;
  caps: number;
  given: number;
  got: number;
  mine: Map<string, number>;
}

type NumericStatKey = Exclude<keyof PersonStats, 'mine'>;
type AwardedTitle = Exclude<TitleKey, 'few'>;

export const years = (chat: Chat): number[] =>
  [...new Set(chat.messages.map(m => new Date(m.t * 1000).getFullYear()))].sort((a, b) => b - a);

// What to call each person before anyone edits the names, because a shared link shows them.
// Phone numbers are hidden. Someone with one or two messages is left out: it can be a WhatsApp notice or a pasted line, not a person.
const NUMBER = /^[+(]?\d[\d\s().-]{5,}$/;
export function suggestNames(chat: Chat): string[] {
  const per = chat.people.map(() => 0);
  for (const m of chat.messages) per[m.by] = (per[m.by] ?? 0) + 1;
  const names: string[] = Array<string>(per.length).fill('');
  let unknown = 0;
  const order = per.map((_, i) => i).sort((a, b) => (per[b] ?? 0) - (per[a] ?? 0));
  for (const i of order) {
    if ((per[i] ?? 0) >= 3) {
      const person = chat.people[i] ?? '';
      if (NUMBER.test(person)) {
        do unknown++; while (chat.people.includes(`Unknown ${unknown}`));
        names[i] = `Unknown ${unknown}`;
      } else names[i] = person.slice(0, 60);
    }
  }
  return names;
}
export const suggestTitle = (chat: Pick<Chat, 'title'>): string =>
  NUMBER.test(chat.title) ? 'Our group' : chat.title.slice(0, 100);

// names: what to call each person, in the order of chat.people. Empty leaves that person out.
// Two people given the same name are counted as one.
export function makeRecap(chat: Chat, names: readonly string[], year: number | null = null): Recap | null {
  const p: string[] = [];
  const to = names.map(n => {
    const name = n.trim();
    if (!name) return -1;
    const i = p.indexOf(name);
    return i >= 0 ? i : p.push(name) - 1;
  });
  const list = chat.messages.filter(m => (to[m.by] ?? -1) >= 0 && (!year || new Date(m.t * 1000).getFullYear() === year));
  const firstMsg = list[0];
  const lastMsg = list.at(-1);
  if (!firstMsg || !lastMsg || !p.length) return null;

  const S: PersonStats[] = p.map(() => ({
    n: 0, known: 0, night: 0, early: 0, weekend: 0, words: 0, written: 0, start: 0, emoji: 0, ask: 0,
    photos: 0, voice: 0, secs: 0, links: 0, gone: 0, laugh: 0, caps: 0, given: 0, got: 0, mine: new Map<string, number>(),
  }));
  const hours: number[] = Array<number>(24).fill(0);
  const days = new Map<number, number>();
  const emojis = new Map<string, number>();
  const rxEmojis = new Map<string, number>();
  const fans = new Map<number, number>();
  const answers = new Map<number, number>();
  const add = <K>(map: Map<K, number>, k: K, n = 1): void => { map.set(k, (map.get(k) || 0) + n); };
  let known: [from: number, to: number] | null = null;
  let last: number | null = null;
  let silence: [from: number, gap: number, breaker: number] | null = null;

  for (const m of list) {
    const i = to[m.by];
    if (i === undefined || i < 0) continue;
    const s = S[i];
    if (!s) continue;
    const d = new Date(m.t * 1000);
    const h = d.getHours();
    s.n++;
    if (chat.source !== 'both' || m.known) { s.known++; known = [known?.[0] ?? m.t, m.t]; }
    hours[h] = (hours[h] ?? 0) + 1;
    add(days, new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 1000);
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
      const text = m.text.replace(LINK, ' ');
      const found = text.match(EMOJI) || [];
      const words = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || [];
      if (words.length) { s.written++; s.words += words.length; }
      for (const e of new Set(found.map(plainEmoji))) {
        if (!/^[©®™\d#*]/.test(e)) { s.emoji++; add(emojis, e); add(s.mine, e); }
      }
      if (text.includes('?')) s.ask++;
      if (LAUGH.test(text)) s.laugh++;
      const letters = text.replace(/[^\p{L}]/gu, '');
      if (letters.length >= 6 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) s.caps++;
    }
    for (const [who, e] of m.rx || []) {
      const from = to[who];
      if (from === undefined || from < 0 || from === i) continue;
      const fromStats = S[from];
      if (!fromStats) continue;
      fromStats.given++;
      s.got++;
      add(rxEmojis, plainEmoji(e));
      add(fans, from * 1000 + i);
    }
    if (m.re !== undefined) {
      const target = to[m.re];
      if (target !== undefined && target >= 0 && target !== i) add(answers, i * 1000 + target);
    }
  }

  const total = list.length;
  const enough = Math.max(20, total * 0.005);
  const regular = S.map(s => s.n >= enough);
  // Reactions received are counted per message whose reactions are known, so a file that has them for a few months stays fair.
  const enoughKnown = Math.max(20, S.reduce((n, s) => n + s.known, 0) * 0.005);
  const received = (s: PersonStats): number => (s.known >= enoughKnown ? (100 * s.got) / s.known : 0);
  const top = <K>(map: Map<K, number>, n: number): [K, number][] =>
    [...map].sort((a, b) => b[1] - a[1]).slice(0, n);
  // A ranking is kept only if it says something: at least three people and a leader with real evidence.
  const rank = (score: (s: PersonStats) => number, evidence: (s: PersonStats) => number, least = 5): RankEntry[] | undefined => {
    const rows = S
      .map((s, i): [number, number, number] => [i, score(s), evidence(s)])
      .filter(([i, v]) => regular[i] && v > 0)
      .sort((a, b) => b[1] - a[1]);
    const leader = rows[0];
    return rows.length >= 3 && leader && leader[2] >= least
      ? rows.slice(0, 8).map(([i, v]): RankEntry => [i, Math.round(v * 10) / 10])
      : undefined;
  };
  const per100 = (k: NumericStatKey) => (s: PersonStats): number => (100 * s[k]) / s.n;
  const pairs = (map: Map<number, number>): PairEntry[] | undefined => {
    const r = top(map, 5);
    const leader = r[0];
    return r.length >= 3 && leader && leader[1] >= 3
      ? r.map(([k, n]): PairEntry => [Math.floor(k / 1000), k % 1000, n])
      : undefined;
  };
  const signature: SignatureEntry[] = S.flatMap((s, i): SignatureEntry[] => {
    if (!regular[i]) return [];
    const best = [...s.mine]
      .filter(([, n]) => n >= 3)
      .map(([e, n]): [string, number, number] => [e, n, (n * n) / (emojis.get(e) || 1)])
      .sort((a, b) => b[2] - a[2])[0];
    return best ? [[i, best[0], best[1]]] : [];
  }).sort((a, b) => b[2] - a[2]).slice(0, 8);
  const busiest: BusiestEntry | undefined = top(days, 1)[0];

  // Titles
  const measures: Record<AwardedTitle, readonly [(s: PersonStats) => number, (s: PersonStats) => number]> = {
    megaphone: [s => s.n, s => s.n],
    night: [per100('night'), s => s.night],
    early: [per100('early'), s => s.early],
    weekend: [per100('weekend'), s => s.weekend],
    novelist: [s => s.words / (s.written || 1), s => s.written],
    telegraph: [s => (s.written ? 1 / (s.words / s.written) : 0), s => s.written],
    icebreaker: [s => s.start, s => s.start],
    emoji: [per100('emoji'), s => s.emoji],
    questions: [per100('ask'), s => s.ask],
    photos: [per100('photos'), s => s.photos],
    podcast: [per100('voice'), s => s.voice],
    links: [per100('links'), s => s.links],
    eraser: [per100('gone'), s => s.gone],
    laugh: [per100('laugh'), s => s.laugh],
    caps: [per100('caps'), s => s.caps],
    cheer: [s => s.given, s => s.given],
    loved: [received, s => s.got],
  };
  const claims: [ratio: number, person: number, title: AwardedTitle][] = [];
  for (const [title, [score, evidence]] of Object.entries(measures) as [AwardedTitle, readonly [(s: PersonStats) => number, (s: PersonStats) => number]][]) {
    const all = S.filter((_, i) => regular[i]).map(score);
    const mean = all.reduce((a, b) => a + b, 0) / (all.length || 1);
    if (mean > 0) {
      S.forEach((s, i) => {
        if (regular[i] && evidence(s) >= 5 && score(s) > mean) claims.push([score(s) / mean, i, title]);
      });
    }
  }
  const titles = new Map<number, AwardedTitle>();
  const used = new Set<AwardedTitle>();
  for (const [, i, title] of claims.sort((a, b) => b[0] - a[0])) {
    if (!titles.has(i) && !used.has(title)) { titles.set(i, title); used.add(title); }
  }
  const order = S.map((_, i) => i).sort((a, b) => (S[b]?.n ?? 0) - (S[a]?.n ?? 0));
  const topEmojis = top(emojis, 5);
  const topRx = top(rxEmojis, 5);

  return onlyShown({
    v: 1,
    g: chat.title,
    y: year,
    p,
    n: S.filter(s => s.n).length,
    total,
    from: firstMsg.t,
    to: lastMsg.t,
    active: days.size,
    who: order.filter(i => regular[i]).slice(0, 10),
    talk: rank(s => s.n, s => s.n),
    hours,
    busiest,
    silence: silence && silence[1] >= 24 * HOUR ? [silence[0], Math.round(silence[1] / HOUR), silence[2]] : undefined,
    start: rank(s => s.start, s => s.start),
    night: rank(per100('night'), s => s.night),
    laugh: rank(per100('laugh'), s => s.laugh),
    ask: rank(per100('ask'), s => s.ask),
    long: rank(s => s.words / (s.written || 1), s => s.written, 20),
    photos: rank(s => s.photos, s => s.photos),
    gone: rank(s => s.gone, s => s.gone),
    voice: rank(s => s.voice, s => s.voice),
    emoji: topEmojis.length >= 3 ? topEmojis : undefined,
    mine: signature.length >= 3 ? signature : undefined,
    rx: topRx.length >= 3 ? topRx : undefined,
    given: rank(s => s.given, s => s.given),
    loved: rank(received, s => s.got),
    fans: pairs(fans),
    answers: pairs(answers),
    known: known && (known[0] - firstMsg.t > 24 * HOUR || lastMsg.t - known[1] > 24 * HOUR) ? known : undefined,
    titles: order.filter(i => (S[i]?.n ?? 0) > 0).slice(0, 24).map((i): TitleEntry => [i, titles.get(i) || 'few']),
  });
}

// Drops empty cards, then every name that no card shows, so the link holds nobody it doesn't need.
function onlyShown(recap: RawRecap): Recap {
  const shown: number[] = [];
  const at = (i: number): number => {
    const k = shown.indexOf(i);
    return k >= 0 ? k : shown.push(i) - 1;
  };
  const out: Recap = {
    v: 1,
    g: recap.g,
    p: [],
    n: recap.n,
    total: recap.total,
    from: recap.from,
    to: recap.to,
    active: recap.active,
    who: recap.who.map(at),
    hours: recap.hours,
    titles: [],
  };
  if (recap.y !== null) out.y = recap.y;
  if (recap.busiest) out.busiest = recap.busiest;
  if (recap.silence) out.silence = [recap.silence[0], recap.silence[1], at(recap.silence[2])];
  for (const k of RANKS) {
    const rows = recap[k];
    if (rows) out[k] = rows.map(([i, v]): RankEntry => [at(i), v]);
  }
  if (recap.emoji) out.emoji = recap.emoji;
  if (recap.mine) out.mine = recap.mine.map(([i, e, n]): SignatureEntry => [at(i), e, n]);
  if (recap.rx) out.rx = recap.rx;
  out.titles = recap.titles.map(([i, t]): TitleEntry => [at(i), t]);
  if (recap.fans) out.fans = recap.fans.map(([i, j, n]): PairEntry => [at(i), at(j), n]);
  if (recap.answers) out.answers = recap.answers.map(([i, j, n]): PairEntry => [at(i), at(j), n]);
  if (recap.known && (out.rx || out.given || out.loved || out.fans || out.answers)) out.known = recap.known;
  out.p = shown.map(i => recap.p[i] ?? '');
  return out;
}

// ---- The link. Everything sits after the #, which browsers never send to a server. ----
const squeeze = async (
  bytes: Uint8Array<ArrayBuffer>,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

export async function toLink(recap: Recap): Promise<string> {
  const packed = await squeeze(new TextEncoder().encode(JSON.stringify(recap)), new CompressionStream('deflate-raw'));
  return btoa(String.fromCharCode(...packed)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function fromLink(text: string): Promise<Recap> {
  if (text.length > 20000) throw new Error('too long');
  const packed = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const raw = await squeeze(packed, new DecompressionStream('deflate-raw'));
  if (raw.length > 100000) throw new Error('too long');
  return checked(JSON.parse(new TextDecoder().decode(raw)));
}

const TITLE_SET: ReadonlySet<string> = new Set(TITLES);
const isTitleKey = (x: unknown): x is TitleKey => typeof x === 'string' && TITLE_SET.has(x);

// A link can be written by anyone, so accept only the exact shape we make.
export function checked(raw: unknown): Recap {
  function fail(): never { throw new Error('not a recap'); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail();
  const r = raw as Record<string, unknown>;
  const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;
  const str = (x: unknown, n: number): x is string => typeof x === 'string' && x.length > 0 && x.length <= n;
  const { v, g, p, total, from, to, who: whoList, hours, titles } = r;
  if (v !== 1 || !str(g, 100) || !Array.isArray(p) || !p.length || p.length > 1100 || !p.every((n): n is string => str(n, 60))) fail();
  const people: string[] = p;
  const who = (i: unknown): i is number => typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < people.length;
  const icon = (e: unknown): e is string => str(e, 40) && !/[\p{L}]/u.test(e);
  const isRank = (a: unknown): a is RankEntry[] =>
    Array.isArray(a) && a.length > 0 && a.length <= 8 && a.every((x): x is RankEntry => Array.isArray(x) && x.length === 2 && who(x[0]) && num(x[1]));
  const isEmojiList = (a: unknown): a is EmojiCount[] =>
    Array.isArray(a) && a.length <= 5 && a.every((x): x is EmojiCount => Array.isArray(x) && x.length === 2 && icon(x[0]) && num(x[1]));
  const isPairList = (a: unknown): a is PairEntry[] =>
    Array.isArray(a) && a.length <= 5 && a.every((x): x is PairEntry => Array.isArray(x) && x.length === 3 && who(x[0]) && who(x[1]) && num(x[2]));

  if (!num(total) || !num(from) || !num(to)) fail();
  if (!Array.isArray(whoList) || whoList.length > 10 || !whoList.every(who)) fail();
  if (!Array.isArray(hours) || hours.length !== 24 || !hours.every(num)) fail();
  if (!Array.isArray(titles) || titles.length > 24 || !titles.every((x): x is TitleEntry => Array.isArray(x) && x.length === 2 && who(x[0]) && isTitleKey(x[1]))) fail();

  const out: Recap = { v: 1, g, p: people, total, from, to, who: whoList, hours, titles };

  if (Object.hasOwn(r, 'n')) { const val = r.n; if (!num(val)) fail(); out.n = val; }
  if (Object.hasOwn(r, 'active')) { const val = r.active; if (!num(val)) fail(); out.active = val; }
  if (Object.hasOwn(r, 'known')) {
    const k = r.known;
    if (!Array.isArray(k) || k.length !== 2 || !num(k[0]) || !num(k[1])) fail();
    out.known = [k[0], k[1]];
  }
  if (Object.hasOwn(r, 'y')) { const val = r.y; if (!num(val)) fail(); out.y = val; }
  if (Object.hasOwn(r, 'busiest')) {
    const b = r.busiest;
    if (!Array.isArray(b) || b.length !== 2 || !num(b[0]) || !num(b[1])) fail();
    out.busiest = [b[0], b[1]];
  }
  if (Object.hasOwn(r, 'silence')) {
    const s = r.silence;
    if (!Array.isArray(s) || s.length !== 3 || !num(s[0]) || !num(s[1]) || !who(s[2])) fail();
    out.silence = [s[0], s[1], s[2]];
  }
  if (Object.hasOwn(r, 'emoji')) { const val = r.emoji; if (!isEmojiList(val)) fail(); out.emoji = val; }
  if (Object.hasOwn(r, 'rx')) { const val = r.rx; if (!isEmojiList(val)) fail(); out.rx = val; }
  if (Object.hasOwn(r, 'mine')) {
    const m = r.mine;
    if (!Array.isArray(m) || m.length > 8 || !m.every((x): x is SignatureEntry => Array.isArray(x) && x.length === 3 && who(x[0]) && icon(x[1]) && num(x[2]))) fail();
    out.mine = m;
  }
  if (Object.hasOwn(r, 'fans')) { const val = r.fans; if (!isPairList(val)) fail(); out.fans = val; }
  if (Object.hasOwn(r, 'answers')) { const val = r.answers; if (!isPairList(val)) fail(); out.answers = val; }
  for (const k of RANKS) {
    if (Object.hasOwn(r, k)) {
      const val = r[k];
      if (!isRank(val)) fail();
      out[k] = val;
    }
  }
  return out;
}
