// Turns a file into one simple shape. Two kinds of file are understood:
// WhatsApp's own "Export chat" (ZIP or TXT) and group-chat-export.json from the Group Chat Exporter extension.
//
// Result: { title, source, hasReactions, people: [name], messages: [{ t, by, kind, text, secs?, rx?: [[by, emoji]], re?: by }] }
// kind: text | image | video | audio | sticker | gif | file | poll | place | contact | deleted

export type MessageKind =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'sticker'
  | 'gif'
  | 'file'
  | 'poll'
  | 'place'
  | 'contact'
  | 'deleted';

export type Reaction = [by: number, emoji: string];

export interface ChatMessage {
  t: number;
  by: number;
  kind: MessageKind;
  text: string;
  secs?: number;
  rx?: Reaction[];
  re?: number;
  known?: true;         // in a chat joined from two files: the extension saw it, so its reactions and replies are known
}

export interface Chat {
  title: string;
  source?: 'phone' | 'extension' | 'both';
  asked?: number | undefined;    // extension only: the date it was asked to start from
  short?: boolean;               // extension only: it could not get that far back
  hasReactions: boolean;
  people: string[];
  messages: ChatMessage[];
}

interface ZipEntry {
  name: string;
  method: number;
  packed: number;
  size: number;
  at: number;
}

interface ParsedRow {
  a: number;
  b: number;
  c: number;
  h: number;
  mi: number;
  s: number;
  half: string | undefined;
  rest: string;
  marked: boolean;
}

interface ExtensionPerson {
  id: string;
  name: string;
}

interface ExtensionReaction {
  by: string;
  emoji: string;
}

interface ExtensionMessage {
  time: number;
  by: string;
  type: string;
  text?: string;
  gif?: boolean;
  seconds?: number;
  reactions?: ExtensionReaction[];
  replyToBy?: string;
}

interface ExtensionRecapFile {
  format: string;
  group?: string;
  coverage?: { askedFrom?: number; reachedStart?: boolean };
  people: ExtensionPerson[];
  messages: ExtensionMessage[];
}

const MARKS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const LINE = /^(\[)?(\d{1,4})([./-])(\d{1,2})[./-](\d{1,4})(,)?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([ap]\.?\s?m\.?)?(\])?\s*(-\s+)?(.*)$/i;
// How a line writes its date. One export always uses one layout, so a dated line inside a message is not taken for a new message.
const layout = (m: RegExpExecArray): string => [m[1], m[3], m[6], m[9] && 's', m[10] && 'h', m[11], m[12] && '-'].join('|');

// WhatsApp writes these phrases in the phone's language (English, French, Spanish, German, Italian, Portuguese).
const DELETED_RE = /supprimé ce message|message a été supprimé|deleted this message|message was deleted|elimin(ó|aste) este mensaje|mensaje (fue )?eliminado|se eliminó este mensaje|nachricht (wurde )?gelöscht|messaggio (è stato )?eliminato|mensagem (foi )?apagada|apagou esta mensagem/i;
const KINDS: readonly (readonly [MessageKind, RegExp])[] = [
  ['deleted', DELETED_RE],
  ['poll', /^(sondage|poll|encuesta|umfrage|sondaggio|enquete)\s*:/i],
  ['place', /maps\.google\.com|google\.com\/maps|maps\.app\.goo/i],
  ['gif', /\bgif\b/i],
  ['image', /\b(images?|photos?|imagen|imagem|immagine|bild|foto)\b/i],
  ['video', /\b(vid[eé]os?|vídeos?|video-?(notiz|nota|message))\b/i],
  ['audio', /\b(audios?|ptt)\b/i],
  ['sticker', /\b(stickers?|figurinha|adesivo)\b/i],
  ['file', /\b(documents?|documentos?|dokument|documento)\b/i],
  ['contact', /\.vcf\b|fiche contact|contact card|tarjeta de contacto|kontaktkarte|scheda contatto|cartão de contato/i],
  ['image', /^<?\s*(médias?|media|multimedia|medien|mídia)\b/i],     // Android says only "media"
];
const kindOf = (text: string): MessageKind | null => KINDS.find(([, r]) => r.test(text))?.[0] ?? null;

