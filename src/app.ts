import { readFile, type Chat } from './read.ts';
import {
  makeRecap, toLink, fromLink, suggestNames, suggestTitle, years,
  type EmojiCount, type PairEntry, type RankKey, type Recap, type TitleKey,
} from './recap.ts';
import { exampleChat } from './example.ts';

type Child = Node | string | null | undefined | false;
type Kids = Child | readonly Child[];
type RowItem = readonly [name: string, value: string, share?: number];
type RankMeta = readonly [
  ask: string,
  headline: (name: string) => string,
  how: string,
  unit: (v: number) => string | number,
];

type Card =
  | { kind: 'info'; show: () => HTMLElement[] }
  | { kind: 'guess'; ask: string; right: number[]; choices: number[]; show: () => HTMLElement[] }
  | { kind: 'end' };

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

// Builds elements from plain text only, so names from a chat or a link can never become markup.
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: Partial<HTMLElementTagNameMap[K]>,
  ...kids: Kids[]
): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.flat().filter((k): k is Node | string => k !== null && k !== undefined && k !== false));
  return e;
}

const count = (n: number): string => n.toLocaleString('en-GB');
const many = (n: number, one: string, more = one + 's'): string => `${count(n)} ${n === 1 ? one : more}`;
const date = (t: number): string => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const hour = (i: number): string => `${String(i).padStart(2, '0')}:00`;
const show = (id: 'home' | 'steps' | 'setup' | 'deck'): void => {
  for (const s of ['home', 'steps', 'setup', 'deck'] as const) $(s).hidden = s !== id;
  document.body.classList.toggle('playing', id === 'deck');
  if (id !== 'deck') window.onkeydown = null;
  scrollTo(0, 0);
};

const COLOURS = ['#ffdc3c', '#ff9478', '#8fe3bf', '#a9ceff', '#ffb8dc'] as const;
// One title each, for what makes a person stand out. They may not be the group's number one at it,
// so the wording must never say "the most".
const TITLES: Record<TitleKey, readonly [string, string]> = {
  megaphone: ['The Megaphone', 'has a lot to say'],
  night: ['The Night Owl', 'still here after midnight'],
  early: ['The Early Bird', 'here before 8 am'],
  novelist: ['The Novelist', 'writes long messages'],
  telegraph: ['The Telegraph', 'keeps it short'],
  icebreaker: ['The Icebreaker', 'gets the chat going again'],
  emoji: ['The Emoji Artist', 'speaks in emojis'],
  questions: ['The Interviewer', 'always has a question'],
  photos: ['The Photographer', 'has a picture of it'],
  podcast: ['The Podcaster', 'prefers voice notes'],
  links: ['The Librarian', 'has a link for that'],
  eraser: ['The Eraser', 'sends, then deletes'],
  laugh: ['The Best Audience', 'laughs a lot'],
  caps: ['The Loudspeaker', 'WRITES LIKE THIS'],
  cheer: ['The Cheerleader', 'quick with a reaction'],
  loved: ['The Crowd Favourite', 'gets plenty of reactions'],
  weekend: ['The Weekender', 'livelier at weekends'],
  few: ['Rare Appearance', 'seldom seen'],
};
// Rankings people guess first: [key, question, headline, how it is measured, unit]
const RANKS: Record<RankKey, RankMeta> = {
  talk: ['Who talks the most?', n => `${n} talks the most`, 'Messages sent', v => count(v)],
  start: ['Who breaks the silence?', n => `${n} breaks the silence`, 'First message after at least 6 quiet hours', v => many(v, 'time')],
  laugh: ['Who laughs the most?', n => `${n} laughs the most`, 'Messages with a laugh in them, out of 100', v => v],
  night: ['Who is still up after midnight?', n => `${n} is still up`, 'Share of their messages sent between midnight and 5\u00a0am', v => `${v}%`],
  long: ['Who writes the longest messages?', n => `${n} writes the longest messages`, 'Average words per message', v => v],
  ask: ['Who asks the most questions?', n => `${n} asks the most questions`, 'Messages with a question, out of 100', v => v],
  photos: ['Who shares the most photos and videos?', n => `${n} shares the most`, 'Photos and videos sent', v => count(v)],
  voice: ['Who loves voice notes?', n => `${n} loves voice notes`, 'Voice notes sent', v => count(v)],
  gone: ['Who deletes the most messages?', n => `${n} has regrets`, 'Messages deleted', v => count(v)],
  given: ['Who reacts the most?', n => `${n} reacts the most`, 'Reactions given', v => count(v)],
  loved: ['Whose messages get the most reactions?', n => `${n} is the crowd favourite`, 'Reactions received per 100 messages', v => v],
};

