// node test/run.js   (browser tests need Playwright with Chromium). All people here are invented.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';
import { readFile, parseExport, parseRecapFile } from '../site/read.js';
import { makeRecap, toLink, fromLink, checked, suggestNames, suggestTitle, years } from '../site/recap.js';
import { exampleChat } from '../site/example.js';

const SITE = new URL('../site/', import.meta.url);
const { chromium } = createRequire(import.meta.url)('playwright');
const zip = files => {      // smallest valid ZIP
  const parts = [], central = []; let at = 0;
  for (const [name, content] of files) {
    const n = Buffer.from(name), raw = Buffer.from(content), body = zlib.deflateRawSync(raw), l = Buffer.alloc(30), c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50); l.writeUInt16LE(8, 8); l.writeUInt32LE(body.length, 18); l.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50); c.writeUInt16LE(8, 10); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(l, n, body); central.push(c, n); at += 30 + n.length + body.length;
  }
  const dir = Buffer.concat(central), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, e]);
};
const iphone = ['\u200e[02/01/2026 09:00:00] Lake crew: \u200eLes messages et les appels sont chiffrés de bout en bout.', '\u200e[02/01/2026 09:00:01] Lake crew: \u200eAna a ajouté Bo.',
  '[02/01/2026 21:05:00] Ana: Salut: ça va ?', 'deuxième ligne', '\u200e[13/01/2026 21:06:00] ~\u202fBo: \u200eimage absente', '\u200e[13/01/2026 21:07:00] Ana: \u200eVotre code de sécurité avec Bo a changé.',
  '\u200e[13/01/2026 21:08:00] Ana: \u200eVous avez supprimé ce message.', '\u200e[13/01/2026 21:09:00] Bo: \u200eSONDAGE\u00a0\u00a0:\nPizza ?\n\u200eOPTION\u00a0\u00a0: Oui (2\u00a0votes)', '[13/01/2026 21:10:00] Ana: c’est une photo de Bo \u200e<Ce message a été modifié>'].join('\r\n');

