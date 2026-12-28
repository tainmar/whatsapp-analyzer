// node test/run.ts   (browser tests need Playwright with Chromium). All people here are invented.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import zlib from 'node:zlib';
import { chromium, devices, type BrowserContext, type BrowserContextOptions, type Locator, type Page } from 'playwright';
import { readFile, parseExport, parseRecapFile, type Chat } from '../src/read.ts';
import { makeRecap, toLink, fromLink, checked, suggestNames, suggestTitle, years } from '../src/recap.ts';
import { combine } from '../src/combine.ts';
import { exampleChat } from '../src/example.ts';

const SITE = new URL('../site/', import.meta.url);

const zip = (files: readonly (readonly [string, string])[]): Buffer<ArrayBuffer> => {      // smallest valid ZIP
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const [name, content] of files) {
    const n = Buffer.from(name);
    const raw = Buffer.from(content);
    const body = zlib.deflateRawSync(raw);
    const l = Buffer.alloc(30);
    const c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50); l.writeUInt16LE(8, 8); l.writeUInt32LE(body.length, 18); l.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50); c.writeUInt16LE(8, 10); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(l, n, body);
    central.push(c, n);
    at += 30 + n.length + body.length;
  }
  const dir = Buffer.concat(central);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, e]);
};

const iphone = [
  '\u200e[02/01/2026 09:00:00] Lake crew: \u200eLes messages et les appels sont chiffrés de bout en bout.',
  '\u200e[02/01/2026 09:00:01] Lake crew: \u200eAna a ajouté Bo.',
  '[02/01/2026 21:05:00] Ana: Salut: ça va ?',
  'deuxième ligne',
  '\u200e[13/01/2026 21:06:00] ~\u202fBo: \u200eimage absente',
  '\u200e[13/01/2026 21:07:00] Ana: \u200eVotre code de sécurité avec Bo a changé.',
  '\u200e[13/01/2026 21:08:00] Ana: \u200eVous avez supprimé ce message.',
  '\u200e[13/01/2026 21:09:00] Bo: \u200eSONDAGE\u00a0\u00a0:\nPizza ?\n\u200eOPTION\u00a0\u00a0: Oui (2\u00a0votes)',
  '[13/01/2026 21:10:00] Ana: c’est une photo de Bo \u200e<Ce message a été modifié>',
].join('\r\n');

// The invented group, as the two files people can have of it: everything from the phone, the end of it from the extension.
const lake = exampleChat();
const p2 = (n: number): string => String(n).padStart(2, '0');
interface Made { from?: number; to?: number; name?: (n: string, i: number) => string; title?: string }
const fromPhone = ({ from = 0, to, name = n => n, title = 'Lake', seconds = true }: Made & { seconds?: boolean } = {}): string =>
  [`[01/01/2026 08:00${seconds ? ':00' : ''}] ${title}: \u200eMessages are end-to-end encrypted.`, ...lake.messages.slice(from, to).map(m => {
    const d = new Date(m.t * 1000);
    const at = `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}${seconds ? `:${p2(d.getSeconds())}` : ''}`;
    return `[${at}] ${name(lake.people[m.by] ?? '', m.by)}: ${m.kind === 'image' ? '\u200eimage omitted' : m.text}`;
  })].join('\r\n');
const fromExtension = ({ from = 900, to, name = n => n, title = 'Lake', text = true, whole = false, say = t => t }: Made & { text?: boolean; whole?: boolean; say?: (t: string) => string } = {}): string =>
  JSON.stringify({
    format: 'chat-recap-2',
    group: title,
    coverage: { askedFrom: whole ? lake.messages[from]?.t : 0, reachedStart: whole },
    people: lake.people.map((n, i) => ({ id: `p${i}`, name: name(n, i) })),
    messages: lake.messages.slice(from, to).map(m => ({
      time: m.t, by: `p${m.by}`, type: m.kind === 'image' ? 'image' : 'chat', ...(text && m.kind === 'text' ? { text: say(m.text) } : {}),
      reactions: (m.rx ?? []).map(([by, emoji]) => ({ by: `p${by}`, emoji })),
      ...(m.re === undefined ? {} : { replyToBy: `p${m.re}` }),
    })),
  });
const readPhone = (o?: Parameters<typeof fromPhone>[0]): Chat => parseExport(fromPhone(o));
const readExtension = (o?: Parameters<typeof fromExtension>[0]): Chat => parseRecapFile(JSON.parse(fromExtension(o)));
const reactions = (c: Chat): number => c.messages.reduce((n, m) => n + (m.rx?.length ?? 0), 0);