const rows = (list: readonly RowItem[]): HTMLOListElement => h('ol', { className: 'rows' }, list.map(([name, value, share], i) => {
  let bar: HTMLElement | null = null;
  if (share !== undefined) {
    bar = h('u');
    bar.style.width = `${Math.max(2, share * 100)}%`;
    bar.style.animationDelay = `${i * 60}ms`;
  }
  return h('li', {}, h('b', {}, name), h('span', {}, value), bar);
}));

const heading = (text: string): HTMLHeadingElement => h('h2', { tabIndex: -1 }, text);

function cardsFor(r: Recap): Card[] {
  const name = (i: number): string => r.p[i] ?? '';
  const out: Card[] = [];
  const say = (title: string, ...body: HTMLElement[]): void => {
    out.push({ kind: 'info', show: () => [heading(title), ...body] });
  };
  const guess = (key: RankKey): void => {
    const list = r[key];
    const first = list?.[0];
    if (!list || !first) return;
    const [ask, headline, how, unit] = RANKS[key];
    const best = list.filter(x => x[1] === first[1]).map(x => x[0]);
    const winner = best[0] ?? first[0];
    out.push({
      kind: 'guess',
      ask,
      right: best,
      choices: [...new Set([...r.who, winner])].sort((a, b) => name(a).localeCompare(name(b))),
      show: () => [
        heading(best.length > 1 ? `It’s a tie: ${best.map(name).join(', ')}` : headline(name(winner))),
        rows(list.map(([i, v]): RowItem => [name(i), String(unit(v)), v / first[1]])),
        h('p', { className: 'note' }, how),
      ],
    });
  };
  const faces = (title: string, list: readonly EmojiCount[] | undefined, note: string): void => {
    if (!list) return;
    say(title, h('ol', { className: 'rows' }, list.map(([e, n]) => h('li', {}, h('b', { className: 'face' }, e), h('span', {}, count(n))))), h('p', { className: 'note' }, note));
  };

  say(
    r.y ? `${r.g} in ${r.y}` : r.g,
    h('div', { className: 'huge' }, count(r.total)),
    h('p', {}, `messages from ${many(r.n ?? r.p.length, 'person', 'people')}, between ${date(r.from)} and ${date(r.to)}.`),
    h('p', {}, 'Guess first. Then see who it really is.'),
  );
  guess('talk');
  const peakCount = Math.max(...r.hours);
  const peak = r.hours.indexOf(peakCount);
  say(
    `Things peak around ${hour(peak)}`,
    h('div', { className: 'hours', role: 'img', ariaLabel: `Messages by hour of the day. Busiest at ${hour(peak)}.` }, r.hours.map((n, i) => {
      const b = h('i', { className: i === peak ? 'top' : '' });
      b.style.height = `${(100 * n) / (peakCount || 1)}%`;
      return b;
    })),
    h('div', { className: 'axis', ariaHidden: 'true' }, [0, 6, 12, 18].map(i => h('span', {}, hour(i)))),
    h('p', { className: 'note' }, 'Messages by hour of the day'),
  );
  guess('start');
  if (r.busiest) {
    say('Your busiest day', h('div', { className: 'huge' }, count(r.busiest[1])), h('p', {}, `messages on ${date(r.busiest[0])}. What happened?`));
  }
  guess('laugh');
  faces('Your group’s favourite emojis', r.emoji, 'Messages containing each one');
  guess('night');
  guess('long');
  if (r.mine) {
    say(
      'Everyone has a signature',
      h('ol', { className: 'rows even' }, r.mine.map(([i, e, n]) => h('li', {}, h('b', {}, name(i)), h('span', {}, h('span', { className: 'face' }, e), ` ${many(n, 'time')}`)))),
    );
  }
  guess('ask');
  guess('photos');
  guess('voice');
  guess('gone');
  if (r.silence) {
    const d = Math.round(r.silence[1] / 24);
    say(
      'The longest silence',
      h('div', { className: 'huge' }, count(d)),
      h('p', {}, `${d === 1 ? 'day' : 'days'} without a word, from ${date(r.silence[0])}. ${name(r.silence[2])} brought the group back.`),
    );
  }
  guess('given');
  faces('The reactions you use most', r.rx, 'Times each one was used');
  guess('loved');
  const pairs = (title: string, list: readonly PairEntry[] | undefined, what: readonly [string, string]): void => {
    const first = list?.[0];
    if (!list || !first) return;
    say(title, rows(list.map(([i, j, n]): RowItem => [`${name(i)} → ${name(j)}`, many(n, what[0], what[1]), n / first[2]])));
  };
  pairs('Biggest fans', r.fans, ['reaction', 'reactions']);
  pairs('Who answers whom', r.answers, ['reply', 'replies']);
  for (let i = 0; i < r.titles.length; i += 6) {
    say(
      i ? 'More titles' : 'And the titles go to…',
      h('ol', { className: 'rows titles even' }, r.titles.slice(i, i + 6).map(([p, t]) => h('li', {}, h('b', {}, TITLES[t][0]), h('span', {}, name(p)), h('span', { className: 'note' }, TITLES[t][1])))),
    );
  }
  return out;
}

