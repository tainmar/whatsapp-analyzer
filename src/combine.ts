// Joins the two files of one group. WhatsApp's own export has every message but no reactions. The extension's
// file has reactions and replies, but often only the recent months. Messages in both files count once.

import type { Chat, ChatMessage } from './read.ts';

export interface Combined {
  chat: Chat;
  shared: number;                                       // messages found in both files
  gap: readonly [from: number, to: number] | null;      // the phone's export ends before the extension's file starts
  moved: Record<'phone' | 'extension', number[]>;       // the new place of each person of each file
}

const HOUR = 3600;
const QUARTER = 900;
const NEAR = 120;             // seconds two copies of one message can be apart
const NUMBER = /^[+(]?\d[\d\s().-]{5,}$/;
const MARKS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

// Mentions are written differently in the two files, so only their place is compared.
const plain = (m: ChatMessage): string =>
  m.kind === 'text' ? m.text.replace(MARKS, '').replace(/<[^<>]*>\s*$/, '').replace(/@\S+/g, '@').replace(/\s+/g, ' ').trim() : '';
const sameName = (a: string, b: string): boolean => {
  const bare = (s: string): string => s.replace(MARKS, '').replace(/^~\s*/, '').replace(/\s+/g, ' ').trim().toLowerCase();
  return bare(a) !== '' && bare(a) === bare(b);
};
const isRealName = (name: string): boolean => !NUMBER.test(name) && !/^(Me|Unknown \d+)$/.test(name);
const add = <K>(map: Map<K, number>, key: K): void => { map.set(key, (map.get(key) ?? 0) + 1); };
const leader = <K>(map: Map<K, number>): [K, number] | undefined => [...map].sort((a, b) => b[1] - a[1])[0];

// WhatsApp's export writes the phone's clock without a time zone. If this computer is in another one, every copy is
// the same distance away, so the most frequent distance between equal texts is the difference. In steps of 15 minutes.
function clockShift(phone: readonly ChatMessage[], ours: readonly ChatMessage[], minutesOnly: boolean): number {
  const times = new Map<string, number[]>();
  for (const m of phone) {
    const text = plain(m);
    if (text) times.set(text, [...(times.get(text) ?? []).slice(-49), m.t]);
  }
  const votes = new Map<number, number>();
  for (const m of ours) {
    for (const t of times.get(plain(m)) ?? []) {
      const shift = Math.round((m.t - t) / QUARTER) * QUARTER;
      if (Math.abs(shift) <= 26 * HOUR && Math.abs(m.t - t - shift) <= NEAR) add(votes, shift);
    }
  }
  if ((leader(votes)?.[1] ?? 0) < 3) {      // a file saved without message text: compare the times alone
    votes.clear();
    const step = minutesOnly ? 60 : 1;
    const taken = new Set(phone.map(m => Math.floor(m.t / step)));
    for (let shift = -26 * HOUR; shift <= 26 * HOUR; shift += QUARTER) {
      for (const m of ours) if (taken.has(Math.floor((m.t - shift) / step))) add(votes, shift);
    }
  }
  const best = leader(votes);
  return best && best[1] > (votes.get(0) ?? 0) ? best[0] : 0;
}

// Returns null if the files don't look like the same group.
export function combine(phone: Chat, extension: Chat): Combined | null {
  const ours = extension.messages;
  const minutesOnly = phone.messages.every(m => m.t % 60 === 0);
  const shift = clockShift(phone.messages, ours, minutesOnly);
  const theirs = phone.messages.map(m => ({ ...m, t: m.t + shift })).sort((a, b) => a.t - b.t);
  const firstTheirs = theirs[0], lastTheirs = theirs.at(-1), firstOurs = ours[0], lastOurs = ours.at(-1);
  if (!firstTheirs || !lastTheirs || !firstOurs || !lastOurs) return null;

  // Two time zones don't change their clocks on the same day, so an hour more or less is possible too.
  const drifts = shift ? [0, HOUR, -HOUR] : [0];
  const texts = theirs.map(plain);
  const startAt = (t: number): number => {
    let lo = 0, hi = theirs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((theirs[mid]?.t ?? Infinity) < t) lo = mid + 1; else hi = mid;
    }
    return lo;
  };
  // Every message of the phone's export at most `span` seconds away from `t`, with its distance.
  const around = (t: number, span: number): [index: number, distance: number][] => {
    const out: [number, number][] = [];
    const slack = minutesOnly ? 59 : 0;     // "21:05" can be any second of that minute
    for (let i = startAt(t - span - slack); i < theirs.length; i++) {
      const d = t - (theirs[i]?.t ?? Infinity);
      if (d < -span) break;
      out.push([i, d < 0 ? -d : Math.max(0, d - slack)]);
    }
    return out;
  };
  const partner = new Map<ChatMessage, number>();
  const taken = new Set<number>();
  const pass = (span: number, fits: (m: ChatMessage, i: number, other: ChatMessage) => boolean): void => {
    for (const drift of drifts) {
      for (const m of ours) {
        if (partner.has(m)) continue;
        let best = -1, gap = Infinity;
        for (const [i, d] of around(m.t + drift, span)) {
          const other = theirs[i];
          if (other && d < gap && !taken.has(i) && fits(m, i, other)) { best = i; gap = d; }
        }
        if (best >= 0) { partner.set(m, best); taken.add(best); }
      }
    }
  };
  const tight = 2;
  pass(NEAR, (m, i) => { const text = plain(m); return text !== '' && text === texts[i]; });

  // Who is who. People are recognised by what they wrote and when, because the two files can name them differently.
  const votes = extension.people.map(() => new Map<number, number>());
  for (const [m, i] of partner) { const other = theirs[i]; const mine = votes[m.by]; if (other && mine) add(mine, other.by); }
  const alone = new Map<number, ChatMessage | null>();       // a message with only one candidate, which has no other candidate
  for (const m of ours) {
    const near = partner.has(m) ? [] : around(m.t, tight);
    if (near.length === 1 && near[0]) alone.set(near[0][0], alone.has(near[0][0]) ? null : m);
  }
  for (const [i, m] of alone) { const other = theirs[i]; const mine = m && votes[m.by]; if (other && mine && !taken.has(i)) add(mine, other.by); }
  let agreed = 0, asked = 0;
  const same = votes.map((mine, x): number => {
    const total = [...mine.values()].reduce((a, b) => a + b, 0), best = leader(mine);
    asked += total;
    agreed += best?.[1] ?? 0;
    const byName = phone.people.findIndex(name => sameName(name, extension.people[x] ?? ''));
    return best && best[1] >= 2 && best[1] >= total * 0.6 ? best[0] : byName >= 0 ? byName : best && best[1] === total ? best[0] : -1;
  });
  const samePerson = (m: ChatMessage, other: ChatMessage): boolean => same[m.by] === other.by;
  pass(tight, (m, _, other) => samePerson(m, other) && m.kind === other.kind);
  pass(tight, (m, _, other) => samePerson(m, other));
  pass(NEAR, (m, _, other) => samePerson(m, other) && m.kind !== 'text' && m.kind === other.kind);

  // The same group? Where the files overlap, most messages must be in both.
  const inside = ours.filter(m => m.t >= firstTheirs.t - NEAR && m.t <= lastTheirs.t + NEAR);
  const found = inside.filter(m => partner.has(m)).length;
  const known = extension.people.filter(name => phone.people.some(other => sameName(name, other))).length;
  const alike = sameName(phone.title, extension.title) || (known >= 2 && known >= Math.min(phone.people.length, extension.people.length) / 2);
  if (inside.length >= 5 ? found < inside.length / 2 || agreed < asked * 0.8 : !alike) return null;

  const people = [...phone.people];
  const place = same.map((p, x): number => {
    const name = extension.people[x] ?? '';
    if (p < 0) return people.push(name) - 1;
    if (!isRealName(people[p] ?? '') && isRealName(name)) people[p] = name;
    return p;
  });
  const messages: ChatMessage[] = theirs.filter((_, i) => !taken.has(i));
  for (const m of ours) {
    const i = partner.get(m);
    const other = i === undefined ? undefined : theirs[i];
    const out: ChatMessage = { ...m, by: place[m.by] ?? 0, known: true };
    if (other && !m.text) { out.text = other.text; if (m.kind === 'text') out.kind = other.kind; }
    if (m.rx) out.rx = m.rx.map(([who, emoji]) => [place[who] ?? 0, emoji]);
    if (m.re !== undefined) out.re = place[m.re] ?? 0;
    messages.push(out);
  }
  const reached = extension.asked !== undefined && !extension.short && extension.asked <= lastTheirs.t;
  return {
    chat: {
      title: isRealName(extension.title) && extension.title !== 'Our group' ? extension.title : phone.title,
      source: 'both',
      hasReactions: extension.hasReactions,
      people,
      messages: messages.sort((a, b) => a.t - b.t),
    },
    shared: partner.size,
    gap: firstOurs.t > lastTheirs.t && !reached ? [lastTheirs.t, firstOurs.t] : null,
    moved: { phone: phone.people.map((_, i) => i), extension: place },
  };
}