const tests: Record<string, () => void | Promise<void>> = {
  'reads an iPhone export'() {
    const c = parseExport(iphone, 'WhatsApp Chat - x.zip');
    assert.equal(c.title, 'Lake crew');
    assert.deepEqual(c.people, ['Ana', 'Bo']);
    assert.deepEqual(c.messages.map(m => m.kind), ['text', 'image', 'deleted', 'poll', 'text']);
    assert.equal(c.messages[0]?.text, 'Salut: ça va ?\ndeuxième ligne');
    assert.equal(c.messages.at(-1)?.text, 'c’est une photo de Bo');
    const second = c.messages[1];
    assert.ok(second);
    assert.equal(new Date(second.t * 1000).getDate(), 13);
  },
  'reads Android and US exports'() {
    const a = parseExport(
      '02/01/2026, 21:05 - Messages are encrypted.\n02/01/2026, 21:05 - Ana: hello\n13/01/2026, 21:06 - Bo: <Media omitted>\n13/01/2026, 21:07 - Bo: This message was deleted',
      'WhatsApp Chat with Lake crew.txt',
    );
    assert.equal(a.title, 'Lake crew');
    assert.deepEqual(a.messages.map(m => m.kind), ['text', 'image', 'deleted']);
    const u = parseExport('[1/2/26, 9:05:00\u202fPM] Ana: hello\r\n[1/13/26, 12:06:00\u202fAM] Bo: hi');
    const second = u.messages[1];
    assert.ok(second);
    const d = new Date(second.t * 1000);
    assert.deepEqual([d.getMonth(), d.getDate(), d.getHours()], [0, 13, 0]);
  },
  async 'finds the chat in a ZIP full of photos, and refuses other files'() {
    const c = await readFile(new File([zip([['IMG-1.jpg', 'x'.repeat(5000)], ['notes.txt', 'a'], ['_chat.txt', iphone]])], 'WhatsApp Chat - x.zip'));
    assert.equal(c.messages.length, 5);
    await assert.rejects(readFile(new File([zip([['a.jpg', 'x']])], 'a.zip')), /no chat in this ZIP/);
    await assert.rejects(readFile(new File(['hello'], 'a.txt')), /does not look like/);
    await assert.rejects(readFile(new File(['{"a":1}'], 'a.json')), /not from the Group Chat Exporter/);
  },
  'reads the extension’s file, with reactions'() {
    const c = parseRecapFile({
      format: 'chat-recap-2',
      group: 'G',
      people: [{ id: 'p1', name: 'Ana' }, { id: 'p2', name: 'Bo' }],
      messages: [
        { n: 0, time: 1, by: 'p1', type: 'chat', text: 'x', reactions: [{ by: 'p2', emoji: '😂' }] },
        { n: 1, time: 2, by: 'p2', type: 'ptt', seconds: 9, replyTo: 0, replyToBy: 'p1' },
        { n: 2, time: 3, by: 'p1', type: 'event' },
      ],
    });
    assert.deepEqual(c.messages.map(m => [m.kind, m.rx, m.re, m.secs]), [['text', [[1, '😂']], undefined, undefined], ['audio', undefined, 0, 9]]);
    assert.equal(c.hasReactions, true);
  },
  async 'counts, merges, leaves people out, and survives the trip through a link'() {
    const c = exampleChat();
    const r = makeRecap(c, c.people);
    assert.ok(r);
    assert.ok(r.talk?.[0] && r.night?.[0] && r.laugh?.[0] && r.long?.[0] && r.given);
    const own = (i: number): number => c.messages.filter(m => m.by === i).length;
    assert.equal(r.total, 1400);
    assert.equal(r.p[r.talk[0][0]], 'Ana');
    assert.equal(r.talk[0][1], own(0));
    assert.equal(r.p[r.night[0][0]], 'Dario');
    assert.equal(r.p[r.laugh[0][0]], 'Bilal');
    assert.equal(r.p[r.long[0][0]], 'Esther');
    assert.equal(r.given.reduce((n, x) => n + x[1], 0), c.messages.reduce((n, m) => n + (m.rx?.length || 0), 0));
    assert.equal(new Set(r.titles.map(t => t[1])).size, 6, 'everyone gets their own title');
    const merged = makeRecap(c, ['Ana', 'Ana', 'Chloe', 'Dario', '', 'Finn']);
    assert.ok(merged && merged.talk?.[0]);
    assert.equal(merged.total, 1400 - own(4));
    assert.equal(merged.talk[0][1], own(0) + own(1));
    assert.ok(!JSON.stringify(merged).includes('Esther'));
    assert.equal(makeRecap(c, c.people.map(() => '')), null);
    assert.equal(makeRecap(c, c.people, 1999), null);
    assert.deepEqual(years(c), [2026]);
    const link = await toLink(r);
    assert.ok(link.length < 2500, String(link.length));
    assert.deepEqual(await fromLink(link), r);
    assert.ok(!JSON.stringify(r).includes('train is late'), 'no message text');
  },
  'joins the two files of a group and counts every message once'() {
    const late = lake.messages.slice(900);
    const lateReactions = late.reduce((n, m) => n + (m.rx?.length ?? 0), 0);
    const cases: Record<string, readonly [Chat, Chat]> = {
      'as they come': [readPhone(), readExtension()],
      'an export without seconds': [readPhone({ seconds: false }), readExtension()],
      'a file without message text': [readPhone(), readExtension({ text: false })],
      'neither seconds nor text': [readPhone({ seconds: false }), readExtension({ text: false })],
      'other names in each file': [readPhone({ name: n => (n === 'Finn' ? '+33 6 12 34 56 78' : n) }), readExtension({ name: n => (n === 'Ana' ? 'Me' : n) })],
      'edited messages': [readPhone(), readExtension({ say: t => (t.includes('train') ? `${t}, sorry` : t) })],
    };
    for (const [what, [phone, extension]] of Object.entries(cases)) {
      const both = combine(phone, extension);
      assert.ok(both, what);
      assert.equal(both.chat.messages.length, 1400, what);
      assert.equal(both.shared, 500, what);
      assert.equal(both.gap, null, what);
      assert.equal(reactions(both.chat), lateReactions, `${what}: reactions`);
      assert.deepEqual([...both.chat.people].sort(), [...lake.people].sort(), what);
      const place = lake.people.map(n => both.chat.people.indexOf(n));
      assert.deepEqual(both.chat.messages.map(m => m.by), lake.messages.map(m => place[m.by]), `${what}: everyone keeps their messages`);
      assert.ok(both.chat.messages.every((m, i) => m.kind !== 'text' || m.text.startsWith(lake.messages[i]?.text ?? '?')), `${what}: text`);
      assert.deepEqual(both.chat.messages.slice(900).map(m => (m.rx ?? []).map(([by, e]) => [both.chat.people[by], e])), late.map(m => (m.rx ?? []).map(([by, e]) => [lake.people[by], e])), `${what}: who reacted`);
    }
  },
  'joins files made in different time zones'() {
    for (const hours of [5, -9, 5.5]) {
      for (const text of [true, false]) {
        const phone = readPhone();
        const both = combine({ ...phone, messages: phone.messages.map(m => ({ ...m, t: m.t - hours * 3600 })) }, readExtension({ text }));
        assert.ok(both);
        assert.equal(both.chat.messages.length, 1400);
        assert.deepEqual(both.chat.messages.map(m => m.t), lake.messages.map(m => m.t), 'on this device’s clock');
      }
    }
  },
  'never joins two different groups, and says when a stretch is missing'() {
    let seed = 3;
    const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const start = lake.messages[900]?.t ?? 0, end = lake.messages.at(-1)?.t ?? 0;
    const other = parseRecapFile({
      format: 'chat-recap-2',
      group: 'Work',
      people: lake.people.map((n, i) => ({ id: `p${i}`, name: n })),        // the same people in another group
      messages: Array.from({ length: 300 }, (_, i) => ({ time: Math.floor(start + rnd() * (end - start)), by: `p${i % 6}`, type: 'chat', text: i % 5 ? `other ${i}` : 'ok' })).sort((a, b) => a.time - b.time),
    });
    assert.equal(combine(readPhone(), other), null);
    assert.equal(combine(readPhone({ to: 400 }), readExtension({ title: 'Work', name: n => `${n} from work` })), null, 'no overlap and nobody in common');
    const both = combine(readPhone({ to: 400 }), readExtension());
    assert.ok(both);
    assert.deepEqual(both.gap, [lake.messages[399]?.t, lake.messages[900]?.t]);
    assert.equal(both.chat.messages.length, 900);
    assert.equal(combine(readPhone({ to: 900 }), readExtension({ from: 899, whole: true }))?.gap, null);
  },
  async 'says since when reactions are known, and compares people fairly'() {
    const both = combine(readPhone(), readExtension());
    assert.ok(both);
    const r = makeRecap(both.chat, both.chat.people), only = makeRecap(readExtension(), lake.people);
    assert.ok(r && only);
    assert.equal(r.total, 1400);
    assert.deepEqual(r.known, [lake.messages[900]?.t, lake.messages.at(-1)?.t]);
    const named = (x: typeof r, k: 'loved' | 'given'): unknown => x[k]?.map(([i, v]) => [x.p[i], v]);
    assert.deepEqual(named(r, 'loved'), named(only, 'loved'), 'per message whose reactions are known');
    assert.deepEqual(named(r, 'given'), named(only, 'given'));
    assert.equal(only.known, undefined, 'one file covers its whole period');
    assert.deepEqual(await fromLink(await toLink(r)), r);
    assert.throws(() => checked({ ...r, known: ['a', 1] }));
    const old = JSON.parse(JSON.stringify(r)) as Record<string, unknown>;
    delete old.known;
    assert.equal(checked(old).known, undefined, 'links made before still open');
    const early = combine(readPhone(), readExtension({ from: 300, to: 700 }));
    assert.ok(early);
    assert.deepEqual(makeRecap(early.chat, early.chat.people)?.known, [lake.messages[300]?.t, lake.messages[699]?.t]);
  },
  'keeps coloured hearts and never says "the most" in a title'() {
    const c = exampleChat();
    const r = makeRecap(c, c.people);
    assert.ok(r?.rx?.some(([e]) => e === '❤️'));
    const app = readFileSync(new URL('app.js', SITE), 'utf8');
    const titles = app.slice(app.indexOf('const TITLES'), app.indexOf('// Rankings'));
    assert.ok(titles.length > 500 && !/\bmost\b|longest|shortest/i.test(titles));
  },
  async 'rejects tampered links'() {
    const c = exampleChat();
    const r = makeRecap(c, c.people);
    assert.ok(r);
    for (const bad of [
      { ...r, v: 2 },
      { ...r, p: ['x'.repeat(100)] },
      { ...r, talk: [[99, 1]] },
      { ...r, titles: [[0, 'constructor']] },
      { ...r, emoji: [['Send money', 1]] },
      { ...r, hours: ['a'] },
      null,
    ]) {
      assert.throws(() => checked(bad));
    }
    assert.ok(!('extra' in checked({ ...r, extra: 'x' })));
    await assert.rejects(fromLink('abc'));
  },
};