function play(recap: Recap, { shared }: { shared: boolean }): void {
  const cards = cardsFor(recap);
  const answers = new Map<number, number | null>();
  const asked = cards.filter(c => c.kind === 'guess').length;
  let at = 0;
  cards.push({ kind: 'end' });
  const score = (): number => [...answers].filter(([i, a]) => {
    const card = cards[i];
    return a !== null && card?.kind === 'guess' && card.right.includes(a);
  }).length;
  const go = (to: number): void => {
    at = Math.max(0, Math.min(cards.length - 1, to));
    draw();
  };
  const ending = (): HTMLElement[] => {
    const said = h('p', { className: 'note', role: 'status' });
    const home = h('a', { href: './' }, shared ? 'Make one for your own group' : 'Use another chat');
    home.onclick = e => {
      e.preventDefault();
      if (location.hash) history.replaceState(null, '', location.pathname);
      show('home');
    };
    const share = async (): Promise<void> => {
      const url = `${location.origin}${location.pathname}#r=${await toLink(recap)}`;
      try {
        if (navigator.share && matchMedia('(pointer: coarse)').matches) {
          await navigator.share({ title: `${recap.g} Wrapped`, url });
        } else {
          await navigator.clipboard.writeText(url);
          said.textContent = 'Link copied. Paste it in the group.';
        }
      } catch (e) {
        if (!((e instanceof Error || e instanceof DOMException) && e.name === 'AbortError')) {
          said.textContent = 'Copy this link:';
          const linkInput = h('input', { readOnly: true, value: url, ariaLabel: 'Link to this recap' });
          linkInput.onfocus = () => linkInput.select();
          said.after(linkInput);
        }
      }
    };
    return [
      heading(asked ? `You got ${score()} of ${asked}` : 'That’s your group'),
      h('p', {}, shared ? 'Tell the group your score.' : 'Now see if your friends do better.'),
      h(
        'div',
        { className: 'end' },
        h('button', { type: 'button', className: 'go', onclick: () => { void share(); } }, 'Share with the group'),
        said,
        h('p', { className: 'note' }, 'The link holds names and scores, no messages. Anyone who has it can open the recap.'),
        home,
      ),
    ];
  };
  const draw = (): void => {
    const c = cards[at];
    if (!c) return;
    const open = c.kind === 'guess' && !answers.has(at);
    const body = h('div', { className: 'body' });
    if (c.kind === 'end') {
      body.append(...ending());
    } else if (open) {
      body.append(
        heading(c.ask),
        h(
          'div',
          { className: 'choices' },
          c.choices.map(i => h('button', { type: 'button', onclick: () => { answers.set(at, i); draw(); } }, recap.p[i] ?? '')),
          h('button', { type: 'button', className: 'skip', onclick: () => { answers.set(at, null); draw(); } }, 'Just show me'),
        ),
      );
    } else {
      const mine = answers.get(at);
      if (c.kind === 'guess' && mine !== null && mine !== undefined) {
        body.append(h('p', { className: 'verdict' }, c.right.includes(mine) ? 'You got it.' : `You said ${recap.p[mine] ?? ''}.`));
      }
      body.append(...c.show());
    }
    const card = h(
      'article',
      { className: 'card' },
      h('div', { className: 'bar', role: 'img', ariaLabel: `Card ${at + 1} of ${cards.length}` }, cards.map((_, i) => h('i', { className: i <= at ? 'done' : '' }))),
      body,
      h(
        'nav',
        { ariaLabel: 'Cards' },
        h('button', { type: 'button', disabled: at === 0, onclick: () => go(at - 1) }, 'Back'),
        c.kind === 'end'
          ? h('button', { type: 'button', className: 'next', onclick: () => { answers.clear(); go(0); } }, 'Play again')
          : h('button', { type: 'button', className: 'next', disabled: open, onclick: () => go(at + 1) }, open ? 'Pick someone' : 'Next'),
      ),
    );
    card.style.setProperty('--card', COLOURS[at % COLOURS.length] ?? COLOURS[0]);
    $('deck').replaceChildren(card);
    scrollTo(0, 0);
    body.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  };
  window.onkeydown = e => {
    if (e.target instanceof Element && e.target.matches('input')) return;
    const current = cards[at];
    if (e.key === 'ArrowLeft') go(at - 1);
    if (e.key === 'ArrowRight' && !(current?.kind === 'guess' && !answers.has(at))) go(at + 1);
  };
  show('deck');
  draw();
}