const tests = {
  'reads an iPhone export'() {
    const c = parseExport(iphone, 'WhatsApp Chat - x.zip');
    assert.equal(c.title, 'Lake crew'); assert.deepEqual(c.people, ['Ana', 'Bo']);
    assert.deepEqual(c.messages.map(m => m.kind), ['text', 'image', 'deleted', 'poll', 'text']);
    assert.equal(c.messages[0].text, 'Salut: ça va ?\ndeuxième ligne'); assert.equal(c.messages.at(-1).text, 'c’est une photo de Bo');
    assert.equal(new Date(c.messages[1].t * 1000).getDate(), 13);
  },
  'reads Android and US exports'() {
    const a = parseExport('02/01/2026, 21:05 - Messages are encrypted.\n02/01/2026, 21:05 - Ana: hello\n13/01/2026, 21:06 - Bo: <Media omitted>\n13/01/2026, 21:07 - Bo: This message was deleted', 'WhatsApp Chat with Lake crew.txt');
    assert.equal(a.title, 'Lake crew'); assert.deepEqual(a.messages.map(m => m.kind), ['text', 'image', 'deleted']);
    const u = parseExport('[1/2/26, 9:05:00\u202fPM] Ana: hello\r\n[1/13/26, 12:06:00\u202fAM] Bo: hi'), d = new Date(u.messages[1].t * 1000);
    assert.deepEqual([d.getMonth(), d.getDate(), d.getHours()], [0, 13, 0]);
  },
  async 'finds the chat in a ZIP full of photos, and refuses other files'() {
    const c = await readFile(new File([zip([['IMG-1.jpg', 'x'.repeat(5000)], ['notes.txt', 'a'], ['_chat.txt', iphone]])], 'WhatsApp Chat - x.zip')); assert.equal(c.messages.length, 5);
    await assert.rejects(readFile(new File([zip([['a.jpg', 'x']])], 'a.zip')), /no chat in this ZIP/); await assert.rejects(readFile(new File(['hello'], 'a.txt')), /does not look like/); await assert.rejects(readFile(new File(['{"a":1}'], 'a.json')), /not from the full-chat-export/);
  },
  'reads the extension’s file, with reactions'() {
    const c = parseRecapFile({ format: 'chat-recap-2', group: 'G', people: [{ id: 'p1', name: 'Ana' }, { id: 'p2', name: 'Bo' }], messages: [{ n: 0, time: 1, by: 'p1', type: 'chat', text: 'x', reactions: [{ by: 'p2', emoji: '😂' }] }, { n: 1, time: 2, by: 'p2', type: 'ptt', seconds: 9, replyTo: 0, replyToBy: 'p1' }, { n: 2, time: 3, by: 'p1', type: 'event' }] });
    assert.deepEqual(c.messages.map(m => [m.kind, m.rx, m.re, m.secs]), [['text', [[1, '😂']], undefined, undefined], ['audio', undefined, 0, 9]]); assert.equal(c.hasReactions, true);
  },
  async 'counts, merges, leaves people out, and survives the trip through a link'() {
    const c = exampleChat(), r = makeRecap(c, c.people), own = i => c.messages.filter(m => m.by === i).length;
    assert.equal(r.total, 1400); assert.equal(r.p[r.talk[0][0]], 'Ana'); assert.equal(r.talk[0][1], own(0)); assert.equal(r.p[r.night[0][0]], 'Dario'); assert.equal(r.p[r.laugh[0][0]], 'Bilal'); assert.equal(r.p[r.long[0][0]], 'Esther');
    assert.equal(r.given.reduce((n, x) => n + x[1], 0), c.messages.reduce((n, m) => n + (m.rx?.length || 0), 0));
    assert.equal(new Set(r.titles.map(t => t[1])).size, 6, 'everyone gets their own title');
    const merged = makeRecap(c, ['Ana', 'Ana', 'Chloe', 'Dario', '', 'Finn']); assert.equal(merged.total, 1400 - own(4)); assert.equal(merged.talk[0][1], own(0) + own(1)); assert(!JSON.stringify(merged).includes('Esther'));
    assert.equal(makeRecap(c, c.people.map(() => '')), null); assert.equal(makeRecap(c, c.people, 1999), null); assert.deepEqual(years(c), [2026]);
    const link = await toLink(r); assert(link.length < 2500, link.length); assert.deepEqual(await fromLink(link), r); assert(!JSON.stringify(r).includes('train is late'), 'no message text');
  },
  'keeps coloured hearts and never says "the most" in a title'() {
    const c = exampleChat(); assert(makeRecap(c, c.people).rx.some(([e]) => e === '❤️'));
    const app = readFileSync(new URL('app.js', SITE), 'utf8'), titles = app.slice(app.indexOf('const TITLES'), app.indexOf('// Rankings')); assert(titles.length > 500 && !/\bmost\b|longest|shortest/i.test(titles));
  },
  async 'rejects tampered links'() {
    const c = exampleChat(), r = makeRecap(c, c.people);
    for (const bad of [{ ...r, v: 2 }, { ...r, p: ['x'.repeat(100)] }, { ...r, talk: [[99, 1]] }, { ...r, titles: [[0, 'constructor']] }, { ...r, emoji: [['Send money', 1]] }, { ...r, hours: ['a'] }, null]) assert.throws(() => checked(bad));
    assert(!('extra' in checked({ ...r, extra: 'x' }))); await assert.rejects(fromLink('abc'));
  },
};