// The page, served as plain files with the exact headers from site/_headers. /bare/ serves it without them.
const headers: Record<string, string> = Object.fromEntries(
  [...readFileSync(new URL('_headers', SITE), 'utf8').matchAll(/^  ([A-Z][\w-]+): (.+)$/gm)].map(m => [m[1] ?? '', m[2] ?? '']),
);
const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript',
  css: 'text/css',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
};
const server = createServer((q, s) => {
  const reqUrl = q.url ?? '/';
  const bare = reqUrl.startsWith('/bare/');
  const f = (reqUrl.split('?')[0] ?? '/').slice(bare ? 6 : 1) || 'index.html';
  const u = new URL(f, SITE);
  if (!u.href.startsWith(SITE.href) || !existsSync(u)) { s.writeHead(404).end(); return; }
  const ext = f.split('.').pop() ?? '';
  s.writeHead(200, { ...(bare ? {} : headers), 'content-type': TYPES[ext] || 'text/plain' }).end(readFileSync(u));
});
await new Promise<void>(r => { server.listen(0, r); });
const addr = server.address();
if (!addr || typeof addr === 'string') throw new Error('Expected TCP address');
const URL0 = `http://localhost:${addr.port}/`;
const browser = await chromium.launch();

interface VisitSession {
  ctx: BrowserContext;
  page: Page;
  errors: string[];
  asked: string[];
  press: (name: string) => Promise<void>;
  playOn: (choose: (page: Page) => Promise<void>) => Promise<{ n: number; asks: number }>;
  wide: () => Promise<number>;
}