function setup(chat: Chat): void {
  const ys = years(chat);
  const per = chat.people.map((_, i) => chat.messages.filter(m => m.by === i).length);
  const order = per.map((_, i) => i).sort((a, b) => (per[b] ?? 0) - (per[a] ?? 0));
  const topYear = ys[0];
  const latest = ys.length > 1 && topYear !== undefined && chat.messages.filter(m => new Date(m.t * 1000).getFullYear() === topYear).length >= 300
    ? String(topYear)
    : '';
  const chip = (value: string, label: string): HTMLLabelElement =>
    h('label', {}, h('input', { type: 'radio', name: 'year', value, checked: value === latest }), h('span', {}, label));
  const first = suggestNames(chat);
  const hint = (i: number): string => {
    const person = chat.people[i] ?? '';
    const suggested = first[i] ?? '';
    return suggested === person.slice(0, 60)
      ? ''
      : suggested
        ? `${person} (the number stays hidden)`
        : `Left out: “${person.slice(0, 60)}”. Type a name to include it.`;
  };
  const group = h('input', { value: suggestTitle(chat), maxLength: 100, ariaLabel: 'Group name', autocomplete: 'off' });
  const inputs = chat.people.map((n, i) => h('input', { value: first[i] ?? '', maxLength: 60, ariaLabel: `Name shown for ${n}`, autocomplete: 'off' }));
  const problem = h('p', { className: 'problem', role: 'alert', hidden: true });
  const form = h('form', {
    onsubmit: e => {
      e.preventDefault();
      const recap = makeRecap(
        { ...chat, title: group.value.trim() || 'Our group' },
        inputs.map(i => i.value),
        Number(new FormData(form).get('year')) || null,
      );
      problem.hidden = Boolean(recap);
      if (recap) play(recap, { shared: false });
      else problem.textContent = 'Nobody is left. Keep at least one name.';
    },
  });
  form.className = 'form';
  form.style.display = 'grid';
  form.style.gap = '2rem';
  form.append(
    h('h1', { tabIndex: -1 }, chat.title),
    h('p', { className: 'lead' }, `${many(chat.messages.length, 'message')} from ${many(chat.people.length, 'person', 'people')}.${chat.hasReactions ? '' : ' No reactions in this file, so those cards are left out.'}`),
  );
  if (ys.length > 1) {
    form.append(h('fieldset', {}, h('legend', {}, 'Which period?'), h('div', { className: 'chips' }, chip('', 'Everything'), ys.map(y => chip(String(y), String(y))))));
  }
  form.append(h('fieldset', {}, h('legend', {}, 'Group name'), h('div', { className: 'people' }, h('label', {}, group))));
  form.append(
    h(
      'fieldset',
      {},
      h('legend', {}, 'Check the names'),
      h('p', {}, 'These come from your phone’s contacts, and your friends will see them. Clear a name to leave that person out. Give two entries the same name to merge them.'),
      h('ul', { className: 'people' }, order.map(i => {
        const note = hint(i);
        return h('li', {}, h('label', {}, inputs[i], h('span', {}, count(per[i] ?? 0)), note ? h('small', {}, note) : false));
      })),
    ),
    problem,
    h('button', { className: 'go' }, 'Start'),
  );
  $('setup').replaceChildren(form);
  show('setup');
  form.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
}

// One full page per step. The address keeps the step (#install), so the browser's Back button works and a link can open on it.
const PATHS = {
  reactions: ['choose', 'install', 'open', 'save', 'add'],
  essentials: ['choose', 'export', 'media', 'add'],
} as const;
type Step = (typeof PATHS)[keyof typeof PATHS][number];
const isStep = (name: string): name is Step => Object.values(PATHS).some(list => list.some(s => s === name));