// Read only the pieces we need, so an export with gigabytes of photos still works.
async function chatTextFrom(file: File): Promise<{ text: string; name: string }> {
  const view = async (from: number, to: number): Promise<DataView> => new DataView(await file.slice(from, to).arrayBuffer());
  const bytes = async (from: number, to: number): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await file.slice(from, to).arrayBuffer());
  if (file.size < 22 || (await view(0, 4)).getUint32(0, true) !== 0x04034b50) return { text: await file.text(), name: file.name };
  const tailFrom = Math.max(0, file.size - 65557);
  const tail = await view(tailFrom, file.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This ZIP looks incomplete. Export the chat again and retry.');
  const from = tail.getUint32(end + 16, true);
  const size = tail.getUint32(end + 12, true);
  if (from === 0xffffffff) throw new Error('This export is too big. Export again and choose "Without media".');
  const dir = await view(from, from + size);
  const names = new Uint8Array(dir.buffer);
  let best: ZipEntry | null = null;
  for (let p = 0; p + 46 <= dir.byteLength && dir.getUint32(p, true) === 0x02014b50;) {
    const n = dir.getUint16(p + 28, true);
    const name = new TextDecoder().decode(names.subarray(p + 46, p + 46 + n));
    const entry: ZipEntry = {
      name,
      method: dir.getUint16(p + 10, true),
      packed: dir.getUint32(p + 20, true),
      size: dir.getUint32(p + 24, true),
      at: dir.getUint32(p + 42, true),
    };
    if (/\.(txt|json)$/i.test(name) && (!best || entry.size > best.size)) best = entry;
    p += 46 + n + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  if (!best) throw new Error('There is no chat in this ZIP. Use the file from "Export chat".');
  const head = await view(best.at, best.at + 30);
  const start = best.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const data = await bytes(start, start + best.packed);
  const text = best.method === 0
    ? new TextDecoder().decode(data)
    : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  return { text, name: best.name === '_chat.txt' ? file.name : best.name };
}

export function parseExport(raw: string, fileName = ''): Chat {
  const rows: ParsedRow[] = [];
  const lines = raw.split(/\r?\n/);
  const found = lines.map(l => LINE.exec(l.replace(MARKS, '').replace(/[\u00a0\u202f]/g, ' ')));
  const layouts = new Map<string, number>();
  for (const m of found) if (m) layouts.set(layout(m), (layouts.get(layout(m)) || 0) + 1);
  const usual = [...layouts].sort((a, b) => b[1] - a[1])[0]?.[0];
  for (const [i, line] of lines.entries()) {
    const m = found[i];
    if (m && layout(m) === usual) {
      rows.push({
        a: Number(m[2]),
        b: Number(m[4]),
        c: Number(m[5]),
        h: Number(m[7]),
        mi: Number(m[8]),
        s: Number(m[9] ?? 0),
        half: m[10]?.[0]?.toLowerCase(),
        rest: m[13] ?? '',
        marked: line.includes(': \u200e'),
      });
    } else {
      const prev = rows.at(-1);
      if (prev) prev.rest += '\n' + line.replace(MARKS, '');
    }
  }
  if (rows.length < 2) throw new Error('This does not look like a WhatsApp export.');
  const yearFirst = rows.some(r => r.a > 31);
  const monthFirst = !yearFirst && rows.some(r => r.b > 12);
  const people: string[] = [];
  const index = new Map<string, number>();
  const messages: ChatMessage[] = [];
  const noticesBy = new Map<string, number>();
  for (const r of rows) {
    const cut = r.rest.search(/:( |\n|$)/);
    if (cut <= 0) continue;                                  // Android notices have no sender
    const name = r.rest.slice(0, cut).replace(/^~\s*/, '').trim();
    const body = r.rest.slice(cut + 1).trim();
    const bracketed = /^<[^<>]+>$/.test(body);
    const short = body.length < 90;
    const kind = r.marked || bracketed || (short && DELETED_RE.test(body)) ? kindOf(body) : null;
    if (r.marked && !kind) {
      noticesBy.set(name, (noticesBy.get(name) || 0) + 1);   // "X added Y"
      continue;
    }
    let by = index.get(name);
    if (by === undefined) {
      by = people.length;
      index.set(name, by);
      people.push(name);
    }
    const [y, mo, d]: [number, number, number] = yearFirst ? [r.a, r.b, r.c] : monthFirst ? [r.c, r.a, r.b] : [r.c, r.b, r.a];
    const h = r.half ? (r.h % 12) + (r.half === 'p' ? 12 : 0) : r.h;
    const text = kind && kind !== 'poll' ? '' : body.replace(/\s*<[^<>]*>$/, '');               // drops "<edited>"
    messages.push({
      t: new Date(y < 100 ? 2000 + y : y, mo - 1, d, h, r.mi, r.s).getTime() / 1000,
      by,
      kind: kind || 'text',
      text,
    });
  }
  if (!messages.length) throw new Error('No messages found in this file.');
  // On iPhone the group itself signs the first notices, and never writes a message.
  const group = [...noticesBy].filter(([n]) => !index.has(n)).sort((a, b) => b[1] - a[1])[0]?.[0];
  const fromFile = fileName.replace(/\.(zip|txt)$/i, '').replace(/^.*?whatsapp( chat)?( -| with| avec| con| mit| com)?\s+/i, '').replace(/_+/g, ' ').trim();
  return { title: group || fromFile || 'Our group', source: 'phone', hasReactions: false, people, messages: messages.sort((a, b) => a.t - b.t) };
}

const FROM_EXTENSION: Record<string, MessageKind> = {
  chat: 'text',
  image: 'image',
  video: 'video',
  ptt: 'audio',
  audio: 'audio',
  sticker: 'sticker',
  document: 'file',
  location: 'place',
  vcard: 'contact',
  multi_vcard: 'contact',
  poll_creation: 'poll',
  revoked: 'deleted',
};

function isExtensionRecapFile(data: unknown): data is ExtensionRecapFile {
  if (!data || typeof data !== 'object') return false;
  const candidate = data as Record<string, unknown>;
  return typeof candidate.format === 'string'
    && /^chat-recap-\d+$/.test(candidate.format)
    && Array.isArray(candidate.people)
    && Array.isArray(candidate.messages);
}

export function parseRecapFile(data: unknown): Chat {
  if (!isExtensionRecapFile(data)) throw new Error('This file is not from the Group Chat Exporter extension.');
  const index = new Map<string, number>(data.people.map((p, i) => [p.id, i]));
  const messages: ChatMessage[] = [];
  for (const m of data.messages) {
    if (m.type === 'event') continue;
    const by = index.get(m.by);
    if (by === undefined) continue;
    const kind: MessageKind = m.type === 'video' && m.gif ? 'gif' : (FROM_EXTENSION[m.type] ?? 'text');
    const out: ChatMessage = { t: m.time, by, kind, text: m.text || '' };
    if (m.seconds) out.secs = m.seconds;
    if (m.reactions?.length) {
      const rx: Reaction[] = [];
      for (const r of m.reactions) {
        const who = index.get(r.by);
        if (who !== undefined) rx.push([who, r.emoji]);
      }
      out.rx = rx;
    }
    if (m.replyToBy !== undefined) {
      const re = index.get(m.replyToBy);
      if (re !== undefined) out.re = re;
    }
    messages.push(out);
  }
  if (!messages.length) throw new Error('This file has no messages in it.');
  return {
    title: data.group || 'Our group',
    source: 'extension',
    asked: typeof data.coverage?.askedFrom === 'number' ? data.coverage.askedFrom : undefined,
    short: data.coverage?.reachedStart === false,
    hasReactions: messages.some(m => Boolean(m.rx)),
    people: data.people.map(p => p.name),
    messages,
  };
}

export async function readFile(file: File): Promise<Chat> {
  const { text, name } = await chatTextFrom(file);
  if (text.trimStart().startsWith('{')) {
    let data: unknown;
    try { data = JSON.parse(text); } catch { throw new Error('This file is damaged.'); }
    return parseRecapFile(data);
  }
  return parseExport(text, name);
}