const visit = async (options: BrowserContextOptions = {}, url = URL0): Promise<VisitSession> => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'], ...options });
  const page = await ctx.newPage();
  const errors: string[] = [];
  const asked: string[] = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', r => asked.push(r.url()));
  await page.goto(url);
  const press = (name: string): Promise<void> => page.getByRole('button', { name, exact: true }).click();
  const wide = (): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const playOn = async (choose: (page: Page) => Promise<void>): Promise<{ n: number; asks: number }> => {
    let n = 0;
    let asks = 0;
    while (!(await page.getByRole('button', { name: 'Play again' }).count())) {
      if (await page.locator('.choices').count()) { asks++; await choose(page); }
      assert.ok((await wide()) <= 0, 'no sideways scroll on card ' + n);
      await press('Next');
      assert.ok(++n < 60);
    }
    return { n, asks };
  };
  return { ctx, page, errors, asked, press, playOn, wide };
};

Object.assign(tests, {
  async 'a link holds no piece of a message, no phone number and nobody it does not show'() {
    const secret = /surprise|Zoe|secret|rendez|33 6|Old friend/;
    const line: Record<string, (d: string, r: string) => string> = {
      android: (d, r) => `${d}, 21:05 - ${r}`,
      iphone: (d, r) => `[${d} 21:05:00] ${r}`,
    };
    const traps = [
      '23/05/2026 19:30 surprise party for Zoe: bring cake',
      '23/05/2026, 19:30: surprise: Zoe',
      '[19:30, 23/05/2026] Zoe: surprise',
      '2026-05-23 19:30 rendez-vous: ici',
    ];
    for (const [phone, say] of Object.entries(line)) {
      const senders = ['Ana', 'Bo', '+33 6 12 34 56 78'] as const;
      const rows = Array.from({ length: 90 }, (_, i) => say(`${10 + (i % 19)}/01/2026`, `${senders[i % 3]}: hello ${i}`));
      rows.push(
        say('29/01/2026', 'Ana: look at this'),
        ...traps,
        say('29/01/2026', 'Ana changed the subject to “Lake: secret”'),
        ...Array<string>(3).fill(say('10/01/2025', 'Old friend: hi')),
      );
      const c = parseExport(rows.join('\n'), 'WhatsApp Chat with Lake.txt');
      assert.ok(!c.people.some(n => /surprise|Zoe|rendez/.test(n)), `${phone}: ${c.people}`);
      assert.ok(c.messages.some(m => m.text.includes('surprise party')), 'it stays inside the message');
      const names = suggestNames(c);
      const r = makeRecap(c, names, 2026);
      assert.ok(r);
      assert.deepEqual([...r.p].sort(), ['Ana', 'Bo', 'Unknown 1']);
      assert.equal(r.n, 3);
      assert.ok(!secret.test(JSON.stringify(await fromLink(await toLink(r)))), phone);
    }
    assert.equal(suggestTitle({ title: '+33 6 12 34 56 78' }), 'Our group');
    assert.equal(suggestTitle({ title: 'Trip 2026' }), 'Trip 2026');
    const many: Chat = {
      title: 'Big',
      hasReactions: false,
      people: [...Array<undefined>(200)].map((_, i) => 'Person ' + i),
      messages: [...Array<undefined>(200)].flatMap((_, i) =>
        [...Array<undefined>(i < 5 ? 60 : 3)].map((_, k) => ({ t: 1767300000 + k * 60 + i, by: i, kind: 'text' as const, text: 'hi' })),
      ),
    };
    const big = makeRecap(many, many.people);
    assert.ok(big);
    assert.equal(big.n, 200);
    assert.ok(big.p.length <= 30, `${big.p.length} names for 200 people`);
    checked(JSON.parse(JSON.stringify(big)));
  },
  async 'guides people to an export, one full page per step, and says why we recommend the extension'() {
    const v = await visit({ viewport: { width: 390, height: 660 } });
    const p = v.page;
    const current = p.locator('.step:not([hidden])');
    const link = (name: string): Locator => p.getByRole('link', { name });
    const seen = async (): Promise<string> => (await current.locator('.text').innerText()).replace(/\s+/g, ' ');
    const pick = (name: string | RegExp): Promise<void> => p.getByRole('radio', { name }).check();
    // Fully on the screen, and not behind the Back and Next buttons.
    const inView = (l: Locator): Promise<boolean> => l.evaluate(e => {
      const box = e.getBoundingClientRect();
      const nav = document.querySelector('#steps nav')?.getBoundingClientRect();
      return box.top >= 0 && box.bottom <= (nav?.height ? nav.top : innerHeight);
    });
    // Each page: its title, a picture, no sideways scroll, and numbers on the picture that match the numbered instructions.
    const on = async (title: string): Promise<string> => {
      await p.getByRole('heading', { name: title }).waitFor();
      assert.equal(await current.count(), 1);
      assert.ok((await v.wide()) <= 0, title);
      const art = current.locator('.art');
      assert.ok(await art.isVisible(), title);
      assert.ok(((await art.getAttribute('aria-label')) ?? '').length > 30, title);
      const said = await current.locator('ol.do li:visible').count();
      if (said) assert.equal(await art.locator('.n:visible').count(), said, `${title}: numbers match`);
      return seen();
    };

    assert.ok(/^WhatsApp Wrapped/.test(await p.title()));
    assert.ok(await p.getByText('Unofficial: not made by WhatsApp').first().isVisible());
    assert.ok(await inView(link('Make your group’s Wrapped')), 'the main button needs no scrolling');
    await link('Make your group’s Wrapped').click();
    let t = await on('Choose your export');
    assert.ok(/Our Chrome extension Recommended Why: it keeps reactions.*could restrict your account/.test(t), t);
    assert.ok(await p.getByRole('radio', { name: /Our Chrome extension/ }).isChecked());
    const names = await p.locator('[data-step=choose] label > span > b:first-child').all();
    assert.equal(names.length, 2);
    for (const name of names) assert.ok(await inView(name), 'both choices are in view');
    await p.getByText('Biggest fans').waitFor();
    await v.press('Next');
    t = await on('Install the extension');
    assert.ok(/unzip.*Developer mode.*Load unpacked and pick the folder you just unzipped.*can’t load the manifest\?/.test(t), t);
    await v.press('Next');
    t = await on('Open your group');
    assert.ok(/Export group.*I agree.*Search for your group/.test(t), t);
    await v.press('Next');
    t = await on('Save the chat');
    assert.ok(/What Chrome already has Recommended.*as far back as WhatsApp Web allows.*From date.*Include message text.*Read this browser.*Save file/.test(t), t);
    assert.ok(!/Click 2\. Get older/.test(t), t);
    await pick(/Older messages too/);
    t = await on('Save the chat');
    assert.ok(/Click 1\. Read this browser.*Click 2\. Get older messages from my phone.*Click 4\. Save file/.test(t), t);
    await v.press('Next');
    await on('Add the file');
    assert.ok(await inView(p.locator('#drop')), 'the file button needs no scrolling');
    assert.ok(await p.locator('#which').isVisible() && !(await p.locator('#added').isVisible()));
    assert.equal(await p.getByRole('button', { name: 'Next' }).count(), 0);

    // The browser's Back button, the page's own one, and a link straight to a step.
    await p.goBack();
    await on('Save the chat');
    await v.press('Back');
    await on('Open your group');
    await p.goto(URL0 + '#save');
    await current.getByRole('link', { name: 'WhatsApp’s own export' }).click();
    const phones = [
      ['iPhone', /tap its name.*Export chat/, /Without media Recommended.*Save to Files/],
      ['Android', /⋮.*More.*Export chat/, /Without media Recommended.*Drive/],
    ] as const;
    for (const [phone, how, where] of phones) {
      await on('Find Export chat');
      await pick(phone);
      t = await on('Find Export chat');
      assert.ok(how.test(t), t);
      await v.press('Next');
      t = await on('Save it without media');
      assert.ok(where.test(t), t);
      await v.press('Back');
    }
    await v.press('Back');
    await v.press('Back');
    await p.goto(URL0);
    await link('I already have my file').click();
    await on('Add the file');
    await v.press('Back');
    await p.getByRole('heading', { name: 'How well do you know your group?' }).waitFor();
    assert.deepEqual(v.errors, []);
    await v.ctx.close();

    // On a computer the page is one screen, with the picture filling the right half.
    const d = await visit({ viewport: { width: 1280, height: 800 } }, URL0 + '#install');
    const art = await d.page.locator('[data-step=install] .art').boundingBox();
    const text = await d.page.locator('[data-step=install] .text').boundingBox();
    assert.ok(art && text);
    assert.ok(art.x >= 639 && art.height >= 799 && text.x + text.width <= 640, JSON.stringify([art, text]));
    assert.ok(!(await d.page.getByText('You need a computer').isVisible()));
    await d.ctx.close();

    // On a phone, people are told they need a computer and can send themselves the link.
    const a = await visit({ ...devices['Pixel 7'] }, URL0 + '#install');
    await a.page.getByText('You need a computer').waitFor();
    await a.page.evaluate(() => { navigator.share = d => { document.title = d?.url ?? ''; return Promise.resolve(); }; });
    await a.press('Send the link');
    assert.equal(await a.page.title(), URL0 + '#install');
    await a.page.goto(URL0 + '#export');
    assert.ok(await a.page.getByRole('radio', { name: 'Android' }).isChecked());
    await a.page.goto(URL0);
    await a.page.locator('#file').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('nope') });
    await a.page.getByRole('heading', { name: 'Add the file' }).waitFor();
    await a.page.getByText('does not look like').waitFor();
    assert.ok(await a.page.locator('#problem').evaluate(e => {
      const r = e.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight;
    }), 'the problem is in view');
    await a.ctx.close();
  },
  async 'plays from upload to a shared link, sending nothing'() {
    const c = exampleChat();
    const long = 'Bartholomew-Alexander Featherstonehaugh the Third of Lake House';
    const txt = c.messages.map(m => {
      const d = new Date(m.t * 1000);
      const sender = (c.people[m.by] ?? '').replace('Bilal', long);
      return `[${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}] ${sender}: ${m.kind === 'image' ? '\u200eimage omitted' : m.text}`;
    }).join('\r\n');
    const v = await visit();
    await v.page.locator('#file').setInputFiles({ name: 'WhatsApp Chat - Lake.zip', mimeType: 'application/zip', buffer: zip([['_chat.txt', txt]]) });
    await v.page.getByText('1,400 messages from 6 people').waitFor();
    await v.page.getByLabel('Name shown for Ana').fill('<img src=x onerror=alert(1)>');
    assert.ok((await v.wide()) <= 0);
    await v.press('Start');
    const { asks } = await v.playOn(p => p.locator('.choices button').first().click());
    assert.ok(asks >= 6);
    await v.page.getByRole('heading', { name: /You got \d+ of/ }).waitFor();
    await v.press('Share with the group');
    await v.page.getByText('Link copied').waitFor();
    const link = await v.page.evaluate(() => navigator.clipboard.readText());
    assert.ok(link.startsWith(URL0 + '#r='));
    assert.equal(await v.page.locator('img').count(), 0);
    assert.deepEqual(v.errors, []);
    assert.ok(v.asked.every(u => u.startsWith(URL0)));
    const w = await visit({}, link);
    await w.page.getByRole('heading', { name: 'Lake' }).waitFor();
    const s = await w.playOn(p => p.getByRole('button', { name: 'Just show me' }).click());
    assert.equal(s.asks, asks);
    await w.page.getByText('You got 0 of').waitFor();
    assert.ok(w.asked.every(u => !u.includes('#') && !u.includes('r=')));
    assert.deepEqual(w.errors, []);
    await v.ctx.close();
    await w.ctx.close();
  },
  async 'takes both files at once or one after the other, in any order'() {
    const file = (name: string, text: string) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
    const phone = file('WhatsApp Chat - Lake.txt', fromPhone({ name: n => (n === 'Finn' ? '+33 6 12 34 56 78' : n) }));
    const extension = file('group-chat-export.json', fromExtension());
    const heard = (v: VisitSession): Locator => v.page.getByText('500 messages are in both and count once.');

    const v = await visit();
    await v.page.locator('#file').setInputFiles([extension, phone]);
    await heard(v).waitFor();
    await v.page.getByText('1,400 messages from 6 people').waitFor();
    assert.ok((await v.wide()) <= 0);
    await v.press('Start');
    const labels = new Set<string>();
    await v.playOn(async p => { await p.locator('.choices button').first().click(); for (const s of await p.locator('.since').allInnerTexts()) labels.add(s); });
    assert.equal(labels.size, 1);
    assert.match([...labels][0] ?? '', /^Since \d+ \w+ 2026$/);
    await v.press('Share with the group');
    await v.page.getByText('Link copied').waitFor();
    assert.ok(!(await v.page.evaluate(() => navigator.clipboard.readText())).includes('#check'));
    assert.deepEqual(v.errors, []);
    assert.ok(v.asked.every(u => u.startsWith(URL0)));
    await v.ctx.close();

    // The extension's file first. It stops early, so the page says so and asks for the other one. What was typed stays.
    const w = await visit({ timezoneId: 'America/New_York' });
    await w.page.locator('#file').setInputFiles(extension);
    await w.page.getByRole('heading', { name: 'Add the older messages' }).waitFor();
    await w.page.getByText(/^This file starts on \d+ \w+ 2026, because/).waitFor();
    await w.page.getByText('How to get it').click();
    await w.page.getByText('500 messages from 6 people').waitFor();
    await w.page.getByLabel('Name shown for Ana').fill('Annie');
    await w.page.getByLabel('Name shown for Finn').fill('Finny');
    await w.page.getByLabel('Group name').fill('Lake 2026');
    await w.page.getByRole('link', { name: 'Show me with pictures' }).click();
    await w.page.getByRole('heading', { name: 'Find Export chat' }).waitFor();
    await w.press('Next');
    await w.page.getByText('bring this one here too').waitFor();
    await w.press('Next');
    await w.page.getByText('Already added: the extension’s file of “Lake”. Now add WhatsApp’s own export').waitFor();
    await w.page.locator('#file').setInputFiles(phone);
    await heard(w).waitFor();
    assert.equal(await w.page.getByLabel('Name shown for Ana').inputValue(), 'Annie');
    assert.equal(await w.page.getByLabel('Name shown for Finn').inputValue(), 'Finny');
    assert.equal(await w.page.getByLabel('Group name').inputValue(), 'Lake 2026');
    await w.page.goBack();
    await w.page.getByText('Already added: both files of “Lake”').waitFor();
    await w.page.goForward();
    await heard(w).waitFor();
    assert.equal(await w.page.getByLabel('Name shown for Ana').inputValue(), 'Annie');
    assert.deepEqual(w.errors, []);
    await w.ctx.close();

    // The phone's export first, then the other one dropped on the page. Then a file of another group, and one that isn't a chat.
    const x = await visit({ viewport: { width: 1280, height: 800 } });
    await x.page.locator('#file').setInputFiles(phone);
    await x.page.getByRole('heading', { name: 'Add the reactions' }).waitFor();
    await x.page.getByLabel('Name shown for +33 6 12 34 56 78').fill('Fin');
    const drop = (f: { name: string; buffer: Buffer }): Promise<void> => x.page.evaluate(([name, text]) => {
      const data = new DataTransfer();
      data.items.add(new File([text], name));
      dispatchEvent(new DragEvent('drop', { dataTransfer: data, cancelable: true }));
    }, [f.name, f.buffer.toString()] as const);
    await drop(extension);
    await heard(x).waitFor();
    assert.equal(await x.page.getByLabel('Name shown for Finn').inputValue(), 'Fin', 'a typed name follows the person');
    await drop(file('notes.txt', 'nope'));
    await x.page.getByRole('alert').filter({ hasText: 'does not look like' }).waitFor();
    await drop(file('group-chat-export.json', fromExtension({ title: 'Work', say: () => 'something else', name: n => `${n} W` }).replace(/"time":(\d+)/g, (_, t: string) => `"time":${Number(t) + 41 * (Number(t) % 97)}`)));
    await x.page.getByRole('alert').filter({ hasText: 'don’t look like the same group' }).waitFor();
    await heard(x).waitFor();
    await x.press('Use only the extension’s file, “Work”');
    await x.page.getByRole('heading', { name: 'Work', exact: true }).waitFor();
    assert.equal(await x.page.getByLabel('Group name').inputValue(), 'Work');
    await x.page.locator('#setup input[type=file]').setInputFiles([phone, phone]);
    await x.page.getByText('These files are the same kind').waitFor();
    assert.deepEqual(x.errors, []);
    await x.ctx.close();
  },
  async 'keeps the promises on the page: works with the internet off, stores nothing'() {
    const v = await visit();
    await v.page.getByRole('link', { name: 'Is this safe?' }).click();
    await v.page.getByRole('heading', { name: 'Is this safe?' }).waitFor();
    assert.ok((await v.wide()) <= 0);
    await v.ctx.setOffline(true);
    assert.equal(await v.page.evaluate(() => navigator.onLine), false);
    const before = v.asked.length;
    await v.page.locator('#file').setInputFiles({ name: 'WhatsApp Chat - Lake.zip', mimeType: 'application/zip', buffer: zip([['_chat.txt', iphone]]) });
    await v.page.getByText('5 messages from 2 people').waitFor();
    await v.press('Start');
    await v.playOn(p => p.locator('.choices button').first().click());
    await v.press('Share with the group');
    await v.page.getByText('Link copied').waitFor();
    assert.equal(v.asked.length, before, 'nothing was requested');
    assert.deepEqual(v.errors, []);
    assert.deepEqual(await v.ctx.cookies(), []);
    assert.equal(await v.page.evaluate(async () => localStorage.length + sessionStorage.length + (await indexedDB.databases()).length), 0);
    await v.ctx.close();
  },
  async 'the browser blocks the page from sending data, with or without the host’s headers'() {
    assert.ok(headers['Content-Security-Policy']?.includes("connect-src 'none'"));
    for (const url of [URL0, URL0 + 'bare/']) {
      const v = await visit({}, url);
      await v.page.getByRole('heading', { name: 'How well do you know your group?' }).waitFor();
      assert.deepEqual(v.errors, []);
      const tries = await v.page.evaluate(async () => {
        const no = () => 'blocked';
        const yes = () => 'sent';
        return [
          await fetch('/').then(yes, no),
          await fetch('https://example.com/', { mode: 'no-cors' }).then(yes, no),
          await new Promise<string>(r => { const i = new Image(); i.onload = () => r('sent'); i.onerror = () => r('blocked'); i.src = 'https://example.com/a.png'; }),
          await new Promise<string>(r => { try { const w = new WebSocket('wss://example.com'); w.onopen = () => r('sent'); w.onerror = () => r('blocked'); } catch { r('blocked'); } }),
        ];
      });
      assert.deepEqual(tries, ['blocked', 'blocked', 'blocked', 'blocked'], url);
      assert.ok(v.errors.filter(e => /Content Security Policy/.test(e)).length >= 4, 'blocked by the rule, not by chance');
      await v.ctx.close();
    }
  },
  async 'links to the code and copies a message for an AI audit'() {
    const v = await visit();
    const foot = v.page.locator('footer a');
    assert.deepEqual(await foot.evaluateAll(l => l.map(a => (a as HTMLAnchorElement).href)), ['https://github.com/tainmar/whatsapp-wrapped', 'https://github.com/tainmar/group-chat-exporter']);
    await v.press('Copy the message');
    await v.page.getByText('Copied. Paste it to your AI agent.').waitFor();
    const said = await v.page.evaluate(() => navigator.clipboard.readText());
    for (const part of ['https://whatswrapped.procrastination.land\n', 'tainmar/whatsapp-wrapped', 'tainmar/group-chat-exporter', "connect-src 'none'", "Don't ask me for my chat"]) {
      assert.ok(said.includes(part), part);
    }
    await v.page.getByText('Read the message').click();
    assert.equal((await v.page.locator('#audit').innerText()).trim(), said.trim(), 'people can read exactly what they send');
    assert.ok((await v.wide()) <= 0);
    assert.deepEqual(v.errors, []);
    await v.ctx.close();
    const w = await visit();
    await w.page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('no')); });
    await w.press('Copy the message');
    await w.page.getByText('Select the message below').waitFor();
    assert.ok((await w.page.evaluate(() => getSelection()?.toString() ?? '')).startsWith('Please audit'));
    await w.ctx.close();
  },
  async 'works with the keyboard, on small screens, and explains problems'() {
    const v = await visit({ viewport: { width: 320, height: 568 } });
    await v.page.locator('#file').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('nope') });
    await v.page.getByRole('alert').filter({ hasText: 'does not look like' }).waitFor();
    await v.page.goBack();
    await v.press('Try it with an invented group');
    await v.page.keyboard.press('ArrowRight');
    await v.page.getByRole('heading', { name: 'Who talks the most?' }).waitFor();
    await v.page.keyboard.press('ArrowRight');
    await v.page.getByRole('heading', { name: 'Who talks the most?' }).waitFor();
    await v.press('Ana');
    await v.page.getByText('You got it.').waitFor();
    await v.page.keyboard.press('ArrowLeft');
    await v.page.getByRole('heading', { name: 'Lake house crew' }).waitFor();
    await v.playOn(p => p.locator('.choices button').first().click());
    assert.deepEqual(v.errors, []);
    await v.ctx.close();
    const w = await visit({}, URL0 + '#r=broken');
    await w.page.getByText('This recap link is incomplete').waitFor();
    await w.ctx.close();
  },
});

let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  try {
    await run();
    console.log('ok  ', name);
  } catch (e) {
    failed++;
    console.log('FAIL', name, '\n    ', String(e instanceof Error ? e.stack : e).slice(0, 900));
  }
}
console.log(`${Object.keys(tests).length - failed} of ${Object.keys(tests).length} passed`);
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