const steps = $<HTMLFormElement>('steps');
const choice = (name: 'kind' | 'phone'): RadioNodeList => {
  const group = steps.elements.namedItem(name);
  if (!(group instanceof RadioNodeList)) throw new Error(`Missing choice ${name}`);
  return group;
};
const path = (): readonly Step[] => (choice('kind').value === 'essentials' ? PATHS.essentials : PATHS.reactions);
const here = (): number => path().findIndex(s => s === location.hash.slice(1));
const picked = (): void => {
  const on = new Set([...new FormData(steps).values()].filter((v): v is string => typeof v === 'string'));
  const at = here();
  for (const e of steps.querySelectorAll<HTMLElement>('[data-for]')) e.hidden = !on.has(e.dataset.for ?? '');
  $('bar').ariaLabel = `Step ${at + 1} of ${path().length}`;
  $('bar').replaceChildren(...path().map((_, i) => h('i', { className: i <= at ? 'done' : '' })));
};
const step = (name: Step): void => {
  if (!path().includes(name)) choice('kind').value = PATHS.essentials.some(s => s === name) ? 'essentials' : 'reactions';
  for (const e of steps.querySelectorAll<HTMLElement>('[data-step]')) e.hidden = e.dataset.step !== name;
  $('problem').hidden = true;
  $('next').hidden = name === 'add';
  picked();
  show('steps');
  steps.querySelector<HTMLElement>(`[data-step=${name}] h2`)?.focus({ preventScroll: true });
};
const go = (name: Step | undefined): void => {
  history.pushState({ inside: true }, '', name ? `#${name}` : location.pathname);
  void route();
};
if (/Android/.test(navigator.userAgent)) choice('phone').value = 'android';
steps.onchange = picked;
steps.onsubmit = e => e.preventDefault();
$('next').onclick = () => go(path()[here() + 1]);
$('back').onclick = () => {
  const state: unknown = history.state;
  if (typeof state === 'object' && state !== null && 'inside' in state) history.back();
  else go(path()[here() - 1]);
};
addEventListener('click', e => {
  const link = e.target instanceof Element ? e.target.closest('a[href^="#"]') : null;
  const to = link?.getAttribute('href')?.slice(1) ?? '';
  if (!isStep(to)) return;
  e.preventDefault();
  go(to);
});
$('send').onclick = async () => {
  const url = `${location.origin}${location.pathname}#install`;
  try {
    if (navigator.share) {
      await navigator.share({ title: 'WhatsApp Wrapped', url });
    } else {
      await navigator.clipboard.writeText(url);
      $('sent').textContent = 'Link copied.';
    }
  } catch (e) {
    if (!(e instanceof Error && e.name === 'AbortError')) $('sent').textContent = `Open ${url} on your computer.`;
  }
};

const complain = (text: string, before: Element): void => {
  const problem = $('problem');
  before.before(problem);
  problem.textContent = text;
  problem.hidden = false;
  problem.scrollIntoView({ block: 'center' });
};

const fileInput = $<HTMLInputElement>('file');
async function open(file: File | undefined): Promise<void> {
  if (!file) return;
  $('problem').hidden = true;
  $('drop').classList.add('busy');
  try {
    setup(await readFile(file));
  } catch (e) {
    if (here() !== path().length - 1) history.pushState({ inside: true }, '', '#add');
    step('add');
    complain(e instanceof Error && e.message ? e.message : 'This file could not be read.', $('drop'));
  }
  $('drop').classList.remove('busy');
  fileInput.value = '';
}
fileInput.onchange = () => { void open(fileInput.files?.[0]); };
$('copy').onclick = async () => {
  const text = $('audit').textContent ?? '';
  try {
    await navigator.clipboard.writeText(text);
    $('copied').textContent = 'Copied. Paste it to your AI agent.';
  } catch {
    $<HTMLDetailsElement>('message').open = true;
    getSelection()?.selectAllChildren($('audit'));
    $('copied').textContent = 'Select the message below and copy it.';
  }
};
$('example').onclick = () => {
  const c = exampleChat();
  const recap = makeRecap(c, c.people);
  if (recap) play(recap, { shared: false });
};
addEventListener('dragover', e => { e.preventDefault(); $('drop').classList.add('over'); });
addEventListener('dragleave', () => $('drop').classList.remove('over'));
addEventListener('drop', e => {
  e.preventDefault();
  $('drop').classList.remove('over');
  if (!$('home').hidden || !steps.hidden) void open(e.dataTransfer?.files[0]);
});

async function route(): Promise<void> {
  const at = location.hash.slice(1);
  if (at.startsWith('r=')) {
    try {
      play(await fromLink(at.slice(2)), { shared: true });
    } catch {
      show('home');
      complain('This recap link is incomplete. Ask for it again.', $('home').querySelector('.go') ?? $('home'));
    }
  } else if (isStep(at)) {
    step(at);
  } else {
    show('home');
    if (at === 'safe') $('safe').scrollIntoView();
  }
}
addEventListener('hashchange', () => { void route(); });
void route();
