// An invented group, so people can try the page without a chat of their own.

import type { Chat, ChatMessage, Reaction } from './read.ts';

type Persona = readonly [
  name: string,
  talks: number,
  laughs: number,
  night: number,
  asks: number,
  photos: number,
  long: number,
  reacts: number,
  emoji: string,
];

export function exampleChat(): Chat {
  let seed = 11;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = <T>(a: readonly T[]): T => {
    const item = a[Math.floor(rnd() * a.length)];
    if (item === undefined) throw new Error('empty');
    return item;
  };
  //        name     talks laughs night asks  photos long  reacts emoji
  const who: readonly Persona[] = [
    ['Ana', 9, 0.05, 0.02, 0.30, 0.04, 9, 6, '✨'],
    ['Bilal', 7, 0.28, 0.04, 0.08, 0.02, 5, 9, '😂'],
    ['Chloe', 5, 0.08, 0.03, 0.10, 0.22, 6, 4, '📸'],
    ['Dario', 4, 0.06, 0.35, 0.12, 0.03, 7, 3, '🌙'],
    ['Esther', 3, 0.04, 0.01, 0.09, 0.02, 24, 2, '🍋'],
    ['Finn', 2, 0.10, 0.02, 0.15, 0.05, 3, 12, '🔥'],
  ];
  const lines = ['ok', 'on my way', 'who is bringing the speaker', 'the train is late again', 'same place as last time', 'I found the photos from the lake'];
  const deal = who.flatMap((p, i) => Array<number>(p[1]).fill(i));
  const keen = who.flatMap((p, i) => Array<number>(p[7]).fill(i));
  const rxChoices = ['😂', '❤️', '👍', '🔥', '😮'] as const;
  const messages: ChatMessage[] = [];
  let t = new Date(2026, 0, 2, 9).getTime() / 1000;
  while (messages.length < 1400) {
    const i = pick(deal);
    const persona = who[i];
    if (!persona) continue;
    const [, , laughs, night, asks, photos, long, , emoji] = persona;
    t += rnd() < 0.12 ? 3600 * (7 + rnd() * 30) : 30 + rnd() * 900;
    const d = new Date(t * 1000);
    if (d.getHours() < 7 && rnd() > night * 2) {
      d.setHours(9 + Math.floor(rnd() * 12));
      t = Math.max(t, d.getTime() / 1000);
    }
    const text = rnd() < photos
      ? ''
      : [
          Array.from({ length: Math.ceil((long / 5) * rnd() * 2) }, () => pick(lines)).join(' '),
          rnd() < asks ? '?' : '',
          rnd() < laughs ? 'haha' : '',
          rnd() < 0.12 ? emoji : '',
        ].filter(Boolean).join(' ');
    const m: ChatMessage = { t: Math.round(t), by: i, kind: text ? 'text' : 'image', text };
    if (rnd() < 0.4) {
      m.rx = [...new Set([pick(keen), pick(keen)])]
        .filter(k => k !== i && (i !== 4 || k !== 3))
        .map((k): Reaction => [k, pick(rxChoices)]);
    }
    if (rnd() < 0.15) m.re = pick(deal);
    messages.push(m);
  }
  return { title: 'Lake house crew', hasReactions: true, people: who.map(p => p[0]), messages };
}
