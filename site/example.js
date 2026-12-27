// An invented group, so people can try the page without a chat of their own.
export function exampleChat() {
  let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * a.length)];
  //        name     talks laughs night asks  photos long  reacts emoji
  const who = [
    ['Ana', 9, .05, .02, .30, .04, 9, 6, '✨'], ['Bilal', 7, .28, .04, .08, .02, 5, 9, '😂'], ['Chloe', 5, .08, .03, .10, .22, 6, 4, '📸'],
    ['Dario', 4, .06, .35, .12, .03, 7, 3, '🌙'], ['Esther', 3, .04, .01, .09, .02, 24, 2, '🍋'], ['Finn', 2, .10, .02, .15, .05, 3, 12, '🔥']];
  const lines = ['ok', 'on my way', 'who is bringing the speaker', 'the train is late again', 'same place as last time', 'I found the photos from the lake'];
  const deal = who.flatMap((p, i) => Array(p[1]).fill(i)), keen = who.flatMap((p, i) => Array(p[7]).fill(i));
  const messages = []; let t = new Date(2026, 0, 2, 9).getTime() / 1000;
  while (messages.length < 1400) {
    const i = pick(deal), [, , laughs, night, asks, photos, long, , emoji] = who[i];
    t += rnd() < .12 ? 3600 * (7 + rnd() * 30) : 30 + rnd() * 900;
    let d = new Date(t * 1000);
    if (d.getHours() < 7 && rnd() > night * 2) { d.setHours(9 + Math.floor(rnd() * 12)); t = Math.max(t, d.getTime() / 1000); }
    const text = rnd() < photos ? '' : [Array.from({ length: Math.ceil(long / 5 * rnd() * 2) }, () => pick(lines)).join(' '), rnd() < asks ? '?' : '', rnd() < laughs ? 'haha' : '', rnd() < .12 ? emoji : ''].filter(Boolean).join(' ');
    const m = { t: Math.round(t), by: i, kind: text ? 'text' : 'image', text };
    if (rnd() < .4) m.rx = [...new Set([pick(keen), pick(keen)])].filter(k => k !== i && (i !== 4 || k !== 3)).map(k => [k, pick(['😂', '❤️', '👍', '🔥', '😮'])]);
    if (rnd() < .15) m.re = pick(deal);
    messages.push(m);
  }
  return { title: 'Lake house crew', hasReactions: true, people: who.map(p => p[0]), messages };
}