// The page, served as plain files with the exact headers from site/_headers. /bare/ serves it without them.
const headers = Object.fromEntries([...readFileSync(new URL('_headers', SITE), 'utf8').matchAll(/^  ([A-Z][\w-]+): (.+)$/gm)].map(m => [m[1], m[2]]));
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2' };
const server = createServer((q, s) => { const bare = q.url.startsWith('/bare/'), f = q.url.split('?')[0].slice(bare ? 6 : 1) || 'index.html', u = new URL(f, SITE); if (!u.href.startsWith(SITE.href) || !existsSync(u)) { s.writeHead(404).end(); return; } s.writeHead(200, { ...(bare ? {} : headers), 'content-type': TYPES[f.split('.').pop()] || 'text/plain' }).end(readFileSync(u)); });
await new Promise(r => server.listen(0, r));
const URL0 = `http://localhost:${server.address().port}/`, browser = await chromium.launch();
const visit = async (options = {}, url = URL0) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'], ...options }), page = await ctx.newPage(), errors = [], asked = []; page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text())); page.on('request', r => asked.push(r.url())); await page.goto(url);
  const press = name => page.getByRole('button', { name, exact: true }).click(), wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const playOn = async choose => { let n = 0, asks = 0; while (!await page.getByRole('button', { name: 'Play again' }).count()) { if (await page.locator('.choices').count()) { asks++; await choose(page); } assert((await wide()) <= 0, 'no sideways scroll on card ' + n); await press('Next'); assert(++n < 60); } return { n, asks }; };
  return { ctx, page, errors, asked, press, playOn, wide };
};
Object.assign(tests, {
  async 'a link holds no piece of a message, no phone number and nobody it does not show'() {
    const secret = /surprise|Zoe|secret|rendez|33 6|Old friend/, line = { android: (d, r) => `${d}, 21:05 - ${r}`, iphone: (d, r) => `[${d} 21:05:00] ${r}` };
    const traps = ['23/05/2026 19:30 surprise party for Zoe: bring cake', '23/05/2026, 19:30: surprise: Zoe', '[19:30, 23/05/2026] Zoe: surprise', '2026-05-23 19:30 rendez-vous: ici'];
    for (const [phone, say] of Object.entries(line)) {
      const rows = Array.from({ length: 90 }, (_, i) => say(`${10 + i % 19}/01/2026`, `${['Ana', 'Bo', '+33 6 12 34 56 78'][i % 3]}: hello ${i}`));
      rows.push(say('29/01/2026', 'Ana: look at this'), ...traps, say('29/01/2026', 'Ana changed the subject to “Lake: secret”'), ...Array(3).fill(say('10/01/2025', 'Old friend: hi')));
      const c = parseExport(rows.join('\n'), 'WhatsApp Chat with Lake.txt'); assert(!c.people.some(n => /surprise|Zoe|rendez/.test(n)), `${phone}: ${c.people}`); assert(c.messages.some(m => m.text.includes('surprise party')), 'it stays inside the message');
      const names = suggestNames(c), r = makeRecap(c, names, 2026); assert.deepEqual([...r.p].sort(), ['Ana', 'Bo', 'Unknown 1']); assert.equal(r.n, 3);
      assert(!secret.test(JSON.stringify(await fromLink(await toLink(r)))), phone);
    }
    assert.equal(suggestTitle({ title: '+33 6 12 34 56 78' }), 'Our group'); assert.equal(suggestTitle({ title: 'Trip 2026' }), 'Trip 2026');
    const many = { title: 'Big', hasReactions: false, people: [...Array(200)].map((_, i) => 'Person ' + i), messages: [...Array(200)].flatMap((_, i) => [...Array(i < 5 ? 60 : 3)].map((_, k) => ({ t: 1767300000 + k * 60 + i, by: i, kind: 'text', text: 'hi' }))) };
    const big = makeRecap(many, many.people); assert.equal(big.n, 200); assert(big.p.length <= 30, `${big.p.length} names for 200 people`); checked(JSON.parse(JSON.stringify(big)));
  },
  async 'guides people to the right export, always with a recommended choice'() {
    const v = await visit({ viewport: { width: 320, height: 640 } }), seen = async () => (await v.page.locator('#steps').innerText()).replace(/\s+/g, ' '), pick = name => v.page.getByRole('radio', { name }).check();
    assert(await v.page.getByRole('radio', { name: /The essentials.*Recommended/ }).isChecked()); let t = await seen(); assert(/tap its name.*Export chat.*Without media Recommended.*Save to Files/.test(t), t); assert(!/⋮|Read this browser/.test(t), t);
    await pick('Android'); t = await seen(); assert(/⋮.*Export chat.*Without media Recommended.*Drive/.test(t), t); assert(!/Save to Files/.test(t)); assert((await v.wide()) <= 0);
    await pick(/Reactions too/); assert(await v.page.getByRole('radio', { name: /What Chrome already has.*Recommended/ }).isChecked()); t = await seen(); assert(/could restrict your account.*Include message text on Recommended.*Read this browser.*Save file/.test(t), t); assert(!/Get older messages|Without media/.test(t), t); assert((await v.wide()) <= 0);
    await pick(/Older messages too/); assert(/Read this browser.*Get older messages from my phone.*Save file/.test(await seen()));
    await pick(/The essentials/); assert(/⋮/.test(await seen()), 'it remembers the phone while the page is open');
    await v.page.getByRole('link', { name: 'I already have my file' }).click(); assert(await v.page.locator('#drop').evaluate(e => e.getBoundingClientRect().top < innerHeight)); assert.deepEqual(v.errors, []); await v.ctx.close();
    const a = await visit({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/140 Mobile' }); assert(await a.page.getByRole('radio', { name: 'Android' }).isChecked()); await a.page.locator('#file').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('nope') });
    await a.page.getByText('does not look like').waitFor(); assert(await a.page.locator('#problem').evaluate(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'the problem is in view'); await a.ctx.close();
  },
  async 'plays from upload to a shared link, sending nothing'() {
    const c = exampleChat(), p2 = n => String(n).padStart(2, '0'), long = 'Bartholomew-Alexander Featherstonehaugh the Third of Lake House';
    const txt = c.messages.map(m => { const d = new Date(m.t * 1000); return `[${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}] ${c.people[m.by].replace('Bilal', long)}: ${m.kind === 'image' ? '\u200eimage omitted' : m.text}`; }).join('\r\n');
    const v = await visit(); await v.page.locator('#file').setInputFiles({ name: 'WhatsApp Chat - Lake.zip', mimeType: 'application/zip', buffer: zip([['_chat.txt', txt]]) });
    await v.page.getByText('1,400 messages from 6 people').waitFor(); await v.page.getByLabel('Name shown for Ana').fill('<img src=x onerror=alert(1)>'); assert((await v.wide()) <= 0);
    await v.press('Start'); const { asks } = await v.playOn(p => p.locator('.choices button').first().click()); assert(asks >= 6);
    await v.page.getByRole('heading', { name: /You got \d+ of/ }).waitFor(); await v.press('Share with the group'); await v.page.getByText('Link copied').waitFor();
    const link = await v.page.evaluate(() => navigator.clipboard.readText()); assert(link.startsWith(URL0 + '#r='));
    assert.equal(await v.page.locator('img').count(), 0); assert.deepEqual(v.errors, []); assert(v.asked.every(u => u.startsWith(URL0)));
    const w = await visit({}, link); await w.page.getByRole('heading', { name: 'Lake' }).waitFor(); const s = await w.playOn(p => p.getByRole('button', { name: 'Just show me' }).click()); assert.equal(s.asks, asks);
    await w.page.getByText('You got 0 of').waitFor(); assert(w.asked.every(u => !u.includes('#') && !u.includes('r='))); assert.deepEqual(w.errors, []); await v.ctx.close(); await w.ctx.close();
  },
  async 'keeps the promises on the page: works with the internet off, stores nothing'() {
    const v = await visit(); await v.page.getByRole('link', { name: 'Is this safe?' }).click(); await v.page.getByRole('heading', { name: 'Is this safe?' }).waitFor(); assert((await v.wide()) <= 0);
    await v.ctx.setOffline(true); assert.equal(await v.page.evaluate(() => navigator.onLine), false); const before = v.asked.length;
    await v.page.locator('#file').setInputFiles({ name: 'WhatsApp Chat - Lake.zip', mimeType: 'application/zip', buffer: zip([['_chat.txt', iphone]]) }); await v.page.getByText('5 messages from 2 people').waitFor();
    await v.press('Start'); await v.playOn(p => p.locator('.choices button').first().click()); await v.press('Share with the group'); await v.page.getByText('Link copied').waitFor();
    assert.equal(v.asked.length, before, 'nothing was requested'); assert.deepEqual(v.errors, []); assert.deepEqual(await v.ctx.cookies(), []); assert.equal(await v.page.evaluate(async () => localStorage.length + sessionStorage.length + (await indexedDB.databases()).length), 0); await v.ctx.close();
  },
  async 'the browser blocks the page from sending data, with or without the host’s headers'() {
    assert(headers['Content-Security-Policy'].includes("connect-src 'none'"));
    for (const url of [URL0, URL0 + 'bare/']) {
      const v = await visit({}, url); await v.page.getByRole('heading', { name: 'How well do you know your group?' }).waitFor(); assert.deepEqual(v.errors, []);
      const tries = await v.page.evaluate(async () => { const no = () => 'blocked', yes = () => 'sent'; return [await fetch('/').then(yes, no), await fetch('https://example.com/', { mode: 'no-cors' }).then(yes, no), await new Promise(r => { const i = new Image(); i.onload = () => r('sent'); i.onerror = () => r('blocked'); i.src = 'https://example.com/a.png'; }), await new Promise(r => { try { const w = new WebSocket('wss://example.com'); w.onopen = () => r('sent'); w.onerror = () => r('blocked'); } catch { r('blocked'); } })]; });
      assert.deepEqual(tries, ['blocked', 'blocked', 'blocked', 'blocked'], url); assert(v.errors.filter(e => /Content Security Policy/.test(e)).length >= 4, 'blocked by the rule, not by chance'); await v.ctx.close();
    }
  },
  async 'links to the code and copies a message for an AI audit'() {
    const v = await visit(), foot = v.page.locator('footer a'); assert.deepEqual(await foot.evaluateAll(l => l.map(a => a.href)), ['https://github.com/tainmar/whatsapp-analyzer', 'https://github.com/tainmar/full-chat-export']);
    await v.press('Copy the message'); await v.page.getByText('Copied. Paste it to your AI agent.').waitFor(); const said = await v.page.evaluate(() => navigator.clipboard.readText());
    for (const part of ['https://whatswrapped.procrastination.land\n', 'tainmar/whatsapp-analyzer', 'tainmar/full-chat-export', "connect-src 'none'", 'Don\'t ask me for my chat']) assert(said.includes(part), part);
    await v.page.getByText('Read the message').click(); assert.equal((await v.page.locator('#audit').innerText()).trim(), said.trim(), 'people can read exactly what they send'); assert((await v.wide()) <= 0); assert.deepEqual(v.errors, []); await v.ctx.close();
    const w = await visit(); await w.page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('no')); }); await w.press('Copy the message'); await w.page.getByText('Select the message below').waitFor(); assert((await w.page.evaluate(() => getSelection().toString())).startsWith('Please audit')); await w.ctx.close();
  },
  async 'works with the keyboard, on small screens, and explains problems'() {
    const v = await visit({ viewport: { width: 320, height: 568 } }); await v.page.locator('#file').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('nope') }); await v.page.getByRole('alert').filter({ hasText: 'does not look like' }).waitFor();
    await v.press('Try it with an invented group'); await v.page.keyboard.press('ArrowRight'); await v.page.getByRole('heading', { name: 'Who talks the most?' }).waitFor(); await v.page.keyboard.press('ArrowRight'); await v.page.getByRole('heading', { name: 'Who talks the most?' }).waitFor();
    await v.press('Ana'); await v.page.getByText('You got it.').waitFor(); await v.page.keyboard.press('ArrowLeft'); await v.page.getByRole('heading', { name: 'Lake house crew' }).waitFor(); await v.playOn(p => p.locator('.choices button').first().click()); assert.deepEqual(v.errors, []); await v.ctx.close();
    const w = await visit({}, URL0 + '#r=broken'); await w.page.getByText('This recap link is incomplete').waitFor(); await w.ctx.close();
  },
});
let failed = 0;
for (const [name, run] of Object.entries(tests)) try { await run(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', String(e.stack).slice(0, 900)); }
console.log(`${Object.keys(tests).length - failed} of ${Object.keys(tests).length} passed`); await browser.close(); server.close(); process.exit(failed ? 1 : 0);
