'use strict';

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { setup, network, withCandidate, manifest, OWNER, FRIEND, TRIP, STAY, PRICE, THIRD, GUEST } = require('./host.cjs');
const { messages: said, pseudo } = require('./messages.cjs');
const { toAmap } = require('../shared/gcj.cjs');
const { BOOKING_TYPES } = require('../shared/booking-types.cjs');
const { PLATFORMS } = require('../shared/platforms.cjs');

let bundle;
let logic;
before(async () => {
  const client = (name) => path.join(__dirname, '../client', name);
  const compile = async (options) =>
    (
      await build({
        bundle: true,
        write: false,
        outdir: 'out',
        loader: { '.woff2': 'empty', '.webp': 'dataurl' },
        define: { 'process.env.NODE_ENV': '"production"' },
        ...options,
      })
    ).outputFiles.find((file) => file.path.endsWith('.js')).text;
  const lib = {
    contents: [
      ...['derive', 'maps', 'bookmark', 'i18n', 'booking-type', 'engine', 'values', 'marks', 'lines', 'platforms', 'regions'],
      ...['criteria-field', 'shared-place', 'hours', 'comparisons', 'travelers', 'zoom', 'sort', 'chosen', 'notes'],
    ]
      .map((name) => `export * from './${name}';`)
      .concat("export { matching } from './ui';")
      .join('\n'),
    resolveDir: path.dirname(client('x')),
    loader: 'ts',
  };
  const [app, code] = await Promise.all([
    compile({ entryPoints: [client('main.tsx')], format: 'iife' }),
    compile({ stdin: lib, format: 'cjs', platform: 'node' }),
  ]);
  bundle = app;
  const loaded = { exports: {} };
  new Function('module', 'exports', 'require', code)(loaded, loaded.exports, require);
  logic = loaded.exports;
});

async function until(check, what = 'Expected state was not reached') {
  const end = Date.now() + 3000;
  while (Date.now() < end) {
    const found = await check();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return assert.fail(`${what}`);
}

// The built client in a page of its own, talking to the real server code as `userId`.
async function open(t, world, userId, look = {}) {
  const { locale = 'zh', formFactor = 'desktop', platform = '', session = new Map(), sees = () => true, calm = true } = look;
  let { messages } = look;
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    url: 'https://trek.test/plugin-frame/',
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  Object.defineProperty(window.navigator, 'platform', { value: platform });
  const seen = { opened: [], asked: [], errors: [], posted: [], revealed: [], scripts: [] };
  let onEvent = () => {};
  let tell;
  window.addEventListener('error', (event) => seen.errors.push(event.message));
  // jsdom has the dialog element without its methods.
  window.HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
  // It has no layout either, so the page is a fixed size and changes land at once, as with reduced motion.
  Object.defineProperty(window.Element.prototype, 'clientWidth', { get: () => (formFactor === 'phone' ? 390 : 1200) });
  Object.defineProperty(window.Element.prototype, 'clientHeight', { get: () => 700 });
  window.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  window.IntersectionObserver = class {
    constructor(tell) {
      this.tell = tell;
    }
    observe(node) {
      if (sees(node)) queueMicrotask(() => this.tell([{ isIntersecting: true }]));
    }
    disconnect() {}
  };
  window.matchMedia = (query) => ({ matches: calm || !query.includes('motion') });
  // A scale where every score is 10px from the next, starting at 11px.
  window.HTMLInputElement.prototype.getBoundingClientRect = () => ({ left: 0, width: 122 });
  // Only the basket has a place, in the lower left corner, and the bar above the cards, which is as wide as they are.
  const basket = { left: 24, right: 76, top: 624, width: 52, height: 52 };
  window.Element.prototype.scrollIntoView = function reveal() {
    seen.revealed.push(this.textContent);
  };
  const wide = formFactor === 'phone' ? 358 : 1120;
  window.HTMLElement.prototype.getBoundingClientRect = function box() {
    const [left, width] = this.classList.contains('toolbar') ? [(this.ownerDocument.body.clientWidth - wide) / 2, wide] : [0, 0];
    return { left, right: left + width, top: 0, bottom: 0, width, height: 0 };
  };
  window.HTMLButtonElement.prototype.getBoundingClientRect = function box() {
    return this.className === 'basket' ? basket : { left: 0, right: 0, top: 0, width: 0, height: 0 };
  };
  window.trek = {
    onContext: (callback) => {
      tell = (language) => callback({ tripId: String(TRIP), locale: language, viewport: { formFactor } });
      tell(locale);
      return () => {};
    },
    onEvent: (callback) => {
      onEvent = callback;
      return () => {};
    },
    confirm: async ({ message }) => {
      seen.asked.push(message);
      return !seen.asked.refuse;
    },
    openExternal: (url) => seen.opened.push(url),
    navigate: (to) => seen.opened.push(to),
    session: {
      get: async (key) => session.get(key),
      set: async (key, value) => {
        session.set(key, value);
      },
    },
    invoke: async (target, { method = 'GET', body } = {}) => {
      const url = new URL(target, 'https://trek.test');
      if (method === 'POST') seen.posted.push(JSON.parse(JSON.stringify(body)));
      return world.route(userId, method, url.pathname, {
        query: Object.fromEntries(url.searchParams),
        body: body && JSON.parse(JSON.stringify(body)),
      });
    },
  };
  // The frame loads the words of a language as a script, which jsdom does not.
  window.document.head.append = (script) => {
    seen.scripts.push(script.getAttribute('src'));
    window.cairnMessages = messages && { [path.basename(seen.scripts.at(-1), '.js')]: messages };
    queueMicrotask(() => (messages ? script.onload() : script.onerror()));
  };
  window.eval(bundle);
  const doc = window.document;
  const named = (node) => (node.getAttribute('aria-label') ?? node.textContent).trim();
  const button = (name, root = doc) =>
    [...root.querySelectorAll('button, [role=menuitem]')].find((node) => named(node) === name);
  const click = async (name, root) =>
    (
      await until(() => {
        const found = button(name, root ?? doc);
        return found && !found.disabled && found;
      }, `No button: ${name}`)
    ).click();
  const field = (label) =>
    [...doc.querySelectorAll('.field, .tick')]
      .find((node) => node.querySelector('span').textContent === label)
      ?.querySelector('input, select, textarea, [role=combobox], [role=slider]') ??
    doc.querySelector(['input', 'select', 'textarea', '[role=combobox]'].map((kind) => `${kind}[aria-label="${label}"]`).join());
  const option = (value) => [...doc.querySelectorAll('[role=option]')].find((node) => node.dataset.value === value);
  const type = async (label, value, root) => {
    const input = await until(() => root?.querySelector('input') ?? field(label), `No field: ${label}`);
    if (input.tagName === 'BUTTON') {
      input.click();
      return (await until(() => option(value), `No ${value} in ${label}`)).click();
    }
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value);
    input.dispatchEvent(new window.Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  };
  const pasteInto = (target, { text = '', files = [] }) => {
    const event = new window.Event('paste', { bubbles: true, cancelable: true });
    event.clipboardData = { getData: () => text, files };
    target.dispatchEvent(event);
  };
  const paste = async (label, text) => pasteInto(await until(() => field(label)), { text });
  // Pastes a link where the form reads one, which is closed at first.
  const readFrom = async (link) => {
    if (!doc.querySelector('.drawer[data-open]')) await click('从链接解析');
    await paste('链接或分享文字', link);
  };
  // The marks for what has to be filled in, and what a screen reader hears that from.
  const required = () => [doc.querySelectorAll('dialog .required[aria-hidden=true]').length, doc.querySelectorAll('dialog [aria-required=true]').length];
  // Whether the comparison goes to the archive once something is chosen from it.
  const files = async (on, label = '加入行程后，把这个对比归档') => {
    const box = await until(() => field(label));
    if (box.checked !== on) box.click();
  };
  // The window that asks what to add to the trip, once it is open and unless it is on its way out.
  const asks = () => doc.querySelector('.asks:not(.leaving)');
  // Goes on to it from what there is to know about a candidate, if anything; `add` then gives the `answer`, with `archives` as for `files`.
  const ask = async () => {
    const goes = 'dialog.wider:not(.leaving) [type=submit]:not([disabled])';
    const next = await until(() => asks() ?? doc.querySelector(goes), 'Nothing to add');
    if (next !== asks()) next.click();
    return until(asks);
  };
  const add = async (answer, archives) => {
    await ask();
    if (archives !== undefined) await files(archives);
    await click(answer, asks());
  };
  // The comparisons to switch to, with the open one in brackets.
  const shelf = () =>
    [...doc.querySelectorAll('.strip-tabs button, .deck li strong')]
      .map((node) => (node.closest('[aria-selected=true], [aria-current=true]') ? `[${node.textContent}]` : node.textContent))
      .join(' ');
  const slider = (name) => [...doc.querySelectorAll('[type=range]')].find((node) => node.ariaLabel.includes(name));
  const pointer = (kind, target, [clientX, clientY], pointerType = 'mouse') =>
    target.dispatchEvent(new window.PointerEvent(kind, { bubbles: true, isPrimary: true, pointerType, clientX, clientY }));
  // `drag('山见旅馆', 3, 8)` goes over those scores and lets go on the last, unless told how it ends.
  const drag = (name, over, { end = 'pointerup', pointerType = 'mouse' } = {}) => {
    const target = slider(name).parentElement;
    const fire = (kind, score) => pointer(kind, target, [11 + score * 10], pointerType);
    fire('pointerdown', over[0]);
    for (const score of over) fire('pointermove', score);
    if (end) fire(end, over.at(-1));
  };
  // The candidates on screen, in order, each as it is shown now.
  const cards = (shape) =>
    [...doc.querySelectorAll(`.card[data-shape=${shape}]`)]
      .filter((node) => node.style.visibility === 'visible')
      .map((node) => node.querySelector('strong').textContent)
      .join('');
  // Takes a card by its picture from one place to another, and lets go of it there. In between it tells which cards are held.
  const carry = async (name, from, to) => {
    const target = button(`查看 ${name} 的详情`) ?? button(`${name}，返回总览`);
    pointer('pointerdown', target, from);
    pointer('pointermove', target, from.map((start, axis) => (start + to[axis]) / 2));
    pointer('pointermove', target, to);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const held = [...doc.querySelectorAll('[data-dragging] [data-held]')].map(
      (node) => `${node.querySelector('strong').textContent} ${node.dataset.held}`,
    );
    pointer('pointerup', target, to);
    // A click that comes at once would be the browser's own, which belongs to the drag.
    await new Promise((resolve) => setTimeout(resolve));
    return held;
  };
  const press = (key, more = {}, target = doc.activeElement) =>
    target.dispatchEvent(
      new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true, ...more }),
    );
  // Takes a word from an input method with Enter, in the order Chrome has it and then in that of Safari.
  const compose = (target) => {
    const send = (kind) => target.dispatchEvent(new window.CompositionEvent(kind, { bubbles: true, data: '字' }));
    const enter = { keyCode: 229 };
    for (const steps of [
      [() => press('Enter', { ...enter, isComposing: true }, target), () => send('compositionend')],
      [() => send('compositionend'), () => press('Enter', enter, target)],
    ]) {
      send('compositionstart');
      for (const step of steps) step();
      target.dispatchEvent(new window.KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    }
  };
  // Ticks the candidates in the overview and opens their comparison.
  const compare = async (...names) => {
    for (const name of names) await click(`选择 ${name}`);
    await click(`对比 ${names.length} 个候选`);
    await until(() => cards('head') + cards('tile') === names.join(''), `Not compared: ${names}`);
  };
  return {
    ...seen,
    speak: (language, words = messages) => {
      messages = words;
      tell(language);
    },
    world,
    window,
    cards,
    carry,
    pointer,
    press,
    compose,
    compare,
    view: () => doc.querySelector('.board').dataset.view,
    files,
    asks,
    ask,
    add,
    shelf,
    slider,
    drag,
    said: (name) => slider(name)?.getAttribute('aria-valuetext'),
    notices: () => [...doc.querySelectorAll('.notice')].map((node) => node.textContent),
    doc,
    button,
    click,
    type,
    option,
    paste,
    pasteInto,
    readFrom,
    required,
    field,
    text: () => doc.body.textContent,
    event: (name) => onEvent(name),
  };
}

const price = (id, more = {}) => ({
  id,
  name: id,
  position: 0,
  opinions: [],
  values: { p: { ...PRICE, at: '2027-01-01T00:00:00Z', ...more } },
});

// A rule that begins with a class reaches whatever has that class. More than one file has these on purpose; any other name needs one that
// is free, or belongs here once every rule for it fits all of them.
const SHARED = `
  beside chip choices eyebrow file finds good grow head hide hint link mends more outcome part quiet
  rating refused round row select start sub suggest taken tool trek-btn trek-input under unset warnings with-button words
`;
test('a class name has one meaning', () => {
  const client = path.join(__dirname, '../client');
  const css = fs.readFileSync(path.join(client, 'style.css'), 'utf8').replace(/\/\*[^]*?\*\//g, '');
  const owned = new Set([...css.matchAll(/(?:^|[},])\s*\.([\w-]+)(?=[^{}]*\{)/g)].map(([, name]) => name));
  const users = new Map();
  for (const file of fs.readdirSync(client).filter((name) => name.endsWith('.tsx')))
    for (const [, text] of fs.readFileSync(path.join(client, file), 'utf8').matchAll(/className=("[^"]*"|\{.*)/g))
      for (const [, words] of text.matchAll(/["'`]([^"'`]*)["'`]/g))
        for (const name of words.split(/\s+/)) if (owned.has(name)) users.set(name, (users.get(name) ?? new Set()).add(file));
  const spread = [...users].filter(([, files]) => files.size > 1).map(([name]) => name);
  assert.deepEqual(spread.sort(), SHARED.trim().split(/\s+/));
});

test('only comparable prices compete for the lowest', () => {
  const criterion = { id: 'p', type: 'money', better: 'low', basis: 'total' };
  const RATES = { base: 'JPY', rates: { USD: 0.0064 } };
  for (const [what, candidates, best, reasons, rates = RATES, change = {}] of [
    ['same stay', [price('a'), price('b', { amount: 48000 })], ['b'], {}],
    [
      'other dates',
      [price('a'), price('b', { amount: 1, to: '2027-04-03' }), price('c', { amount: 60000 })],
      ['a'],
      { b: ['dates'] },
    ],
    ['no dates', [price('a'), price('b', { amount: 1, from: null, to: null })], [], { b: ['dates'] }],
    [
      'other guests and rooms',
      [price('a'), price('b', { amount: 1, guests: 4, rooms: 2 })],
      [],
      { b: ['guests', 'rooms'] },
    ],
    ['taxes not included', [price('a'), price('b', { amount: 1, tax: 'excluded' })], [], { b: ['tax'] }],
    ['taxes unknown', [price('a'), price('b', { amount: 1, tax: 'unknown' })], [], { b: ['tax'] }],
    ['nobody says taxes are in', [price('a', { tax: 'excluded' }), price('b', { amount: 1, tax: 'unknown' })], ['b'], {}],
    ['only one for other dates has taxes', [price('a', { tax: 'unknown' }), price('b', { amount: 1, tax: 'unknown' }), price('c', { guests: 1 })], ['b'], { c: ['guests', 'tax'] }],
    ['a converted price', [price('a'), price('b', { amount: 300, currency: 'USD' })], ['b'], {}],
    ['a currency without a rate', [price('a'), price('b', { amount: 300, currency: 'XXX' })], [], { b: ['rate'] }],
    ['no rates at all', [price('a'), price('b', { amount: 48000 })], ['b'], {}, { base: 'EUR', rates: null }],
    [
      'an archived one',
      [price('a'), { ...price('b', { amount: 1 }), archived_at: 'x' }, price('c', { amount: 60000 })],
      ['a'],
      {},
    ],
    [
      'an archived one for other guests',
      [price('a'), { ...price('b', { guests: 1 }), archived_at: 'x' }, price('c', { amount: 60000 })],
      ['a'],
      { b: ['guests'] },
    ],
    ['a tie', [price('a'), price('b')], [], {}],
    ['one price', [price('a')], [], {}],
    [
      'price per person',
      [price('a'), price('b', { amount: 1, from: null, guests: null })],
      ['b'],
      {},
      RATES,
      { basis: 'person' },
    ],
    ['no preference', [price('a'), price('b', { amount: 1, guests: 9 })], [], {}, RATES, { better: null }],
  ]) {
    const verdicts = logic.judge({ ...criterion, ...change }, { ...STAY, candidates }, rates);
    assert.deepEqual(
      [...verdicts].filter(([, verdict]) => verdict.best).map(([id]) => id),
      best,
      what,
    );
    assert.deepEqual(
      Object.fromEntries(
        [...verdicts].filter(([, verdict]) => verdict.reasons.length).map(([id, verdict]) => [id, verdict.reasons]),
      ),
      reasons,
      what,
    );
  }
});

test('only rankable values have a best one', () => {
  for (const [type, better, a, b, best] of [
    ['number', 'high', 20, 25, ['b']],
    ['number', 'low', 20, 25, ['a']],
    ['number', null, 20, 25, []],
    ['stars', 'high', 3, 4, ['b']],
    ['date', 'high', '2027-03-01', '2027-03-20', ['b']],
    ['rating', 'high', { score: 4.5, max: 5, source: 'Jalan' }, { score: 4.9, max: 5, source: 'Jalan' }, ['b']],
    ['rating', 'high', { score: 4.5, max: 5, source: 'Jalan' }, { score: 8.7, max: 10, source: 'Booking.com' }, []],
    ['rating', 'high', { score: 4.5, max: 5, source: 'Jalan' }, { score: 4.9, max: 5, source: 'Airbnb' }, []],
    ['rating', 'high', { score: 4.5, max: 5, source: null }, { score: 4.9, max: 5, source: null }, []],
  ]) {
    const verdicts = logic.judge(
      { id: 'x', type, better },
      {
        candidates: [
          { id: 'a', values: { x: a } },
          { id: 'b', values: { x: b } },
          { id: 'c', values: { x: b }, archived_at: 'x' },
        ],
      },
      { base: 'JPY', rates: null },
    );
    assert.deepEqual(
      [...verdicts].filter(([, verdict]) => verdict.best).map(([id]) => id),
      best,
      `${type} ${better} ${JSON.stringify(a)}`,
    );
  }
});

test('candidates are ranked by average score', () => {
  const people = [{ id: 1 }, { id: 2 }];
  // Scores by person 1, 2 and 3, who has left the trip; expected order, who is marked as ahead, and who still has to score.
  for (const [scores, order, ahead, missing, archived = ''] of [
    [{ a: [9, 0], b: [5, 5], c: [9, 6], d: [], e: [2] }, 'cbeda', 'c', [1, 2]],
    [{ a: [], b: [0], c: [1] }, 'cab', 'c', [1, 2]],
    [{ a: [0], b: [0, 9], c: [] }, 'cba', null, [1, 2]],
    [{ a: [7], b: [6, 8], c: [7, 7] }, 'abc', null, [2]],
    [{ a: [5, 5, 0], b: [4, 4, 10] }, 'ab', 'a', []],
    // An archived one keeps its place for when it comes back, and counts for nothing meanwhile.
    [{ a: [9, 9], b: [5, 5], c: [] }, 'abc', 'b', [], 'ac'],
    [{ a: [], b: [] }, 'ab', null, [1, 2]],
  ]) {
    const candidates = Object.entries(scores).map(([id, list], position) => ({
      id,
      position,
      archived_at: archived.includes(id) ? 'x' : null,
      opinions: list.map((score, index) => ({ user_id: index + 1, score })),
    }));
    const found = logic.ranked(candidates, people).map(({ id }) => id);
    const late = logic.waiting(candidates, people).map(({ id }) => id);
    assert.deepEqual(
      [found.join(''), logic.leader(candidates, people), late],
      [order, ahead, missing],
      JSON.stringify(scores),
    );
  }
  assert.deepEqual(logic.lanes([3, 3, 3, 4, 9]), [0, 1, 2, 0, 0]);
});

test("map links follow each provider's format", () => {
  const known = { name: '山见 & 旅馆', address: '石桥市 1-2', lat: 10.125, lng: 20.25 };
  const unknown = { ...known, lat: null, lng: null };
  const parts = (link) => {
    const url = new URL(link);
    return [url.origin + url.pathname, Object.fromEntries(url.searchParams)];
  };
  const [here, there] = [logic.mapLinks(known), logic.mapLinks(unknown)];
  const words = '山见 & 旅馆 石桥市 1-2';
  assert.deepEqual(parts(here.google), ['https://www.google.com/maps/search/', { api: '1', query: '10.125,20.25' }]);
  assert.deepEqual(parts(here.apple), [
    'https://maps.apple.com/place',
    { coordinate: '10.125,20.25', name: known.name },
  ]);
  // Longitude first, and declared as WGS84 so that Amap converts it instead of shifting the pin.
  assert.deepEqual(parts(here.amap), [
    'https://uri.amap.com/marker',
    { position: '20.25,10.125', name: known.name, coordinate: 'wgs84', src: manifest.id },
  ]);
  assert.deepEqual(parts(there.google), ['https://www.google.com/maps/search/', { api: '1', query: words }]);
  assert.deepEqual(parts(there.apple), ['https://maps.apple.com/search', { query: words }]);
  assert.deepEqual(parts(there.amap), [
    'https://uri.amap.com/search',
    { keyword: words, view: 'map', src: manifest.id },
  ]);
});

test('dates, times and coordinates are read as people write them', () => {
  const near = '2027-04-02';
  for (const [read, locale, table] of [
    [
      (text) => logic.readDate(text, near),
      'zh',
      {
        '2027-04-02': near,
        '2027年4月2日': near,
        20270402: near,
        '4/2': near,
        '4月2日': near,
        '27.4.2': near,
        '２０２７/４/２': near,
        '3 Apr': '2027-04-03',
        '12-31': '2026-12-31',
        '2月30日': null,
        4: null,
        soon: null,
      },
    ],
    [
      (text) => logic.readDate(text, near),
      'en',
      { 'Apr 2, 2027': near, '2 april': near, '4/2/27': near, '13/4/2027': '2027-04-13', '2027/4/2': near, 'April 2027': null },
    ],
    [
      logic.readTime,
      'zh',
      {
        '15:30': '15:30',
        1530: '15:30',
        930: '09:30',
        9: '09:00',
        '3:30 pm': '15:30',
        '12 am': '00:00',
        下午3点: '15:00',
        '15：30': '15:30',
        '25:00': null,
        '9:75': null,
        noon: null,
      },
    ],
    [
      (text) => logic.pointOf(text)?.join() ?? null,
      'zh',
      {
        '43.1, 141.4': '43.1,141.4',
        '43.1，141.4': '43.1,141.4',
        '(43.1 -141.4)': '43.1,-141.4',
        '33.8° S, 151.2° E': '-33.8,151.2',
        '141.4E 43.1N': '43.1,141.4',
        43.1: null,
        '25, 100, 5': null,
        '25号100室': null,
      },
    ],
    [logic.asNumber, 'zh', { '1,234.5': 1234.5, '1，234': 1234, '12,34,567': 1234567, '1 234': 1234, 43.1: 43.1, '-3': -3, '.5': 0.5, '12,50': null, '36,2048': null, '1.234.5': null, '1.5,000': null, '1e3': null, '': null }],
    [logic.asNumber, 'de', { '1.234,5': 1234.5, '12,50': 12.5, '43,1': 43.1, 1.234: 1234, 43.1: null, '1,234,5': null }],
    [(text) => logic.t('', '{n, plural, one {# day} other {# days}}', { n: Number(text) }), 'en', {
      0: '0 days',
      1: '1 day',
      1200: '1,200 days',
    }],
    [logic.asNumber, 'fr', { '1\u202f234,5': 1234.5, '12,50': 12.5, 1.5: null }],
    // What is stored stands in the field as it would be typed there.
    [(text) => logic.asNumber(logic.typedNumber(Number(text))), 'de', { 1234.567: 1234.567, '-43.0621': -43.0621 }],
  ]) {
    logic.setLocale(locale);
    for (const [text, expected] of Object.entries(table)) assert.equal(read(text), expected, `${locale} ${text}`);
  }
  // What each language of TREK writes itself, it reads as well.
  const days = Array.from({ length: 12 }, (_, month) => new Date(Date.UTC(2027, month, 28 - month * 2)).toISOString().slice(0, 10));
  for (const locale of logic.LOCALES) {
    logic.setLocale(locale);
    const tag = logic.tagOf(locale);
    const written = (options) => new Intl.DateTimeFormat(tag, { ...options, timeZone: 'UTC' });
    for (const day of days)
      for (const month of ['short', 'long', 'numeric']) {
        const text = written({ year: 'numeric', month, day: 'numeric' }).format(new Date(day));
        assert.equal(logic.readDate(text, near), day, `${locale} ${text}`);
        const short = written({ month, day: 'numeric' }).format(new Date(day));
        assert.equal(logic.readDate(short, day), day, `${locale} ${short}`);
      }
    for (const hour of [0, 3, 9, 12, 15, 21])
      for (const hour12 of [true, false]) {
        const text = written({ hour: 'numeric', minute: '2-digit', hour12 }).format(hour * 3_600_000);
        assert.equal(logic.readTime(text), `${String(hour).padStart(2, '0')}:00`, `${locale} ${text}`);
      }
    for (const value of [0.5, -3, 43.0621, 1234.5, 1234567]) {
      assert.equal(logic.asNumber(logic.count(value, 4)), value, `${locale} ${logic.count(value, 4)}`);
      assert.equal(logic.asNumber(logic.typedNumber(value)), value, `${locale} ${logic.typedNumber(value)}`);
    }
  }
  // Node has the words for Azerbaijani dates that Chromium lacks.
  logic.setLocale('az');
  const azeri = (options) => new Intl.DateTimeFormat('az', { ...options, timeZone: 'UTC' });
  for (const day of days) {
    const at = new Date(day);
    assert.equal(logic.fullDate(day), azeri({ year: 'numeric', month: 'short', day: 'numeric' }).format(at));
    assert.equal(logic.monthName(day), azeri({ year: 'numeric', month: 'long' }).format(at));
    assert.equal(logic.dateRange(day, '2027-12-31'), azeri({ month: 'short', day: 'numeric' }).formatRange(at, new Date('2027-12-31')));
    for (const weekday of ['short', 'long']) assert.equal(logic.dayName((at.getUTCDay() + 6) % 7, weekday), azeri({ weekday }).format(at));
  }
  assert.equal(logic.list(['A', 'B', 'C']), 'A, B, C');
  for (const [locale, text, read, expected] of [
    ['ar', '١٬٢٣٤٫٥', logic.asNumber, 1234.5],
    ['ar', '٢٠٢٧-٠٤-٠٢', (typed) => logic.readDate(typed, near), near],
    ['th', '๒/๔/๒๕๗๐', (typed) => logic.readDate(typed, near), near],
    ['th', '2/4/2027', (typed) => logic.readDate(typed, near), near],
  ]) {
    logic.setLocale(locale);
    assert.equal(read(text), expected, `${locale} ${text}`);
  }
  logic.setLocale('zh');
});

test('the form reads what the bookmark copied', async (t) => {
  const page = `<title>T</title><meta property="og:title" content="Station Hotel"><script type="application/ld+json">{"@type":"Hotel","name":"站前酒店","address":"Sprucetown","aggregateRating":{"ratingValue":8.7,"bestRating":10,"reviewCount":1204}}</script><script type="application/ld+json">{broken</script><a id="map_trigger_header_pin" data-atlas-latlng="43.11,141.45"></a><a id="map_trigger_header" data-atlas-latlng="43.11,141.45"></a><a href="/hotel/other" data-atlas-latlng="43.2,141.3"></a>`;
  t.after(() => logic.setLocale('zh'));
  let copied = '';
  // In either language: whether the clipboard takes it, whether the older way does, and what is said on the page.
  for (const [locale, modern, older, said] of [
    ['zh', true, false, `已复制，请回到 ${manifest.name} 粘贴`],
    ['zh', false, true, `已复制，请回到 ${manifest.name} 粘贴`],
    ['zh', false, false, '复制失败，请重试'],
    ['en', true, false, `Copied. Go back to ${manifest.name} and paste`],
    ['en', false, false, 'Could not copy. Try again'],
  ]) {
    copied = '';
    logic.setLocale(locale);
    const { window } = new JSDOM(page, { runScripts: 'outside-only', url: 'https://www.booking.com/hotel/jp/x.html?sid=private' });
    window.navigator.clipboard = {
      writeText: async (text) => {
        if (!modern) throw new window.DOMException('denied', 'NotAllowedError');
        copied = text;
      },
    };
    window.document.execCommand = () => {
      if (older) copied = window.document.querySelector('textarea').value;
      return older;
    };
    window.eval(decodeURIComponent(logic.bookmarkHref().slice('javascript:'.length)));
    await until(() => window.document.querySelector('[role=alert]'));
    assert.equal(window.document.querySelector('[role=alert]').textContent, said);
    assert.equal(!!copied, modern || older, said);
    assert.equal(window.document.querySelector('textarea'), null);
    window.close();
    if (!copied) continue;
    const clip = logic.readClip(copied);
    assert.deepEqual(
      [clip.name, clip.address, clip.lat, clip.lng, clip.rating, clip.url, clip.site],
      [
        '站前酒店',
        'Sprucetown',
        43.11,
        141.45,
        { score: 8.7, max: 10, count: 1204 },
        'https://www.booking.com/hotel/jp/x.html',
        'booking.com',
      ],
    );
    // One that was installed earlier does not say where the place is.
    const old = logic.readClip(JSON.stringify({ ...JSON.parse(copied), at: undefined }));
    assert.deepEqual([old.name, old.lat, old.lng], ['站前酒店', null, null]);
  }
  for (const other of [
    'https://www.booking.com/',
    '{"clip":"other","url":"https://a.example/"}',
    `{"clip":"${manifest.id}","url":"javascript:alert(1)"}`,
    '{"clip"',
    '',
  ])
    assert.equal(logic.readClip(other), null);
});

test('the bookmark is explained in the words of the browser at hand', (t) => {
  t.after(() => logic.setLocale('zh'));
  const chrome = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
  const keys = /没有显示？Mac 按 ⌘⇧B，Windows 和 Linux 按 Ctrl\+Shift\+B。$/;
  const most = /没有显示？多数浏览器里，Mac 按 ⌘⇧B，/;
  for (const [userAgent, bar, add, url, hint, english] of [
    [chrome, '书签栏', '“添加网页”', '“网址”', keys, ['bookmarks bar', '“Add page”', '“URL”']],
    [`${chrome} Edg/140.0.0.0`, '收藏夹栏', '“添加页面”', '“URL”', keys, ['favorites bar', '“Add page”', '“URL”']],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', '书签工具栏', '“新建书签”', '“网址”', keys, ['bookmarks toolbar', '“Add Bookmark”', '“URL”']],
    ['Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15', '个人收藏栏', '', '“地址”', /选取“显示”>“显示个人收藏栏”。$/, ['favorites bar', '', '“Address”']],
    [`${chrome} OPR/120.0.0.0`, '书签栏', '“添加网页”或“新建书签”', '“网址”或“URL”', most, ['bookmarks bar', '“Add page” or “Add bookmark”', '“URL” or “Address”']],
    ['', '书签栏', '“添加网页”或“新建书签”', '“网址”或“URL”', most, ['bookmarks bar', '“Add page” or “Add bookmark”', '“URL” or “Address”']],
  ]) {
    logic.setLocale('zh');
    const words = logic.wordsOf(userAgent);
    assert.deepEqual([words.bar, words.add, words.url], [bar, add, url], userAgent);
    assert.match(words.hint, hint, userAgent);
    logic.setLocale('en');
    const { bar: there, add: more, url: address } = logic.wordsOf(userAgent);
    assert.deepEqual([there, more, address], english, userAgent);
  }
});

test('a map link or shared text gives the place', () => {
  const { readShared, ledTo } = logic;
  const wb = (p) => `http://wb.amap.com/?p=${encodeURIComponent(p)}&src=pc_share`;
  const [naver, google, amap] = ['https://naver.me/AbCd1234', 'https://maps.app.goo.gl/AbCd1234', 'https://surl.amap.com/AbCd1234'];
  const [ko, zh] = ['서울 가온구 솔빛로 12', '云杉省石桥市河边路3号'];
  const pin = (lat, lng, more = '') => `https://www.google.com/maps/place/Riverside+Tower/@43.0,140.6,17z/data=!4m6!3m5!1s0x0:0x0!8m2!3d${lat}!4d${lng}${more}`;
  const marker = (query) => `https://uri.amap.com/marker?${query}`;
  // What is pasted, then its name, address, link, coordinates and doubt; or why there is nothing.
  for (const [text, name, address = '', url = '', point = '', doubt] of [
    // NAVER: as lines, joined into one, in another order, without a heading, and in its other languages.
    [`[네이버 지도]\n솔빛 전망대\n${ko}\n${naver}`, '솔빛 전망대', ko, naver],
    [`[네이버 지도]\r\n\r\n솔빛카페 1호점 (본점)\r\n${ko} 2층\r\n${naver}\r\n`, '솔빛카페 1호점 (본점)', `${ko} 2층`, naver],
    [`[네이버 지도] 솔빛갈비 본점 ${ko} 솔빛빌딩 ${naver}`, '솔빛갈비 본점', `${ko} 솔빛빌딩`, naver],
    [`${naver}\n${ko}\n솔빛 전망대`, '솔빛 전망대', ko, naver],
    [`[네이버 지도]\n솔빛 전망대\n${naver}`, '솔빛 전망대', '', naver],
    [`[네이버 지도]\n${ko}\n${naver}`, '', ko, naver],
    [`[NAVER Map]\nSolbit Tower\n12 Solbit-ro, Gaon-gu, Seoul\n${naver}`, 'Solbit Tower', '12 Solbit-ro, Gaon-gu, Seoul', naver],
    [`[네이버 지도]\n서울 솔빛길 카페\n${ko}\n02-000-0000\n${naver}`, '서울 솔빛길 카페', ko, naver],
    [`[네이버 지도]\n솔빛 전망대\n${ko}`, '솔빛 전망대', ko],
    // Google.
    [`Riverside Tower\n1-2 River Street, Sprucetown 90210\n${google}`, 'Riverside Tower', '1-2 River Street, Sprucetown 90210', google],
    [`Riverside Tower, 1-2 River Street, Sprucetown\n${google}`, 'Riverside Tower', '1-2 River Street, Sprucetown', google],
    [`St. Spruce Hall ${google}`, 'St. Spruce Hall', '', google],
    [`Cafe 1984\n${google}`, 'Cafe 1984', '', google],
    [`Gallery 12, North Wing\n12 River Street\n${google}`, 'Gallery 12, North Wing', '12 River Street', google],
    [`1-2 River Street, Sprucetown 90210\nSprucetown\n${google}`, '', '1-2 River Street, Sprucetown 90210', google],
    [`Bäckerei Fichte\nFichtenstraße 5\n12345 Fichtenstadt\n${google}`, 'Bäckerei Fichte', 'Fichtenstraße 5, 12345 Fichtenstadt', google],
    [`中村町食堂\n${google}`, '中村町食堂', '', google],
    [`Dropped pin\n${google}`, '', '', google],
    [`河辺の塔\n〒000-0000 杉県石橋市川町1-2\n${google}`, '河辺の塔', '〒000-0000 杉県石橋市川町1-2', google],
    [`Riverside Tower\nhttps://tower.example.com/\n${google}`, 'Riverside Tower', '', google],
    // Amap.
    [`河边塔\n${zh}\n${amap}`, '河边塔', zh, amap],
    [`【高德地图】\n名称：河边塔（北门）\n地址：${zh}\n电话：000-0000\n${amap}`, '河边塔（北门）', zh, amap],
    [`📍河边塔 ${zh} ${amap}`, '河边塔', zh, amap],
    [`河边小馆(河边路3号店)\n石桥市云杉区河边路\n¥120/人\n${amap}`, '河边小馆(河边路3号店)', '石桥市云杉区河边路', amap],
    [`石桥18号\n${zh}\n${amap}`, '石桥18号', zh, amap],
    // Invisible characters, and the same link twice.
    [`\u202a河边塔\u0000\u200b\u202c\n${zh}\n${amap}\n${amap}`, '河边塔', zh, amap],
    // Other apps, as Fieldnotes reads them, and what somebody wrote.
    ['【河边小馆】\nhttps://dpurl.cn/AbCd1234', '河边小馆', '', 'https://dpurl.cn/AbCd1234'],
    ['河边两晚怎么选 https://dpurl.cn/AbCd1234 复制后直接打开', '河边两晚怎么选', '', 'https://dpurl.cn/AbCd1234'],
    ['昨天看了 https://dpurl.cn/AbCd1234 这家，周末想去', '', '', 'https://dpurl.cn/AbCd1234'],
    [`昨天去了 ${amap} 这家，很好`, '', '', amap],
    // The coordinates of a link: the pin before the middle of the map, the longitude first in Amap, and never a guess.
    [pin(43.1, 141.4), 'Riverside Tower', '', pin(43.1, 141.4), '43.1,141.4'],
    [`Tower by the river\n${pin(-43.1, -57.9)}`, 'Tower by the river', '', pin(-43.1, -57.9), '-43.1,-57.9'],
    [pin(43.1, 141.4, '!3d1!4d2'), 'Riverside Tower', '', pin(43.1, 141.4, '!3d1!4d2'), '', 'centre'],
    ['https://www.google.com/maps/place/%E6%B2%B3%E8%BE%B9%E5%A1%94/@43.0,140.6,17z', '河边塔', '', 'https://www.google.com/maps/place/%E6%B2%B3%E8%BE%B9%E5%A1%94/@43.0,140.6,17z', '', 'centre'],
    ['https://www.google.com/maps/search/?api=1&query=43.1%2C141.4', '', '', 'https://www.google.com/maps/search/?api=1&query=43.1%2C141.4', '43.1,141.4'],
    ['https://maps.google.com/?q=Riverside+Tower&ll=43.1,141.4', 'Riverside Tower', '', 'https://maps.google.com/?q=Riverside+Tower&ll=43.1,141.4', '43.1,141.4'],
    ['https://maps.google.com/?q=141.4,43.1', '', '', 'https://maps.google.com/?q=141.4,43.1', '', 'far'],
    ['https://maps.google.com/?q=31.23,121.47', '', '', 'https://maps.google.com/?q=31.23,121.47', '31.23,121.47', 'shifted'],
    ['https://www.google.com/maps/dir/43.1,141.4/Tower/data=!3d1!4d2', '', '', 'https://www.google.com/maps/dir/43.1,141.4/Tower/data=!3d1!4d2'],
    [marker('position=121.47,31.23&name=%E6%B2%B3%E8%BE%B9%E5%A1%94&coordinate=wgs84'), '河边塔', '', marker('position=121.47,31.23&name=%E6%B2%B3%E8%BE%B9%E5%A1%94&coordinate=wgs84'), '31.23,121.47'],
    [marker('position=114.16,22.28'), '', '', marker('position=114.16,22.28'), '22.28,114.16'],
    [marker('position=31.23,121.47'), '', '', marker('position=31.23,121.47'), '', 'far'],
    [marker('position=121.47,31.23&coordinate=other&name=Tower'), 'Tower', '', marker('position=121.47,31.23&coordinate=other&name=Tower')],
    // Where a short link of Amap leads: the latitude first, and commas in the address.
    [wb('B000000000,22.28,114.16,河边塔,云杉路与石桥巷交叉口,西北140米'), '河边塔', '云杉路与石桥巷交叉口,西北140米', wb('B000000000,22.28,114.16,河边塔,云杉路与石桥巷交叉口,西北140米'), '22.28,114.16'],
    [wb('B000000000,22.28,114.16'), '', '', wb('B000000000,22.28,114.16'), '22.28,114.16'],
    [wb('B000000000,,,石桥路18号,'), '石桥路18号', '', wb('B000000000,,,石桥路18号,')],
    [wb('B000000000,22.28,,河边塔'), '河边塔', '', wb('B000000000,22.28,,河边塔')],
    [wb('B000000000,114.16,22.28,河边塔'), '河边塔', '', wb('B000000000,114.16,22.28,河边塔'), '', 'far'],
    [wb('B000000000,河边塔,云杉路'), '', '', wb('B000000000,河边塔,云杉路')],
    ['http://wb.amap.com/?src=pc_share', '', '', 'http://wb.amap.com/?src=pc_share'],
    ['https://www.amap.com/place/B000000000', '', '', 'https://www.amap.com/place/B000000000'],
    ['https://map.naver.com/p/entry/place/10000000?c=15.00,0,0,0,dh', '', '', 'https://map.naver.com/p/entry/place/10000000?c=15.00,0,0,0,dh'],
  ]) {
    const { doubt: found, ...read } = readShared(text);
    assert.deepEqual([read.name, read.address, read.url, [read.lat, read.lng].filter((part) => part !== null).join(), found], [name, address, url, point, doubt], text);
  }
  // From the coordinates of Amap to those of everyone else, by the same sums as its search.
  for (const link of [marker('position=121.47,31.23&name=Tower'), wb('B000000000,31.23,121.47,Tower')]) {
    const { lat, lng } = readShared(link);
    const back = toAmap(lat, lng);
    assert.ok(Math.abs(lat - 31.23) > 0.001 && Math.abs(back.lat - 31.23) < 0.0001 && Math.abs(back.lng - 121.47) < 0.0001);
  }
  // With where the short link leads: what was written comes first, and the link stays the one that was pasted.
  for (const [text, target, expected] of [
    [google, pin(43.1, 141.4), ['Riverside Tower', '', 43.1, 141.4, google, undefined]],
    [`Tower by the river\n${google}`, pin(43.1, 141.4), ['Tower by the river', '', 43.1, 141.4, google, undefined]],
    [google, pin(31.23, 121.47), ['Riverside Tower', '', 31.23, 121.47, google, 'shifted']],
    [google, pin(139.7, 37.9), ['Riverside Tower', '', null, null, google, 'far']],
    [google, 'https://www.google.com/maps?q=Riverside+Tower,+1-2+River+Street,+Sprucetown&ftid=0x0:0x0', ['Riverside Tower', '1-2 River Street, Sprucetown', null, null, google, undefined]],
    [google, 'https://www.google.com/maps', ['', '', null, null, google, undefined]],
    [amap, wb('B000000000,22.28,114.16,河边塔,云杉路3号'), ['河边塔', '云杉路3号', 22.28, 114.16, amap, undefined]],
  ]) {
    const led = ledTo(readShared(text), target);
    assert.deepEqual([led.name, led.address, led.lat, led.lng, led.url, led.doubt], expected, target);
  }
  // A score only where one is written.
  for (const [line, rating] of [['4.5 ★ (120)', [4.5, 5]], ['评分：4.5', [4.5, 5]], ['별점 9.1/10', [9.1, 10]], ['★ 9', undefined], ['4.5 km', undefined]]) {
    const found = readShared(`Tower\n${line}\n${google}`).rating;
    assert.deepEqual(found && [found.score, found.max], rating ?? null, line);
  }
  // A number to call and an address to write to, wherever they stand, and neither a postcode nor a price.
  for (const [line, phone, email = ''] of [
    ['电话：000-0000', '000-0000'],
    ['Phone: +81 11-000-0000', '+81 11-000-0000'],
    ['02-000-0000', '02-000-0000'],
    ['+81 (0)11 000 0000', '+81 (0)11 000 0000'],
    ['060-0000', ''],
    ['12345678', ''],
    ['电话：暂无', ''],
    [`电话：${'1'.repeat(51)}`, ''],
    ['邮箱：tower@example.com', '', 'tower@example.com'],
    ['tower@example.com', '', 'tower@example.com'],
    ['tower@example', ''],
    ['营业时间：09:00-17:00', ''],
  ]) {
    const found = readShared(`河边塔\n${zh}\n${line}\n${amap}`);
    assert.deepEqual([found.name, found.address, found.phone, found.email], ['河边塔', zh, phone, email], line);
  }
  for (const [text, why] of [
    [`河边塔\n${google}\n${amap}`, 'several'], ['https://a.example/ https://b.example/', 'several'],
    ['今天天气很好', 'unknown'], ['', 'unknown'], ['[네이버 지도]', 'unknown'], [`${'河边塔 '.repeat(2000)}${amap}`, 'unknown'],
  ])
    assert.equal(readShared(text), why, text.slice(0, 40));
});

test('a shared place is filled in', async (t) => {
  const world = await setup(t);
  await withCandidate(world);
  const [asked, { route }] = [[], world];
  const answer = { name: 'Solbit Tower', local: '솔빛 전망대', address: 'Solbit-ro', lat: 37.5, lng: 127.1, source: 'osm' };
  world.route = async (user, method, path, input) => {
    if (path !== '/read' && path !== '/search') return route(user, method, path, input);
    asked.push([path, input.body.query ?? input.body.url]);
    if (path === '/search') return { places: [answer], naver: true };
    return leads[input.body.url] ?? { platform: null, site: 'Dianping' };
  };
  const unplaced = 'NAVER Map 暂时不提供坐标，请在“地点”中搜索';
  const [google, amap, dead] = ['https://maps.app.goo.gl/AbCd1234', 'https://surl.amap.com/AbCd1234', 'https://maps.app.goo.gl/Dead1234'];
  const leads = {
    [google]: { platform: 'google-maps', site: 'Google Maps', target: 'https://www.google.com/maps/place/River+Inn/@42.0,140.0,8z/data=!4m2!3d43.13!4d141.46?entry=tts' },
    [amap]: { platform: 'amap', site: 'Amap', target: `http://wb.amap.com/?p=${encodeURIComponent('B000000000,22.28,114.16,河边塔,云杉路3号')}` },
    [dead]: { platform: 'google-maps', site: 'Google Maps', failed: true },
  };
  const [name, address, naver] = ['솔빛 전망대', '서울 가온구 솔빛로 12', 'https://naver.me/AbCd1234'];
  const app = await open(t, world, OWNER);
  const filled = () => ['名称', '地址', '纬度', '经度', '链接'].map((label) => app.field(label).value);
  const says = () => app.doc.querySelector('.says, .drawer .hide').textContent;
  const outcome = () => app.doc.querySelector('.reader .outcome').textContent;
  await app.click('添加候选');
  await app.readFrom(`[네이버 지도]\n${name}\n${address}\n${naver}`);
  await until(() => filled()[0]);
  assert.deepEqual(filled(), [name, address, '', '', naver]);
  assert.equal(says(), '已从分享文字取得名称、地址，坐标请在“地点”中搜索');
  assert.equal(app.doc.querySelector('.drawer[data-open]'), null);
  assert.equal(app.field('评分来源').value, '');
  assert.equal(app.field('价格来源').value, '', 'nothing is sold on a map');
  await until(() => app.button(`搜索“${name}”`));
  assert.deepEqual([app.field('搜索地点').value, asked], [name, []], 'the name is there to be looked up, and nothing was asked');
  await app.click(`搜索“${name}”`);
  await until(() => app.doc.querySelector('.found button'));
  assert.deepEqual(asked, [['/search', name]]);
  app.doc.querySelector('.found button').click();
  await until(() => filled()[2]);
  assert.deepEqual(filled(), [name, address, '37.5', '127.1', naver], 'only the coordinates are taken');
  assert.equal(says(), '已从分享文字取得名称、地址', 'nothing is missing any more');
  await app.click('改用“Solbit-ro”');
  assert.deepEqual([filled()[1], app.button('改用“Solbit-ro”')], ['Solbit-ro', undefined]);

  // Another place takes the room of the last one; its own coordinates leave nothing to look up.
  const pin = 'https://www.google.com/maps/place/Riverside+Tower/data=!3d43.2!4d141.4';
  await app.readFrom(`4.5 ★\n${pin}`);
  await until(() => filled()[0] === 'Riverside Tower');
  assert.deepEqual([filled().slice(2), app.field('搜索地点').value, app.field('得分').value, app.field('评分来源').value], [['37.5', '127.1', pin], '', '4.5', 'Google 地图']);
  assert.match(outcome(), /已填写的地址|已填写的坐标与分享的不同，未改动/);
  await app.click('改用分享的内容');
  assert.deepEqual(filled().slice(2, 4), ['43.2', '141.4']);

  await app.click('取消');
  await until(() => !app.doc.querySelector('dialog'));
  await app.click('添加候选');
  await app.readFrom(pin);
  await until(() => filled()[2] === '43.2');
  assert.deepEqual([says(), app.field('搜索地点').value], ['已从链接取得名称、坐标', '']);

  // Text that is not read by the server but was shared from a site it cannot read, and text that is no place.
  await app.readFrom('【河边小馆】\nhttps://dpurl.cn/AbCd1234');
  await until(() => filled()[0] === '河边小馆');
  assert.deepEqual(asked.at(-1), ['/read', 'https://dpurl.cn/AbCd1234']);
  await app.click('从链接解析');
  await app.type('链接或分享文字', '今天天气很好');
  app.compose(app.field('链接或分享文字'));
  assert.doesNotMatch(outcome(), /没有从这段文字/, 'a word of the input method is not the end of it');
  app.press('Enter', {}, app.field('链接或分享文字'));
  await until(() => /没有从这段文字中认出地点/.test(outcome()));
  assert.equal(filled()[0], '河边小馆', 'what is there stays');
  await app.readFrom(naver);
  await until(() => outcome() === unplaced);
  assert.equal(says(), unplaced);
  assert.equal(asked.length, 2, 'NAVER is never asked');

  // A short link is asked where it leads. It fills the gaps, and stays the link.
  const again = async () => {
    await app.click('取消');
    await until(() => !app.doc.querySelector('dialog'));
    await app.click('添加候选');
  };
  await again();
  await app.readFrom(google);
  await until(() => filled()[0]);
  assert.deepEqual([filled(), says(), app.field('搜索地点').value], [['River Inn', '', '43.13', '141.46', google], '已从链接取得名称、坐标', '']);
  await app.readFrom(amap);
  await until(() => filled()[0] === '河边塔');
  assert.deepEqual([filled(), says()], [['河边塔', '云杉路3号', '22.28', '114.16', amap], '已从链接取得名称、地址、坐标']);
  assert.deepEqual(asked.slice(2), [['/read', google], ['/read', amap]], 'and nothing is searched for');
  assert.equal(app.field('价格来源').value, '');

  // All that is said where a map gives no coordinates, once with the drawer open or on its bar. The name that is there is what to look for,
  // and once it is found nothing asks for it any more.
  const old = 'https://goo.gl/maps/AbCd1234';
  const centre = 'https://www.google.com/maps/place/River+Inn/@42.0,140.0,8z';
  const [search, far] = ['请在“地点”中搜索', 'https://maps.google.com/?q=141.4,43.1'];
  for (const [pasted, said, placed] of [
    [naver, unplaced, ''],
    [old, `这个 Google 地图链接不含地点信息，${search}`, ''],
    ['https://www.amap.com/place/B000000000', `这个高德地图链接不含地点信息，${search}`, ''],
    [dead, `未能读取这个 Google 地图链接，${search}`, ''],
    [far, `链接里的坐标超出范围，${search}`, ''],
    ['https://www.google.com/maps/@42.0,140.0,8z', `链接里只有地图中心，${search}`, ''],
    [centre, `已从链接取得名称，但链接里只有地图中心，${search}`, '已从链接取得名称'],
    [`${name}\n${address}\n${old}`, `已从分享文字取得名称、地址，坐标${search}`, '已从分享文字取得名称、地址'],
    [`${name}\n${far}`, `已从分享文字取得名称，但链接里的坐标超出范围，${search}`, '已从分享文字取得名称'],
  ]) {
    await again();
    await app.type('名称', name);
    await app.readFrom(pasted);
    await until(() => says().startsWith(said));
    const rest = outcome().slice(said.length);
    assert.ok(outcome().startsWith(said) && !/坐标|链接|搜索/.test(rest.replace('改用分享的内容', '')), outcome());
    await until(() => app.field('搜索地点').value === (pasted === centre ? 'River Inn' : name));
    await app.type('纬度', '43.1');
    assert.ok(outcome().startsWith(placed) && !outcome().includes(search), outcome());
  }
  // With coordinates of its own there is nothing to search for, except that NAVER always says the same.
  for (const [pasted, said] of [
    [naver, unplaced],
    [dead, '未能读取这个 Google 地图链接，请手动填写'],
    [old, '这个 Google 地图链接不含地点信息，请手动填写'],
    [far, '链接里的坐标超出范围，保留了原来的坐标'],
  ]) {
    await again();
    await app.type('纬度', '43.1');
    await app.type('经度', '141.4');
    await app.readFrom(pasted);
    await until(() => outcome() === said);
    assert.equal(app.field('链接').value, pasted);
  }
  await again();
  await app.type('名称', '手填的塔');
  await app.readFrom(google);
  await until(() => /已填写的名称与分享的不同，未改动/.test(outcome()));
  assert.deepEqual([filled()[0], filled()[4], app.field('搜索地点').value], ['手填的塔', google, '']);
  assert.deepEqual(app.errors, []);
});

test('two people take a stay into the trip', async (t) => {
  const world = await setup(t);
  const link = 'https://www.jalan.net/yad000000/';
  const trip = world.trips[TRIP];
  const asked = network(t, {
    [link]: {
      body: '<script type="application/ld+json">{"@type":"Hotel","name":"山见旅馆","address":"云杉县石桥市","aggregateRating":{"ratingValue":4.5,"reviewCount":827}}</script>',
    },
  });
  const first = await open(t, world, OWNER);
  await until(() => first.button('住宿'));
  await first.click('住宿');
  assert.deepEqual(await until(() => first.field('名称') && first.required()), [1, 1]);
  await first.type('名称', '河边两晚');
  await first.type('入住', '2027-04-02');
  await first.type('退房', '2027-04-02');
  await first.click('新建');
  await until(() => first.doc.activeElement === first.field('退房'));
  assert.match(first.revealed.at(-1), /^入住退房.*须晚于入住日/, 'with its name and what is wrong');
  // TREK takes a stay only on days of the trip, and the calendar says so.
  first.field('退房').click();
  await until(() => first.doc.querySelector('.calendar .bounds')?.textContent.startsWith('行程日期：4'));
  assert.deepEqual(['4', '5'].map((day) => first.button(`2027年4月${day}日`).disabled), [false, true]);
  // The keys stay among the days that can be chosen.
  first.button('2027年4月3日').focus();
  for (const [key, day] of [['ArrowRight', 4], ['ArrowRight', 4], ['PageDown', 4], ['ArrowUp', 3]]) {
    first.press(key);
    await until(() => first.doc.activeElement.getAttribute('aria-label') === `2027年4月${day}日`, key);
  }
  assert.equal(first.button('下个月').disabled, true);
  // It hangs below its field or above it, wherever there is room, and only from that side.
  const { style } = first.doc.querySelector('.menu');
  first.doc.querySelector('.dates').getBoundingClientRect = () => ({ left: 0, right: 100, top: 600, bottom: 640 });
  for (const [height, open, other] of [[650, 'bottom', 'top'], [2000, 'top', 'bottom']]) {
    first.window.innerHeight = height;
    first.window.dispatchEvent(new first.window.Event('resize'));
    assert.deepEqual([style[other], style[open].endsWith('px')], ['auto', true], open);
  }
  await first.type('退房', '2027-04-05');
  await first.click('新建');
  await until(() => first.text().includes('须在行程日期内'));
  await first.type('退房', '2027-04-04');
  await first.click('新建');
  await until(() => first.shelf() === '[河边两晚]');

  await first.click('添加候选');
  await first.readFrom(link);
  await until(() => first.text().includes('已从 Jalan 读取 3 项'));
  assert.deepEqual(first.required(), [1, 1]);
  assert.deepEqual(
    [first.field('名称').value, first.field('地址').value, first.field('得分').value],
    ['山见旅馆', '云杉县石桥市', '4.5'],
  );
  await first.type('金额', '54,400');
  await first.field('含税费').click();
  await first.click('添加');
  await until(() => first.cards('grid') === '山见旅馆');
  await first.click('查看 山见旅馆 的详情');
  await until(() => first.cards('open') === '山见旅馆');
  assert.match(first.text(), /每晚 JP¥27,200\s· 每人 JP¥27,200\s· 含税费/);
  assert.deepEqual(asked, [link], 'saving does not read the page again');
  // Prices are converted into the currency the trip has now.
  trip.data.currency = 'EUR';
  first.event('trip:updated');
  await until(() => /≈ €\d/.test(first.text()));
  trip.data.currency = 'JPY';
  first.event('trip:updated');
  await until(() => !first.text().includes('≈'));

  const second = await open(t, world, FRIEND, { locale: 'en' });
  await second.click('View details of 山见旅馆');
  await until(() => second.slider('山见旅馆'));
  assert.equal(second.said('山见旅馆'), 'Not scored');
  second.drag('山见旅馆', [3, 7, 10]);
  await until(() => second.said('山见旅馆') === '10 out of 10, Really want to stay');
  await until(() => /Still scoring: 安/.test(second.text()));
  first.event(`plugin:${manifest.id}:changed`);
  await until(() => first.text().includes('安 尚未完成打分'));
  assert.match(first.text(), /平均 102 人中 1 人已打分/);
  first.drag('山见旅馆', [5]);
  await until(() => first.text().includes('所有人都已打分'));
  assert.match(first.text(), /平均 7.52 人中 2 人已打分/);

  await first.click('选定');
  await until(() => /缺少坐标/.test(first.doc.querySelector('.warnings')?.textContent));
  await first.add('加入并创建预订');
  // What was chosen is shown before the comparison goes, and the message with the way back comes after that.
  await until(() => first.doc.querySelector('.won')?.textContent);
  await until(() => trip.accommodations.length);
  assert.deepEqual([first.notices(), first.button('恢复对比')], [[], undefined]);
  await until(() => first.notices().length);
  assert.match(trip.places[0].notes, /^价格：JP¥54,400（.*2 人，含税费，来自 Jalan，记录于\d+月\d+日）/);
  assert.deepEqual(
    [
      trip.places.map(({ name }) => name),
      trip.accommodations.map(({ start_day_id, end_day_id }) => [start_day_id, end_day_id]),
    ],
    [['山见旅馆'], [[102, 104]]],
  );
  assert.deepEqual([first.errors, second.errors], [[], []]);
  await until(() => first.notices()[0] === '已归档“河边两晚”撤销');
});

test('an unreadable page leaves a usable form', async (t) => {
  const world = await setup(t);
  network(t, {});
  const { read } = await withCandidate(world);
  const app = await open(t, world, OWNER);
  await app.click('添加候选');
  await app.readFrom('https://www.jalan.net/yad000001/');
  await until(() => app.text().includes('未能读取这个 Jalan 链接，请手动填写'));
  // The bookmark is dragged; pressing it, as Enter does too, says so and is heard.
  const bookmark = [...app.doc.querySelectorAll('.help a')].find((node) => node.textContent === `${manifest.name} 一键拾取`);
  assert.match(bookmark.getAttribute('href'), /^javascript:/);
  bookmark.click();
  await until(() => app.doc.querySelector('dialog [role=status] .notice')?.textContent === '请把它拖到书签栏');
  // Or its code is copied, and what came of that stands beside the button.
  for (const [works, said] of [[false, '复制失败，请再点击一次'], [true, '已复制']]) {
    let copied = '';
    app.doc.execCommand = () => {
      copied = app.doc.querySelector('.help textarea').value;
      return works;
    };
    await app.click('复制代码');
    await until(() => app.button('复制代码').parentElement.querySelector('[role=status]').textContent === said);
    assert.deepEqual([copied, app.doc.querySelectorAll('.help textarea').length], [bookmark.getAttribute('href'), 0]);
  }
  await app.type('名称', '手填旅馆');
  // A press beside the dialog asks first, and one that began inside it does nothing.
  const dialog = app.doc.querySelector('dialog');
  const tap = (from) => {
    app.pointer('pointerdown', from, []);
    dialog.dispatchEvent(new app.window.MouseEvent('click', { bubbles: true }));
  };
  app.asked.refuse = true;
  tap(app.field('名称'));
  assert.equal(app.asked.length, 0);
  tap(dialog);
  await until(() => app.asked.length === 1);
  assert.equal(app.field('名称').value, '手填旅馆');
  await app.click('添加');
  await until(() => app.cards('grid').includes('手填旅馆'));
  assert.equal((await read()).candidates[1].website, 'https://www.jalan.net/yad000001/');
});

// jsdom draws nothing, so each picture is known by the size of its file. One of 9 bytes is narrow.
function draws(window) {
  const drawn = {};
  window.createImageBitmap = async ({ size }) => ({ width: size === 9 ? 40 : 480, height: 320, size });
  window.HTMLCanvasElement.prototype.getContext = () => ({
    fillRect() {},
    drawImage: ({ size }, _x, _y, width) => (drawn.at = { size, width }),
  });
  window.HTMLCanvasElement.prototype.toDataURL = () =>
    `data:image/jpeg;base64,${Buffer.alloc(drawn.at.size).toString('base64')}`;
  return drawn;
}

test('a new link replaces only what the last page gave', async (t) => {
  const world = await setup(t);
  await withCandidate(world);
  const app = await open(t, world, OWNER);
  const drawn = draws(app.window);
  const picture = (size) => `data:image/jpeg;base64,${Buffer.alloc(size).toString('base64')}`;
  const { route } = world;
  const answers = {};
  world.route = (user, method, path, input) =>
    path === '/read'
      ? new Promise((resolve) => (answers[input.body.url.at(-1)] = resolve))
      : route(user, method, path, input);
  const paste = async (page) => {
    await app.readFrom(`https://www.jalan.net/${page}`);
    await until(() => answers[page]);
  };
  const answer = (page, found) => answers[page]({ platform: 'jalan', site: 'Jalan', ...found });
  const choose = async (size) => {
    app.pasteInto(app.doc.querySelector('.parts-of'), { files: [new app.window.Blob(['x'.repeat(size)], { type: 'image/png' })] });
    await until(() => shown()[4] === size);
  };
  const shown = () => {
    const image = app.doc.querySelector('.tile img')?.src;
    return [
      app.field('名称').value,
      app.field('地址').value,
      ['纬度', '经度'].map((name) => app.field(name).value).filter(Boolean).join(', '),
      app.field('得分').value,
      image ? Buffer.from(image.split(',')[1], 'base64').length : 0,
    ];
  };
  const becomes = (expected, what) =>
    until(() => JSON.stringify(shown()) === JSON.stringify(expected), what).catch(() =>
      assert.deepEqual(shown(), expected, what),
    );
  const rating = { score: 4.5, max: 5, count: 8 };

  await app.click('添加候选');
  await paste('a');
  answer('a', { name: 'A', address: 'Street A', lat: 25, lng: 100, rating, image: picture(1) });
  await becomes(['A', 'Street A', '25, 100', '4.5', 1], 'everything the page gives');
  // It makes way for that by itself, and says what it was.
  await until(() => !app.doc.querySelector('.drawer[data-open]'));
  assert.equal(app.doc.querySelector('.says').textContent, '已从 Jalan 读取 5 项填入了名称、地址、坐标、评分、图片。');
  assert.deepEqual(['评分来源', '价格来源'].map((name) => app.field(name).value), ['Jalan', 'Jalan']);
  await app.type('地址', 'My street');
  await paste('b');
  answer('b', { name: 'B' });
  await becomes(['B', 'My street', '', '', 0], 'nothing of the first page is left');
  await paste('c');
  await paste('d');
  answer('d', { name: 'D', image: picture(2) });
  await becomes(['D', 'My street', '', '', 2], 'the last link is the one read');
  answer('c', { name: 'C', rating });
  await new Promise((resolve) => setTimeout(resolve, 20));
  await becomes(['D', 'My street', '', '', 2], 'a late answer is dropped');
  await paste('e');
  await choose(9);
  assert.equal(drawn.at.width, 40, 'a narrow picture keeps its size');
  answer('e', { name: 'E', lat: 25, lng: 100, image: picture(3) });
  await becomes(['E', 'My street', '25, 100', '', 9], 'a picture chosen meanwhile stays');
  await paste('f');
  answer('f', { failed: true });
  await becomes(['', 'My street', '', '', 9], 'an unreadable page leaves only what is mine');
  app.asked.refuse = true;
  const escape = () => app.doc.querySelector('dialog').dispatchEvent(new app.window.Event('cancel', { cancelable: true }));
  assert.ok(app.doc.querySelector('.drawer[data-open]'), 'there is something to read');
  escape();
  await until(() => !app.doc.querySelector('.drawer[data-open]'), 'the drawer goes first');
  assert.equal(app.asked.length, 0);
  escape();
  await until(() => app.asked.length === 1);
  assert.ok(app.doc.querySelector('dialog'), 'what was entered is not lost by accident');
  app.asked.refuse = false;
  await new Promise((resolve) => setTimeout(resolve));
  await app.click('取消');
  await until(() => !app.doc.querySelector('dialog'));

  // What a candidate already has belongs to people, wherever it once came from.
  await app.click('查看 山见旅馆 的详情');
  await app.click('编辑 山见旅馆');
  await paste('g');
  answer('g', { name: 'G', address: 'Street G', rating });
  await becomes(['山见旅馆', '云杉县石桥市', '', '4.5', 0], 'only gaps are filled');
  assert.match(app.text(), /已填写的名称、地址与网页不同，未改动/);
  await app.click('改用网页内容');
  assert.equal(app.field('链接').value, 'https://www.jalan.net/yad000000/', 'the link is asked about apart');
  await app.click('改用这个链接');
  await becomes(['G', 'Street G', '', '4.5', 0], 'the rest only when asked to');
  assert.deepEqual([app.field('链接').value, app.field('评分来源').value, app.button('改用网页内容')], ['https://www.jalan.net/g', 'Jalan', undefined]);
  // The site of a score stays with it where the page has no other score.
  await app.type('得分', '4.4');
  await app.type('评分来源', 'Tabelog');
  await app.readFrom('https://www.booking.com/hotel/h');
  await until(() => answers.h);
  answers.h({ platform: null, site: 'Booking.com' });
  await until(() => app.text().includes('不支持自动读取这个 Booking.com 链接，请手动填写'));
  assert.deepEqual([app.field('得分').value, app.field('评分来源').value, app.button('改用网页内容')], ['4.4', 'Tabelog', undefined]);
  assert.deepEqual([app.notices(), app.errors], [[], []]);
});

test('what came of a link is said as it was', async (t) => {
  const world = await setup(t);
  await withCandidate(world);
  const { route } = world;
  let reply;
  world.route = (user, method, path, input) => (path === '/read' ? reply() : route(user, method, path, input));
  const [mine, other] = ['https://www.jalan.net/yad000000/', 'https://www.jalan.net/yad000001/'];
  const all = { name: '山见旅馆', address: '云杉县石桥市', lat: 25, lng: 100, rating: { score: 4.5, max: 5 }, image: `data:image/jpeg;base64,${Buffer.alloc(3).toString('base64')}` };
  const [differs, page, link] = ['已填写的名称与网页不同，未改动。 改用网页内容', '改用网页内容', '改用这个链接'];
  const kept = `保留了原来的链接。 ${link}`;
  const failed = () => Promise.reject(new Error('offline'));
  // From a new candidate or the one with a name, an address and a link: what the server answers, and all that is said of it.
  const table = [
    ['new', other, all, '已从 Jalan 读取 5 项', ''],
    ['new', other, { name: 'B' }, '已从 Jalan 读取 1 项没有读到：地址、坐标、评分、图片。', ''],
    ['new', other, { failed: true }, '未能读取这个 Jalan 链接，请手动填写', ''],
    ['new', 'https://www.agoda.com/a.html', { platform: null }, '不支持自动读取这个 Agoda 链接，请手动填写', ''],
    ['new', other, failed, '操作未完成，请重试。', ''],
    ['old', mine, { name: all.name, address: all.address }, '已从 Jalan 读取 2 项没有读到：坐标、评分、图片。读到的内容与已填写的相同。', ''],
    ['old', mine, { ...all, name: 'B' }, `已从 Jalan 读取 5 项${differs}`, page],
    ['old', other, { ...all, name: 'B' }, `已从 Jalan 读取 5 项${differs}${kept}`, `${page},${link}`],
    ['old', other, { ...all }, `已从 Jalan 读取 5 项${kept}`, link],
    ['old', other, { failed: true }, `未能读取这个 Jalan 链接，请手动填写${kept}`, link],
    ['old', mine, { failed: true }, '未能读取这个 Jalan 链接，请手动填写', ''],
    ['old', 'https://www.agoda.com/a.html', { platform: null }, `不支持自动读取这个 Agoda 链接，请手动填写${kept}`, link],
    ['old', other, failed, `操作未完成，请重试。${kept}`, link],
  ];
  const app = await open(t, world, OWNER);
  draws(app.window);
  const outcome = () => app.doc.querySelector('.reader .outcome');
  for (const [form, url, answer, said, offers] of table) {
    reply = answer === failed ? failed : async () => ({ platform: 'jalan', site: 'Jalan', ...answer });
    if (form === 'old') await app.click('查看 山见旅馆 的详情');
    await app.click(form === 'old' ? '编辑 山见旅馆' : '添加候选');
    await app.readFrom(url);
    await until(() => outcome().textContent && !outcome().textContent.includes('正在读取'));
    assert.deepEqual([outcome().textContent, [...outcome().querySelectorAll('button')].map((node) => node.textContent).join()], [said, offers], `${form} ${said}`);
    if (offers.endsWith(link)) {
      await app.click(link);
      assert.deepEqual([app.field('链接').value, app.button(link)], [url, undefined]);
    }
    await app.click('取消');
    await until(() => !app.doc.querySelector('dialog'));
    if (form === 'old') await app.click('返回总览');
  }
  assert.deepEqual([app.notices(), app.errors], [[], []]);
});

test('a picture added during loading still arrives', async (t) => {
  const world = await setup(t);
  const { id, candidateId } = await withCandidate(world);
  await world.picture(OWNER, candidateId, { text: 'first' });
  const { route } = world;
  let release;
  world.route = async (user, method, path, input) => {
    const reply = await route(user, method, path, input);
    if (path === '/thumbs' && !release) await new Promise((resolve) => (release = resolve));
    return reply;
  };
  const app = await open(t, world, OWNER);
  await until(() => release);
  const other = await world.post(FRIEND, 'save-candidate', { comparison_id: id, name: 'B' });
  await world.picture(FRIEND, other.id, { text: 'second' });
  app.event(`plugin:${manifest.id}:changed`);
  await until(() => app.cards('grid').includes('B'));
  release();
  await until(() => app.doc.querySelectorAll('.card .photo img').length === 2);
});

test('several pictures are added, sorted and sent one by one', async (t) => {
  const world = await setup(t);
  const { read } = await withCandidate(world);
  const app = await open(t, world, OWNER);
  draws(app.window);
  const tiles = () => [...app.doc.querySelectorAll('.tile')];
  const add = (...sizes) => {
    const event = new app.window.Event('drop', { bubbles: true, cancelable: true });
    event.dataTransfer = { files: sizes.map((size) => new app.window.Blob(['x'.repeat(size)], { type: 'image/png' })) };
    app.doc.querySelector('.parts-of').dispatchEvent(event);
  };
  const chosen = (index) => tiles()[index].querySelector('[role=combobox]');
  const label = async (index, value) => {
    chosen(index).click();
    (await until(() => app.option(value))).click();
  };
  const stored = async () => (await read()).candidates[0].pictures;
  await app.click('查看 山见旅馆 的详情');
  await app.click('编辑 山见旅馆');
  await until(() => app.doc.querySelector('.parts-of'));
  add(1, 2, 3);
  await until(() => tiles().filter((tile) => tile.dataset.state === 'waiting').length === 3);
  await label(0, 'Common areas');
  await label(1, '\n');
  const own = await until(() => tiles()[1].querySelector('input'));
  await app.type('图片标记', '客房', tiles()[1]);
  app.press('Enter', {}, own);
  await until(() => chosen(1).value === 'Room', 'what an earlier preset said is the one of today');
  await app.click('第 3 张图片的更多操作');
  // Anything outside an open dialog is behind it and cannot be reached.
  await until(() => app.doc.querySelector('dialog .menu'));
  await app.click('设为封面');
  await until(() => chosen(2).value === 'Room');

  // One of them is refused; the others arrive, and it is sent again by itself.
  const { route } = world;
  let parts = 0;
  world.route = async (user, method, path, input) =>
    path === '/add-part' && (parts += 1) === 2 ? { error: 'failed', status: 500 } : route(user, method, path, input);
  await app.click('保存');
  await until(() => tiles().map((tile) => tile.dataset.state).join() === 'stored,failed,stored');
  assert.equal((await stored()).length, 2);
  let release;
  const sending = world.route;
  world.route = async (...args) => {
    if (args[2] === '/add-part') await new Promise((resolve) => (release = resolve));
    return sending(...args);
  };
  await app.click('上传失败，重试');
  await until(() => release);
  // What is entered while it is sent would be lost when the form closes.
  const shut = (node) => !!node.closest('[inert]');
  assert.deepEqual(['名称', '地址', '备注'].map((name) => shut(app.field(name))), [true, true, true]);
  assert.deepEqual([shut(app.doc.querySelector('.drawer textarea')), shut(app.button('取消'))], [true, false]);
  add(5);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(tiles().length, 3, 'nothing is dropped into it');
  release();
  await until(() => tiles().every((tile) => tile.dataset.state === 'stored'));
  assert.equal(parts, 4, 'only that one is sent again');
  await until(() => !app.button('保存').disabled);
  assert.equal(shut(app.field('名称')), false);
  world.route = sending;
  // All of it is stored by now.
  await app.click('取消');
  await until(() => !app.doc.querySelector('dialog'));
  assert.deepEqual(app.asked, []);
  await app.click('编辑 山见旅馆');
  await until(() => tiles().length === 3);
  assert.deepEqual((await stored()).map((one) => one.label), [null, 'Common areas', 'Room']);

  await app.click('第 1 张图片的更多操作');
  await app.click('删除');
  add(...Array(11).fill(4));
  await until(() => app.notices().some((text) => text.includes('最多 12 张')));
  await until(() => tiles().length === 12 && tiles().every((tile) => tile.dataset.state !== 'reading'));
  await app.click('保存');
  await until(() => !app.doc.querySelector('dialog'));
  const all = await stored();
  assert.deepEqual([all.length, all[0].label], [12, 'Common areas']);
  assert.equal(world.db.prepare('SELECT COUNT(*) AS n FROM image_parts').get().n, 12, 'nothing is left of the deleted one');
  assert.deepEqual(app.errors, []);
});

for (const formFactor of ['desktop', 'phone'])
  test(`pictures turn in the details and compare by label on a ${formFactor}`, async (t) => {
    const { world, ids } = await scored(t, { 甲: 8, 乙: 6 }, null);
    for (const [name, label] of [['甲', '大厅'], ['甲', '客房'], ['甲', '露台'], ['乙', '大厅']])
      await world.picture(OWNER, ids[name], { text: `${name}${label}`, label });
    const app = await open(t, world, OWNER, { formFactor });
    const phone = formFactor === 'phone';
    const shows = (shape = 'open') => app.doc.querySelector(`.card[data-shape=${shape}] .picturebar .tag`)?.textContent;
    const swipe = (dx, dy = 0) => {
      const target = app.doc.querySelector('.card[data-shape=open] .zoom');
      for (const [kind, share] of [['pointerdown', 0], ['pointermove', 0.2], ['pointermove', 1], ['pointerup', 1]])
        app.pointer(kind, target, [200 + dx * share, 200 + dy * share], 'touch');
    };
    await app.click('查看 甲 的详情');
    await until(() => shows() === '大厅');
    swipe(-900);
    await until(() => shows() === '房间', 'a finger turns to the next');
    app.press('ArrowRight', { shiftKey: true });
    await until(() => shows() === '露台');
    swipe(-900);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual([shows(), app.cards('open')], ['露台', '甲'], 'the last one does not lead to the next candidate');
    await app.click('第 1 张图片');
    await until(() => shows() === '大厅');
    await app.click('下一张图片：甲');
    await until(() => shows() === '房间');

    // The whole picture; what was looked at last stays on the card.
    await app.click('放大 甲 的图片');
    const viewer = await until(() => app.doc.querySelector('dialog.viewer'));
    assert.match(viewer.textContent, /房间甲 · 2 \/ 3/);
    app.press('ArrowRight', {}, viewer);
    await until(() => /露台甲 · 3 \/ 3/.test(viewer.textContent));
    viewer.dispatchEvent(new app.window.Event('cancel', { cancelable: true }));
    await until(() => !app.doc.querySelector('dialog'));
    assert.deepEqual([shows(), app.view()], ['露台', 'details']);

    // With one picture, sideways is as anywhere else on the card.
    if (phone) swipe(0, -900);
    else app.press('ArrowRight');
    await until(() => app.cards('open') === '乙');
    swipe(300);
    if (phone) await new Promise((resolve) => setTimeout(resolve, 20));
    else await until(() => app.cards('open') === '甲');
    assert.equal(app.cards('open'), phone ? '乙' : '甲');

    await app.click('返回总览');
    await app.compare('甲', '乙');
    if (!phone) await app.click('选择要对比的图片');
    await app.click('房间');
    const lacks = '没有“房间”图片';
    await until(() => app.text().includes(lacks));
    if (phone) assert.equal(app.button('放大 乙 的图片').disabled, true);
    else assert.equal(shows('head'), '房间');
    if (phone) assert.deepEqual([...app.doc.querySelectorAll('.shots .tag')].map((node) => node.textContent), ['房间']);
    assert.deepEqual(app.errors, []);
  });

// Each block of a note, and what TREK 5.0.0 and 5.3.1 make of it in the notes of a place, but for pictures and links they would not open.
const ANCHOR = 'target="_blank" rel="noopener noreferrer nofollow"';
const NOTED = [
  ['**早到**可寄存，2 ** 3\n**“押金”**可退，**半边', '<p><strong>早到</strong>可寄存，2 ** 3<br>\n**“押金”**可退，**半边</p>'],
  ['_a_ ~~b~~ `c`', '<p><em>a</em> <del>b</del> <code>c</code></p>'],
  ['- [x] a\n  1. b', '<ul class="contains-task-list">\n<li class="task-list-item"><input disabled="" type="checkbox" checked=""> a\n<ol>\n<li>b</li>\n</ol>\n</li>\n</ul>'],
  ['> a', '<blockquote>\n<p>a</p>\n</blockquote>'],
  ['# a\n---', '<h1>a</h1>\n<hr>'],
  ['```\na\n```', '<pre><code>a\n</code></pre>'],
  ['|a|\n|-:|\n|b|', '<div class="wide"><table><thead><tr><th style="text-align: right;">a</th></tr></thead><tbody><tr><td style="text-align: right;">b</td></tr></tbody></table></div>'],
  ['<b onclick="a()">a</b>', '<p>&lt;b onclick="a()"&gt;a&lt;/b&gt;</p>'],
  ['[官网](https://a.example/) www.b.example', `<p><a href="https://a.example/" ${ANCHOR}>官网</a> <a href="http://www.b.example" ${ANCHOR}>www.b.example</a></p>`],
  ['c@example.com', `<p><a data-tip="复制邮箱" href="mailto:c@example.com" ${ANCHOR}>c@example.com</a></p>`],
  ['[a](javascript:a()) [b](/b) ![](data:image/png,a)', '<p>a b </p>'],
  ['![a](https://a.example/a.png)', `<p><a href="https://a.example/a.png" ${ANCHOR}>a</a></p>`],
  ['[![a](https://a.example/a.png)](https://b.example/)', `<p><a href="https://b.example/" ${ANCHOR}>a</a></p>`],
];
for (const formFactor of ['desktop', 'phone'])
  test(`whatever is shown is edited from where it is shown on a ${formFactor}`, async (t) => {
    const { world, ids } = await scored(t, { 甲: 8, 乙: 6 }, null);
    const { id, criteria } = (await world.get(OWNER, 'state')).comparison;
    const bath = { label: '独立卫浴', type: 'bool' };
    await world.post(OWNER, 'save-comparison', { ...STAY, id, criteria: [...criteria.map((one) => ({ id: one.id })), bath] });
    const values = { [criteria[0].id]: { ...PRICE, amount: 54400 } };
    const link = 'https://www.jalan.net/yad000000/';
    const contact = { website: link, phone: '011-000-0000', email: 'a@example.com' };
    await world.post(OWNER, 'save-candidate', { comparison_id: id, id: ids.甲, values, notes: NOTED.map(([text]) => text).join('\n\n'), ...contact });
    await world.picture(OWNER, ids.甲, { label: '大厅' });
    const app = await open(t, world, OWNER, { formFactor });
    const form = () => app.doc.querySelector('dialog');
    const at = async (part) => {
      await until(() => form()?.contains(app.doc.activeElement) && app.doc.activeElement.closest('[data-part]'));
      assert.equal(app.doc.activeElement.closest('[data-part]').dataset.part, part);
      await app.click('取消');
      await until(() => !form());
    };
    const row = (text) => [...app.doc.querySelectorAll('.card[data-shape=open] .mends')].find((one) => one.textContent.includes(text));
    await app.click('查看 甲 的详情');
    await until(() => row('早到可寄存'));
    const noted = (root) => root.querySelector('.md').innerHTML.replace(/<svg.*?<\/svg>/g, '');
    const html = NOTED.map(([, html]) => html).join('\n');
    assert.equal(noted(row('早到可寄存')), html);
    row('早到可寄存').click();
    await at('notes');
    for (const [name, part] of [
      ['编辑备注', 'notes'],
      ['编辑链接', 'website'],
      ['编辑电话', 'phone'],
      ['编辑邮箱', 'email'],
      ['编辑价格明细', criteria[0].id],
      ['填写时间', 'times'],
      ['填写坐标', 'coordinates'],
      ['填写餐食', criteria[1].id],
    ]) {
      await app.click(name);
      await at(part);
    }
    // What is in it to press does its own thing, and selected words are for copying.
    await app.click('Jalan');
    const linked = (text) => [...app.doc.querySelectorAll('.card[data-shape=open] .md a')].find((one) => one.textContent === text);
    linked('官网').click();
    assert.deepEqual([app.opened, form()], [[link, 'https://a.example/'], null]);
    let copied;
    for (const [works, label, text, said] of [[true, '电话', '011-000-0000', '已复制电话'], [true, '邮箱', 'c@example.com', '已复制邮箱'], [false, '邮箱', 'a@example.com', '复制失败，请再点击一次']]) {
      app.doc.execCommand = () => {
        copied = app.doc.querySelector('.rows textarea').value;
        return works;
      };
      if (linked(text)) linked(text).click();
      else await app.click(`复制${label} ${text}`);
      await until(() => app.notices().includes(said));
      const left = app.doc.querySelectorAll('.rows textarea, a[href^="tel:"], :not(p) > a[href^="mailto:"]').length;
      assert.deepEqual([copied, left, form()], [text, 0, null]);
    }
    app.window.getSelection().selectAllChildren(row('早到可寄存').querySelector('dd'));
    row('早到可寄存').click();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(form(), null);
    app.window.getSelection().removeAllRanges();
    app.press('e', {}, app.doc.body);
    await until(form);
    await app.type('名称', '甲甲');
    // Pressed again, an answer is taken back.
    for (const chosen of ['true', 'false']) {
      await app.click('不含');
      await until(() => app.button('不含').getAttribute('aria-pressed') === chosen);
    }
    app.field('独立卫浴').click();
    await until(() => app.field('独立卫浴').checked);
    await app.click('保存');
    await until(() => !form() && app.cards('open') === '甲甲', 'back on the same card');
    await until(() => row('独立卫浴').querySelector('[aria-label=已勾选]'));
    // The pencil on the card opens the same form, and what has no picture offers to add one.
    await app.click('编辑 甲甲');
    await until(form);
    await app.click('取消');
    await app.click('返回总览');
    await app.click('查看 乙 的详情');
    // Few have these, so nobody is asked for them.
    assert.deepEqual([!!app.button('填写备注'), app.button('填写电话'), app.button('填写邮箱')], [true, undefined, undefined]);
    await app.click('为 乙 添加图片');
    await at('pictures');

    await app.click('返回总览');
    await app.compare('甲甲', '乙');
    const cell = [...app.doc.querySelectorAll('.table .mends, .groups .value')].find(({ textContent }) => textContent.includes('早到'));
    assert.equal(noted(cell), html);
    await app.click('编辑甲甲：备注');
    await at('notes');
    await app.click('编辑甲甲：电话');
    await at('phone');
    assert.ok(app.button('复制邮箱 a@example.com'));
    await app.click('未填写', [...app.doc.querySelectorAll('[role=row], .group-of')].find((one) => one.textContent.includes('早到可寄存')));
    await at('notes');
    assert.deepEqual([app.view(), app.errors], ['compare', []]);
  });

test('a read-only member can only score', async (t) => {
  const { world, ids } = await scored(t, { 甲: 8, 乙: 6 }, null);
  await world.post(OWNER, 'archive', { ids: [ids.乙] });
  world.trips[TRIP].canEditPlaces = false;
  const app = await open(t, world, FRIEND);
  await until(() => app.button('打开归档，1 个候选'));
  assert.deepEqual(await app.carry('甲', [100, 100], [60, 650]), [], 'nothing can be dragged to the archive');
  await app.click('查看 甲 的详情');
  await until(() => app.slider('甲'));
  assert.deepEqual(await app.carry('甲', [500, 100], [500, 640]), [], 'nor from the details');
  const barred = [
    '添加候选',
    '编辑对比',
    '选定',
    '未填写',
    '新建对比',
    '归档',
    '编辑 甲',
    '为 甲 添加图片',
    '恢复',
    '永久删除 乙',
    '填写归档原因',
  ];
  const offered = () => barred.filter((name) => app.button(name));
  assert.deepEqual([offered(), app.doc.querySelectorAll('.mend, .mends, .unset').length], [[], 0]);
  app.press('e', {}, app.doc.body);
  assert.equal(app.doc.querySelector('dialog'), null);
  app.drag('甲', [0]);
  await until(() => app.said('甲') === '0 分，不接受' && app.text().includes('有人不接受'));
  for (const key of ['a', 'z']) app.press(key, {}, app.doc.body);
  app.press('s', {}, app.doc.body);
  await until(() => app.cards('archived') === '乙');
  assert.deepEqual([offered(), app.posted.length, app.notices()], [[], 1, []]);
});

// Three candidates, all scored by the friend, in the order they are first shown.
async function scored(t, scores = { 甲: 8, 乙: 6, 丙: 4 }, user = OWNER, look = {}) {
  const world = await setup(t);
  const { id } = await world.post(OWNER, 'save-comparison', { ...STAY });
  const ids = {};
  for (const [name, score] of Object.entries(scores)) {
    ids[name] = (await world.post(OWNER, 'save-candidate', { comparison_id: id, name })).id;
    await world.post(FRIEND, 'opinion', { candidate_id: ids[name], score });
  }
  const stored = async () => (await world.get(OWNER, 'state')).comparison.candidates;
  if (!user) return { world, ids, stored };
  const app = await open(t, world, user, look);
  const names = Object.keys(scores);
  await until(() => app.cards('grid') === names.join(''));
  const refresh = () => app.event(`plugin:${manifest.id}:changed`);
  return { world, app, ids, stored, refresh, all: () => app.compare(...names) };
}

// Whatever has no value comes last either way round, and what cannot be compared is not.
test('candidates are sorted by what they have', () => {
  const criteria = [{ id: 'p', type: 'money', label: 'Price', basis: 'total' }, { id: 'r', type: 'rating', label: 'Rating' }];
  const price = (amount, more) => ({ p: { ...PRICE, amount, ...more } });
  const rated = (score, source) => ({ r: { score, max: 5, ...(source && { source }) } });
  const list = (all) => Object.entries(all).map(([id, { score, ...more }], position) => ({
    id, position, values: {}, archived_at: null, opinions: score === undefined ? [] : [{ user_id: 1, score }], ...more,
  }));
  const members = [{ id: 1, name: 'A' }];
  const rates = { base: 'JPY', rates: { JPY: 1, EUR: 0.01 } };
  const sort = (all, by, down, ids = []) =>
    logic.sorted({ ...STAY, criteria, candidates: list(all) }, members, rates, { by, down, ids }).map(({ id }) => id).join('');
  const scores = { a: { score: 6 }, b: {}, c: { score: 0 }, d: { score: 9 } };
  const prices = { a: { values: price(300) }, b: {}, c: { values: price(200) }, d: { values: price(1, { currency: 'EUR' }) }, e: { values: price(100, { tax: 'excluded' }) } };
  const ratings = { a: { values: rated(3, 'Booking') }, b: { values: rated(4.9, 'Jalan') }, c: {}, d: { values: rated(4.5, 'Booking') }, e: { values: rated(5) } };
  for (const [all, by, down, expected, ids] of [
    [scores, 'average', true, 'dabc'],
    [scores, 'average', false, 'adbc'],
    [prices, 'price', false, 'dcaeb'],
    [prices, 'price', true, 'acdeb'],
    [ratings, 'rating', true, 'dabec'],
    [ratings, 'rating', false, 'adbec'],
    [scores, 'added', true, 'dcba'],
    [scores, 'added', false, 'abcd'],
    // What was added since comes last.
    [scores, 'custom', false, 'dabc', ['d', 'a']],
  ])
    assert.equal(sort(all, by, down, ids), expected, `${by} ${down}`);
  const offers = (all) => logic.offersOf({ ...STAY, criteria, candidates: list(all) }, rates);
  assert.deepEqual(offers(scores).map(({ by }) => by), ['average', 'added', 'custom'], 'only what there is');
  assert.deepEqual([offers(prices), offers(ratings)].map((all) => !!all[1].note), [true, true], 'and why some stand apart');
});

test('everyone puts the candidates in an order of their own', async (t) => {
  const { world, ids } = await scored(t, { 甲: 8, 乙: 6, 丙: 4 }, null);
  world.trips[TRIP].canEditPlaces = false;
  const app = await open(t, world, FRIEND);
  const order = () => app.cards('grid');
  const sorts = () => app.posted.filter((body) => 'by' in body);
  await until(() => order() === '甲乙丙');
  const place = ({ style }) => /translate(?:3d)?\((-?[\d.]+)px, ?(-?[\d.]+)px/.exec(style.cssText).slice(1).map(Number);
  const [first, , last] = [...app.doc.querySelectorAll('.card')].map(place);
  // By hand, which whoever may not edit can do as well.
  assert.deepEqual(await app.carry('丙', [last[0] + 60, last[1] + 60], [first[0] + 60, first[1] + 60]), ['丙 first']);
  await until(() => order() === '丙甲乙');
  assert.match(app.notices()[0], /已改为自定义排序/);
  await until(() => sorts().length === 1);
  assert.deepEqual([sorts()[0].by, sorts()[0].ids], ['custom', [ids.丙, ids.甲, ids.乙]]);
  // By key and by button, told to whoever cannot see it.
  app.button('查看 丙 的详情').focus();
  app.press('ArrowRight', { shiftKey: true });
  await until(() => order() === '甲丙乙');
  await until(() => [...app.doc.querySelectorAll('[role=status]')].some((node) => node.textContent === '丙：第 2 个，共 3 个'));
  await app.click('选择 甲');
  await app.click('调整顺序');
  await app.click('移到最后');
  await until(() => order() === '丙乙甲');
  // It is there again next time, and only for them.
  await until(async () => (await world.get(FRIEND, 'state')).comparison.sort?.ids.join() === [ids.丙, ids.乙, ids.甲].join());
  const again = await open(t, world, FRIEND);
  await until(() => again.cards('grid') === '丙乙甲');
  const other = await open(t, world, OWNER);
  await until(() => other.cards('grid') === '甲乙丙');
  await again.click('排序：自定义');
  const item = (name) => [...again.doc.querySelectorAll('.menu > button')].find((node) => node.textContent.startsWith(name));
  await until(() => item('平均分'));
  assert.deepEqual([item('价格'), item('网站评分')], [undefined, undefined]);
  item('平均分').click();
  await until(() => again.cards('grid') === '甲乙丙');
  await again.click('排序：平均分，从高到低');
  await until(() => item('从低到高'));
  item('从低到高').click();
  await until(() => again.cards('grid') === '丙乙甲');
  assert.deepEqual([app.errors, again.errors], [[], []]);
});

test('each comparison keeps its own order', async (t) => {
  const { world, app, ids, shows } = await shelved(t, FOUR);
  const order = (title, names) => {
    const wanted = [...names].map((name) => title + name).join('');
    return until(() => app.cards('grid') === wanted, wanted);
  };
  const by = async (name) => {
    (await until(() => [...app.doc.querySelectorAll('button')].find((node) => /^排序：/.test(node.ariaLabel)))).click();
    (await until(() => [...app.doc.querySelectorAll('.menu > button')].find((node) => node.textContent.startsWith(name)))).click();
  };
  const go = async (title) => {
    await app.click(title);
    await until(() => app.shelf().includes(`[${title}]`));
  };
  await go('住处');
  await order('住处', '甲乙');
  app.button('查看 住处甲 的详情').focus();
  app.press('ArrowRight', { shiftKey: true });
  await order('住处', '乙甲');
  await go('晚餐');
  await order('晚餐', '甲乙');
  await by('添加时间');
  await order('晚餐', '乙甲');
  // This is of the first one, whichever is open.
  await app.click('撤销', app.doc.querySelector('.notice'));
  await until(() => app.posted.filter((body) => body.by).length === 3);
  await order('晚餐', '乙甲');
  await go('住处');
  await order('住处', '甲乙');
  // Refused twice in a row, it goes back to what was saved last.
  await go('晚餐');
  const { route } = world;
  let refuse;
  const waits = new Promise((resolve) => (refuse = resolve));
  world.route = async (...args) => (args[2] === '/sort' ? waits.then(() => ({ error: 'failed', status: 500 })) : route(...args));
  await by('最早的在前');
  await order('晚餐', '甲乙');
  app.button('查看 晚餐甲 的详情').focus();
  app.press('ArrowRight', { shiftKey: true });
  await order('晚餐', '乙甲');
  refuse();
  await until(() => app.button('排序：添加时间，最新的在前'));
  // Above the cards, however little room there is beside them, as TREK has a button of its own in the lower corner.
  assert.deepEqual(['.ahead', '.ledge'].map((where) => app.doc.querySelectorAll(`${where} .sorts`).length), [1, 0]);
  assert.equal((await world.get(OWNER, 'state', { id: ids.晚餐 })).comparison.sort.by, 'added');
  await shows('住处 [晚餐] 演出 备选');
  assert.deepEqual(app.errors, []);
});

test('what stands out says when, where and what everyone thought', async (t) => {
  const { world, ids, stored } = await scored(t, { 甲: 8, 乙: 6, 丙: 4 }, null);
  const { id: comparison_id } = (await world.get(OWNER, 'state')).comparison;
  await world.post(OWNER, 'save-candidate', { id: ids.甲, comparison_id, name: '甲', address: '河边路 3 号' });
  await world.post(OWNER, 'opinion', { candidate_id: ids.甲, score: 0 });
  await world.post(FRIEND, 'opinion', { candidate_id: ids.乙, score: null });
  const stay = { choose: true, book: true, start_day_id: 102, end_day_id: 104 };
  const choose = (name) => world.post(OWNER, 'select', { candidate_id: ids[name], ...stay });
  await choose('甲');
  const app = await open(t, world, OWNER);
  const texts = (selector) => [...app.doc.querySelectorAll(selector)].map((node) => node.textContent);
  await until(() => texts('.lead-text > *').length);
  const { place_id: place } = (await stored()).find(({ id }) => id === ids.甲);
  assert.deepEqual(
    [texts('.lead-text > p'), texts('.lead-text li b').sort(), texts('.rise > .chip, .pager')],
    [['4/2 – 4/4', '河边路 3 号'], ['0', '8'], []],
  );
  await app.click('在行程中查看');
  assert.deepEqual(app.opened, [`/trips/${TRIP}?tab=plan&place=${place}`]);
  // The next one has neither an address nor a score, so there is no line for them.
  await new Promise((resolve) => setTimeout(resolve, 5));
  await choose('乙');
  app.event(`plugin:${manifest.id}:changed`);
  await until(() => texts('[data-lead=set] strong').join('') === '乙');
  assert.deepEqual(texts('[data-lead=set] .lead-text > *'), ['4/2 – 4/4', '在行程中查看']);
  assert.deepEqual(app.errors, []);
});

test('the day of something chosen is its own before that of its comparison', () => {
  logic.setLocale('zh');
  for (const [type, own, from, to, expected] of [
    ['restaurant', '2027-04-03T18:00', '2027-04-02', '2027-04-04', /4\D*3\D* 18:00$/],
    ['restaurant', null, '2027-04-02', null, /^4\D*2\D*$/],
    ['hotel', null, '2027-04-02', '2027-04-04', /^4\D*2\D*4\D*4\D*$/],
    ['event', null, null, null, /^$/],
  ])
    assert.match(
      logic.whenText({ reservation_time: own, reservation_end_time: null, check_in: '15:00' }, { type, date_from: from, date_to: to }),
      expected,
      `${type} ${own}`,
    );
});

for (const formFactor of ['desktop', 'phone'])
  test(`several that were chosen are turned on a ${formFactor}`, async (t) => {
    const phone = formFactor === 'phone';
    const { world, ids } = await scored(t, { 甲: 9, 乙: 8, 丙: 7, 丁: 6 }, null);
    for (const name of ['丙', '甲', '丁']) {
      await world.post(OWNER, 'select', { candidate_id: ids[name], choose: true, book: false });
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    // Looking through them takes no right to edit.
    world.trips[TRIP].canEditPlaces = false;
    const app = await open(t, world, FRIEND, { formFactor });
    const names = (selector) => [...app.doc.querySelectorAll(`${selector} strong`)].map((node) => node.textContent).join('');
    const front = async (name, place) => {
      await until(() => names('[data-lead=set]') === name, `Not in front: ${name}`);
      assert.equal(app.doc.querySelector('.pager .at').textContent, `${place} / 3已选定 3 个，第 ${place} 个：${name}`);
    };
    // Those behind can be brought to the front and nothing else.
    await front('丁', 1);
    const behind = [...app.doc.querySelectorAll('[data-lead=behind]')];
    assert.equal(behind.length, 2);
    for (const node of behind) {
      const reached = [...node.querySelectorAll('button')].filter((one) => !one.closest('[inert]'));
      assert.deepEqual(reached.map(({ tabIndex }) => tabIndex), [-1]);
    }
    assert.equal(names('.card:has(.rise > .chip)'), '');
    await app.click('下一个已选定的候选');
    await front('甲', 2);
    await app.click('翻到 丙');
    await front('丙', 3);
    // By hand it goes round, a short push being enough, and up or down it does nothing.
    const { left, top } = { left: 100, top: 400 };
    const pull = async (name, dx, dy) => {
      const target = app.button(`查看 ${name} 的详情`);
      for (const [kind, share] of [['pointerdown', 0], ['pointermove', 0.5], ['pointermove', 1], ['pointerup', 1]])
        app.pointer(kind, target, [left + dx * share, top + dy * share], phone ? 'touch' : 'mouse');
      await new Promise((resolve) => setTimeout(resolve, 20));
    };
    await pull('丙', -120, 10);
    await front('丁', 1);
    await pull('丁', 120, -10);
    await front('丙', 3);
    await pull('丙', 10, -120);
    await front('丙', 3);
    if (!phone) {
      app.press('ArrowRight');
      await front('丁', 1);
      await until(() => app.doc.activeElement.ariaLabel === '查看 丁 的详情');
      app.press('ArrowLeft');
      await front('丙', 3);
      app.press('End');
      assert.equal(app.doc.activeElement.ariaLabel, '查看 乙 的详情');
    }
    // It opens like any other, and what is opened there is in front afterwards.
    await app.click('查看 丙 的详情');
    await until(() => app.view() === 'details');
    await app.click('上一个候选');
    await app.click('返回总览');
    await front('甲', 2);
    await app.compare('甲', '乙');
    assert.equal(names('.card:is([data-shape=head], [data-shape=tile])'), '甲乙');
    assert.deepEqual(app.errors, []);
  });
test('one of several that were chosen goes into the basket', async (t) => {
  const { world, ids } = await scored(t, { 甲: 9, 乙: 8, 丙: 7 }, null);
  for (const name of ['甲', '乙']) {
    await world.post(OWNER, 'select', { candidate_id: ids[name], choose: true, book: false });
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  const app = await open(t, world, OWNER);
  const front = () => app.doc.querySelector('[data-lead=set] strong')?.textContent;
  await until(() => front() === '乙');
  // Keys and screen readers come to them first, whatever their score.
  assert.deepEqual([...app.doc.querySelectorAll('.card strong')].map((name) => name.textContent), ['乙', '甲', '丙']);
  // Straight beside it, or down to it: both ways a turn becomes a throw.
  for (const from of [[400, 645], [400, 300]]) {
    assert.deepEqual(await app.carry('乙', from, [50, 650]), ['乙 first']);
    await until(() => front() === '甲' && !app.doc.querySelector('.pager'));
    await app.click('撤销');
    await until(() => front() === '乙');
  }
  // Chosen out of a comparison, with another one looked at last, the new one is in front all the same.
  await app.click('翻到 甲');
  await until(() => front() === '甲');
  await app.compare('甲', '丙');
  await app.click('选定', app.doc.querySelector('.lay'));
  await app.add('只加地点', false);
  await until(() => front() === '丙');
  assert.deepEqual(app.errors, []);
});

// What a comparison says about itself, in the order it said it.
const watchShow = (app) => {
  const seen = [];
  const look = () => {
    const now = app.doc.querySelector('.board')?.dataset.show ?? (app.doc.querySelector('.confetti') ? 'confetti' : 'still');
    if (seen.at(-1) !== now) seen.push(now);
  };
  new app.window.MutationObserver(look).observe(app.doc.body, { subtree: true, childList: true, attributes: true });
  return seen;
};
test('opening what was chosen shows it once, and anything cuts that short', async (t) => {
  const { world, ids } = await scored(t, { 甲: 8, 乙: 6, 丙: 4 }, null);
  await world.post(OWNER, 'select', { candidate_id: ids.乙, choose: true, book: true, start_day_id: 102, end_day_id: 104 });
  await world.post(OWNER, 'save-comparison', { ...STAY, title: '另一个' });
  const app = await open(t, world, OWNER, { calm: false });
  const spoken = () => [...app.doc.querySelectorAll('.board > .hide[role=status]')].map((node) => node.textContent).join('');
  const seen = watchShow(app);
  await until(() => app.button(STAY.title));
  await app.click(STAY.title);
  await until(() => seen.includes('confetti') && seen.at(-1) === 'still');
  assert.deepEqual(seen.filter((one) => one !== 'still'), ['plain', 'lift', 'part', 'confetti']);
  assert.equal(app.cards('grid').length, 3);
  await until(() => spoken() === '恭喜，这个Cairn已经完成了！');
  assert.equal(app.doc.querySelector('.won').textContent, '恭喜，这个Cairn已经完成了！');
  // Neither coming back from the details nor what others do plays it again.
  const length = seen.length;
  await app.click('查看 乙 的详情');
  await until(() => app.view() === 'details');
  await app.click('返回总览');
  await until(() => app.view() === 'overview');
  app.event(`plugin:${manifest.id}:changed`);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(seen.length, length);
  // Opened again it does, until somebody goes on.
  await app.click('另一个');
  await until(() => !app.doc.querySelector('.won')?.textContent);
  await app.click(STAY.title);
  await until(() => seen.at(-1) === 'plain');
  app.press('Shift', {}, app.doc.body);
  await until(() => seen.at(-1) === 'still');
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.deepEqual(seen.slice(length), ['plain', 'still']);
  assert.deepEqual(app.errors, []);
});

test('a score is saved once on release', async (t) => {
  const { app, ids, all } = await scored(t);
  const shown = () => app.cards('grid');
  await all();
  app.drag('丙', [2, 4, 7, 10]);
  await until(() => app.said('丙') === '10 分，非常想住');
  await until(() => /平均 7/.test(app.text()));
  assert.deepEqual(app.posted, [{ trip: String(TRIP), candidate_id: ids.丙, score: 10 }]);
  app.drag('甲', [0]);
  await until(() => app.text().includes('有人不接受'));
  await app.click('返回总览');
  await until(() => shown() === '甲乙丙');
  await app.click('重新排序');
  await until(() => shown() === '丙乙甲');
  assert.equal(app.button('重新排序'), undefined);
  // Back where it was: nothing to save.
  await app.click('对比 3 个候选');
  await until(() => app.slider('丙'));
  const before = app.posted.length;
  app.drag('丙', [3, 10]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(app.posted.length, before);
  await app.click('清除你给 丙 的分数和理由');
  await until(() => app.said('丙') === '未打分');
});

test('a refresh leaves a held slider alone', async (t) => {
  const { world, app, ids, refresh, all } = await scored(t);
  await all();
  app.drag('甲', [3, 9], { end: null });
  await world.post(FRIEND, 'opinion', { candidate_id: ids.甲, score: 1 });
  await world.post(OWNER, 'opinion', { candidate_id: ids.甲, score: 5 });
  refresh();
  await until(() => /平均 3/.test(app.text()));
  assert.equal(app.said('甲'), '9 分');
  assert.deepEqual(app.posted, []);
  app.drag('甲', [9]);
  await until(() => /平均 5/.test(app.text()));
});

test('an abandoned or refused score is undone', async (t) => {
  const { world, app, all } = await scored(t);
  await all();
  // The browser takes the finger over to scroll the page, or the pointer is lost.
  for (const end of ['pointercancel', 'lostpointercapture']) {
    app.drag('甲', [3], { end, pointerType: 'touch' });
    await until(() => app.said('甲') === '未打分');
  }
  assert.deepEqual(app.posted, []);
  // A tap in the middle, where an untouched range input already stands.
  app.drag('甲', [5], { pointerType: 'touch' });
  await until(() => /平均 6.5/.test(app.text()));
  const { route } = world;
  let refuse;
  world.route = (user, method, ...rest) =>
    method === 'POST' ? new Promise((resolve) => (refuse = resolve)) : route(user, method, ...rest);
  app.drag('甲', [6, 1]);
  await until(() => refuse && app.said('甲') === '1 分');
  refuse({ error: 'no_access', status: 403 });
  await until(() => app.said('甲') === '5 分');
  assert.equal(app.notices().length, 1);
  assert.ok(app.doc.querySelector('[role=alert] .notice'));
});

test('keyboard scores are saved after a pause', async (t) => {
  const { app, ids, stored } = await scored(t);
  await app.click('查看 甲 的详情');
  const input = await until(() => app.slider('甲'));
  for (const value of ['6', '7', '8']) {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value);
    input.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  }
  await until(() => app.said('甲') === '8 分');
  await until(() => app.posted.length);
  assert.deepEqual(app.posted, [{ trip: String(TRIP), candidate_id: ids.甲, score: 8 }]);
  const reason = '甲 的打分理由';
  await app.type(reason, '离车站近');
  app.field(reason).focus();
  app.field(reason).blur();
  const mine = async () => (await stored())[0].opinions.find(({ user_id }) => user_id === OWNER);
  await until(() => app.posted.length === 2);
  app.drag('甲', [4]);
  await until(() => app.posted.length === 3);
  await until(() => /平均 6/.test(app.text()));
  assert.deepEqual(await mine(), { user_id: OWNER, score: 4, comment: '离车站近' });
});

test('a price that does not compete says why beside it', async (t) => {
  const { world, ids } = await scored(t, { 甲: 9, 乙: 8, 丙: 7, 丁: 6, 戊: 5 }, null);
  const { id, criteria } = (await world.get(OWNER, 'state')).comparison;
  for (const [name, more] of Object.entries({
    甲: {},
    乙: { amount: 21000, guests: 1, tax: 'unknown' },
    丙: { to: '2027-04-03', guests: 1 },
    丁: { tax: 'excluded' },
    戊: { amount: 60000 },
  }))
    await world.post(OWNER, 'save-candidate', {
      comparison_id: id,
      id: ids[name],
      values: { [criteria[0].id]: { ...PRICE, ...more } },
    });
  await world.post(OWNER, 'archive', { ids: [ids.丙] });
  for (const [locale, notes, full] of [
    ['zh', ['最低价', '不参与最低价：1 人', '不参与最低价：日期不同', '不参与最低价：未注明税费', ''], '不参与最低价：1 人、未注明税费'],
    ['en', ['lowest', 'Not ranked: 1 guest', 'Not ranked: different dates', 'Not ranked: taxes not stated', ''], 'Not ranked: 1 guest, taxes not stated'],
  ]) {
    const app = await open(t, world, OWNER, { locale });
    const card = (name) =>
      [...app.doc.querySelectorAll('.card')].find((node) => node.querySelector('strong').textContent === name);
    const note = (name) => card(name).querySelector('.note')?.textContent ?? '';
    await until(() => card('甲')?.querySelector('.best'));
    assert.deepEqual(['甲', '乙', '丙', '丁', '戊'].map(note), notes);
    // Opened, it is explained in full, and once.
    card('乙').querySelector('.hit').click();
    await until(() => app.cards('open') === '乙');
    assert.equal(note('乙'), '');
    assert.equal(card('乙').querySelector('.leaf .chip.warn').textContent, full);
  }
});

// What is chosen in the overview decides what comes next, on a desktop and on a phone alike.
for (const formFactor of ['desktop', 'phone'])
  test(`a selection opens details or a comparison on a ${formFactor}`, async (t) => {
    const { world, ids } = await scored(t, { 甲: 8, 乙: 6, 丙: 4, 丁: 2 }, null);
    const { id, criteria } = (await world.get(OWNER, 'state')).comparison;
    for (const [name, amount] of Object.entries({ 甲: 54400, 乙: 61800, 丙: 58000, 丁: 48000 }))
      await world.post(OWNER, 'save-candidate', {
        comparison_id: id,
        id: ids[name],
        values: { [criteria[0].id]: { ...PRICE, amount } },
      });
    const app = await open(t, world, OWNER, { formFactor });
    await until(() => app.cards('grid') === '甲乙丙丁');
    assert.equal(app.slider(''), undefined);
    await app.click('选择 乙');
    await app.click('查看详情');
    await until(() => app.cards('open') === '乙');
    assert.equal(app.doc.querySelector('.intro').hasAttribute('inert'), true, 'the title makes room');
    // The others lie behind it, and go round: the last one is next to the first.
    assert.deepEqual([app.cards('stack'), app.cards('grid')], ['甲丙丁', '']);
    await app.click('查看 甲 的详情');
    await until(() => app.cards('open') === '甲');
    app.press('ArrowLeft');
    await until(() => app.cards('open') === '丁');
    assert.match(app.text(), /4 \/ 4/);
    await app.click('返回总览');
    await until(() => app.cards('grid') === '甲乙丙丁');
    assert.equal(app.doc.querySelector('.intro').hasAttribute('inert'), false);
    assert.equal(app.button('选择 乙').getAttribute('aria-pressed'), 'true', 'the selection is kept');

    await app.click('选择 丙');
    await app.click('对比 2 个候选');
    const phone = formFactor === 'phone';
    // Side by side as long cards, or one criterion after another where they would be too narrow.
    const [shape, names] = phone
      ? ['tile', '.groups section:first-of-type .who']
      : ['head', '[role=columnheader]:not(:first-child)'];
    const best = () => app.doc.querySelector(phone ? '.groups .best' : '.card[data-shape=head] .best').textContent;
    await until(() => app.cards(shape) === '乙丙');
    // The lowest price is judged among those compared, not among all.
    assert.match(best(), /58,000/);
    assert.equal(app.doc.querySelectorAll('[type=range]').length, 2);
    await app.click('添加候选到对比');
    await app.click('丁');
    await until(() => app.cards(shape) === '乙丙丁' && /48,000/.test(best()));
    // An amount and an average are each written once.
    const written = [...app.doc.querySelectorAll('.card:not([data-shape=grid]), .lay')]
      .map((node) => node.textContent)
      .join();
    for (const once of [/61,800/g, /58,000/g, /48,000/g, /平均\s*6/g])
      assert.equal(written.match(once)?.length, 1, `${once} in ${written}`);

    const order = () => [...app.doc.querySelectorAll(names)].map((node) => node.textContent).join('');
    await app.click('乙 的更多操作');
    await app.click('向后移动');
    await until(() => order() === '丙乙丁');
    app.button('查看 乙 的详情').focus();
    app.press('ArrowLeft', { shiftKey: true });
    await until(() => order() === '乙丙丁');
    await app.carry('乙', [100, 100], phone ? [200, 100] : [600, 100]);
    await until(() => order() === '丙乙丁');
    await app.carry('丙', [100, 100], [100, 650]);
    await until(() => order() === '乙丁');
    assert.equal(app.view(), 'compare', 'letting go of a card opens nothing');
    if (phone) {
      await app.click('丁 的更多操作');
      await app.click('移出对比');
    } else await app.click('将 丁 移出对比');
    await until(() => app.view() === 'overview');
    assert.match(app.notices()[0], /至少需要两个候选/);
    await app.click('选择 丁');
    await app.click('对比 2 个候选');
    await until(() => app.view() === 'compare');
    await app.click('取消选择');
    await until(() => app.view() === 'overview' && !app.button('取消选择'));
    assert.deepEqual(app.errors, []);
  });

test('cards leave from and land in the middle of the pile and the basket', (t) => {
  Object.assign(globalThis, { matchMedia: () => ({ matches: false }), requestAnimationFrame: () => 1 });
  t.after(() => ['matchMedia', 'requestAnimationFrame'].forEach((name) => delete globalThis[name]));
  const engine = new logic.Engine();
  const pile = { x: 400, y: 600, w: 46, h: 64 };
  const basket = { x: 24, y: 620, w: 52, h: 52 };
  Object.assign(engine, { pile, basket });
  const set = (more) => engine.change(() => (engine.layout = { ...engine.layout, ...more }));
  set({ w: 1200, h: 700, area: { x: 40, y: 200, w: 1100 }, row: ['a', 'b', 'c'] });
  const middle = ({ x, y, w, h, s = 1 }) => [x + (w * s) / 2, y + (h * s) / 2].map(Math.round);
  set({ row: ['a', 'b'], archived: ['c'] });
  assert.deepEqual(middle(engine.boxes().get('c')), middle(basket));
  set({ view: 'compare', compared: ['a', 'b'] });
  for (const id of ['a', 'b']) assert.deepEqual(middle(engine.shown().get(id)), middle(pile));
});

test('a card that has arrived stands on whole pixels', (t) => {
  let frame;
  Object.assign(globalThis, {
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (next) => ((frame = next), 1),
  });
  t.after(() => ['matchMedia', 'requestAnimationFrame'].forEach((name) => delete globalThis[name]));
  const engine = new logic.Engine();
  const row = ['a', 'b', 'c'];
  for (const id of row) engine.elements.set(id, { style: { cssText: '' } });
  const css = (id) => engine.elements.get(id).style.cssText;
  const set = (more) => engine.change(() => (engine.layout = { ...engine.layout, ...more }));
  const run = (check) => {
    for (let at = performance.now(), left = 400; frame && left; left -= 1) {
      const next = frame;
      frame = null;
      next((at += 16));
      check?.();
    }
  };
  set({ w: 1251, h: 841, area: { x: 40.4, y: 200.3, w: 1111.2 }, row });
  run();
  for (const [what, change] of [
    ['open', { view: 'details', at: 'b' }],
    ['next', { at: 'c' }],
    ['compared', { view: 'compare', compared: ['a', 'c'] }],
    ['archive', { view: 'archive', row: ['a', 'b'], archived: ['c'], compared: [] }],
    ['back', { view: 'overview', row, archived: [] }],
  ]) {
    set(change);
    let layered = 0;
    run(() => (layered += /will-change/.test(css('c'))));
    assert.ok(layered > 5, `${what}: has one while it moves`);
    for (const id of row) {
      if (!/visibility:visible/.test(css(id))) continue;
      assert.doesNotMatch(css(id), /will-change|translate3d/, `${what}: ${id} is painted in place`);
      if (/scale\(1\.0000\)/.test(css(id)))
        assert.doesNotMatch(css(id), /\.(?!00)\d\dpx/, `${what}: ${id} on whole pixels`);
    }
  }
  // What is written on the compared cards is as large as it was laid out, in a window of any width.
  for (let w = 1000; w <= 1440; w += 1)
    for (const compared of [['a', 'b'], row]) {
      engine.layout = { ...engine.layout, w, view: 'compare', compared, wide: Math.max(0, (w - 1280) / 1280) };
      const { left, each, gap, w: width } = engine.columns;
      for (const [index, id] of compared.entries()) {
        const { x, w: size } = engine.boxes().get(id);
        assert.deepEqual([x, size], [left + index * each + gap / 2, width], `${compared.length} at ${w}: ${id}`);
      }
    }
});

// What a comparison has to keep to on every frame, however it is reached.
test('cards stay solid while they move', (t) => {
  let frame;
  let reduced = false;
  // Each frame is drawn some way into it, as in a browser.
  let clock = 0;
  t.mock.method(performance, 'now', () => clock + 12);
  Object.assign(globalThis, { matchMedia: () => ({ matches: reduced }), requestAnimationFrame: (next) => ((frame = next), 1) });
  t.after(() => ['matchMedia', 'requestAnimationFrame'].forEach((name) => delete globalThis[name]));
  const style = () => ({
    setProperty(name, value) {
      this[name] = value;
    },
  });
  const row = ['a', 'b', 'c', 'd', 'e'];
  const front = { view: 'details', at: 'b' };
  const all = { view: 'compare', compared: row };
  const two = { view: 'compare', compared: ['b', 'd'] };
  const phone = { phone: true, w: 390, area: { x: 16, y: 180, w: 358 } };
  const hand = { ids: ['b'], px: 900, py: 300, gx: 0.5, gy: 0.1, slot: 2 };
  for (const [what, more, ...steps] of [
    ['from the pile', {}, all],
    ['two of them', {}, two],
    ['back to the overview', {}, all, { view: 'overview', compared: [] }],
    ['from the details', {}, front, all],
    ['to the details', {}, all, front],
    ['one more', {}, two, { compared: ['b', 'c', 'd'] }],
    ['one less', {}, all, { compared: ['a', 'b', 'd', 'e'] }],
    ['changing places', {}, all, { compared: ['b', 'a', 'c', 'd', 'e'] }],
    ['carried to another place', {}, all, { held: hand }, { compared: ['a', 'c', 'b', 'd', 'e'] }],
    ['carried out of it', {}, all, { held: { ...hand, slot: null } }, { compared: ['a', 'c', 'd', 'e'] }],
    ['called back halfway', { left: 6 }, all, { view: 'overview', compared: [] }, all],
    ['clicked again at once', { left: 3 }, all, { compared: ['b', 'a', 'c', 'd', 'e'] }, { compared: ['b', 'a', 'd'] }, two],
    ['with frames left out', { step: 90 }, all],
    ['from right to left', { rtl: true }, all],
    ['on a phone', phone, all],
    ['on a phone, from the details', phone, front, all],
    ['on a phone, there and back halfway', { ...phone, left: 6 }, all, front, all, two, { view: 'overview', compared: [] }, all],
    ['without motion', { still: true }, all, front, two],
  ]) {
    const { step = 16, left = 200, still = false, ...look } = more;
    reduced = still;
    const engine = new logic.Engine();
    const lines = [200, 500].map((offsetTop) => ({ offsetTop, style: style() }));
    const table = () => {
      const cells = row.map((of) => ({ dataset: { of }, style: {} }));
      const flags = {};
      const find = (which) => (which === '.line' ? lines : cells);
      const flag = { toggleAttribute: (name, on) => (flags[name] = on), removeAttribute: (name) => (flags[name] = false) };
      return { cells, flags, ...flag, style: style(), firstElementChild: { offsetHeight: 900 }, scrollTop: 0, querySelectorAll: find };
    };
    const lay = table();
    let carried = null;
    const copy = { ...table(), remove: () => (carried = null) };
    lay.cloneNode = () => copy;
    for (const id of row) engine.elements.set(id, { style: { cssText: '' }, append: () => (carried = id) });
    engine.pile = { x: 500, y: 700, w: 46, h: 64 };
    engine.veil = { style: style() };
    const css = (id, name) => new RegExp(`(?:^|;)${name}:([^;]+)`).exec(engine.elements.get(id).style.cssText)?.[1];
    const set = ({ held = null, ...change }) => engine.change(() => Object.assign(engine, { held, layout: { ...engine.layout, ...change } }));
    set({ w: 1440, h: 800, area: { x: 160, y: 200, w: 1120 }, row, ...look });
    const run = (check, most) => {
      let frames = 0;
      for (; frame && frames < most; frames += 1) {
        const next = frame;
        frame = null;
        next((clock += step));
        check?.();
      }
      return frames;
    };
    run(null, 200);
    // Its own words are hidden only while it carries a copy of them.
    const read = (id) => {
      if (lay.flags['data-waits']) return false;
      const seen = ({ cells }) => cells.find(({ dataset }) => dataset.of === id).style.visibility !== 'hidden';
      assert.deepEqual([seen(lay), !!carried && seen(copy)], [carried !== id, carried === id], `${what}: ${id} is written on once`);
      return true;
    };
    for (const [turn, change] of steps.entries()) {
      const { view, compared } = { ...engine.layout, ...change };
      // One that rests in the overview is taken from the pile instead, which shows it as well.
      const piled = (id) => engine.layout.view === 'overview' && view === 'compare' && compared.includes(id) && !engine.offsets.has(id);
      const places = () => [...engine.shown()].filter(([, { o }]) => o > 0.01).map(([id, { x, y, w, h, s }]) => [id, [x, y, w * s, h * s]]);
      const pile = () => [...engine.shown()].sort(([, a], [, b]) => a.z - b.z).map(([id]) => id);
      let last = new Map(places().filter(([id]) => !piled(id)));
      engine.lay = view === 'compare' ? lay : null;
      const near = (most) => {
        const now = new Map(places());
        for (const [id, place] of still ? [] : last)
          for (const [index, value] of (now.get(id) ?? []).entries())
            assert.ok(Math.abs(value - place[index]) < most, `${what}: ${id} leaps from ${place} to ${now.get(id)}`);
        last = now;
      };
      const stays = pile().filter((id) => last.has(id) && compared.includes(id));
      set(change);
      near(1);
      if (view === 'compare' && !change.held) assert.deepEqual(pile().filter((id) => stays.includes(id)), stays, `${what}: none passes another`);
      let [veiled, opened] = [false, false];
      const handed = () => Object.entries(lay.style).filter(([name]) => name.startsWith('--'));
      const before = handed();
      const check = () => {
        near(step * 11);
        const shown = engine.shown();
        for (const id of row) if (css(id, 'visibility') === 'visible') assert.equal(css(id, 'opacity'), '1.000', `${what}: ${id} is solid`);
        veiled ||= row.some((id) => css(id, 'visibility') === 'visible' && css(id, 'z-index') < 0);
        opened ||= Number(engine.veil.style.opacity) < 1;
        if (view !== 'overview' && left === 200)
          for (const [id, { x, o }] of engine.offsets)
            assert.ok(o.d <= 0 || engine.boxes().get(id).o || !x.d, `${what}: ${id} goes where it stands`);
        if (view !== 'compare') return;
        assert.deepEqual(engine.gaps(), [], `${what}: no place of the overview shows between the cards`);
        const from = logic.BAR + 4 + engine.head;
        if (look.phone) {
          const cut = Number(/inset\(([\d.]+)px/.exec(lay.style['clip-path'])?.[1] ?? 0);
          for (const { y, h, s } of compared.map((id) => shown.get(id)))
            assert.ok(from + cut >= y + h * s - 0.51, `${what}: no row over a small card`);
          return;
        }
        assert.deepEqual(handed(), before, `${what}: the table hands nothing new down to all that is written in it`);
        assert.equal(new Set(compared.map(read)).size, 1, `${what}: all can be read or none`);
        if (!read(compared[0])) return;
        const { left: beside, each, gap, w: width } = engine.columns;
        const ends = compared.flatMap((id, index) => {
          const { x, y, w, h, p, s } = shown.get(id);
          assert.ok(carried !== id || Math.abs(w - width) < 0.1, `${what}: ${id} is only made smaller in a hand`);
          if (carried === id) return [];
          const { transform } = lay.cells.find(({ dataset }) => dataset.of === id).style;
          const [dx, dy, size] = transform.match(/-?[\d.]+/g).map(Number);
          const start = beside + index * each + gap / 2 + dx * (look.rtl ? -1 : 1);
          const alike = Math.abs(start - x) < 0.02 && Math.abs(size * width - w * s) < 0.1;
          assert.ok(alike, `${what}: ${id} is as wide as what is written on it`);
          assert.ok(from + dy + size * (engine.tall - engine.head) <= y + h * s + 0.1, `${what}: ${id} ends below that`);
          assert.ok(Math.abs(from + dy - y - (p + logic.LABEL) * s) < gap, `${what}: ${id} has its name above that`);
          return [[x, x + w * s]];
        });
        ends.sort(([a], [b]) => a - b).reduce((last, next) => (assert.ok(next[0] >= last[1] - 0.1, `${what}: beside each other`), next));
      };
      const frames = run(check, turn < steps.length - 1 ? left : 200);
      assert.equal(frames < 2, still, `${what}: ${frames} frames`);
      assert.ok(step > 16 || frames * step < 800, `${what}: takes ${frames * step} ms`);
      assert.equal(opened, veiled, `${what}: the veil opens for those that come and go`);
    }
    if (engine.layout.view === 'compare') assert.ok(engine.layout.compared.every(read), `${what}: all can be read in the end`);
    assert.equal(carried, null, `${what}: nothing is left in a hand`);
  }
});

// The corner is TREK's: a button of 48 pixels, 24 from either edge.
test('nothing to press ends up in the lower corner', (t) => {
  Object.assign(globalThis, { matchMedia: () => ({ matches: true }), requestAnimationFrame: () => 1 });
  t.after(() => ['matchMedia', 'requestAnimationFrame'].forEach((name) => delete globalThis[name]));
  const row = [...'abcdefgh'];
  for (const [w, count] of [1024, 1268, 1280, 1440, 1920].flatMap((width) => [2, 3, 4, 5, 8].map((many) => [width, many]))) {
    const engine = new logic.Engine();
    engine.lay = { firstElementChild: { offsetHeight: 2000 } };
    const side = Math.max(24, (w - 1112) / 2);
    const ledge = side < logic.BASKET ? logic.LEDGE : 0;
    const area = { x: side, y: 200, w: w - 2 * side };
    engine.layout = { ...engine.layout, w, h: 690, area, ledge, row, view: 'compare', compared: row.slice(0, count) };
    const clear = ({ x, y, w: wide, h }, room) => x + wide <= w - 72 || y + h <= room - 72;
    for (const id of engine.layout.compared) {
      const box = engine.boxes().get(id);
      assert.ok(box.x > w - 24 || clear(box, 690 - 12), `${count} compared at ${w}: ${id} keeps its distance`);
    }
    engine.layout = { ...engine.layout, view: 'archive', row: [], archived: row };
    for (const box of engine.boxes().values()) assert.ok(clear(box, engine.extent), `archive at ${w}, scrolled to its end`);
  }
});

// Three fifths for the others beside what is chosen, or one above the other where that is too narrow.
test('what is chosen stands apart from the others', (t) => {
  Object.assign(globalThis, { matchMedia: () => ({ matches: false }), requestAnimationFrame: () => 1 });
  t.after(() => ['matchMedia', 'requestAnimationFrame'].forEach((name) => delete globalThis[name]));
  const layout = (more) => {
    const engine = new logic.Engine();
    const { row = ['a', 'b', 'c', 'd', 'e', 'f', 'g'], chosen = ['a'] } = more;
    engine.layout = { ...engine.layout, w: 1280, h: 720, area: { x: 40, y: 150, w: 1200 }, row, chosen, front: 'a', ahead: 48, ...more };
    return engine;
  };
  // What is seen of a card, however small it lies behind the one in front.
  const seen = ({ x, y, w, h, s }) => ({ x, y, w: w * s, h: h * s });
  const phone = { phone: true, w: 390, h: 700, area: { x: 16, y: 180, w: 358 }, ledge: 72 };
  const [two, three, five] = ['ab', 'abc', 'abcde'].map((ids) => ({ chosen: [...ids] }));
  for (const [what, more, beside, showing = 1] of [
    ['a desktop', {}, true],
    ['two', two, true, 2],
    ['three', three, true, 3],
    ['three, with the last in front', { ...three, front: 'c' }, true, 3],
    ['five', { ...five, w: 1440, area: { x: 60, y: 150, w: 1320 } }, true, 5],
    ['a narrow window', { ...three, w: 700, area: { x: 20, y: 150, w: 660 } }, false, 3],
    ['a phone', phone, false],
    ['three on a phone', { ...phone, ...three }, false, 3],
    ['a desktop with a lot to say', { ...three, about: 260 }, true, 3],
    ['a phone with a lot to say', { ...phone, about: 260 }, false],
    ['all of them', { ...three, row: three.chosen }, true, 3],
  ]) {
    const engine = layout(more);
    const boxes = engine.boxes();
    const { row, chosen, front, area } = engine.layout;
    const { foot } = engine;
    const lead = boxes.get(front);
    assert.equal(chosen.filter((id) => boxes.get(id).o > 0).length, showing, `${what}: how many show`);
    for (const id of row) {
      const box = seen(boxes.get(id));
      assert.ok(box.x >= area.x - 1 && box.x + box.w <= area.x + area.w + 1 && box.y >= area.y + 48, `${what}: ${id} is in the area`);
      assert.ok(engine.extent >= box.y + box.h, `${what}: ${id} can be scrolled into sight`);
      const stacked = chosen.includes(id);
      if (stacked && id !== front && boxes.get(id).o) {
        assert.ok(Math.max(lead.x - box.x, box.x + box.w - lead.x - lead.w) >= 5, `${what}: ${id} shows behind the one in front`);
        assert.ok(boxes.get(id).z < lead.z && box.h <= lead.h, `${what}: ${id} is no higher than it`);
      }
      for (const other of row) {
        if (other === id || (stacked && chosen.includes(other))) continue;
        const near = seen(boxes.get(other));
        const apart = box.x + box.w <= near.x || near.x + near.w <= box.x || box.y + box.h <= near.y || near.y + near.h <= box.y;
        assert.ok(apart, `${what}: ${id} and ${other} do not overlap`);
      }
    }
    for (const id of row.slice(chosen.length)) {
      const { x, y } = boxes.get(id);
      assert.ok(beside ? x >= area.x + area.w * 0.4 : y >= lead.y + lead.h, `${what}: ${id} is on its side`);
      if (chosen.length > 1 && !beside) assert.ok(y >= foot.y + 44, `${what}: ${id} is below the buttons`);
    }
    assert.deepEqual([foot.x, foot.w, foot.y >= lead.y + lead.h], [lead.x, lead.w, true]);
  }
  // Whichever is in front, it lies in the same place.
  const fronts = three.chosen.map((front) => ({ ...layout({ ...three, front }).boxes().get(front) }));
  assert.deepEqual(fronts, [fronts[0], fronts[0], fronts[0]]);
  // What it says never makes the picture lower than it is wide by much, nor the card lower than it was.
  for (const h of [500, 900, 1600]) {
    const [bare, told] = [0, 160].map((about) => layout({ h, about }).boxes().get('a'));
    assert.ok(told.h >= bare.h && told.p >= told.w * 0.9 - 68, `${h}`);
  }
  for (const row of [['a'], ['a', 'b', 'c']]) {
    const { x, w } = layout({ row, chosen: row }).boxes().get('a');
    assert.equal(Math.round(x + w / 2), 640, 'without others it lies in the middle');
  }
  // First held up where it lies, then over its new place, and at last in it. The others that were chosen go there along with it.
  const steps = [{ chosen: [], phase: 'plain' }, { chosen: [], phase: 'lift' }, { ...three, phase: 'part' }, three].map((more) =>
    layout({ raised: 'a', ...more }).boxes(),
  );
  const [plain, lift, part, end] = steps.map((boxes) => boxes.get('a'));
  assert.ok(lift.w > plain.w && lift.z > 100 && part.z > 100 && part.y < end.y && part.x === end.x);
  for (const id of ['b', 'd']) {
    assert.deepEqual(steps[0].get(id), steps[1].get(id));
    assert.deepEqual(steps[2].get(id), steps[3].get(id));
  }
  // A held card finds its place among the others only.
  const engine = layout({});
  const [b, c] = ['b', 'c'].map((id) => engine.boxes().get(id));
  const over = ({ x, y, w, h }) => engine.placeAt(x + w / 2, y + h / 2);
  assert.deepEqual([over(b), over(c), over(end)], [0, 1, null]);
});

test('archiving a selection can be taken back', async (t) => {
  const { world, app, ids, stored, refresh } = await scored(t);
  const archived = async () =>
    (await stored())
      .filter((one) => one.archived_at)
      .map((one) => one.name)
      .join('');
  await app.click('选择 甲');
  await app.click('选择 丙');
  await app.click('归档');
  await until(() => app.cards('grid') === '乙');
  await until(() => app.button('打开归档，2 个候选'));
  assert.deepEqual([app.asked.length, app.posted.length, await archived()], [0, 1, '甲丙']);
  assert.match(app.text(), /安 尚未完成打分/);
  await app.click('撤销');
  await until(() => app.cards('grid') === '甲乙丙');
  await until(() => app.posted.length === 2);
  assert.equal(await archived(), '');

  // Dragged: next to the basket is not in it, near it is, and the whole selection goes along.
  const basket = () => app.doc.querySelector('.basket');
  assert.equal(basket().textContent, '', 'an empty basket shows no number');
  const dropped = () => until(() => !app.doc.querySelector('[data-dragging], [data-held]'));
  assert.deepEqual(await app.carry('甲', [100, 100], [200, 500]), ['甲 first', '丙 along']);
  await dropped();
  assert.equal(app.posted.length, 2);
  await app.carry('甲', [100, 100], [120, 580]);
  await until(() => app.cards('grid') === '乙' && basket().textContent === '2');
  await app.click('撤销');
  await until(() => app.cards('grid') === '甲乙丙' && app.posted.length === 4);

  await app.click('取消选择');
  // The open one goes the same way, downwards from its picture; sideways still turns to the next.
  await app.click('查看 甲 的详情');
  await until(() => app.cards('open') === '甲');
  assert.deepEqual(await app.carry('甲', [500, 100], [500, 300]), ['甲 first']);
  await dropped();
  assert.deepEqual([app.cards('open'), app.posted.length], ['甲', 4], 'let go beside the basket');
  await app.carry('甲', [500, 100], [60, 640]);
  await until(() => app.cards('open') === '乙' && basket().textContent === '1');
  await app.click('撤销');
  await until(() => app.cards('open') === '甲' && app.posted.length === 6);
  await app.carry('甲', [900, 100], [100, 110]);
  await until(() => app.cards('open') !== '甲');
  assert.equal(app.posted.length, 6);
  await app.click('返回总览');
  await until(() => app.button('查看 乙 的详情'));
  // From the archive: a reason, a refused and an agreed deletion, and the rest back in its place.
  app.button('查看 甲 的详情').focus();
  app.press('a');
  await until(() => app.posted.length === 7);
  app.button('查看 乙 的详情').focus();
  app.press('a');
  await until(() => app.cards('grid') === '丙' && app.button('打开归档，2 个候选'));
  await app.click('选择 丙');
  await app.click('打开归档，2 个候选');
  await until(() => app.cards('archived').length === 2);
  const card = (name) =>
    [...app.doc.querySelectorAll('.card')].find((node) => node.querySelector('strong').textContent === name);
  // An archived one is not compared, so one selected beside it is not enough.
  card('甲').querySelector('.hit').focus();
  app.press('3');
  await until(() => app.notices()[0] === '请至少选择两个候选');
  assert.equal(app.view(), 'archive');
  await app.click('填写归档原因', card('甲'));
  await app.type('甲 的归档原因', '离车站太远');
  app.compose(app.field('甲 的归档原因'));
  assert.equal(app.posted.length, 8, 'choosing a word is not sending it');
  // What somebody else changes until it is saved shows at once.
  const { route } = world;
  let answer;
  world.route = async (...args) => {
    if (args[2] === '/archive-reason') await new Promise((resolve) => (answer = resolve));
    return route(...args);
  };
  app.press('Enter', {}, app.field('甲 的归档原因'));
  await until(() => answer && card('甲').textContent.includes('离车站太远'));
  await world.post(FRIEND, 'save-candidate', { id: ids.甲, name: '甲二' });
  refresh();
  await until(() => card('甲二')?.textContent.includes('离车站太远'));
  await world.post(FRIEND, 'save-candidate', { id: ids.甲, name: '甲' });
  answer();
  world.route = route;
  await until(() => app.posted.length === 9 && card('甲')?.textContent.includes('离车站太远'));
  app.asked.refuse = true;
  await app.click('永久删除 甲');
  await until(() => app.asked.length === 1);
  assert.equal(app.posted.length, 9);
  app.asked.refuse = false;
  await app.click('永久删除 甲');
  await until(() => !card('甲'));
  await app.click('恢复', card('乙'));
  await app.click('返回总览');
  await until(() => app.cards('grid') === '乙丙');
  assert.deepEqual(
    (await stored()).map(({ name }) => name),
    ['乙', '丙'],
  );
  assert.deepEqual(app.errors, []);
});

test('a failed undo keeps its place in line', async (t) => {
  const { world, app, ids, stored, refresh } = await scored(t);
  const { route } = world;
  let refuse;
  world.route = (user, method, path, input) =>
    path === '/restore' ? new Promise((resolve) => (refuse = resolve)) : route(user, method, path, input);
  const archive = async (name, left) => {
    app.button(`查看 ${name} 的详情`).focus();
    app.press('a');
    await until(() => app.cards('grid') === left);
  };
  await archive('甲', '乙丙');
  await app.click('撤销');
  await until(() => refuse && app.cards('grid') === '甲乙丙');
  await archive('乙', '甲丙');
  world.route = route;
  refuse({ error: 'failed', status: 500 });
  await until(() => app.cards('grid') === '丙' && app.posted.length === 3);
  app.press('z', {}, app.doc.body);
  await until(() => app.cards('grid') === '乙丙');
  app.press('z', {}, app.doc.body);
  await until(() => app.cards('grid') === '甲乙丙');
  app.press('z', {}, app.doc.body);
  await until(() => app.notices().some((text) => text.includes('没有可撤销的操作')));
  // One that somebody deleted for good is no step any more.
  await archive('甲', '乙丙');
  await archive('乙', '丙');
  while (!(await stored())[1].archived_at) await new Promise((resolve) => setTimeout(resolve, 5));
  await world.post(FRIEND, 'delete-candidate', { id: ids.乙 });
  refresh();
  await until(() => app.button('打开归档，1 个候选'));
  app.press('z', {}, app.doc.body);
  await until(() => app.cards('grid') === '甲丙');
  assert.deepEqual(app.notices(), ['已撤销：“甲”']);
});

for (const formFactor of ['desktop', 'phone'])
  test(`changes by others show in place on a ${formFactor}`, async (t) => {
    const { world, app, ids, stored, refresh } = await scored(t, { 甲: 8, 乙: 6, 丙: 4, 丁: 2 }, OWNER, { formFactor });
    const theirs = async (action, input) => {
      await world.post(FRIEND, action, input);
      refresh();
    };
    const by = async (name) => (await stored()).find((one) => one.id === ids[name])?.archived_by;
    const shape = formFactor === 'phone' ? 'tile' : 'head';
    await app.compare('甲', '乙');
    await theirs('archive', { ids: [ids.甲] });
    await until(() => app.text().includes('宁已归档'));
    assert.equal(app.cards(shape), '甲乙');
    // A score that was on its way still counts, and nothing can be added to the trip any more.
    app.drag('甲', [9]);
    await until(() => /平均 8.5/.test(app.text()));
    assert.equal([...app.doc.querySelectorAll('.lay button')].filter((node) => node.textContent === '选定').length, 1);
    await app.click('移出对比', app.doc.querySelector('.taken'));
    await until(() => app.cards('grid') === '乙丙丁');
    assert.match(app.notices()[0], /宁已归档“甲”/);
    await app.click('恢复');
    await until(() => app.cards('grid') === '甲乙丙丁');

    await app.click('取消选择');
    await theirs('archive', { ids: [ids.丙] });
    await until(() => app.cards('grid') === '甲乙丁');
    await until(() => /宁已归档“丙”/.test(app.notices()[0]));
    // Theirs arrived first while mine was on its way: it stays theirs, and is not mine to undo.
    const { route } = world;
    world.route = async (user, method, path, input) => {
      if (path !== '/archive') return route(user, method, path, input);
      world.route = route;
      await route(FRIEND, 'POST', '/archive', { body: { trip: String(TRIP), ids: [ids.丁] } });
      return route(user, method, path, input);
    };
    app.button('查看 丁 的详情').focus();
    app.press('a');
    await until(() => /宁已归档“丁”/.test(app.notices()[0]));
    assert.equal(await by('丁'), FRIEND);

    await app.click('查看 乙 的详情');
    await until(() => app.cards('open') === '乙');
    await world.post(FRIEND, 'archive', { ids: [ids.乙] });
    await theirs('delete-candidate', { id: ids.乙 });
    await until(() => app.view() === 'overview' && /“乙”已被永久删除/.test(app.notices()[0]));
    // It is not the current one any more, neither to edit nor to compare with.
    app.press('e', {}, app.doc.body);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(!app.doc.querySelector('dialog'));
    await app.click('选择 甲');
    app.press('3', {}, app.doc.body);
    await until(() => app.notices()[0] === '请至少选择两个候选');
    assert.deepEqual(app.errors, []);
  });

test('a form leaves alone what others change while it is open', async (t) => {
  const { world, app, ids, refresh } = await scored(t);
  const read = async () => (await world.get(OWNER, 'state')).comparison;
  const { id, criteria } = await read();
  const [total, meals, rating] = criteria.map((criterion) => criterion.id);
  const theirs = async (change, seen) => {
    await world.post(FRIEND, 'save-comparison', { id, ...STAY, title: '宁的标题', ...change });
    refresh();
    await until(() => app.text().includes(seen));
  };
  const value = async (name, of) => (await read()).candidates.find((one) => one.id === ids[name]).values[of];

  // The comparison: one is added and filled in, one gets another name, and another one is moved here.
  await app.click('编辑对比');
  await until(() => app.field('名称').value === STAY.title);
  const { label: _, ...plain } = criteria[2];
  await theirs({ criteria: [{ id: total }, { id: meals }, { ...plain, label: '口碑' }, { label: '车站', type: 'text' }] }, '宁的标题');
  const added = (await read()).criteria[3].id;
  await world.post(FRIEND, 'save-candidate', { id: ids.甲, values: { [added]: '步行 5 分钟' } });
  app.press('ArrowUp', {}, app.button('调整“餐食”的顺序'));
  await app.type('人数', '3');
  await app.click('保存');
  await until(() => !app.doc.querySelector('dialog'));
  const now = await read();
  assert.deepEqual([now.title, now.guests, now.criteria.map(({ label }) => label)], ['宁的标题', 3, ['Meals', 'Total', '口碑', '车站']]);
  assert.equal(await value('甲', added), '步行 5 分钟');

  // A candidate: one is added, one is of another type by now, and one is gone. The rest is saved, and what is not is said.
  await app.click('查看 甲 的详情');
  await app.click('编辑 甲');
  await app.type('车站', '步行 9 分钟');
  await app.type('得分', '4');
  await app.type('满分', '5');
  await app.type('金额', '900');
  await theirs({ title: '又改了', criteria: [{ id: meals }, { id: total }, { ...plain, id: rating, label: '口碑', type: 'text' }, { label: '泳池', type: 'bool' }], removed: [added] }, '又改了');
  await app.click('保存');
  await until(() => !app.doc.querySelector('dialog'));
  assert.deepEqual([(await value('甲', total)).amount, await value('甲', rating), await value('甲', added)], [900, undefined, undefined]);
  await until(() => /“口碑”、“车站”/.test(app.notices()[0]));

  // One that is deleted while it is on its way.
  await app.click('编辑 甲');
  await app.type('金额', '800');
  await app.type('备注', '靠窗');
  const { route } = world;
  world.route = async (...args) => {
    if (args[2] === '/save-candidate') await world.post(FRIEND, 'save-comparison', { ...STAY, id, criteria: undefined, removed: [total] });
    return route(...args);
  };
  await app.click('保存');
  await until(() => !app.doc.querySelector('dialog'));
  await until(() => /“Total”已被其他成员删除或更改类型，填写的内容未保存/.test(app.notices()[0]));
  assert.equal((await read()).candidates.find((one) => one.id === ids.甲).notes, '靠窗');
  assert.deepEqual(app.errors, []);
});

test('a candidate archived meanwhile cannot be chosen', async (t) => {
  const { world, app, ids } = await scored(t);
  await app.click('查看 甲 的详情');
  await app.click('选定');
  await until(() => app.doc.querySelector('.warnings'));
  await world.post(FRIEND, 'archive', { ids: [ids.甲] });
  await app.add('加入并创建预订');
  await until(() => app.text().includes('请先恢复'));
  assert.equal(world.trips[TRIP].places.length, 0);
});

// A trip of four, one of them a guest, with a comparison for some of them: 甲 was scored by 宁 and 禾, 乙 by 宁 alone.
async function together(t, travelers, { user = OWNER, ...look } = {}) {
  const world = await setup(t);
  world.trips[TRIP].members.push(THIRD, GUEST);
  const { id } = await world.post(OWNER, 'save-comparison', { ...STAY, guests: 4 });
  const ids = {};
  for (const [name, scores] of Object.entries({ 甲: { [FRIEND]: 0, [THIRD]: 8 }, 乙: { [FRIEND]: 9 } })) {
    ids[name] = (await world.post(OWNER, 'save-candidate', { comparison_id: id, name })).id;
    for (const [by, score] of Object.entries(scores)) await world.post(Number(by), 'opinion', { candidate_id: ids[name], score });
  }
  const put = (list) => world.db.prepare('UPDATE comparisons SET travelers = ? WHERE id = ?').run(list && JSON.stringify(list), id);
  put(travelers);
  const stored = () => {
    const { travelers: list, guests } = world.db.prepare('SELECT travelers, guests FROM comparisons WHERE id = ?').get(id);
    return [list && JSON.parse(list).sort(), guests];
  };
  const app = await open(t, world, user, look);
  await until(() => app.doc.querySelector('.toolbar, .start'));
  const refresh = () => app.event(`plugin:${manifest.id}:changed`);
  // The list of people, and what it says beside each name.
  const picker = () => app.field('出行人');
  const rows = () => [...app.doc.querySelectorAll('.choosing .tick')];
  const row = (name) => rows().find((node) => node.textContent.replace(/^.(?=[安宁禾小])/, '').startsWith(name));
  const tick = async (...names) => {
    if (!rows().length) (await until(picker)).click();
    for (const name of names) (await until(() => row(name), `Nobody: ${name}`)).querySelector('input').click();
  };
  const ticked = () => rows().filter((node) => node.querySelector('input').checked).map((node) => node.textContent).join();
  return { world, app, id, ids, put, stored, refresh, picker, rows, row, tick, ticked };
}

test('only those a comparison is for count, and a guest has nothing to score', async (t) => {
  const { app } = await together(t, [OWNER, THIRD, GUEST]);
  await until(() => app.cards('grid').length === 2);
  const people = app.doc.querySelector('.people');
  assert.deepEqual(
    [...people.querySelectorAll('.avatar')].map((node) => [node.textContent, node.dataset.late]),
    [['安', 'true'], ['禾', 'true'], ['小', undefined]],
  );
  assert.ok(app.text().includes('安、禾 尚未完成打分'));
  // The 0 and the 9 are of somebody it is not for, so they change neither the average nor the order. Colours go by the place among all of
  // the trip.
  assert.match(app.doc.querySelector('.grid, .board').textContent, /平均 8/);
  assert.ok(!app.text().includes('有人不接受'));
  assert.equal(app.cards('grid'), '甲乙');
  const colour = (name) => [...people.querySelectorAll('.avatar')].find((node) => node.textContent === name).style.background;
  assert.equal(colour('禾'), 'rgb(180, 83, 42)');
  people.click();
  const lines = await until(() => app.doc.querySelector('.going'));
  assert.deepEqual([...lines.querySelectorAll('li')].map((node) => node.textContent), ['安安尚未完成打分', '禾禾尚未完成打分', '小小满']);
  assert.match(lines.textContent, /只有出行人能看到这个对比/);
  await app.click('编辑出行人');
  await until(() => app.doc.activeElement === app.field('出行人'));
  await app.click('关闭');

  await app.click('查看 甲 的详情');
  await until(() => app.text().includes('2 人中 1 人已打分'));
  await app.click('选定');
  const told = (await until(() => app.doc.querySelector('.warnings'))).textContent;
  assert.match(told, /安 尚未打分/);
  assert.ok(!/宁|小满/.test(told), 'neither the one it is not for nor the guest is waited for');
  await app.add('加入并创建预订', false);
  await until(() => !app.doc.querySelector('dialog'));
  assert.match(app.world.trips[TRIP].accommodations[0].notes, /^出行人：安、禾、小满$/m);
  await until(() => app.doc.querySelector('[data-lead=set] .given'));
  const given = [...app.doc.querySelectorAll('.given li')].map((node) => node.textContent);
  assert.deepEqual(given, ['禾禾8'], 'what stands out has their scores only');
  assert.deepEqual(app.errors, []);
});

for (const formFactor of ['desktop', 'phone'])
  test(`whoever comes along is chosen on a ${formFactor}`, async (t) => {
    const { app, id, world, put, stored, picker, row, rows, tick, ticked } = await together(t, null, { formFactor });
    await until(() => app.cards('grid').length === 2);
    // A new one is for everyone, and always for whoever makes it.
    // A phone has them all behind one button.
    const deck = () => app.doc.querySelector('.deck-button');
    const isOpen = (title) => (deck() ? deck().textContent.startsWith(title) : app.shelf().includes(`[${title}]`));
    deck()?.click();
    await app.click('新建对比');
    await app.click('餐厅');
    await app.type('名称', '晚餐');
    assert.match((await until(picker)).textContent, /全员/);
    assert.ok(app.doc.querySelector('dialog:not(.deck)').textContent.includes('只有选中的人能看到这个对比。'));
    await tick();
    await until(() => ticked().startsWith('全员'));
    assert.equal(rows().length, 5);
    assert.ok(row('安').querySelector('input').disabled);
    await tick('全员');
    await until(() => ticked() === '安安你');
    assert.equal(app.field('人数').value, '1');
    await tick('宁', '小满');
    await until(() => app.field('人数').value === '3');
    assert.ok(row('全员').querySelector('input').indeterminate);
    await app.click('新建');
    await until(() => isOpen('晚餐') && !app.doc.querySelector('dialog'));
    const made = world.db.prepare("SELECT travelers, guests FROM comparisons WHERE title = '晚餐'").get();
    assert.deepEqual([JSON.parse(made.travelers).sort(), made.guests], [[OWNER, FRIEND, GUEST], 3]);

    // Later: the number of guests goes along until it was changed by hand, and all of them again is everyone.
    const edit = async () => {
      await until(() => !app.doc.querySelector('dialog'));
      await app.click('编辑对比');
      await until(picker);
    };
    deck()?.click();
    const titles = () => [...app.doc.querySelectorAll('.strip-tabs button, .deck li strong')];
    (await until(() => titles().find((node) => node.textContent === 'Two nights'))).click();
    await until(() => isOpen('Two nights'));
    await until(() => app.cards('grid').length === 2);
    await edit();
    await tick('宁', '小满');
    await until(() => app.field('人数').value === '2');
    await until(() => /宁 的分数和理由会保留/.test(app.doc.querySelector('dialog').textContent));
    await tick('小满');
    await app.type('人数', '7');
    await tick('小满');
    await app.click('保存');
    await until(() => !app.doc.querySelector('dialog'));
    assert.deepEqual(stored(), [[OWNER, THIRD], 7]);
    await edit();
    await tick('宁', '小满');
    await until(() => ticked().startsWith('全员'));
    await app.click('保存');
    await until(() => !app.doc.querySelector('dialog'));
    assert.deepEqual(stored(), [null, 7]);

    // What was not touched here is not sent, so what somebody else chose meanwhile stays.
    await edit();
    put([OWNER, THIRD]);
    await app.type('名称', '新名字');
    await app.click('保存');
    await until(() => !app.doc.querySelector('dialog'));
    assert.deepEqual(stored()[0], [OWNER, THIRD]);

    // Somebody has to be left who can open it, and whoever takes themselves out is asked first.
    await edit();
    await tick('安', '禾');
    await app.click('保存');
    await until(() => /至少选择一位/.test(app.doc.querySelector('dialog .error')?.textContent));
    await tick('宁');
    app.asked.refuse = true;
    await app.click('保存');
    await until(() => /移除后你就看不到这个对比了/.test(app.asked.at(-1)));
    await until(() => !app.button('保存').disabled);
    assert.deepEqual(stored()[0], [OWNER, THIRD]);
    app.asked.refuse = false;
    await app.click('保存');
    await until(() => !app.doc.querySelector('dialog') && !app.shelf().includes('新名字'));
    assert.deepEqual(stored()[0], [FRIEND]);
    assert.ok(!app.notices().some((text) => /已被删除/.test(text)), 'they know');
    const scores = 'SELECT COUNT(*) AS n FROM opinions JOIN candidates ON candidates.id = candidate_id WHERE comparison_id = ?';
    assert.equal(world.db.prepare(scores).get(id).n, 3);
    assert.deepEqual(app.errors, []);
  });

test('whoever is taken out meanwhile is told', async (t) => {
  for (const [what, act, gone] of [
    ['looking', async () => {}, true],
    ['with the form of the comparison open', async (app) => { await app.click('编辑对比'); await app.type('名称', '改了'); }, true],
    [
      'with the form of a candidate open',
      async (app) => {
        await app.click('查看 甲 的详情');
        await app.click('编辑 甲');
        await app.type('备注', '靠窗');
      },
      true,
    ],
    ['choosing', async (app) => { await app.click('查看 甲 的详情'); await app.click('选定'); await app.ask(); }, true],
    ['adding before it was told', async (app) => { await app.click('查看 甲 的详情'); await app.click('选定'); await app.ask(); }, false],
    ['saving before it was told', async (app) => { await app.click('编辑对比'); await app.type('名称', '改了'); }, false],
    ['scoring before it was told', async (app) => { await app.click('查看 甲 的详情'); await until(() => app.slider('甲')); }, false],
  ]) {
    const { app, id, world, put, refresh } = await together(t, null, { user: FRIEND });
    await world.post(OWNER, 'save-comparison', { ...STAY, title: '另一个', criteria: [] });
    refresh();
    await until(() => app.shelf().includes('另一个'));
    await act(app);
    const before = JSON.stringify(world.db.prepare('SELECT * FROM opinions').all());
    put([OWNER, THIRD]);
    if (!gone) {
      if (what.startsWith('saving')) await app.click('保存');
      else if (what.startsWith('adding')) await app.click('加入并创建预订');
      else app.drag('甲', [3]);
      await until(() => app.notices().some((text) => /你已不在它的出行人里/.test(text)), what);
    }
    refresh();
    await until(() => app.shelf().endsWith('[另一个]') && !app.doc.querySelector('dialog'), what);
    await until(() => /“Two nights”已被删除，或者你已不在它的出行人里/.test(app.notices()[0]), what);
    assert.ok(!app.shelf().includes('Two nights'), what);
    assert.equal(world.db.prepare('SELECT title FROM comparisons WHERE id = ?').get(id).title, STAY.title, what);
    assert.equal(JSON.stringify(world.db.prepare('SELECT * FROM opinions').all()), before, what);
    const { n: noted } = world.db.prepare('SELECT COUNT(*) AS n FROM candidates WHERE notes IS NOT NULL').get();
    assert.deepEqual([noted, world.trips[TRIP].places.length, app.errors], [0, 0, []], what);
  }
});

test('the travelers are named in the notes of a booking and nowhere else', async (t) => {
  for (const locale of ['zh', 'en'])
    for (const [travelers, answer, filed, notes = '靠窗'] of [
      [[OWNER, FRIEND], ['加入并创建预订', 'Add with booking']],
      [[OWNER, FRIEND], ['只加地点', 'Place only']],
      [[OWNER, FRIEND], ['添加地点', 'Add place'], true],
      [null, ['加入并创建预订', 'Add with booking']],
      // Right below a line of text, these would make a heading of it or lose what they are.
      ...['---\n靠窗', '===\n靠窗', '靠窗\n---', '2. 靠窗\n3. 安静', '```\n    靠窗\n```', '- 靠窗'].map((notes) =>
        [[OWNER, FRIEND], ['加入并创建预订', 'Add with booking'], false, notes]),
    ]) {
      const { world, app, put, refresh } = await together(t, null, { locale });
      const say = (zh, en) => (locale === 'zh' ? zh : en);
      const dinner = { ...STAY, type: 'restaurant', title: '晚餐', criteria: [] };
      const { id } = await withCandidate(world, dinner, { name: '小食堂', notes, lat: 43.06, lng: 141.35 });
      world.db.prepare('UPDATE comparisons SET travelers = ? WHERE id = ?').run(travelers && JSON.stringify(travelers), id);
      put([OWNER]);
      refresh();
      await until(() => app.shelf().includes('晚餐'));
      await app.click('晚餐');
      if (filed) {
        await world.post(FRIEND, 'archive-comparison', { id });
        refresh();
      }
      await app.click(say('查看 小食堂 的详情', 'View details of 小食堂'));
      await app.click(filed ? say(...answer) : say('选定', 'Choose'));
      const { textContent } = await app.ask();
      const step = `${locale} ${answer[1]} ${travelers} ${notes}`;
      assert.equal(/旅行的所有成员都看得到|everyone on the trip can see it/.test(textContent), !!travelers, step);
      assert.equal(/出行人的名字写进备注|added to its notes/.test(textContent), !!travelers && !filed, step);
      if (!filed) await app.files(false, say('加入行程后，把这个对比归档', 'Archive this comparison afterwards'));
      await app.click(say(...answer), app.asks());
      const { places, reservations } = await until(() => app.notices()[0]?.includes('小食堂') && world.trips[TRIP]);
      const books = answer[1] === 'Add with booking';
      assert.equal(places[0].notes, notes, step);
      const who = travelers ? say('出行人：安、宁', 'Travelers: 安, 宁') : '';
      assert.deepEqual(reservations.map(({ notes }) => notes), books ? [who ? `${who}\n\n${notes}` : notes] : [], step);
      const read = (text) => renderToStaticMarkup(createElement(logic.Notes, { text })).replace(/^<div class="md">|<\/div>$/g, '');
      if (books && who) assert.equal(read(reservations[0].notes), `${read(who)}\n${read(notes)}`, step);
      assert.deepEqual(app.errors, []);
    }
});

test('a candidate added by whoever is taken out is explained', async (t) => {
  const { app, world, put } = await together(t, null, { user: FRIEND });
  await app.click('查看 乙 的详情');
  await until(() => app.cards('open') === '乙');
  await app.click('选定');
  await app.ask();
  world.meanwhile = { before: /SET place_id = /, act: () => put([OWNER, THIRD]) };
  await app.click('加入并创建预订');
  await until(() => !app.doc.querySelector('dialog') && !app.shelf().includes('Two nights'));
  await until(() => /^乙 已加入行程。“Two nights”已被删除，或者你已不在它的出行人里。$/.test(app.notices()[0]));
  assert.deepEqual([world.trips[TRIP].accommodations.length, app.errors], [1, []]);
});

test('one that nobody can open any more is left to the owner', async (t) => {
  const { app, stored, picker, tick } = await together(t, [77, GUEST]);
  await until(() => app.cards('grid').length === 2);
  assert.match(app.text(), /现在只有你能看到它/);
  assert.ok(!/尚未完成打分|都已打分|0 人中/.test(app.text()));
  await app.click('查看 甲 的详情');
  await until(() => app.cards('open') === '甲');
  assert.equal(app.slider('甲'), undefined);
  await app.click('重新选择出行人');
  await until(() => app.doc.activeElement === picker());
  await tick('安');
  await app.click('保存');
  await until(() => !app.doc.querySelector('dialog') && !/现在只有你能看到它/.test(app.text()));
  await until(() => app.slider('甲'));
  assert.deepEqual([stored()[0], app.errors], [[OWNER, GUEST, 77], []]);
});

test('many people are a few and a number', async (t) => {
  const { world, app, refresh } = await together(t, null);
  const faces = () => app.doc.querySelector('.people')?.textContent;
  await until(() => faces() === '安宁禾小');
  for (const id of [11, 12, 13, 14]) {
    world.users[id] = { id, username: `客${id}` };
    world.trips[TRIP].members.push(id);
  }
  refresh();
  await until(() => faces() === '安宁禾小+4');
  app.doc.querySelector('.people').click();
  await until(() => app.doc.querySelectorAll('.going li').length === 8);
  assert.ok(!app.doc.querySelector('.going').textContent.includes('只有出行人'));

  world.trips[TRIP].members = [OWNER];
  const alone = await open(t, world, OWNER);
  await until(() => alone.cards('grid').length === 2);
  await alone.click('编辑对比');
  await until(() => alone.field('人数'));
  assert.ok(!alone.field('出行人') && !alone.text().includes('出行人'));
  await alone.click('关闭');
  await alone.click('搜索对比');
  await until(() => alone.doc.querySelector('.spot input'));
  assert.ok(!alone.doc.querySelector('.spot input').placeholder.includes('出行人'));
});

// Undo takes ⌘ on a Mac and Ctrl elsewhere, never the other one.
for (const [platform, mine, other, caps] of [
  ['MacIntel', 'metaKey', 'ctrlKey', ['⇧ ←', '⌘ Z']],
  ['Win32', 'ctrlKey', 'metaKey', ['Shift ←', 'Ctrl Z']],
])
  test(`shortcuts act only on the candidates on ${platform}`, async (t) => {
    const { app } = await scored(t, undefined, OWNER, { platform });
    const state = () => {
      const picked = app.doc.querySelectorAll('[data-picked].card, [data-shape=head]').length;
      return [
        app.view(),
        app.cards('open'),
        picked,
        app.doc.activeElement.closest('.card')?.querySelector('strong').textContent ?? '',
      ].join(' ');
    };
    app.button('查看 甲 的详情').focus();
    // Each step: the key, then the view, the open candidate, how many are selected and where the focus is.
    for (const [key, expected, more] of [
      ['ArrowRight', 'overview  0 乙'],
      [' ', 'overview  1 乙'],
      ['a', 'overview  1 乙', { isComposing: true }],
      ['a', 'overview  1 乙', { keyCode: 229 }],
      ['a', 'overview  1 乙', { altKey: true }],
      // Held down, only the arrows go on.
      ['a', 'overview  1 乙', { repeat: true }],
      [' ', 'overview  1 乙', { repeat: true }],
      ['ArrowLeft', 'overview  1 甲', { repeat: true }],
      ['ArrowRight', 'overview  1 乙', { repeat: true }],
      // TREK's own command search.
      ['k', 'overview  1 乙', { ctrlKey: true, metaKey: true }],
      ['End', 'overview  1 丙'],
      ['Enter', 'details 丙 1 丙'],
      ['ArrowLeft', 'details 乙 1 乙'],
      ['ArrowLeft', 'details 甲 1 甲'],
      ['ArrowUp', 'details 甲 2 甲'],
      // Up only adds it, and Space takes it out again.
      ['ArrowUp', 'details 甲 2 甲'],
      [' ', 'details 甲 1 甲'],
      ['ArrowUp', 'details 甲 2 甲'],
      ['3', 'compare  2 甲'],
      ['Escape', 'overview  2 甲'],
      ['Escape', 'overview  0 甲'],
      ['2', 'details 甲 0 甲'],
      ['ArrowDown', 'overview  0 甲'],
      ['s', 'archive  0 '],
      ['1', 'overview  0 甲'],
    ]) {
      app.press(key, more);
      await until(
        () => state() === expected,
        `${key} ${JSON.stringify(more ?? {})}: ${state()} instead of ${expected}`,
      ).catch(() => assert.equal(state(), expected, key));
    }
    assert.deepEqual(app.posted, []);
    app.press('a');
    await until(() => app.cards('grid') === '乙丙');
    app.press('z', { [other]: true });
    app.press('z', { [mine]: true, repeat: true });
    assert.equal(app.cards('grid'), '乙丙');
    app.press('z', { [mine]: true });
    await until(() => app.cards('grid') === '甲乙丙');
    // A field and the scale keep every key.
    await app.click('查看 甲 的详情');
    await until(() => app.slider('甲'));
    const sent = app.posted.length;
    for (const key of ['a', 's', ' ', 'ArrowRight', '1', 'Escape']) app.press(key, {}, app.slider('甲'));
    assert.deepEqual([state(), app.posted.length], ['details 甲 0 甲', sent]);
    // The hints name the keys that work, apart from their words.
    const keys = () =>
      [...app.doc.querySelectorAll('[aria-keyshortcuts]')].map((node) => `${node.dataset.tip} ${node.getAttribute('aria-keyshortcuts')}`);
    for (const hint of ['编辑 e', '加入对比 ArrowUp', '打开归档的候选 s', '快捷键与操作 ?', '下一个候选 ArrowRight']) assert.ok(keys().includes(hint), hint);
    await app.click('选择 甲', app.doc.querySelector('[data-shape=open]'));
    await until(() => keys().includes('移出对比 Space'));
    assert.equal(app.doc.querySelector('[title]'), null);
    app.press('?', { shiftKey: true }, app.doc.body);
    await until(() => app.doc.querySelector('dialog')?.textContent.includes('快捷键'));
    const drawn = [...app.doc.querySelectorAll('dialog kbd')].map((node) => node.textContent);
    assert.deepEqual(drawn.filter((key) => caps.includes(key)), caps);
    await app.click('关闭');
    // The search has the key of `/`, also where that types something else; with Shift it is the one for help.
    for (const [key, more, opens] of [
      ['/', {}, '搜索对比'],
      ['、', { code: 'Slash' }, '搜索对比'],
      ['？', { code: 'Slash', shiftKey: true }, '快捷键'],
    ]) {
      await until(() => !app.doc.querySelector('dialog'));
      app.press(key, { isComposing: true, ...more }, app.doc.body);
      app.press(key, { ...more, metaKey: true }, app.doc.body);
      assert.equal(app.doc.querySelector('dialog'), null);
      app.press(key, more, app.doc.body);
      const dialog = await until(() => app.doc.querySelector('dialog'), key);
      assert.match(dialog.getAttribute('aria-label'), new RegExp(opens));
      dialog.dispatchEvent(new app.window.Event('cancel', { cancelable: true }));
    }
  });

// Once a window closes, the focus is put back and something lies under the pointer, but nobody has asked for a hint.
test('a hint shows where the pointer or the keyboard leads, not the program', async (t) => {
  const { app } = await scored(t);
  const button = app.button('快捷键与操作');
  // A browser draws the ring again when a window gives the focus back, also after a pointer.
  button.matches = () => true;
  const send = (target, type, more) => target.dispatchEvent(Object.assign(new app.window.Event(type, { bubbles: true }), more));
  const mouse = { pointerType: 'mouse' };
  for (const [what, act, shown] of [
    ['a key', () => (send(app.doc.body, 'keydown', { key: 'Tab' }), button.focus()), true],
    ['the focus after a pointer', () => (send(app.doc.body, 'pointerdown', mouse), button.focus()), false],
    ['a key pressed before the focus came into the frame', () => (button.focus(), send(button, 'keyup', { key: 'Tab' })), true],
    ['what appears under the pointer', () => send(button, 'pointerover', mouse), false],
    ['a pointer', () => send(button, 'pointermove', mouse), true],
  ]) {
    app.doc.activeElement.blur();
    send(app.doc.body, 'pointermove', mouse);
    send(app.doc.body, 'pointerdown', mouse);
    act();
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.equal(!!app.doc.querySelector('.tip'), shown, what);
  }
});

// Each kind of answer has a control of its own, and a phone other ones than a computer.
for (const formFactor of ['desktop', 'phone'])
  test(`a form takes each answer in its own way on a ${formFactor}`, async (t) => {
    const world = await setup(t);
    const { candidateId, read } = await withCandidate(world);
    const [price, meals, rating] = (await read()).criteria;
    const values = { [price.id]: { ...PRICE, currency: 'USD' }, [rating.id]: { score: 4, max: 5, source: 'Jalan' } };
    await world.post(OWNER, 'save-candidate', { id: candidateId, values });
    const app = await open(t, world, OWNER, { formFactor });
    const phone = formFactor === 'phone';
    const options = () => [...app.doc.querySelectorAll('[role=option]')].map((node) => node.dataset.value);
    const search = (text) => app.type('搜索', text);
    await app.click('添加候选');
    await app.type('名称', 'B');
    await app.type('金额', '54400.5');
    assert.equal(app.field('金额').value, '54,400.5');
    // The currency of the trip, then what the comparison uses, and all of them by code, symbol or either name.
    assert.equal(app.field('币种').textContent, 'JPY ¥');
    app.field('币种').click();
    await until(() => options().length);
    assert.deepEqual([options().slice(0, 2), !!app.doc.querySelector('dialog.sheet')], [['JPY', 'USD'], phone]);
    for (const [text, expected] of [['eur', 'EUR'], ['€', 'EUR'], ['人民币', 'CNY'], ['chinese', 'CNY'], ['￥', 'JPY,CNY'], ['xyz', '']]) {
      await search(text);
      await until(() => options().join() === expected, `${text}: ${options()} instead of ${expected}`);
    }
    await search('人民');
    await until(() => options().join() === 'CNY');
    app.press('Enter', {}, app.field('搜索'));
    await until(() => app.field('币种').value === 'CNY' && !options().length);

    await app.click('早餐');
    await app.type('得分', '4.5');
    await app.type('满分', '5');
    app.field('评分来源').dispatchEvent(new app.window.MouseEvent('click', { bubbles: true }));
    // What this comparison has named before comes first, then the few that are likely; typing searches them all.
    await until(() => options().length);
    const groups = [...app.doc.querySelectorAll('[role=group]')].map((node) => node.getAttribute('aria-label'));
    const heads = groups.filter((head) => /对比用过|平台/.test(head));
    assert.deepEqual([options()[0], heads], ['Jalan', ['这个对比用过', '当地平台', '跨国平台']]);
    const seek = (text) => app.type(phone ? '搜索' : '评分来源', text);
    for (const [text, expected] of [['食べ', 'Tabelog'], ['大众', '大众点评'], ['yanolja', 'NOL'], ['缤客', 'Booking.com']]) {
      await seek(text);
      await until(() => options()[0] === expected, `${text}: ${options()}`);
    }
    // The Enter of an input method takes its word, not a platform.
    app.compose(app.field(phone ? '搜索' : '评分来源'));
    assert.ok(options().length);
    if (!phone) app.press('ArrowDown', {}, app.field('评分来源'));
    await until(() => app.doc.querySelector('[role=option][data-at]'));
    app.press('Enter', {}, app.field(phone ? '搜索' : '评分来源'));
    await until(() => app.field('评分来源').value === 'Booking.com' && !options().length);
    assert.ok(app.doc.querySelector('.source .logo').src.startsWith('data:image/webp'));
    // Any other name is taken as it is typed.
    if (phone) app.field('评分来源').click();
    await seek('朋友推荐');
    if (phone) {
      await until(() => options().join() === '朋友推荐');
      app.press('Enter', {}, app.field('搜索'));
    }
    await until(() => app.field('评分来源').value === '朋友推荐' && !options().length);
    assert.equal(app.doc.querySelector('.source img'), null);
    app.field('评分来源').dispatchEvent(new app.window.MouseEvent('click', { bubbles: true }));
    await until(() => options().includes('Booking.com'));
    app.option('Booking.com').click();
    await until(() => app.field('评分来源').value === 'Booking.com');
    // It opens at what is chosen, wherever it was left the last time.
    if (!phone) {
      const source = app.field('评分来源');
      const marked = () => app.doc.querySelector('[role=option][data-at]')?.dataset.value;
      source.click();
      await until(() => marked() === 'Booking.com');
      app.press('ArrowDown', {}, source);
      await until(() => marked() !== 'Booking.com');
      app.press('Escape', {}, source);
      await until(() => !options().length);
      source.click();
      await until(() => marked() === 'Booking.com');
      app.press('Enter', {}, source);
      await until(() => !options().length);
      assert.equal(source.value, 'Booking.com');
    }

    // The bar at the notes writes Markdown, as the one of TREK does; a phone has none there, and neither does Cairn.
    assert.equal(!!app.doc.querySelector('[role=toolbar]'), !phone);
    for (const [tool, before, after] of phone ? [] : [
      ['加粗', 'a[b]c', 'a**[b]**c'],
      ['斜体', 'a[]', 'a_[]_'],
      ['删除线', '[a]', '~~[a]~~'],
      ['代码', '[a]', '`[a]`'],
      ['链接', '[a]', '[[a]](https://)'],
      ['项目符号列表', 'a\nb[]', 'a\n- b[]'],
      ['项目符号列表', '[- a\n\nb\n]c', '[- a\n\n- b]\nc'],
      ['项目符号列表', '[- a\n- b]', '[a\nb]'],
      ['编号列表', '9. a\n[b\nc]', '9. a\n[10. b\n11. c]'],
      ['引用', '> [a]', '[a]'],
      ['加粗', '[' + 'a'.repeat(998) + ']', '[' + 'a'.repeat(998) + ']'],
    ]) {
      const notes = app.field('备注');
      await app.type('备注', before.replace(/[[\]](?!\()/g, ''));
      notes.setSelectionRange(before.indexOf('['), before.lastIndexOf(']') - 1);
      await app.click(tool);
      const { selectionStart: start, selectionEnd: end, value } = notes;
      assert.equal(`${value.slice(0, start)}[${value.slice(start, end)}]${value.slice(end)}`, after, `${tool} ${before}`);
      assert.equal(app.doc.activeElement, notes);
    }
    await app.type('备注', '');

    await app.click('价格条件' + app.doc.querySelector('.fold .sub').textContent);
    await app.click('增加人数');
    assert.equal(app.button('减少房间数').disabled, true);
    if (phone) {
      assert.equal(app.field('入住').type, 'date');
      await app.type('入住', '2027-04-05');
    } else {
      // One calendar for both ends: the first day takes the last one along, and then it is the turn of that one.
      app.field('入住').click();
      await app.click('2027年4月5日');
      await until(() => app.field('退房').value === '2027年4月7日');
      assert.equal(app.button('2027年4月5日').disabled, true, 'a night at least');
      await app.click('2027年4月8日');
      await until(() => !app.doc.querySelector('.calendar'));
      app.press('ArrowUp', {}, app.field('入住时间'));
      await until(() => app.field('入住时间').value === '12:00');
      await app.type('入住时间', '1530');
      // What cannot be read is said, and nothing is saved around it.
      await app.type('退房截止', 'noon');
      await app.click('添加');
      await until(() => app.notices()[0]?.includes('无法识别“退房截止”中的时间'));
      await app.type('退房截止', '');
    }
    // What is wrong is said beside the field it is about, not below all that share its line.
    for (const [name, bad, said] of [
      ['金额', '12,50', '请填写数字'],
      ['得分', '9x', '请填写数字'],
      ['评价条数', '1.5', '评价条数应为整数'],
      ['纬度', '95', '请填写 -90 到 90'],
    ]) {
      const kept = app.field(name).value;
      await app.type(name, bad);
      await app.click('添加');
      const cell = await until(() => app.doc.querySelector('dialog .error')?.parentElement);
      assert.deepEqual([cell.querySelector('.error').textContent, cell.contains(app.field(name))], [said, true], name);
      assert.equal(['币种', '价格来源', '评分来源', '经度'].some((other) => cell.contains(app.field(other))), false, name);
      await app.type(name, kept);
    }
    // What is wrong with a price is marked where it is.
    await app.type('人数', '0');
    await app.click('添加');
    await until(() => /^人数请填写 1 到 99$/.test(app.revealed.at(-1)));
    assert.equal(app.doc.activeElement === app.field('人数'), true);
    assert.deepEqual(['金额', '房间数'].map((label) => app.field(label).getAttribute('aria-invalid')), ['false', 'false']);
    // Safari leaves the focus where it is when a button is pressed, so the drawer over the field cannot wait for it to move.
    const drawn = () => !!app.doc.querySelector('.drawer[data-open]');
    await app.click('从链接解析');
    await until(drawn);
    assert.equal(app.doc.activeElement === app.field('人数'), true);
    await app.click('添加');
    await until(() => !drawn());
    await app.type('人数', '3');
    await app.type('纬度', '43.1');
    await app.click('添加');
    await until(() => app.field('经度').getAttribute('aria-invalid') === 'true');
    // Maps copy both as one, and either field takes them.
    await app.paste('经度', '43.1, 141.4');
    await app.click('添加');
    await until(() => !app.doc.querySelector('dialog'));
    const saved = (await read()).candidates[1];
    const { at: _, ...paid } = saved.values[price.id];
    const [from, to, guests, check_in] = phone ? ['2027-04-05', '2027-04-07', 3, null] : ['2027-04-05', '2027-04-08', 3, '15:30'];
    assert.deepEqual(paid, { amount: 54400.5, currency: 'CNY', tax: 'unknown', source: null, from, to, guests, rooms: 1 });
    assert.deepEqual(
      [saved.values[meals.id], saved.values[rating.id].source, saved.lat, saved.lng, saved.check_in],
      ['Breakfast', 'Booking.com', 43.1, 141.4, check_in],
    );
    assert.deepEqual(app.errors, []);
  });

test('a comparison is changed in one window', async (t) => {
  const { world, ids } = await scored(t, undefined, null);
  const read = async () => (await world.get(OWNER, 'state')).comparison;
  const { id, criteria } = await read();
  await world.post(OWNER, 'save-candidate', { id: ids.甲, values: { [criteria[1].id]: 'None' } });
  const app = await open(t, world, OWNER);
  const rows = () => [...app.doc.querySelectorAll('.criteria > [data-key]')];
  const names = () => rows().map((row) => row.querySelector('.trek-input').value).join();
  const tags = (index) => [...rows()[index].querySelectorAll('.word')].map((node) => node.textContent).join();
  const enter = (label, more = {}, options = {}) => app.press('Enter', { ...options, ...more }, app.field(label));
  await app.click('编辑对比');
  // Built-in words read in the language of the interface, whatever they are stored in; any other as it was typed.
  await until(() => names() === 'Total,餐食,评分');
  assert.deepEqual(app.required(), [4, 4]);
  assert.equal(tags(1), '不含,早餐');
  // Another type is chosen from the icon, and says first what goes.
  await app.click('类型：住宿');
  await app.click('餐厅');
  await until(() => app.text().includes('保存时会清除对比的退房日、房间数'));
  assert.ok(!app.field('房间数'));
  app.press('ArrowUp', {}, app.button('调整“评分”的顺序'));
  await until(() => names() === 'Total,评分,餐食');
  // Taken by its grip it follows the pointer, also after it has changed places, until it is let go.
  const list = app.doc.querySelector('.criteria');
  for (const li of rows())
    Object.defineProperties(li, {
      offsetTop: { get: () => [...li.parentNode.children].indexOf(li) * 40 },
      offsetHeight: { value: 40 },
      offsetWidth: { value: 400 },
    });
  app.pointer('pointerdown', app.button('调整“Total”的顺序'), [10, 20]);
  app.pointer('pointermove', list, [10, 30]);
  await until(() => rows()[0].dataset.held !== undefined);
  app.pointer('pointermove', list, [10, 60]);
  await until(() => names() === '评分,Total,餐食');
  app.pointer('pointermove', list, [10, 50]);
  app.pointer('pointermove', list, [10, 25]);
  await until(() => names() === 'Total,评分,餐食');
  assert.ok(rows()[0].dataset.held !== undefined);
  app.pointer('pointerup', list, [10, 25]);
  await until(() => rows()[0].dataset.held === undefined);

  // Another one is typed, or taken from what this type usually has and does not have yet.
  app.field('添加比较项').focus();
  await until(() => app.option('分类'));
  assert.equal(app.option('评分'), undefined, 'the one that is there is not offered');
  app.option('分类').click();
  await until(() => names().endsWith(',分类'));
  for (const [typed, last] of [[' ', '分类'], ['评分', '分类'], ['Payment', '支付方法'], ['座位', '座位']]) {
    await app.type('添加比较项', typed);
    await until(() => app.field('添加比较项').value === typed);
    app.compose(app.field('添加比较项'));
    assert.equal(app.field('添加比较项').value, typed, 'the input method has this Enter');
    enter('添加比较项');
    await until(() => names().endsWith(`,${last}`), typed);
  }
  await app.click('删除“支付方法”');
  // Without a field to type in, Space takes what is marked, as Enter does.
  app.field('“座位”的类型').click();
  await until(() => app.option('choice'));
  app.press('单');
  await until(() => app.option('choice').dataset.at !== undefined);
  app.press(' ');
  await until(() => app.field('“座位”的类型').value === 'choice');

  // Options are tags: each Enter adds one, a list is taken apart, and neither blanks nor the same again get in.
  const seat = () => rows().at(-1);
  const type = async (text) => {
    await app.type('添加选项', text, seat().querySelector('.another'));
    await until(() => seat().querySelector('.another input').value === text);
    return seat().querySelector('.another input');
  };
  const at = () => rows().length - 1;
  app.compose(await type('窗边'));
  assert.equal(tags(at()), '');
  app.press('Enter', {}, seat().querySelector('.another input'));
  await until(() => tags(at()) === '窗边');
  app.press('Enter', {}, await type(' 吧台，窗边, ，露台'));
  await until(() => tags(at()) === '窗边,吧台,露台' && app.text().includes('已有“窗边”'));
  app.pasteInto(seat().querySelector('.another input'), { text: '包间\r\n\n一楼, 靠门\n包间' });
  await until(() => tags(at()) === '窗边,吧台,露台,包间,一楼, 靠门');
  await app.click('删除选项“一楼, 靠门”');
  app.press('Delete', {}, app.button('选项“露台”'));
  app.press('ArrowLeft', {}, app.button('选项“包间”'));
  await until(() => tags(at()) === '窗边,包间,吧台');
  await app.click('选项“吧台”');
  await app.type('“吧台”改名为', '板前');
  app.compose(app.field('“吧台”改名为'));
  assert.ok(app.field('“吧台”改名为'), 'the input method has this Enter');
  enter('“吧台”改名为');
  await until(() => tags(at()) === '窗边,包间,板前');
  // What is still in the field goes along when it is saved.
  await type('榻榻米');

  // Something filled in is only deleted once that is confirmed, and what an option takes with it is said, and can be taken back.
  app.asked.refuse = true;
  await app.click('删除“餐食”');
  await until(() => /1 个候选中已填写/.test(app.asked[0]));
  assert.match(names(), /餐食/);
  const losing = () => app.doc.querySelector('.losing')?.textContent ?? '';
  await app.click('删除选项“不含”');
  await until(() => losing().includes('保存后会清除甲在此处填写的内容'));
  await app.click('撤销');
  await until(() => !losing() && tags(2) === '不含,早餐', 'back where it was');
  await app.type('“餐食”的类型', 'date');
  await until(() => losing().includes('甲'));
  await app.type('“餐食”的类型', 'text');
  await until(() => !losing(), 'a text can hold what was chosen');
  await app.type('“餐食”的类型', 'choice');
  await until(() => tags(2) === '不含,早餐');
  await app.click('选项“不含”');
  await app.type('“不含”改名为', '自理');
  enter('“不含”改名为');
  await until(() => tags(2) === '自理,早餐');
  await app.click('删除“Total”');
  const sent = app.posted.length;
  app.press('Enter', { ctrlKey: true }, seat().querySelector('.another input'));
  await until(() => !app.doc.querySelector('dialog'));
  assert.deepEqual(app.posted[sent].criteria[0], { id: criteria[2].id }, 'what did not change is not sent');
  const now = await read();
  assert.deepEqual(
    [now.type, now.rooms, now.criteria.map(({ label, options }) => [label, ...options].join())],
    ['restaurant', null, ['Rating', 'Meals,自理,Breakfast', 'Category', '座位,窗边,包间,板前,榻榻米']],
  );
  assert.equal(now.candidates.find(({ id }) => id === ids.甲).values[criteria[1].id], '自理', 'the candidate follows the new name');

  // From a comparison it opens at the criterion that was pressed.
  await app.compare('甲', '乙');
  await app.click('餐食');
  await until(() => app.doc.activeElement.value === '餐食');
  app.asked.refuse = false;
  await app.click('删除对比');
  await until(() => app.doc.querySelector('.types'));
  assert.match(app.asked.at(-1), /全部候选和分数？此操作无法恢复/);
  assert.equal(world.db.prepare('SELECT COUNT(*) AS n FROM comparisons WHERE id = ?').get(id).n, 0);
  assert.deepEqual(app.errors, []);
});

// Lines of 40px one below the other, each shared evenly by what is on it, as jsdom has no layout.
function laidOut(app) {
  const list = app.doc.querySelector('.lines');
  const [lineOf, slots] = [(node) => node.closest('.lines > li'), (line) => [...line.querySelectorAll('.slot')]];
  const top = (node) => [...list.children].indexOf(lineOf(node)) * 40;
  const define = (kind, sizes) => {
    for (const [name, get] of Object.entries(sizes)) Object.defineProperty(app.window[kind].prototype, name, { configurable: true, get });
  };
  define('HTMLLIElement', { offsetTop() { return top(this); }, offsetHeight: () => 40 });
  define('HTMLSpanElement', {
    offsetTop() { return top(this) + 5; },
    offsetHeight: () => 30,
    offsetWidth() { return 300 / slots(lineOf(this)).length; },
    offsetLeft() { return slots(lineOf(this)).indexOf(this) * this.offsetWidth; },
  });
  return list;
}

test('criteria are put on one line, and taken off it', async (t) => {
  const world = await setup(t);
  const { candidateId, read } = await withCandidate(world, {
    ...STAY,
    criteria: [...STAY.criteria, { label: 'Walk', type: 'text' }, { label: 'Area', type: 'number' }],
  });
  const before = (await read()).criteria;
  const values = { [before[0].id]: PRICE, [before[1].id]: 'None', [before[4].id]: 20 };
  await world.post(OWNER, 'save-candidate', { id: candidateId, values });
  const app = await open(t, world, OWNER);
  await app.click('编辑对比');
  await app.click('排版');
  const list = laidOut(app);
  // The names on each line, with what is said of it.
  const names = (line) => [...line.querySelectorAll('.kind')].map((one) => one.textContent).join('+');
  const lines = () => [...list.children].map((line) => names(line) + line.lastChild.textContent[0]).join(' ');
  const slot = (name) => [...list.querySelectorAll('.slot')].find((one) => one.textContent === name);
  const first = 'Total自 餐食自 评分自 Walk+Area自';
  assert.equal(lines(), first, 'short ones find each other by themselves');
  const send = app.pointer;
  const rest = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // `path` is where the pointer goes after it was put down; a finger rests before it does.
  async function carry(name, path, hint, { finger = false, end = 'pointerup' } = {}) {
    const target = slot(name).querySelector('button');
    const { offsetLeft, offsetTop } = slot(name);
    const kind = finger ? 'touch' : 'mouse';
    send('pointerdown', target, [offsetLeft + 10, offsetTop + 15], kind);
    if (finger) await rest(330);
    for (const at of path) send('pointermove', list, at, kind);
    await until(() => slot(name).dataset.held !== undefined);
    const shown = () => app.doc.querySelector('.aim').lastElementChild.textContent;
    await until(() => shown() === hint, `${hint}: ${shown()}`);
    assert.equal(lines(), carry.now, 'nothing moves until it is let go');
    if (end === 'Escape') app.press('Escape', {}, app.doc.body);
    else send(end, list, path.at(-1), kind);
    await until(() => !list.querySelector('[data-held]'));
  }
  carry.now = first;
  for (const [what, name, path, options, hint, after] of [
    ['onto another line', '餐食', [[20, 30], [10, 20]], {}, '松开后与“Total”同一行', '餐食+Total并 评分自 Walk+Area自'],
    ['taken back with Escape', '评分', [[20, 40], [290, 20]], { end: 'Escape' }, '松开后与“餐食”“Total”同一行', '餐食+Total并 评分自 Walk+Area自'],
    [
      'taken back by the system', '评分', [[20, 40], [290, 20]], { finger: true, end: 'pointercancel' },
      '松开后与“餐食”“Total”同一行', '餐食+Total并 评分自 Walk+Area自',
    ],
    ['let go outside', '评分', [[20, 40], [1300, 20]], {}, '松开后位置不变', '餐食+Total并 评分自 Walk+Area自'],
    ['by finger, onto a line of three', '评分', [[20, 40], [290, 20]], { finger: true }, '松开后与“餐食”“Total”同一行', '餐食+Total+评分并 Walk+Area自'],
    ['out of the middle, below', 'Total', [[150, 60], [150, 79]], {}, '松开后单独一行', '餐食+评分并 Walk+Area自 Total自'],
    ['along its own line', '餐食', [[100, 20], [290, 20]], {}, '松开后与“评分”同一行', '评分+餐食并 Walk+Area自 Total自'],
    ['between two that would find it again', 'Area', [[200, 50], [200, 41]], {}, '松开后单独一行', '评分+餐食并 Area整 Walk自 Total自'],
  ]) {
    await carry(name, path, hint, options);
    await until(() => lines() === after, `${what}: ${lines()}`);
    carry.now = after;
  }
  // A finger that moves at once scrolls the form.
  send('pointerdown', slot('Walk').querySelector('button'), [10, 100], 'touch');
  send('pointermove', list, [10, 60], 'touch');
  await rest(330);
  assert.ok(!list.querySelector('[data-held]') && lines() === carry.now);

  // The menu says it in words, and the arrows go along the lines, or up and down to one of its own. The keyboard stays on what it moved.
  const heard = () => app.doc.querySelector('.lines ~ [role=status]').textContent;
  const checked = (one) => (one.getAttribute('aria-checked') === 'true' ? '*' : '');
  const items = () => [...app.doc.querySelectorAll('[role=menuitemradio]')].map((one) => one.textContent + checked(one));
  slot('餐食').querySelector('button').click();
  await until(() => items().length);
  assert.deepEqual(items(), ['自动', '并排：与“评分”*', '并排：与下一行的“Area”', '整行']);
  await app.click('整行');
  await until(() => lines() === '评分自 餐食整 Area整 Walk自 Total自');
  assert.equal(heard(), '“餐食”单独一行，第 2 行，共 5 行');
  slot('餐食').querySelector('button').click();
  await until(() => app.button('并排：与下一行的“Area”'));
  app.press('ArrowLeft', {}, app.button('整行'));
  assert.equal(lines(), '评分自 餐食整 Area整 Walk自 Total自', 'a key in the menu moves nothing');
  await app.click('并排：与下一行的“Area”');
  await until(() => heard() === '“餐食”与“Area”同一行，第 2 行，共 4 行，第 1 项');
  for (const [key, after] of [
    ['ArrowRight', '评分自 Area+餐食并 Walk自 Total自'],
    ['ArrowRight', '评分自 Area自 餐食+Walk并 Total自'],
    ['ArrowDown', '评分自 Area+Walk自 餐食自 Total自'],
    ['ArrowUp', '评分自 餐食自 Area+Walk自 Total自'],
    ['ArrowLeft', '评分+餐食并 Area+Walk自 Total自'],
    ['ArrowUp', '餐食自 评分自 Area+Walk自 Total自'],
    ['ArrowUp', '餐食自 评分自 Area+Walk自 Total自'],
    ['ArrowRight', '餐食+评分并 Area+Walk自 Total自'],
  ]) {
    app.press(key);
    await until(() => lines() === after, `${key}: ${lines()}`);
    assert.equal(app.doc.activeElement, slot('餐食').querySelector('button'), key);
  }

  // In the list both are marked. A criterion that is sorted past them leaves them together, and one that is taken out leaves none alone.
  await app.click('内容');
  const mark = (row) => row.querySelector('.trek-input').value + (row.dataset.shared === undefined ? '' : '+');
  const marked = () => [...app.doc.querySelectorAll('.criteria > [data-key]')].map(mark).join(' ');
  assert.equal(marked(), '餐食+ 评分+ Area Walk Total');
  const grip = app.button('调整“Area”的顺序');
  for (const [key, after] of [
    ['ArrowUp', '餐食+ Area+ 评分+ Walk Total'],
    ['ArrowUp', 'Area 餐食+ 评分+ Walk Total'],
    ['ArrowDown', '餐食+ Area+ 评分+ Walk Total'],
    ['ArrowDown', '餐食+ 评分+ Area Walk Total'],
  ]) {
    app.press(key, {}, grip);
    await until(() => marked() === after, `${key}: ${marked()}`);
  }
  // Another type of booking changes nothing about it, and only what stands elsewhere is sent.
  await app.click('类型：住宿');
  await app.click('餐厅');
  const sent = app.posted.length;
  await app.click('保存');
  await until(() => !app.doc.querySelector('dialog'));
  assert.deepEqual(app.posted[sent].criteria.map((one) => Object.keys(one).join()), ['id,line', 'id,line', 'id', 'id', 'id']);
  const { criteria } = await read();
  assert.deepEqual(
    criteria.map(({ label, line }) => [label, line]),
    [['Meals', before[1].id], ['Rating', before[1].id], ['Area', 'auto'], ['Walk', 'auto'], ['Total', 'auto']],
  );

  // The form has them so, and the details as many of them as are filled in.
  const others = criteria.map(({ id }, index) => ({ id, line: index < 3 ? 'x' : 'whole' }));
  await world.post(OWNER, 'save-comparison', { ...STAY, id: (await read()).id, criteria: others });
  app.event(`plugin:${manifest.id}:changed`);
  const text = (selector) => [...app.doc.querySelectorAll(selector)].map((one) => one.textContent).join();
  await app.click('查看 山见旅馆 的详情');
  await until(() => text('.card[data-shape=open] .rows.beside dt') === '餐食,Area');
  await app.click('编辑 山见旅馆');
  await until(() => text('.props.above > .beside > div > .field > span:first-child') === '餐食,评分,Area');
  assert.equal(text('.props > .field > span:first-child'), 'Walk,Total');
  assert.deepEqual(app.errors, []);
});

test('a type without labels of its own takes what is typed', async (t) => {
  const world = await setup(t);
  const { candidateId, read } = await withCandidate(world, { ...STAY, type: 'tour' });
  for (const label of ['Sights', '露台', null]) await world.picture(OWNER, candidateId, { label });
  const app = await open(t, world, OWNER);
  await app.click('查看 山见旅馆 的详情');
  await until(() => app.doc.querySelector('.card[data-shape=open] .tag')?.textContent === '景点');
  await app.click('编辑 山见旅馆');
  const inputs = () => [...app.doc.querySelectorAll('.tile input')];
  await until(() => inputs().length === 3);
  assert.deepEqual(inputs().map(({ value }) => value), ['景点', '露台', '']);
  inputs()[2].click();
  await until(() => app.option('景点'));
  // The word that is being written is not one of those to take.
  await app.type('图片标记', '景', inputs()[2].parentElement);
  await until(() => inputs()[2].value === '景');
  assert.deepEqual([...app.doc.querySelectorAll('[role=option]')].map((node) => node.dataset.value), ['景点']);
  app.option('景点').click();
  await until(() => inputs()[2].value === '景点');
  await app.click('保存');
  await until(() => !app.doc.querySelector('dialog'));
  assert.deepEqual((await read()).candidates[0].pictures.map(({ label }) => label), ['Sights', '露台', 'Sights']);
});

test('the form archives what it was opened for', async (t) => {
  const { app } = await scored(t);
  await app.click('查看 甲 的详情');
  await app.click('编辑 甲');
  await app.type('名称', '甲甲');
  await app.click('归档', app.doc.querySelector('dialog'));
  await until(() => app.asked.length === 1, 'what was entered is not lost by accident');
  await until(() => app.cards('open') === '乙' && /已归档“甲”/.test(app.notices()[0]));
});

test('a busy TREK is asked again', async (t) => {
  const world = await setup(t);
  await withCandidate(world);
  const { route } = world;
  let refusals = 2;
  world.route = (...args) => (refusals-- > 0 ? { error: 'busy', status: 429 } : route(...args));
  const app = await open(t, world, OWNER);
  await until(() => app.cards('grid') === '山见旅馆');
  assert.deepEqual(app.notices(), []);
});

test('maps and websites open through TREK', async (t) => {
  const world = await setup(t);
  await withCandidate(world, STAY, { lat: 10.125, lng: 20.25 });
  const app = await open(t, world, OWNER, { locale: 'en' });
  await app.click('View details of 山见旅馆');
  await app.click('Jalan');
  for (const name of ['Google Maps', 'Apple Maps', 'Amap']) {
    await app.click('Open in maps');
    await app.click(name);
  }
  assert.deepEqual(
    app.opened.map((url) => new URL(url).hostname),
    ['www.jalan.net', 'www.google.com', 'maps.apple.com', 'uri.amap.com'],
  );
});

// From the first click to the trip, for every type alike.
for (const { id: type, name, stay, asks, criteria, top, hours } of BOOKING_TYPES)
  test(`a ${type} goes from the picker into the trip`, async (t) => {
    const world = await setup(t);
    const trip = world.trips[TRIP];
    const app = await open(t, world, OWNER);
    assert.deepEqual(
      [...(await until(() => app.doc.querySelector('.types'))).querySelectorAll('button')].map((one) => one.textContent),
      BOOKING_TYPES.map((one) => one.name[0]),
    );
    await app.click(name[0]);
    await until(() => app.text().includes(`新建对比 · ${name[0]}`));
    for (const [label, asked] of [
      ['入住', stay],
      ['日期', !stay],
      ['结束日期', !stay && asks.includes('date_to')],
      ['人数', asks.includes('guests')],
      ['房间数', asks.includes('rooms')],
    ])
      assert.equal(!!app.field(label), asked, label);
    await app.type('名称', 'A');
    await app.type(stay ? '入住' : '日期', '2027-04-02');
    if (stay) await app.type('退房', '2027-04-04');
    await app.click('新建');
    await app.click('添加候选');
    await app.type('名称', 'B');
    await app.type('电话', '011-000-0000');
    await app.type('邮箱', 'b@example.com');
    // Beside opening hours the time of the booking says that it is one.
    const [day, start] = hours ? [`${hours.booked[0]}日期`, `${hours.booked[0]}时间`] : ['日期', '开始时间'];
    assert.equal(!!app.button('添加营业时间'), !!hours);
    await app.type(stay ? '入住时间' : start, '15:00');
    if (!stay) {
      await app.type(day, '2027-04-09');
      await app.type('结束时间', '14:00');
      await app.click('添加');
      await until(() => app.field(day).getAttribute('aria-invalid') === 'true');
      await app.type(day, '');
      await app.click('添加');
      await until(() => app.field('结束时间').closest('[data-part=times]').textContent.includes('须晚于开始时间'));
      // An end without a start of its own is held against the date of the comparison.
      await app.type('结束时间', '');
      await app.type('结束日期', '2027-04-01');
      await app.click('添加');
      await until(() => app.field('结束日期').getAttribute('aria-invalid') === 'true');
      await app.type('结束日期', '');
      await app.type('结束时间', '17:00');
    }
    await app.click('添加');
    await app.click('查看 B 的详情');
    const time = stay ? '入住 15:00' : `${hours ? `${hours.booked[0]} ` : ''}15:00 – 17:00`;
    await until(() => app.doc.querySelector('.card[data-shape=open] .rows').textContent.includes(time));
    assert.ok(app.text().includes(`10 ${top[0]}`));
    const { comparison } = await world.get(OWNER, 'state');
    assert.deepEqual(
      [comparison.type, ...comparison.criteria.map(({ label }) => label)],
      [type, ...criteria.map(({ label }) => label[1])],
      'stored in English, whoever adds them',
    );

    await app.click('选定');
    await app.ask();
    assert.deepEqual(
      [...app.asks().querySelectorAll('footer button')].map((one) => one.textContent),
      ['取消', '只加地点', '加入并创建预订'],
    );
    assert.match(app.asks().textContent, /没有已关联的地点，将添加新的地点。是否也需要 Cairn 为您创建预订？/);
    assert.ok(!app.asks().querySelector('[role=combobox]'), 'the day is known');
    // The admin renamed one of these categories, and deleted others.
    const usual = { hotel: 1, restaurant: 2, event: 6, tour: 6, parking: 11, other: null }[type];
    await app.add('加入并创建预订', false);
    await until(() => app.notices().includes('B 已加入行程'));
    assert.deepEqual(
      [
        ...[trip.places[0].phone, trip.places[0].email, trip.places[0].category_id],
        ...[trip.accommodations.length, trip.reservations.map((one) => one.type)],
      ],
      ['011-000-0000', 'b@example.com', usual, stay ? 1 : 0, stay ? [] : [type]],
    );
    // What is taken out of the trip can be added again. Anything else there about this place is left alone, and said.
    if (!stay) {
      trip.reservations.length = 0;
      app.event('reservation:deleted');
      await app.click('查看 B 的详情');
      await until(() => app.button('继续加入'));
      trip.days[3].assignments.push({ id: 900, place_id: trip.places[0].id, notes: '午饭' });
      await app.click('继续加入');
      await app.add('加入并创建预订');
      // There is something to look at first, so it is not archived although that was asked for.
      await until(() => /行程里另有这个地点的安排.*先不归档/.test(app.notices()[0]));
      assert.equal(trip.days[3].assignments.length, 1);
    }
    assert.deepEqual(app.errors, []);
  });

// Filled in as in TREK, with lunch and dinner apart where that is wanted.
for (const formFactor of ['desktop', 'phone'])
  test(`the opening hours of a restaurant are filled in and shown on a ${formFactor}`, async (t) => {
    const world = await setup(t);
    const criteria = [
      { label: 'Price', type: 'money', basis: 'person' },
      { label: 'Dishes', type: 'text' },
      { label: 'More', type: 'text' },
    ];
    const long = 'x'.repeat(980);
    const hours = '营业时间：周一至周六 午餐 11:00 – 14:00，晚餐 17:00 – 22:00；周日休息';
    // With the blank line above the notes, one character more than there is room for.
    const dish = 'x'.repeat(2001 - [hours, 'Dishes：', `Mine ${long}`].join('\n').length - 1);
    const { candidateId, read } = await withCandidate(world, { title: 'A', type: 'restaurant', criteria }, { notes: `Mine ${long}` });
    const [, dishes, more] = (await read()).criteria;
    await world.post(OWNER, 'save-candidate', { id: candidateId, values: { [dishes.id]: dish, [more.id]: 'Tea' } });
    const app = await open(t, world, OWNER, { formFactor });
    const edit = async () => {
      if (!app.button('编辑 山见旅馆')) await app.click('查看 山见旅馆 的详情');
      await app.click('编辑 山见旅馆');
      await until(() => app.doc.querySelector('dialog'));
    };
    const save = async () => {
      await app.click('保存');
      await until(() => !app.doc.querySelector('dialog'));
    };
    const at = (day, part) => app.field(`${day} ${part}`)?.value;
    const turn = (day, what) => app.click(`${day}：${what}`);
    const split = '分午餐和晚餐';
    const meals = ['午餐 开始', '午餐 结束', '晚餐 开始', '晚餐 结束'];
    const times = (day) => meals.map((part) => at(day, part)).join();
    await edit();
    const source = [!!app.field('价格来源'), app.doc.querySelector('.fold')];
    assert.deepEqual(source, [true, null], 'the source of a price per person is all there is');
    assert.equal(app.doc.querySelector('.week'), null);
    await app.click('添加营业时间');
    await until(() => app.doc.querySelectorAll('.day').length === 7);
    await app.type('星期一 开门', '11:00');
    await app.type('星期一 关门', '22:00');
    await turn('星期一', split);
    await until(() => times('星期一') === '11:00,,,22:00', 'only the break is left to fill in');
    await app.type('星期一 午餐 结束', '14:00');
    await app.type('星期一 晚餐 开始', '17:00');
    // No switch loses what was typed, and one turned on takes the place of another.
    for (const [what, back] of [['休息', '休息'], ['24 小时营业', '24 小时营业'], ['休息', split], ['24 小时营业', split]]) {
      await turn('星期一', what);
      await until(() => app.button(`星期一：${what}`).getAttribute('aria-checked') === 'true');
      assert.equal(at('星期一', '午餐 开始'), undefined, what);
      await turn('星期一', back);
      await until(() => times('星期一') === '11:00,14:00,17:00,22:00', `${what}, then ${back}`);
    }
    await turn('星期一', split);
    await until(() => at('星期一', '开门') === '11:00' && at('星期一', '关门') === '22:00');
    await turn('星期一', split);
    await until(() => times('星期一') === '11:00,14:00,17:00,22:00');
    await app.click('将星期一的时间用于每一天');
    await until(() => times('星期六') === '11:00,14:00,17:00,22:00');
    await turn('星期日', '休息');
    await app.type('星期二 晚餐 开始', '13:00');
    await app.click('保存');
    const wrong = await until(() => app.doc.querySelector('.day .error'));
    assert.equal(wrong.textContent, '晚餐须在午餐结束后开始');
    assert.ok(wrong.parentElement.contains(app.field('星期二 晚餐 开始')) && app.field('星期二 晚餐 开始').getAttribute('aria-invalid') === 'true');
    assert.equal(app.field('星期二 午餐 结束').getAttribute('aria-invalid'), 'false');
    await app.type('星期二 晚餐 开始', '17:00');
    await save();
    const served = { closed: false, lunch: { open: '11:00', close: '14:00' }, dinner: { open: '17:00', close: '22:00' } };
    const opening_hours = [...Array(6).fill(served), { closed: true }];
    assert.deepEqual(app.posted.at(-1), { trip: String(TRIP), id: candidateId, opening_hours, values: {} }, 'nothing else is sent');
    assert.deepEqual((await read()).candidates[0].opening_hours, opening_hours);
    const shown = (root) => root.querySelector('.hours')?.textContent.replace(/\s+/g, ' ').trim();
    await until(() => shown(app.doc) === '周一至周六 午餐 11:00 – 14:00 晚餐 17:00 – 22:00 周日 休息', shown(app.doc));

    // The notes for the trip have it in a line. What does not fit is left out, and never what was noted here.
    await app.click('选定');
    await app.add('只加地点', false);
    const { notes } = await until(() => world.trips[TRIP].places[0]);
    assert.deepEqual(notes.split('\n'), [hours, 'More：Tea', '', `Mine ${long}`]);
    await until(() => !app.doc.querySelector('dialog'));

    await edit();
    assert.equal(times('星期一'), '11:00,14:00,17:00,22:00');
    await app.click('移除营业时间');
    await until(() => app.button('添加营业时间'));
    await save();
    assert.deepEqual(app.posted.at(-1), { trip: String(TRIP), id: candidateId, opening_hours: null, values: {} });
    assert.deepEqual(app.errors, []);
  });

test('hours read as people say them', () => {
  const span = (open, close) => ({ closed: false, ...(open && { open }), ...(close && { close }) });
  const week = (...days) => Array.from({ length: 7 }, (_, at) => days[at] ?? days.at(-1));
  const [x, day] = [{ closed: true }, span('09:00', '17:00')];
  for (const [days, zh, en] of [
    [week(day), '每天 09:00 – 17:00', 'Every day 09:00 – 17:00'],
    [week(span('00:00', '23:59')), '每天 24 小时营业', 'Every day Open 24 hours'],
    [week(x, day, day, day, day, span('18:00', '01:00')), '周一休息；周二至周五 09:00 – 17:00；周六、周日 18:00 – 01:00', 'Mon Closed; Tue–Fri 09:00 – 17:00; Sat, Sun 18:00 – 01:00'],
    [week(span('09:00'), span(null, '17:00'), day, day, day, day, span()), '周一 09:00 – …；周二 … – 17:00；周三至周六 09:00 – 17:00；周日 –', 'Mon 09:00 – …; Tue … – 17:00; Wed–Sat 09:00 – 17:00; Sun –'],
    [week({ closed: false, dinner: { open: '17:00' } }), '每天 晚餐 17:00 – …', 'Every day Dinner 17:00 – …'],
  ])
    for (const [locale, text] of Object.entries({ zh, en })) {
      logic.setLocale(locale);
      assert.equal(logic.hoursText(days), text);
    }
  // Digits alone would run against the words of the other days.
  for (const locale of ['ar', 'he']) {
    logic.setLocale(locale);
    assert.ok(logic.hoursText(week(day)).includes('\u200f09:00 – 17:00'), locale);
  }
  logic.setLocale('zh');
});

test('every type starts from criteria the server takes, which read in either language', async (t) => {
  const world = await setup(t);
  for (const [index, locale] of ['zh', 'en'].entries()) {
    logic.setLocale(locale);
    for (const type of BOOKING_TYPES) {
      const criteria = logic.startingCriteria(type);
      const { id } = await world.post(OWNER, 'save-comparison', { title: 'A', type: type.id, criteria });
      const stored = (await world.get(OWNER, 'state', { id })).comparison.criteria;
      assert.deepEqual(
        stored.map(({ label, type, options, better, basis, unit, line }) => ({ label, type, options, better, basis, unit, line })),
        criteria,
      );
      for (const [reader, language] of ['zh', 'en'].entries()) {
        logic.setLocale(language);
        assert.deepEqual(
          stored.map((one) => [logic.criterionName(one), ...one.options.map((option) => logic.optionName(one, option))]),
          type.criteria.map(({ label, options = [] }) => [label, ...options].map((words) => words[reader])),
        );
      }
      logic.setLocale(locale);
    }
  }
  // Only the word itself, in a criterion of that kind, and an option only among its own.
  logic.setLocale('zh');
  const choice = (label, ...options) => ({ label, type: 'choice', options });
  for (const [one, expected] of [
    [{ label: 'Rating', type: 'text', options: [] }, 'Rating'],
    [{ label: 'My rating', type: 'rating', options: [] }, 'My rating'],
    [{ label: 'Parking', type: 'bool', options: [] }, '停车'],
    [choice('Lunch or dinner', 'Lunch', 'Either'), '午餐或晚餐,午餐,都可以'],
    [choice('Meals', 'None', 'Brunch'), '餐食,不含,Brunch'],
    // What an earlier version offered under the same name.
    [{ label: 'Payment', type: 'tags', options: ['Cash', 'QR payment', 'Bank card'] }, '支付方法,现金,扫码支付,银行卡'],
    [{ label: 'Opening hours', type: 'text', options: [] }, '营业时间'],
    [choice('Food', 'None', 'Breakfast'), 'Food,不含,早餐'],
    [choice('Stairs', 'None', 'Many'), 'Stairs,None,Many'],
  ])
    assert.equal([logic.criterionName(one), ...one.options.map((option) => logic.optionName(one, option))].join(), expected);

  // An option goes by its new name also where it is stored under an earlier one or in Chinese, and saving leaves it as it is.
  const earlier = { id: 1, label: 'Services and facilities', type: 'tags', options: ['Lift', '电梯', 'Elevator'], colors: [0, 1, 2], better: null, basis: null, unit: null, line: 0 };
  for (const [locale, name] of [['en', 'Elevator'], ['zh', '电梯']]) {
    logic.setLocale(locale);
    assert.deepEqual(earlier.options.map((option) => logic.optionName(earlier, option)), [name, name, name]);
    assert.deepEqual(logic.changesOf(logic.rowsOf([earlier]), [earlier], []).criteria, [{ id: 1 }]);
    assert.equal(logic.keptOption(earlier, name), 'Elevator');
  }
});

test('TREK in another language has all words from its file', async (t) => {
  t.after(() => logic.setLocale('zh'));
  const words = pseudo('de');
  const english = new Set(said().all.map(({ en }) => en).filter((en) => /[a-z]{2}/i.test(en)));
  const world = await setup(t);
  const { read, candidateId } = await withCandidate(world, { ...STAY, criteria: logic.startingCriteria(BOOKING_TYPES[0]) });
  const before = (await read()).criteria;
  const [price, rated] = ['money', 'rating'].map((wanted) => before.find(({ type }) => type === wanted));
  const paid = { ...PRICE, source: 'Google 地图' };
  const values = { [price.id]: paid, [rated.id]: { score: 4.5, max: 5, count: null, source: 'じゃらん' } };
  await world.post(OWNER, 'save-candidate', { id: candidateId, values });
  const shown = ({ doc }) => {
    // The names of platforms are the same in many languages.
    const nodes = [...doc.querySelectorAll('body *:not(script, .site *)')];
    const texts = nodes.flatMap((node) => [
      ...[...node.childNodes].filter(({ nodeType }) => nodeType === 3).map(({ data }) => data),
      ...['aria-label', 'aria-valuetext', 'title', 'placeholder', 'alt'].map((name) => node.getAttribute(name)),
    ]);
    return texts.filter((text) => english.has(text?.trim()));
  };
  const app = await open(t, world, OWNER, { locale: 'de', messages: words });
  const sees = async (what, key, vars = {}) => {
    const text = Object.entries(vars).reduce((all, [name, value]) => all.replace(`{${name}}`, value), words[key]);
    await until(() => app.button(text), `${what}: ${text}`);
    assert.deepEqual(shown(app), [], what);
    return text;
  };
  await app.click(await sees('overview', 'View details of {name}', { name: '山见旅馆' }));
  assert.deepEqual([app.scripts, app.doc.documentElement.lang], [['locales/de.js'], 'de']);
  await app.click(await sees('details', 'Edit {name}', { name: '山见旅馆' }));
  // A platform goes by the name it has for the reader, and what somebody wrote stays. Saving changes neither where it is stored.
  const sources = [...app.doc.querySelectorAll('.source-field input')].map(({ value }) => value);
  assert.deepEqual(sources, ['Google Maps', 'じゃらん']);
  await app.click(await sees('form', 'Save'));
  await until(() => !app.doc.querySelector('dialog'));
  const sites = [...app.doc.querySelectorAll('.card[data-shape=open] .site')].map(({ textContent }) => textContent);
  assert.deepEqual(sites.sort(), ['Google Maps', 'Jalan', 'じゃらん']);
  const { values: kept } = (await read()).candidates[0];
  assert.deepEqual([price, rated].map(({ id }) => kept[id].source), ['Google 地图', 'じゃらん']);
  await app.click(await sees('details again', 'Edit comparison'));
  await sees('comparison', 'Save');

  // What comes with Cairn is stored in English also when it is typed in another language, and reads in that of everybody.
  logic.setLocale('de', words);
  const { criteria, candidates } = await read();
  assert.deepEqual(logic.changesOf(logic.rowsOf(criteria), criteria, candidates).criteria, criteria.map(({ id }) => ({ id })));
  const rows = logic.withTyped([], words['Meals [criterion]'], BOOKING_TYPES[0]);
  assert.equal(rows[0].label, words['Meals [criterion]']);
  const [stored] = logic.changesOf(rows, [], []).criteria;
  assert.deepEqual([stored.label, stored.options[0]], ['Meals', 'None']);
  assert.equal(logic.keptPicture(words['Exterior [picture]']), 'Exterior');

  for (const [locale, ...names] of [['zh', 'Google 地图', '携程旅行', '一休.com'], ...['en', 'ja', 'ar'].map((one) => [one, 'Google Maps', 'Ctrip', 'Ikyu'])]) {
    logic.setLocale(locale);
    for (const stored of [['Google 地图', '携程旅行', '一休.com'], ['Google Maps', 'Ctrip', 'Ikyu']])
      assert.deepEqual(stored.map(logic.sourceName), names, locale);
    for (const own of ['携程', '谷歌地图', 'booking.com', '朋友推荐']) assert.equal(logic.sourceName(own), own, locale);
    // As it is written to the trip.
    for (const [criterion, value] of [[price, paid], [rated, { score: 4, max: 5, source: 'Google 地图' }]])
      assert.ok(logic.plainValue(criterion, value).includes(names[0]), `${locale}: ${criterion.type}`);
  }

  // Without its file a language reads in English, and Traditional Chinese in the Simplified one.
  for (const [locale, name] of [['ko', 'View details of 山见旅馆'], ['zh-TW', '查看 山见旅馆 的详情']]) {
    const other = await open(t, world, OWNER, { locale });
    await until(() => other.button(name), locale);
    assert.equal(other.doc.documentElement.lang, locale);
    // One that could not be loaded is asked for again, and the language wanted last is shown whichever arrives last.
    other.speak(locale, words);
    await until(() => other.button(words['View details of {name}'].replace('{name}', '山见旅馆')), locale);
    other.speak('fr');
    other.speak('en');
    await until(() => other.button('View details of 山见旅馆'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual([other.doc.documentElement.lang, other.scripts.length], ['en', 3]);
  }
});

for (const formFactor of ['desktop', 'phone'])
  test(`a stay is described with tags and checkboxes on a ${formFactor}`, async (t) => {
    const world = await setup(t);
    logic.setLocale('zh');
    const criteria = logic.startingCriteria(BOOKING_TYPES[0]);
    const { read } = await withCandidate(world, { ...STAY, criteria });
    const app = await open(t, world, OWNER, { formFactor });
    const value = async (label) => {
      const { criteria, candidates } = await read();
      return candidates[0].values[criteria.find((one) => logic.criterionName(one) === label).id];
    };
    const row = (label) =>
      [...app.doc.querySelectorAll('.card[data-shape=open] .rows > div')].find((one) => one.querySelector('dt').textContent === label)?.querySelector('dd');
    await app.click('查看 山见旅馆 的详情');
    await until(() => row('有窗')?.querySelector('[aria-label=未勾选]'), 'not checked is shown as such');
    await app.click('编辑 山见旅馆');
    const asked = [...app.doc.querySelectorAll('.props > .field, .line-of > .field, .ticks > .tick')].map((one) => one.querySelector('span').textContent);
    assert.deepEqual(asked, criteria.map((one) => logic.criterionName(one)), 'in the order of the comparison');
    await app.click('便利店');
    const add = '附近：添加标签';
    await app.type(add, '河边、便利店');
    app.compose(app.field(add));
    assert.equal(app.button('河边'), undefined, 'the input method has this Enter');
    app.press('Enter', {}, app.field(add));
    await until(() => app.button('河边')?.getAttribute('aria-pressed') === 'true');
    assert.equal(app.button('便利店').getAttribute('aria-pressed'), 'true', 'typed again, it stays chosen');
    await app.click('早餐');
    await app.type('餐食：其他选项', '夜宵');
    app.compose(app.field('餐食：其他选项'));
    assert.equal(app.button('夜宵'), undefined, 'nor is it an option');
    await app.type('餐食：其他选项', '');
    await app.click('早晚餐');
    await app.type('面积', '16');
    // Five stars of 20px. A finger that moves up or down is taken over by the page and chooses nothing.
    const stars = app.field('星级');
    stars.getBoundingClientRect = () => ({ left: 0, width: 100 });
    for (const [what, pointerType, steps, expected] of [
      ['pressed', 'mouse', [['pointerdown', 50], ['pointerup', 50]], '3 星，共 5 星'],
      ['scrolled over', 'touch', [['pointerdown', 90], ['pointercancel', 90]], '3 星，共 5 星'],
      ['slid over', 'touch', [['pointerdown', 10], ['pointermove', 50], ['pointermove', 70], ['pointerup', 70]], '4 星，共 5 星'],
      ['pressed again', 'touch', [['pointerdown', 70], ['pointerup', 70]], '未填写'],
    ]) {
      for (const [kind, x] of steps) app.pointer(kind, stars, [x], pointerType);
      await until(() => stars.getAttribute('aria-valuetext') === expected, `${what}: ${stars.getAttribute('aria-valuetext')}`);
    }
    for (const [key, expected] of [['ArrowRight', 1], ['ArrowUp', 2], ['End', 5], ['ArrowRight', 5], ['3', 3], ['ArrowLeft', 2]]) {
      app.press(key, {}, stars);
      await until(() => stars.getAttribute('aria-valuenow') === String(expected), key);
    }
    app.field('有窗').click();
    await app.click('保存');
    await until(() => row('附近')?.textContent === '便利店河边');
    assert.deepEqual([row('餐食').textContent, row('面积').textContent.trim()], ['早晚餐', '16 m²']);
    assert.ok(row('有窗').querySelector('[aria-label=已勾选]'));
    assert.ok(row('星级').querySelector('[role=img][aria-label="2 星，共 5 星"]'));
    assert.deepEqual([await value('附近'), await value('有窗'), await value('禁烟')], [['Convenience store', '河边'], true, undefined]);
    assert.deepEqual(app.errors, []);
  });

test('a place is searched for when asked to, and chosen by hand', async (t) => {
  const world = await setup(t);
  await withCandidate(world);
  const { route } = world;
  const place = (name, more) => ({ name, local: '', address: '', lat: 43.1, lng: 141.4, phone: '', email: '', source: 'trek', ...more });
  let reply = { places: [place('河边塔', { address: '云杉县 1-2' }), place('山上塔', { lat: 43.2, source: 'osm' })], naver: false };
  const asked = [];
  world.route = async (user, method, path, input) => {
    if (path !== '/search') return route(user, method, path, input);
    asked.push(input.body.query);
    return reply;
  };
  const app = await open(t, world, OWNER);
  await app.click('添加候选');
  await app.type('地址', '我写的地址');
  await app.type('搜索地点', '塔');
  app.compose(app.field('搜索地点'));
  assert.deepEqual(asked, [], 'neither while it is typed nor for a word of the input method');
  app.press('Enter', {}, app.field('搜索地点'));
  const found = () => [...app.doc.querySelectorAll('.found li')].map((node) => node.textContent);
  await until(() => found().length === 2);
  assert.deepEqual([asked, found()], [['塔'], ['河边塔云杉县 1-2TREK', '山上塔43.2000, 141.4000OpenStreetMap']]);
  assert.match(app.doc.querySelector('.found > p').textContent, /© OpenStreetMap contributors/);
  assert.equal(app.field('名称').value, '', 'nothing is chosen by itself');
  app.doc.querySelectorAll('.found button')[1].click();
  const filled = () => ['名称', '地址', '纬度', '经度'].map((name) => app.field(name).value);
  await until(() => filled()[2] === '43.2');
  assert.deepEqual(filled(), ['山上塔', '我写的地址', '43.2', '141.4'], 'without an address of its own it leaves the one there');
  // Where Amap knew it, that is said; NAVER is a link of its own, with or without results, and also when nothing answered.
  const elsewhere = () => [...app.doc.querySelectorAll('.outcome .link')].find((node) => /NAVER/.test(node.textContent));
  for (const [query, answer, chips, linked] of [
    ['塔', { places: [place('东塔', { source: 'amap' }), place('西塔')], naver: false }, ['高德地图', 'TREK'], false],
    ['塔 1/2', { places: [place('南塔')], naver: true }, ['TREK'], true],
    ['남산', { places: [], naver: true }, [], true],
    ['남산', { error: 'search_failed', status: 502 }, [], true],
  ]) {
    reply = answer;
    await app.type('搜索地点', query);
    await app.click('搜索');
    await until(() => !!elsewhere() === linked && chips.join() === [...app.doc.querySelectorAll('.found .chip')].map((node) => node.textContent).join(), query);
    if (!linked) assert.equal(app.doc.querySelector('.found > p').textContent, '高德地图 · Overture Maps Foundation');
    else {
      const before = app.opened.length;
      elsewhere().click();
      assert.deepEqual(app.opened.slice(before), [`https://map.naver.com/p/search/${encodeURIComponent(query)}`]);
    }
  }
  for (const [error, text] of [['search_quota', /额度/], ['search_failed', /没有响应/]]) {
    reply = { error, status: 502 };
    await app.type('搜索地点', '塔');
    await app.click('搜索');
    await until(() => text.test(app.doc.querySelectorAll('.outcome')[0].textContent), error);
  }
  assert.deepEqual([filled(), app.errors], [['山上塔', '我写的地址', '43.2', '141.4'], []]);
  // The number and the address of a place go in with it and out with it, unless somebody wrote their own.
  const contact = () => ['电话', '邮箱'].map((name) => app.field(name).value);
  const pick = async (more) => {
    reply = { places: [place('塔', more)], naver: false };
    await app.type('搜索地点', '塔');
    await app.click('搜索');
    await until(() => app.doc.querySelector('.found button'));
    app.doc.querySelector('.found button').click();
    await until(() => !app.doc.querySelector('.found'));
  };
  await pick({ phone: '1-000-000', email: 'one@example.com' });
  assert.deepEqual(contact(), ['1-000-000', 'one@example.com']);
  await pick({ phone: '2-000-000' });
  assert.deepEqual(contact(), ['2-000-000', '']);
  await app.type('电话', '3-000-000');
  await pick({ phone: '4-000-000', email: 'four@example.com' });
  assert.deepEqual(contact(), ['3-000-000', 'four@example.com']);
  assert.match(app.doc.querySelector('.outcome').textContent, /保留了原来的电话/);
  await app.click('改用“4-000-000”');
  await until(() => contact()[0] === '4-000-000' && !app.button('改用“4-000-000”'));
  // What TREK would not take is said beside the field, and nothing is saved.
  const saved = world.db.prepare('SELECT COUNT(*) AS count FROM candidates');
  for (const [name, bad, said] of [['邮箱', 'four@example', /name@example.com/], ['电话', '1'.repeat(51), /最多 50/]]) {
    const { count } = saved.get();
    const good = app.field(name).value;
    await app.type(name, bad);
    await app.click('添加');
    const field = () => app.field(name);
    await until(() => said.test(field().closest('.field').textContent) && field().getAttribute('aria-invalid') === 'true', name);
    assert.equal(saved.get().count, count);
    await app.type(name, good);
  }
  await app.click('添加');
  await until(() => !app.doc.querySelector('dialog'));
});

test('a place the trip already has can be linked', async (t) => {
  const world = await setup(t);
  const trip = world.trips[TRIP];
  const spot = { lat: 43.06, lng: 141.35 };
  const own = { ...spot, phone: '011-000-0000', email: 'inn@example.com', check_in: '15:00' };
  const { candidateId } = await withCandidate(world, STAY, own);
  const place = (id, more) => ({ id, trip_id: TRIP, name: '山见旅馆', address: null, ...spot, ...more });
  const full = { address: 'X', website: 'https://x.example/', phone: '1', email: 'x@example.com', notes: 'Mine', category_id: 1 };
  trip.places = [place(7), place(8, { name: '山见旅馆（本店）', ...full })];
  const app = await open(t, world, OWNER);
  const dialog = () => app.doc.querySelector('dialog');
  // Each place that is offered, as it reads, and the button that links it.
  const offers = () => [...dialog().querySelectorAll('.linkable li')].map((node) => node.textContent);
  const link = async (at, does) => {
    dialog().querySelectorAll('.linkable button')[at].click();
    await until(() => offers()[at].endsWith(does));
  };
  const choose = async () => {
    await app.click('选定');
    await until(() => dialog()?.querySelector('.linkable'));
  };
  // Goes on to the question, reads it, and comes back.
  const told = async () => {
    const { textContent } = await app.ask();
    await app.click('取消', app.asks());
    await until(() => !app.asks());
    return textContent;
  };
  await app.click('查看 山见旅馆 的详情');
  await choose();
  assert.deepEqual(offers(), ['山见旅馆位置相同已关联', '山见旅馆（本店）X · 位置相同关联']);
  assert.match(await told(), /已关联“山见旅馆”，会更新这个地点的信息。只补上空着的内容，已有的不会改动。.*只更新地点加入并创建预订/);
  // Taken off, then another one: never two at once.
  await link(0, '关联');
  await until(() => !dialog().querySelector('.linkable [aria-pressed=true]'));
  assert.match(await told(), /没有已关联的地点，将添加新的地点。.*只加地点加入并创建预订/);
  await link(0, '已关联');
  await link(1, '已关联');
  assert.deepEqual(offers().map((text) => text.endsWith('已关联')), [false, true]);
  // Somebody deletes it before it is used: that is said, and what is still there can be chosen.
  trip.places.pop();
  await app.add('加入并创建预订');
  await until(() => dialog().textContent.includes('关联的地点已不在行程里，请重新确认。') && offers().length === 1 && !app.asks());
  assert.deepEqual([trip.places.length, trip.accommodations.length, offers()], [1, 0, ['山见旅馆位置相同已关联']]);
  await app.add('加入并创建预订', false);
  await until(() => app.notices()[0] === '山见旅馆 已加入行程');
  assert.deepEqual([trip.places.length, trip.places[0].phone, trip.accommodations[0].place_id], [1, '011-000-0000', 7]);
  // Once more without a link: a new place is added, and the one that was there stays.
  trip.accommodations.length = 0;
  app.event('accommodation:deleted');
  await app.click('查看 山见旅馆 的详情');
  await app.click('继续加入');
  await until(() => dialog()?.querySelector('.linkable'));
  assert.match(offers()[0], /已关联$/);
  await link(0, '关联');
  await app.add('加入并创建预订', false);
  await until(() => !dialog());
  assert.deepEqual([trip.places.map(({ id }) => id), trip.accommodations[0].place_id, app.errors], [[7, 8], 8, []]);
  // Then the first is used after all, and the stay goes along. What was made for nothing is said.
  world.fault = null;
  assert.equal(world.db.prepare('UPDATE trip_writes SET done_at = NULL WHERE candidate_id = ?').run(candidateId).changes, 1);
  app.event('place:updated');
  await app.click('查看 山见旅馆 的详情');
  await app.click('继续加入');
  await until(() => dialog()?.querySelector('.linkable'));
  await app.click('继续加入', dialog());
  await until(() => /会继续用上次新建的“山见旅馆”，不会再新建一个。/.test(app.asks()?.textContent));
  await app.click('取消', app.asks());
  await until(() => !app.asks());
  await link(0, '已关联');
  await app.add('加入并创建预订');
  await until(() => app.notices().some((text) => text.includes('上次新建的地点“山见旅馆”还在行程里')));
  assert.deepEqual(trip.accommodations.map(({ place_id }) => place_id), [7]);
});

test('what is short shares a line, whoever made it up', () => {
  const kinds = { n: 'number', s: 'stars', d: 'date', t: 'text', b: 'bool', g: 'tags' };
  for (const [types, expected, words = {}] of [
    ['tnt', 'tnt'],
    ['nnnn', 'nnn n'],
    ['ttt', 'tt t'],
    ['sng', 'sn g'],
    ['bbbbbn', 'bbbbb n'],
    ['bnb', 'b n b'],
    ['tnt', 't nt', { 0: 'x'.repeat(25) }],
    ['tnt', 't nt', { 0: '一二三四五六七八九十甲乙丙' }],
    ['nn', 'n n', { name: 0 }],
    // On a line of its own, and on lines somebody made, which take anything and stay apart from those beside them.
    ['nnn', 'n n n', { lines: { 1: 'whole' } }],
    ['ngggg', 'ng gg g', { lines: { 0: 'x', 1: 'x', 2: 'y', 3: 'y' } }],
    ['bbbb', 'bb bb', { lines: { 0: 'x', 1: 'x' } }],
    ['ttttt', 'ttttt', { lines: { 0: 'x', 1: 'x', 2: 'x', 3: 'x', 4: 'x' } }],
  ]) {
    const criteria = [...types].map((letter, id) => ({
      id,
      type: kinds[letter],
      label: id === words.name ? 'A name of more than 24 letters' : '面积',
      line: words.lines?.[id] ?? 'auto',
    }));
    const runs = logic.runsOf(criteria, [{ values: words }]);
    assert.equal(runs.map((run) => run.criteria.map(({ id }) => types[id]).join('')).join(' '), expected, types);
  }
  assert.deepEqual(logic.halvesOf(['', '', '', '16 m²', null, '2–17', '很长很长很长的话', '']), [1, 2, 1, 2, undefined, undefined, undefined, undefined]);
});

test('a line is made of neighbours, whatever is moved', () => {
  // Criteria as `a b=b c=b d!`: b and c share a line, d has the whole one, and a is left to its type. Tags never share one by themselves.
  const read = (text) => text.split(' ').map((one) => {
    const [key, sign, word] = one;
    return { key, label: key, type: key < 'x' ? 'tags' : 'number', line: sign === '=' ? word : sign ? 'whole' : 'auto' };
  });
  const write = (rows) => rows.map(({ key, line }) => key + ({ auto: '', whole: '!' }[line] ?? `=${line}`)).join(' ');
  const { placed, joined, apart, widened, removed } = logic;
  for (const [before, change, after] of [
    // Sorted in the list: between two of a line it is on that line, away from its own it is not.
    ['a b c', (rows) => placed(rows, 'a', 2), 'b c a'],
    ['a! b=b c=b', (rows) => placed(rows, 'a', 1), 'b=b a=b c=b'],
    ['a! b=b c=b', (rows) => placed(rows, 'a', 2), 'b=b c=b a!'],
    ['a=a b=a c=a d', (rows) => placed(rows, 'a', 3), 'b=b c=b d a'],
    ['a=a b=a c=a d', (rows) => placed(rows, 'a', 2), 'b=b c=b a=b d'],
    ['a=a b=a c', (rows) => placed(rows, 'b', 2), 'a c b'],
    // Put on a line, which may be one that is there, and leaves one that was.
    ['a b! c', (rows) => joined(rows, 'c', ['b'], 0), 'a c=c b=c'],
    ['a=a b=a c=c d=c', (rows) => joined(rows, 'a', ['c', 'd'], 1), 'b c=c a=c d=c'],
    ['a=a b=a c', (rows) => joined(rows, 'b', ['a'], 0), 'b=b a=b c'],
    ['a=a b=a c=a d', (rows) => joined(rows, 'a', ['d'], 1), 'b=b c=b d=d a=d'],
    // Taken off one. Numbers would find each other again, so there it is said that it has the line.
    ['a=a b=a c=a', (rows) => apart(rows, [], 'b', 0), 'b a=a c=a'],
    ['a! b', (rows) => apart(rows, [], 'a', 1), 'b a!'],
    ['x y z', (rows) => apart(rows, [], 'y', 2), 'x z y!'],
    // From the menu: from the middle it goes below, from an end it stays.
    ['a=a b=a c=a d', (rows) => widened(rows, 'b', 'auto'), 'a=a c=a b d'],
    ['a=a b=a c=a d', (rows) => widened(rows, 'a', 'whole'), 'a! b=b c=b d'],
    ['a=a b=a c', (rows) => widened(rows, 'b', 'whole'), 'a b! c'],
    ['a=a b=a c', (rows) => removed(rows, 'a'), 'b c'],
    ['a=a b=a c=a', (rows) => removed(rows, 'b'), 'a=a c=a'],
  ])
    assert.equal(write(change(read(before))), after, `${before}: ${change}`);
});

test('the sources that are likely come first, and fit', () => {
  const { matching, offered, regionOf, searchable, sourceKey } = logic;
  logic.setLocale('zh');
  const own = { lat: null, lng: null, words: '' };
  const [tokyo, beijing] = [{ lat: 35.68, lng: 139.77 }, { lat: 39.91, lng: 116.4 }];
  // Landmarks on both sides of what the outlines tell apart.
  for (const [what, lat, lng, region] of [
    ['Tokyo', 35.68, 139.77, 'JP'], ['Sapporo', 43.06, 141.35, 'JP'], ['Naha', 26.21, 127.68, 'JP'], ['Fukuoka', 33.59, 130.4, 'JP'],
    ['Tsushima', 34.2, 129.29, 'JP'], ['Seoul', 37.57, 126.98, 'KR'], ['Busan', 35.18, 129.08, 'KR'], ['Jeju', 33.5, 126.53, 'KR'],
    ['Beijing', 39.91, 116.4, 'CN'], ['Shanghai', 31.23, 121.47, 'CN'], ['Shenzhen', 22.54, 114.06, 'CN'], ['Sanya', 18.25, 109.51, 'CN'], ['Lhasa', 29.65, 91.12, 'CN'], ['Kashgar', 39.47, 75.99, 'CN'],
    ['Dandong', 40.13, 124.38, 'CN'], ['Yanji', 42.89, 129.51, 'CN'], ['Kunming', 25.04, 102.71, 'CN'], ['Lijiang', 26.87, 100.23, 'CN'], ['Urumqi', 43.83, 87.62, 'CN'], ['Hekou', 22.53, 103.96, 'CN'],
    ['Xiamen', 24.48, 118.09, 'CN'], ['Quanzhou', 24.87, 118.68, 'CN'], ['Fuzhou', 26.07, 119.3, 'CN'], ['Zhuhai', 22.27, 113.57, 'CN'], ['Yonaguni', 24.45, 123, 'JP'],
    ['Hong Kong, China', 22.28, 114.16, 'CN-HK'], ['Sheung Shui, Hong Kong, China', 22.5, 114.13, 'CN-HK'], ['Tai O, Hong Kong, China', 22.25, 113.86, 'CN-HK'], ['Taipei, Taiwan, China', 25.03, 121.56, 'CN-TW'], ['Kaohsiung, Taiwan, China', 22.62, 120.3, 'CN-TW'], ['Hualien, Taiwan, China', 23.99, 121.6, 'CN-TW'], ['Penghu, Taiwan, China', 23.57, 119.57, 'CN-TW'], ['Kinmen, China', 24.43, 118.32, 'CN-TW'],
    ['Macao, China', 22.19, 113.54], ['Lao Cai', 22.48, 103.97], ['Manila', 14.6, 120.98], ['Hanoi', 21.03, 105.85], ['Kathmandu', 27.71, 85.32], ['Ulaanbaatar', 47.92, 106.92], ['Vladivostok', 43.12, 131.89], ['Paris', 48.86, 2.35],
  ])
    assert.equal(regionOf({ lat, lng, words: '' }, [], 'JPY'), region, what);
  for (const [point, others, currency, region] of [
    [own, [], 'JPY', 'JP'],
    [own, [], 'EUR', undefined],
    [own, [], 'TWD', undefined],
    [own, [], 'HKD', undefined],
    [own, [own, beijing], 'JPY', 'CN'],
    [{ ...own, words: 'ほてる' }, [beijing], 'CNY', 'JP'],
    [{ ...own, words: '호텔' }, [beijing], 'CNY', 'KR'],
    [{ ...own, ...tokyo }, [beijing], 'CNY', 'JP'],
  ])
    assert.equal(regionOf(point, others, currency), region);

  const asked = (from) => ({ link: null, used: [], type: 'hotel', ...from });
  const read = (from) => offered(asked(from)).reduce((all, { id, head }) => ({ ...all, [head]: [...(all[head] ?? []), id] }), {});
  const [link, before, local, abroad] = ['来自链接', '这个对比用过', '当地平台', '跨国平台'];
  const [stays, meals] = [['Booking.com', 'Agoda', 'Trip.com', 'Google 地图', 'Tripadvisor', 'Airbnb', 'Klook', 'Expedia', 'Hotels.com', 'Vrbo'], ['Google 地图', 'Tripadvisor', 'OpenTable', 'TheFork']];
  for (const [from, expected] of [
    [{}, { [abroad]: stays }],
    [{ region: 'JP' }, { [local]: ['Jalan', '乐天旅游', '一休.com', 'Yahoo!トラベル', 'JTB'], [abroad]: stays.slice(0, 5) }],
    [{ region: 'KR' }, { [local]: ['NAVER', 'NOL', '여기어때', 'MyRealTrip'], [abroad]: stays.slice(0, 6) }],
    [{ region: 'CN' }, { [local]: ['携程旅行', '美团', '大众点评', '飞猪旅行', '去哪儿旅行'], [abroad]: stays.slice(0, 5) }],
    [{ region: 'CN-TW' }, { [local]: ['易遊網', '雄獅旅遊', 'AsiaYo'], [abroad]: stays.slice(0, 7) }],
    [{ region: 'CN-HK' }, { [local]: ['永安旅遊'], [abroad]: stays.slice(0, 9) }],
    [{ type: 'parking' }, { [abroad]: ['Google 地图'] }],
    [{ type: 'event' }, { [abroad]: ['Booking.com', 'Agoda', 'Trip.com', 'Google 地图', 'Tripadvisor', 'Airbnb', 'GetYourGuide', 'Klook', 'Viator', 'KKday'] }],
    [{ type: 'restaurant' }, { [abroad]: meals }],
    [{ type: 'restaurant', region: 'JP' }, { [local]: ['Tabelog', '一休.com', 'Hot Pepper', '楽天ぐるなび', 'TableCheck'], [abroad]: meals }],
    [{ type: 'restaurant', region: 'KR' }, { [local]: ['NAVER', 'CatchTable', 'Tabling', 'DiningCode'], [abroad]: meals }],
    [{ type: 'restaurant', region: 'CN' }, { [local]: ['美团', '大众点评', '高德地图'], [abroad]: meals }],
    [{ type: 'restaurant', region: 'CN-TW' }, { [local]: ['EZTABLE', 'inline', '愛食記'], [abroad]: meals }],
    [{ type: 'restaurant', region: 'CN-HK' }, { [local]: ['OpenRice'], [abroad]: meals }],
    // Each once, however it was written; what the link and people say is there whatever the type.
    [{ type: 'restaurant', region: 'CN', link: 'https://www.agoda.com/a', used: ['agoda', '朋友', 'Dianping'] }, { [link]: ['Agoda'], [before]: ['朋友', 'Dianping'], [local]: ['美团', '高德地图'], [abroad]: meals }],
    [{ region: 'JP', link: 'https://example.com/a', used: ['a', 'b', 'c', 'd', 'e', 'f'] }, { [link]: ['example.com'], [before]: ['a', 'b', 'c', 'd', 'e'], [local]: ['Jalan', '乐天旅游'], [abroad]: ['Booking.com', 'Agoda'] }],
  ])
    assert.deepEqual(read(from), expected);

  // Typing goes through all of them, whatever the type and the region, and lists what fits first.
  const all = searchable(asked({ type: 'restaurant', region: 'JP', used: ['朋友'] }));
  assert.deepEqual([all.length, all.slice(0, 2).map(({ id }) => id), all.at(-1).id], [PLATFORMS.length + 1, ['Tabelog', '一休.com'], '朋友']);
  for (const [typed, ...found] of [
    ['stayz', 'Vrbo'], ['dish cult', 'ResDiary'], ['dish reservation', 'DISH Reservation'], ['ぐるなび', '楽天ぐるなび'], ['gurunavi', '楽天ぐるなび'], ['楽天', '楽天ぐるなび', '乐天旅游'],
    ['rakuten travel', '乐天旅游'], ['yahoo', 'Yahoo!トラベル', 'PayPayグルメ'], ['캐치', 'CatchTable'], ['易游', '易遊網'], ['開飯', 'OpenRice'], ['tock', 'Resy'], ['zomato', 'District'], ['decolar', 'Despegar'], ['วงใน', 'Wongnai'], ['рестоклуб', 'Restoclub'], ['المسافر', 'Almosafer'], ['米其林', '米其林指南'],
  ])
    assert.deepEqual(matching(all, typed).map(({ id }) => id), found, typed);
  assert.deepEqual(
    ['楽天トラベル', '携程', 'jalan.net', 'zh.airbnb.com', 'opentable.jp', 'hotpepper.jp', 'google.com', ' My blog '].map(sourceKey),
    ['rakuten-travel', 'ctrip', 'jalan', 'airbnb', 'opentable', 'hotpepper', 'google.com', 'my blog'],
  );
});

test('what was typed is told apart from what can be saved', () => {
  logic.setLocale('zh');
  const [hotel, other] = ['hotel', 'other'].map((id) => BOOKING_TYPES.find((type) => type.id === id));
  const paid = { amount: '100', currency: 'JPY', tax: 'unknown', source: '', from: '', to: '', guests: '', rooms: '' };
  for (const [type, typed, parts, booking = hotel] of [
    ['money', {}],
    ['money', { amount: '' }],
    ['money', { amount: '-1' }, ['amount']],
    ['money', { amount: '1,50' }, ['amount']],
    ['money', { amount: '99,999,999,999' }, ['amount']],
    ['money', { guests: '0' }, ['guests']],
    ['money', { guests: '1.5', rooms: '100' }, ['guests', 'rooms']],
    ['money', { from: '2027-04-02', to: '2027-04-02' }, ['to']],
    ['money', { from: '2027-04-02', to: '2027-04-02' }, undefined, other],
    ['money', { from: '2027-04-02', to: '2027-04-01' }, ['to'], other],
    ['rating', { score: '6', max: '5', count: '', source: '' }, ['score']],
    ['rating', { score: '4', max: '', count: '', source: '' }, ['max']],
    ['rating', { score: '4', max: '5', count: '1.5', source: '' }, ['count']],
    ['number', { value: '2000000000' }, ['value']],
    ['number', { value: '' }],
    ['link', { value: 'https://trek.test/a' }],
    ['link', { value: 'https://' }, ['value']],
    ['link', { value: `https://trek.test/${'a'.repeat(2000)}` }, ['value']],
  ])
    assert.deepEqual(logic.problemOf({ type }, type === 'money' ? { ...paid, ...typed } : typed, booking)?.parts, parts, `${type} ${JSON.stringify(typed).slice(0, 90)}`);
});

test('a rating is a score and what it is out of', () => {
  for (const [score, max, count, source, problem, tone] of [
    ['8', '10', '', '', undefined, 'high'],
    ['2.4', '3', '1,204', 'Jalan', undefined, 'high'],
    ['7.99', '10', '', '', undefined, 'middle'],
    ['3', '5', '', '', undefined, 'middle'],
    ['59', '100', '', '', undefined, 'low'],
    ['0', '5', '', '', undefined, 'low'],
    ['', '', '', '', undefined],
    ['4', '', '', '', '请填写满分'],
    ['', '5', '', '', '请填写得分'],
    ['', '', '', 'Jalan', '请填写得分'],
    ['5.1', '5', '', '', '得分不能超过满分'],
    ['0', '0', '', '', '满分须大于 0，最多 1000'],
    ['1', '1001', '', '', '满分须大于 0，最多 1000'],
    ['-1', '5', '', '', '请填写数字'],
    ['好', '5', '', '', '请填写数字'],
    ['4', '5', '1.5', '', '评价条数应为整数'],
  ]) {
    logic.setLocale('zh');
    const typed = { score, max, count, source };
    assert.equal(logic.problemOf({ type: 'rating' }, typed)?.text, problem, JSON.stringify(typed));
    if (!tone) continue;
    const ring = renderToStaticMarkup(logic.RatingRing({ value: logic.valueOf({ type: 'rating' }, typed), best: null }));
    assert.equal(/data-tone="(\w+)"/.exec(ring)[1], tone, `${score}/${max}`);
  }
  // The site a link has named is no rating yet, and nobody's mistake.
  const named = { score: '', max: '', count: '', source: 'Jalan' };
  assert.deepEqual([logic.problemOf({ type: 'rating' }, named, undefined, true), logic.valueOf({ type: 'rating' }, named)], [undefined, null]);
});

test('a price reads as a total or per person', async (t) => {
  const { world, ids } = await scored(t, { 甲: 9, 乙: 8 }, null);
  const { id, criteria } = (await world.get(OWNER, 'state')).comparison;
  for (const [name, more] of Object.entries({ 甲: {}, 乙: { guests: null } }))
    await world.post(OWNER, 'save-candidate', { comparison_id: id, id: ids[name], values: { [criteria[0].id]: { ...PRICE, ...more } } });
  const app = await open(t, world, OWNER);
  const card = (name) => [...app.doc.querySelectorAll('.card')].find((node) => node.querySelector('strong').textContent === name);
  const cost = (name, part = '.cost') => card(name)?.querySelector(part)?.textContent ?? '';
  await until(() => cost('甲').includes('54,400'));
  await app.click('人均');
  await until(() => /27,200\s*每人/.test(cost('甲')));
  assert.deepEqual([cost('乙').trim(), cost('乙', '.note')], ['JP¥54,400', '人数未填，无法换算']);
  await app.click('总额');
  await until(() => cost('甲').includes('54,400'));
  // A phone has the switch in a comparison too, over the prices, and no picture there to say it on: it stands with the price.
  const change = (more) =>
    world.post(OWNER, 'save-candidate', {
      ...{ comparison_id: id, id: ids.乙 },
      values: { [criteria[0].id]: { ...PRICE, amount: 60000, ...more } },
    });
  await change({ guests: null });
  const phone = await open(t, world, OWNER, { formFactor: 'phone' });
  await until(() => phone.button('选择 甲'));
  await phone.compare('甲', '乙');
  const prices = () => phone.doc.querySelector(`.groups [aria-label="${logic.criterionName(criteria[0])}"]`)?.textContent ?? '';
  await phone.click('人均');
  await until(() => /27,200\s*每人/.test(prices()) && /60,000\s*人数未填，无法换算/.test(prices()));
  await phone.click('总额');
  await change();
  phone.event(`plugin:${manifest.id}:changed`);
  await until(() => /54,400\s*最低/.test(prices()));
  const own = { basis: 'person' };
  const price = { amount: 100, guests: null };
  for (const [wanted, guests, times, basis] of [[null, 4, 1, 'person'], ['total', 4, 4, 'total'], ['total', null, 1, 'person']])
    assert.deepEqual(logic.priced(own, price, wanted, guests), { times, basis, people: guests });
});

test('nothing to compare yet, seen without edit rights', async (t) => {
  const world = await setup(t);
  world.trips[TRIP].canEditPlaces = false;
  const app = await open(t, world, FRIEND);
  await until(() => app.text().includes('这次旅行还没有对比'));
  assert.equal(app.doc.querySelector('button'), null);
});

for (const formFactor of ['desktop', 'phone'])
  test(`the space around an open card leads back on a ${formFactor}`, async (t) => {
    const { app, stored } = await scored(t, { 甲: 8, 乙: 6 }, OWNER, { formFactor });
    const stage = () => app.doc.querySelector('.stage');
    // Presses at one place and lets go at another; the browser sends the click to what holds both.
    const tap = (from, to = from, moved = 0) => {
      const fire = (kind, target, x) => app.pointer(kind, target, [x, 5], 'touch');
      fire('pointerdown', from, 5);
      fire('pointerup', to, 5 + moved);
      fire('click', from === to ? from : stage(), 5 + moved);
    };
    const details = async () => {
      if (app.view() === 'overview') await app.click('查看 甲 的详情');
      await until(() => app.view() === 'details');
    };
    const card = () => app.doc.querySelector('.card[data-shape=open]');
    await details();
    app.drag('甲', [7]);
    const field = await until(() => app.field('甲 的打分理由'));
    const settled = async (what) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(app.view(), 'details', what);
    };
    tap(stage(), stage(), 60);
    await settled('a swipe');
    tap(card().querySelector('.leaf'), stage());
    await settled('words selected past the edge of the card');
    tap(card().querySelector('.facts-side'));
    await settled('the card itself');
    app.window.getSelection().selectAllChildren(card().querySelector('.info strong'));
    tap(stage());
    await settled('with words selected');
    assert.ok(app.window.getSelection().isCollapsed, 'the words are let go');
    await app.click('在地图中打开');
    tap(stage());
    await until(() => !app.doc.querySelector('.menu'));
    await settled('a menu is put away first');

    // A reason that TREK refuses to save is still there the next time.
    const { route } = app.world;
    app.world.route = async (user, method, path, input) =>
      path === '/opinion' ? { error: 'failed', status: 500 } : route(user, method, path, input);
    await app.type('甲 的打分理由', '离车站近');
    field.focus();
    tap(stage());
    await until(() => app.view() === 'overview' && app.notices().length);
    app.world.route = route;
    await details();
    assert.equal((await until(() => app.field('甲 的打分理由'))).value, '离车站近');
    app.field('甲 的打分理由').focus();
    tap(stage());
    await until(() => app.view() === 'overview');
    const mine = async () => (await stored())[0].opinions.find(({ user_id }) => user_id === OWNER)?.comment;
    for (let tries = 0; tries < 100 && (await mine()) !== '离车站近'; tries += 1)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(await mine(), '离车站近');

    // The same around archived candidates, and where there are none.
    const archive = async (count) => {
      await app.click(`打开归档，${count} 个候选`);
      await until(() => app.view() === 'archive');
    };
    await archive(0);
    assert.match(app.text(), /还没有归档的候选/);
    tap(stage(), stage(), 60);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(app.view(), 'archive', 'a swipe');
    tap(app.doc.querySelector('.nothing'));
    await until(() => app.view() === 'overview');
    app.button('查看 乙 的详情').focus();
    app.press('a');
    await until(() => app.cards('grid') === '甲');
    await app.click('打开归档，1 个候选');
    await app.click('恢复');
    await app.click('返回总览');
    await until(() => app.cards('grid') === '甲乙');
    // Around compared candidates, but not on what is written about them.
    await app.compare('甲', '乙');
    tap(app.doc.querySelector('[role=cell]') ?? app.doc.querySelector('.groups li'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(app.view(), 'compare');
    tap(stage());
    await until(() => app.view() === 'overview');
    app.press('Escape');
    await until(() => !app.doc.querySelector('.card[data-picked]'));
    app.button('查看 乙 的详情').focus();
    app.press('a');
    await until(() => app.cards('grid') === '甲');
    await archive(1);
    tap(app.doc.querySelector('.card[data-shape=archived] .hit'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(app.view(), 'archive', 'a card');
    tap(stage());
    await until(() => app.view() === 'overview');
    assert.deepEqual(app.errors, []);
  });

test('a finger takes the open card once it has rested on it', async (t) => {
  const { app } = await scored(t, { 甲: 8, 乙: 6 }, OWNER, { formFactor: 'phone' });
  await until(() => app.doc.querySelector('.ledge .sorts'));
  const fire = (kind, at) => app.pointer(kind, app.doc.querySelector('.card[data-shape=open] .hit'), at, 'touch');
  const dragging = () => !!app.doc.querySelector('[data-dragging]');
  const take = async (name) => {
    fire('pointerdown', [200, 200]);
    await until(dragging, `${name} is not lifted`);
    fire('pointermove', [60, 650]);
    fire('pointerup', [60, 650]);
  };
  await app.click('查看 甲 的详情');
  await until(() => app.cards('open') === '甲');
  fire('pointerdown', [200, 200]);
  fire('pointermove', [200, 260]);
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(dragging(), false, 'it turns the stack');
  fire('pointermove', [200, 200]);
  fire('pointerup', [200, 200]);
  assert.equal(app.cards('open'), '甲');
  await take('甲');
  await until(() => app.cards('open') === '乙');
  await take('乙');
  await until(() => app.view() === 'overview');
  assert.equal(app.posted.length, 2);
});

test('the reason belongs to the slider wherever one can score', async (t) => {
  for (const formFactor of ['desktop', 'phone']) {
    const { app } = await scored(t, { 甲: 8, 乙: 6 }, OWNER, { formFactor });
    const check = async (where) => {
      if (!app.field('甲 的打分理由')) app.drag('甲', [7]);
      const field = await until(() => app.field('甲 的打分理由'), where);
      const slide = app.slider('甲').parentElement;
      assert.equal(slide.nextElementSibling, field, where);
      const others = [...app.doc.querySelectorAll('.others')].find(
        (node) => slide.compareDocumentPosition(node) & app.window.Node.DOCUMENT_POSITION_FOLLOWING,
      );
      assert.ok(others, `${where}: the others come after it`);
    };
    await app.click('查看 甲 的详情');
    await check(`details, ${formFactor}`);
    await app.click('返回总览');
    await app.compare('甲', '乙');
    await check(`comparison, ${formFactor}`);
  }
});

const listing = (title, more = {}) => ({
  ...{ id: title, title, type: 'hotel', date_from: null, date_to: null, filed_at: null, filed_by: null, travelers: null, candidates: [] },
  ...more,
});
test('what is searched for and filtered is told from one list', () => {
  const { setLocale, passes, NO_FILTER, isOn, filterText, search, findable, recent, datesOf } = logic;
  setLocale('zh');
  const all = [
    listing('河边', { date_from: '2027-04-02', date_to: '2027-04-04', candidates: ['白桦庄', '灯笼小馆'] }),
    listing('晚餐', { travelers: [2, 7], type: 'restaurant', date_from: '2027-04-04', candidates: ['小食堂'] }),
    listing('小演出', { type: 'event', date_to: '2027-11-01' }),
    listing('备选', { type: 'event' }),
    listing('旧小屋', { date_from: '2027-04-03', filed_at: '2027-01-01' }),
  ];
  for (const [filter, found] of [
    [{}, '河边 晚餐 小演出 备选 旧小屋'],
    [{ from: '2027-04-04', to: '2027-04-04' }, '河边 晚餐'],
    [{ from: '2027-04-05', to: '2027-12-01' }, '小演出'],
    // With one end only, it is that day.
    [{ to: '2027-04-03' }, '河边 旧小屋'],
    [{ undated: true }, '备选'],
    [{ from: '2027-04-02', to: '2027-04-02', undated: true }, '河边 备选'],
    [{ types: ['event', 'restaurant'] }, '晚餐 小演出 备选'],
    [{ types: ['event'], undated: true }, '备选'],
    [{ from: '2028-01-01', to: '2028-01-01' }, ''],
  ]) {
    const whole = { ...NO_FILTER, ...filter };
    assert.equal(all.filter((one) => passes(whole, one)).map(({ title }) => title).join(' '), found, JSON.stringify(filter));
    assert.equal(isOn(whole), Object.keys(filter).length > 0);
  }
  const wanted = { from: '2027-04-04', to: '2027-04-04', types: ['event', 'hotel'], undated: true };
  assert.equal(filterText(wanted), '住宿、活动 · 4月4日 · 没有日期');
  assert.deepEqual([datesOf(all[1]), datesOf(all[2]), datesOf(all[3])], ['4月4日', '11月1日', null]);
  const list = findable(all, [{ id: 1, name: '小安' }, { id: 2, name: '宁' }]);
  for (const [typed, found] of [
    ['小', '小演出 河边（灯笼小馆） 晚餐（小食堂） 旧小屋'],
    ['４月3日', '河边 旧小屋'],
    ['2027-04-04', '河边 晚餐'],
    ['4/4', '河边 晚餐'],
    ['1月', ''],
    ['11月', '小演出'],
    ['住宿 白桦', '河边（白桦庄）'],
    ['HOTEL', '河边 旧小屋'],
    ['没有', ''],
    // By whom it is for, unless that is everyone.
    ['宁', '晚餐（宁）'],
    ['宁 食堂', '晚餐（小食堂 宁）'],
  ])
    assert.equal(
      search(list, typed).map(({ title, hit, who }) => title + (hit || who ? `（${[hit, who].filter(Boolean).join(' ')}）` : '')).join(' '),
      found,
      typed,
    );
  // The newest first, after those opened last; the archived ones at the end, and the open one after the rest of its kind.
  assert.equal(recent(list, ['晚餐', '河边'], '晚餐').map(({ title }) => title).join(' '), '河边 备选 小演出 晚餐 旧小屋');
});

// A trip with these comparisons, each of two candidates: `['晚餐', 'restaurant', '2027-04-02']`.
async function shelved(t, list, { user = OWNER, readOnly = false, ...look } = {}) {
  const world = await setup(t);
  const ids = {};
  for (const [title, type, from = null, to = null] of list) {
    const comparison = { title, type, date_from: from, date_to: to, guests: null, rooms: null, criteria: [] };
    ids[title] = (await world.post(OWNER, 'save-comparison', comparison)).id;
    for (const name of ['甲', '乙']) await world.post(OWNER, 'save-candidate', { comparison_id: ids[title], name: `${title}${name}` });
  }
  if (readOnly) world.trips[TRIP].canEditPlaces = false;
  const app = await open(t, world, user, look);
  await until(() => app.doc.querySelector('.strip-tabs, .deck-button'));
  const refresh = () => app.event(`plugin:${manifest.id}:changed`);
  const listed = async () => (await world.get(OWNER, 'state')).comparisons;
  // On a phone they are all behind the button with the name of the open one.
  const unfold = async () => {
    await until(() => !app.doc.querySelector('.leaving'));
    if (look.formFactor === 'phone' && !app.doc.querySelector('.deck')) (await until(() => app.doc.querySelector('.deck-button'))).click();
  };
  const shows = async (wanted) => {
    await unfold();
    await until(() => app.shelf() === wanted).catch(() => assert.equal(app.shelf(), wanted));
  };
  return { world, app, ids, refresh, listed, shows, unfold };
}
const FOUR = [
  ['住处', 'hotel', '2027-04-02', '2027-04-04'],
  ['晚餐', 'restaurant', '2027-04-02'],
  ['演出', 'event', '2027-04-03'],
  ['备选', 'event'],
];
const fileShow = async (app, shows) => {
  await app.click('演出');
  await shows('住处 晚餐 [演出] 备选');
  await app.click('编辑对比');
  await app.click('归档对比');
  await shows('住处 晚餐 [备选]');
  await until(() => !app.doc.querySelector('dialog'));
};

for (const formFactor of ['desktop', 'phone'])
  test(`the comparisons are searched and filtered on a ${formFactor}`, async (t) => {
    const phone = formFactor === 'phone';
    const session = new Map();
    const { world, app, ids, shows, refresh, unfold } = await shelved(t, FOUR, { formFactor, session });
    const options = () => [...app.doc.querySelectorAll('.spot [role=option]')].map((node) => node.textContent);
    const seek = async (text) => {
      await unfold();
      if (!app.doc.querySelector('.spot')) await app.click('搜索对比');
      await app.type('搜索', text);
    };
    await shows('住处 晚餐 演出 [备选]');
    if (!phone) {
      // One stop for all of them: the arrows only point, and leave the cards alone.
      const tabs = [...app.doc.querySelectorAll('[role=tab]')];
      assert.deepEqual(tabs.map(({ tabIndex }) => tabIndex), [-1, -1, -1, 0]);
      tabs[3].focus();
      for (const [key, at] of [['ArrowRight', 0], ['ArrowLeft', 3], ['Home', 0], ['End', 3], ['ArrowLeft', 2]]) {
        app.press(key);
        assert.equal(app.doc.activeElement, tabs[at], key);
      }
      await shows('住处 晚餐 演出 [备选]');
      assert.equal(app.doc.querySelector('[role=tabpanel]').ariaLabel, '备选');
      assert.equal(app.doc.querySelector('[role=tabpanel]').id, tabs[3].getAttribute('aria-controls'));
    }
    // It starts where one types, and Enter opens what is marked.
    await app.click('搜索对比');
    await until(() => app.doc.activeElement === app.field('搜索'));
    assert.equal(options().join(), '演出4月3日,晚餐4月2日,住处4/2 – 4/4,备选');
    await seek('晚餐乙');
    await until(() => options().join() === '晚餐候选：晚餐乙4月2日');
    app.press('Enter');
    await shows('住处 [晚餐] 演出 备选');
    await seek('什么都不是');
    await until(() => app.doc.querySelector('.spot .none'));
    app.press('Escape');
    await until(() => !app.doc.querySelector('.spot'), 'at once, not after emptying the field');
    await seek(' ');
    await until(() => options()[0] === '备选', 'the one that was open before comes first');
    app.press('ArrowDown');
    await until(() => app.doc.querySelector('.spot [data-at]').textContent.startsWith('演出'));
    app.press('Enter');
    await shows('住处 晚餐 [演出] 备选');

    // A filter holds at once, and opens the first that passes when the open one does not.
    const filter = async () => {
      await unfold();
      await app.click([...app.doc.querySelectorAll('button')].map((node) => node.ariaLabel).find((label) => /^筛选/.test(label)));
    };
    const only = async (label) => (await until(() => app.field(label))).click();
    const shut = async () => (phone ? app.click('关闭', app.doc.querySelector('.sifts')) : app.press('Escape'));
    await filter();
    await only('住宿');
    await shows('[住处]');
    await only('餐厅');
    await shows('[住处] 晚餐');
    await only('没有日期的对比');
    await until(() => app.text().includes('没有符合筛选的对比'));
    await shows('');
    await only('住宿');
    await only('餐厅');
    await shows('[备选]');
    await only('没有日期的对比');
    await shows('住处 晚餐 演出 [备选]');
    if (phone) await app.type('从', '2027-04-03');
    else await app.click('2027年4月3日');
    await shows('[住处] 演出');
    assert.ok(app.button('筛选：4月3日'));
    if (phone) await app.type('从', '2027-04-02');
    else await app.click('2027年4月2日');
    if (phone) await app.type('到', '2027-04-03');
    await shows('[住处] 晚餐 演出');
    await shut();
    await until(() => !app.doc.querySelector('.sift'));

    // It is kept while signed in, and what others change does not take the open one away.
    const again = await open(t, world, OWNER, { formFactor, session });
    if (phone) await until(() => again.doc.querySelector('.deck-button b[data-on]')).then((node) => node.parentElement.click());
    await until(() => again.shelf() === '[住处] 晚餐 演出');
    const { comparison } = await world.get(OWNER, 'state', { id: ids.住处 });
    await world.post(FRIEND, 'save-comparison', { ...comparison, date_from: '2027-04-04', date_to: '2027-04-05', criteria: [] });
    const later = { id: ids.演出, title: '演出', type: 'event', date_from: '2027-04-05', date_to: null, criteria: [] };
    await world.post(FRIEND, 'save-comparison', { ...comparison, ...later });
    refresh();
    await shows('[住处] 晚餐');
    // Whatever is asked for can be seen, so then the filter goes.
    await seek('备选');
    await until(() => options().join() === '备选');
    app.press('Enter');
    await shows('住处 晚餐 演出 [备选]');
    await until(() => app.notices()[0] === '已取消筛选，以便显示“备选”');
    assert.ok(app.button('筛选对比'));
    assert.deepEqual([app.errors, again.errors], [[], []]);
  });

test('a phone keeps all comparisons behind one button', async (t) => {
  for (const calm of [true, false]) {
    const seen = new Set(['住处', '晚餐']);
    const sees = (node) => seen.has(node.querySelector('strong').textContent);
    const { world, app, ids, refresh, shows, unfold } = await shelved(t, FOUR, { formFactor: 'phone', sees, calm });
    const thumbs = [];
    const { route } = world;
    world.route = (user, method, path, input) => {
      if (path === '/thumbs') thumbs.push(input.query.ids);
      return route(user, method, path, input);
    };
    const button = () => app.doc.querySelector('.deck-button');
    const gone = () => until(() => !app.doc.querySelector('.deck'), 'It did not close');
    for (const title of ['住处', '演出']) {
      const { comparison } = await world.get(OWNER, 'state', { id: ids[title] });
      await world.picture(OWNER, comparison.candidates[1].id, { text: title });
    }
    refresh();
    await until(() => button().ariaLabel === '备选，4 个对比');
    await unfold();
    // Only what is about to be seen asks for its picture.
    await until(() => app.doc.querySelector('.deck .cover img'));
    assert.deepEqual([thumbs.length, thumbs[0].split(',').length, app.doc.querySelectorAll('.deck .cover img').length], [1, 1, 1]);
    assert.equal(app.doc.activeElement.textContent, '备选', 'where one is, is where one starts');
    app.press('Escape');
    if (!calm) await until(() => app.doc.querySelector('.deck.leaving:not([data-there])'), 'It takes the taps until the page is there');
    await gone();
    // Closed and opened again half way, it stays.
    await unfold();
    await app.click('完成');
    await until(() => app.doc.querySelector('.deck.leaving'));
    button().click();
    await until(() => !app.doc.querySelector('.deck.leaving'));
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.ok(app.doc.querySelector('.deck'));
    // What was tapped last is what opens.
    const cards = () => [...app.doc.querySelectorAll('.deck li')];
    const card = (title) => cards().find((node) => node.textContent.startsWith(title)).querySelector('button');
    card('住处').click();
    card('晚餐').click();
    await gone();
    assert.equal(button().ariaLabel, '晚餐，4 个对比');
    assert.equal(app.doc.querySelector('.flight, [data-away]'), null);
    // The archive is the other half, and shows itself where the open one is in it.
    await world.post(FRIEND, 'archive-comparison', { id: ids.晚餐 });
    refresh();
    await until(() => button().ariaLabel === '晚餐，3 个对比');
    await shows('[晚餐]');
    assert.ok(app.button('筛选对比'));
    await app.click('恢复对比“晚餐”');
    await until(() => app.doc.querySelector('.deck .notice').textContent.startsWith('已恢复对比“晚餐”。'));
    await shows('住处 [晚餐] 演出 备选');
    assert.equal(app.doc.querySelectorAll('.deck > .foot .segmented .icon').length, 2);
    // Looking through the archive changes nothing about the page below.
    await app.click('已归档', app.doc.querySelector('.deck'));
    await until(() => app.doc.querySelector('.deck').textContent.includes('还没有归档的对比'));
    await app.click('完成');
    await gone();
    assert.equal(button().ariaLabel, '晚餐，4 个对比');
    await unfold();
    // A new one opens, and is no longer hidden behind the others.
    await app.click('新建对比', app.doc.querySelector('.deck'));
    await app.click('住宿', app.doc.querySelector('.menu'));
    await app.type('名称', '山上');
    await app.click('新建', app.doc.querySelector('dialog:not(.deck)'));
    await gone();
    await until(() => button().ariaLabel === '山上，5 个对比');
    assert.deepEqual(app.errors, []);
  }
});

test('a page grows from its card to the window', () => {
  const card = { x: 12, y: 80, w: 195, h: 220 };
  for (const [at, transform, clipPath, page] of [
    [0, 'translate(12px, 80px) scale(0.5)', 'inset(0 0 calc(100% - 440px) 0 round 32px)', 0],
    [0.5, 'translate(6px, 40px) scale(0.75)', 'inset(0 0 calc(100% - 540px) 0 round 10.666666666666666px)', 1],
    [1, 'translate(0px, 0px) scale(1)', 'inset(0 0 calc(100% - 640px) 0 round 0px)', 1],
  ])
    assert.deepEqual(logic.pose(card, { w: 390, h: 640 }, 16, at), { transform, clipPath, tall: 640, page });
  // On a phone on its side the card is higher than the window once it is as wide.
  assert.equal(logic.pose(card, { w: 780, h: 300 }, 16, 0).tall, 880);
});

test('the filter opens at the month it is here', async (t) => {
  const { TZ } = process.env;
  process.env.TZ = 'Asia/Shanghai';
  t.after(() => (TZ === undefined ? delete process.env.TZ : (process.env.TZ = TZ)));
  const { world, app, refresh } = await shelved(t, [['演出', 'event'], ['备选', 'event']]);
  world.trips[TRIP].data.start_date = null;
  const { Date: Real } = app.window;
  // Half past seven in the morning of the first of May.
  app.window.Date = class extends Real {
    constructor(...args) {
      super(...(args.length ? args : ['2027-04-30T23:30:00Z']));
    }
  };
  refresh();
  await until(async () => !(await world.get(OWNER, 'state')).trip.start);
  await new Promise((resolve) => setTimeout(resolve, 400));
  await app.click('筛选对比');
  await until(() => app.doc.querySelector('.calendar'));
  assert.match(app.doc.querySelector('.calendar').textContent, /2027年5月/);
});

test('a member without edit rights can only look', async (t) => {
  const { world, app, ids, shows, refresh } = await shelved(t, FOUR, { user: FRIEND, readOnly: true });
  await shows('住处 晚餐 演出 [备选]');
  await world.post(OWNER, 'archive-comparison', { id: ids.晚餐 });
  refresh();
  await shows('住处 演出 [备选]');
  await until(() => app.notices()[0] === '安已归档“晚餐”');
  assert.deepEqual(['新建对比', '编辑对比', '恢复'].filter((name) => app.button(name)), []);
  assert.ok(app.button('搜索对比') && app.button('筛选对比'));
  await app.click('已归档的对比');
  await shows('[晚餐]');
  await until(() => app.text().includes('这个对比已归档'));
  assert.equal(app.button('恢复对比'), undefined);
  await app.click('已归档的对比');
  await shows('住处 演出 [备选]');
  const small = await open(t, world, FRIEND, { formFactor: 'phone' });
  (await until(() => small.doc.querySelector('.deck-button'))).click();
  await until(() => small.shelf() === '住处 演出 [备选]');
  await small.click('已归档');
  await until(() => small.shelf() === '晚餐');
  assert.deepEqual(['新建对比', '恢复对比“晚餐”'].filter((name) => small.button(name)), []);
});

test('the archive is the other half of the comparisons', async (t) => {
  const { world, app, ids, shows, refresh } = await shelved(t, FOUR);
  const archive = () => app.button('已归档的对比');
  const nothing = async (text) => {
    await until(() => app.doc.querySelector('.start h2')?.textContent === text);
    assert.equal(app.doc.querySelector('.tabs > p').textContent, text);
  };
  await app.click('晚餐');
  await shows('住处 [晚餐] 演出 备选');
  // With nothing in it that is said, and there are two ways back.
  for (const back of ['已归档的对比', '返回对比']) {
    await app.click('已归档的对比');
    await nothing('还没有归档的对比');
    assert.equal(archive().ariaPressed, 'true');
    await app.click(back);
    await shows('住处 [晚餐] 演出 备选');
  }
  // It opens at what was archived last, and leaves at what was open before.
  for (const title of ['住处', '演出']) {
    await world.post(OWNER, 'archive-comparison', { id: ids[title] });
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  refresh();
  await shows('[晚餐] 备选');
  await app.click('已归档的对比');
  await shows('[演出] 住处');
  assert.ok(app.doc.querySelector('.tabs .half') && app.doc.querySelector('[role=tablist]').ariaLabel === '已归档的对比');
  await app.click('已归档的对比');
  await shows('[晚餐] 备选');
  // The filter holds on both sides.
  await app.click('已归档的对比');
  await shows('[演出] 住处');
  await app.click('筛选对比');
  (await until(() => app.field('住宿'))).click();
  await shows('[住处]');
  app.press('Escape');
  await app.click('已归档的对比');
  await nothing('没有符合筛选的对比');
  await app.click('已归档的对比');
  await shows('[住处]');
  await app.click('取消筛选');
  await shows('演出 [住处]');
  // What is searched for shows itself in the half that it is in.
  for (const [typed, wanted] of [['晚餐', '[晚餐] 备选'], ['演出', '[演出] 住处']]) {
    await app.click('搜索对比');
    await until(() => app.doc.querySelector('.spot input'));
    await app.type('搜索', typed);
    await until(() => app.doc.querySelectorAll('.spot [role=option]').length === 1);
    app.press('Enter');
    await shows(wanted);
  }
  // Deleted by somebody else while it is open, it leaves whoever looks among those that are left.
  await world.post(OWNER, 'delete-comparison', { id: ids.演出 });
  refresh();
  await shows('晚餐 [备选]');
  assert.deepEqual(app.errors, []);
});

test('tabs that do not fit are reached by wheel, by dragging and by arrows', async (t) => {
  const { app, shows } = await shelved(t, FOUR);
  const { window } = app.doc.defaultView;
  const box = app.doc.querySelector('.strip-tabs');
  // jsdom lays nothing out: 400px are seen of 1000.
  Object.defineProperties(box, { clientWidth: { value: 400 }, scrollWidth: { value: 1000 } });
  box.style.overflowX = 'auto';
  box.scrollBy = ({ left }) => {
    box.scrollLeft = Math.max(0, Math.min(600, box.scrollLeft + left));
    box.dispatchEvent(new window.Event('scroll'));
  };
  const wheel = (deltaY, more = {}) => {
    const event = new window.WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true, ...more });
    box.firstChild.dispatchEvent(event);
    return [box.scrollLeft, event.defaultPrevented];
  };
  assert.deepEqual([wheel(-100), wheel(100), wheel(700)], [[0, false], [100, true], [600, true]]);
  for (const [deltaY, more] of [[100], [20, { deltaX: 50 }], [-50, { ctrlKey: true }]])
    assert.deepEqual(wheel(deltaY, more), [600, false], 'left to the browser');
  const arrows = () => ['before', 'after'].filter((side) => app.doc.querySelector(`.strip-step.${side}`)).join();
  await until(() => arrows() === 'before');
  app.doc.querySelector('.strip-step.before').click();
  await until(() => arrows() === 'before,after' && box.scrollLeft === 320);
  // Dragged, it opens nothing; let go where it was pressed, it does.
  const tab = [...box.children].find((one) => one.textContent === '晚餐');
  const drag = (path) => {
    const moves = path.map((x) => ['pointermove', x, 1]);
    for (const [type, clientX, buttons] of [['pointerdown', 200, 1], ...moves, ['pointerup', path.at(-1), 0]]) {
      const event = new window.MouseEvent(type, { clientX, buttons, bubbles: true });
      Object.assign(event, { pointerType: 'mouse', pointerId: 1 });
      tab.dispatchEvent(event);
    }
    tab.click();
  };
  drag([190, 150]);
  assert.equal(box.scrollLeft, 370);
  await shows('住处 晚餐 演出 [备选]');
  drag([203]);
  assert.equal(box.scrollLeft, 370);
  await shows('住处 [晚餐] 演出 备选');
  // The one that was open keeps its width until the mouse has left the tabs.
  const whole = () => [...box.querySelectorAll('[data-whole]')].map((one) => one.textContent).join();
  assert.equal(whole(), '晚餐');
  const over = (type, relatedTarget) => {
    const event = new window.MouseEvent(type, { bubbles: true, relatedTarget });
    tab.dispatchEvent(Object.assign(event, { pointerType: 'mouse' }));
  };
  over('pointerover', app.doc.body);
  box.firstChild.click();
  await shows('[住处] 晚餐 演出 备选');
  assert.equal(whole(), '住处,晚餐');
  over('pointerout', app.doc.body);
  await until(() => whole() === '住处');
  assert.deepEqual(app.errors, []);
});

test('a comparison is archived, taken back and restored', async (t) => {
  const { world, app, ids, shows, refresh, listed } = await shelved(t, FOUR);
  const names = async () => (await listed()).filter(({ filed_at: at }) => at).map(({ title }) => title).join();
  const settings = async (name) => {
    await app.click('编辑对比');
    await app.click(name, await until(() => app.doc.querySelector('dialog')));
  };
  await app.click('演出');
  await shows('住处 晚餐 [演出] 备选');
  // What was entered is asked about first.
  await app.click('编辑对比');
  await app.type('名称', '别的');
  app.asked.refuse = true;
  await app.click('归档对比');
  await until(() => app.asked.length === 1);
  assert.equal(await names(), '');
  app.asked.refuse = false;
  await app.click('归档对比');
  await shows('住处 晚餐 [备选]');
  assert.deepEqual([app.notices()[0], await names()], ['已归档“演出”撤销', '演出']);
  const undo = async () => {
    await until(() => !app.doc.querySelector('dialog'));
    app.press('z', {}, app.doc.body);
  };
  await undo();
  await shows('住处 晚餐 [演出] 备选');
  assert.equal(await names(), '');

  // A step with a candidate and one with a comparison are taken back in their order.
  await until(() => app.cards('grid') === '演出甲演出乙');
  app.button('查看 演出甲 的详情').focus();
  app.press('a');
  await until(() => app.cards('grid') === '演出乙' && app.posted.length === 3);
  await world.post(FRIEND, 'archive-comparison', { id: ids.住处 });
  refresh();
  await until(() => app.notices()[0] === '宁已归档“住处”恢复');
  await shows('晚餐 [演出] 备选');
  await app.click('恢复', app.doc.querySelector('.notice'));
  await shows('住处 晚餐 [演出] 备选');
  app.press('z', {}, app.doc.body);
  await shows('晚餐 [演出] 备选');
  app.press('z', {}, app.doc.body);
  await until(() => app.cards('grid') === '演出甲演出乙');

  // Somebody else archives the open one: it stays, says so, and can be restored from there.
  app.press('1', {}, app.doc.body);
  await until(() => app.view() === 'overview');
  await world.post(FRIEND, 'archive-comparison', { id: ids.演出 });
  refresh();
  await until(() => /这个对比已归档（宁，/.test(app.text()));
  await shows('晚餐 备选');
  assert.equal(app.cards('grid'), '演出甲演出乙');
  // Archiving what is archived already is said as it was.
  await app.click('恢复对比');
  await shows('晚餐 [演出] 备选');
  await app.click('编辑对比');
  await until(() => app.button('归档对比'));
  await world.post(FRIEND, 'archive-comparison', { id: ids.演出 });
  await app.click('归档对比');
  await until(() => app.notices()[0] === '宁已先归档“演出”恢复');
  await shows('晚餐 [备选]');

  // With all of them put away there is a way to a new one, and one to the archive.
  await settings('归档对比');
  await shows('[晚餐]');
  await settings('归档对比');
  await until(() => app.text().includes('所有对比都已归档'));
  assert.ok(app.button('新建对比') && app.doc.querySelector('.types'));
  await app.click('打开归档');
  await shows('[晚餐] 备选 演出 住处');
  await app.click('备选');
  await shows('晚餐 [备选] 演出 住处');
  await app.click('恢复对比');
  await shows('[备选]');
  assert.deepEqual(app.errors, []);
});

test('a notice takes back its own step', async (t) => {
  const { world, app, ids, shows, refresh, listed } = await shelved(t, FOUR);
  const { route } = world;
  const filed = async () => (await listed()).filter(({ filed_at: at }) => at).map(({ title }) => title).join();
  const away = () => {
    const gone = world.db.prepare('SELECT name FROM candidates WHERE archived_at IS NOT NULL ORDER BY name').all();
    return gone.map(({ name }) => name).join();
  };
  const archive = async (name) => {
    await until(() => app.button(`查看 ${name} 的详情`));
    app.button(`查看 ${name} 的详情`).focus();
    app.press('a');
    await until(() => app.notices()[0] === `已归档“${name}”撤销` && away().includes(name));
  };
  await fileShow(app, shows);
  // Another comparison is open by now, and a whole one was archived before.
  await archive('备选甲');
  await app.click('住处');
  await shows('[住处] 晚餐 备选');
  await app.click('撤销', app.doc.querySelector('.notice'));
  await until(() => app.notices()[0] === '已撤销：“备选甲”' && !away());
  assert.equal(await filed(), '演出');
  // So does the offer to restore what somebody else archived.
  await app.click('备选');
  await until(() => app.cards('grid') === '备选甲备选乙');
  const { id } = (await world.get(FRIEND, 'state', { id: ids.备选 })).comparison.candidates[1];
  await world.post(FRIEND, 'archive', { ids: [id] });
  refresh();
  await until(() => app.notices()[0] === '宁已归档“备选乙”恢复');
  await app.click('住处');
  await shows('[住处] 晚餐 备选');
  await app.click('恢复', app.doc.querySelector('.notice'));
  await until(() => /^已恢复“备选乙”/.test(app.notices()[0]) && !away());
  // Somebody else was first, which is known only once another one is open.
  let answer;
  world.route = async (...args) => {
    if (args[2] !== '/archive' || answer) return route(...args);
    await new Promise((resolve) => (answer = resolve));
    await route(FRIEND, ...args.slice(1));
    return route(...args);
  };
  app.button('查看 住处甲 的详情').focus();
  app.press('a');
  await until(() => answer);
  await app.click('备选');
  await shows('住处 晚餐 [备选]');
  answer();
  await until(() => app.notices()[0] === '宁已归档“住处甲”恢复');
  assert.deepEqual(app.errors, []);
});

test('a comparison is restored once however often it is asked for', async (t) => {
  const { world, app, shows } = await shelved(t, FOUR);
  const asked = (path) => world.paths.filter((one) => one === path).length;
  const { route } = world;
  world.paths = [];
  let answer;
  let refuse = true;
  world.route = async (...args) => {
    world.paths.push(args[2]);
    if (args[2] !== '/restore-comparison') return route(...args);
    await new Promise((resolve) => (answer = resolve));
    return refuse ? { error: 'failed', status: 500 } : route(...args);
  };
  const undo = () => app.press('z', {}, app.doc.body);
  await fileShow(app, shows);
  for (const [refused, times, shelf] of [[true, 1, '住处 晚餐 [备选]'], [false, 2, '住处 晚餐 [演出] 备选']]) {
    refuse = refused;
    answer = null;
    undo();
    undo();
    await until(() => answer);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(asked('/restore-comparison'), times);
    answer();
    // A refused one can be tried again.
    if (refused) await until(() => app.notices()[0] === '操作未完成，请重试。');
    await shows(shelf);
  }
  // Restored from where it is open, it does not call back whoever has left it since.
  await fileShow(app, shows);
  await app.click('已归档的对比');
  await shows('[演出]');
  await until(() => app.cards('grid') === '演出甲演出乙');
  answer = null;
  await app.click('恢复对比');
  await until(() => answer);
  await app.click('已归档的对比');
  await shows('住处 晚餐 [备选]');
  answer();
  await shows('住处 晚餐 演出 [备选]');
  assert.deepEqual(app.errors, []);
});

for (const [what, again] of [
  ['when asked', (app) => app.click('重试')],
  ['after a change', async (app) => app.event(`plugin:${manifest.id}:changed`)],
])
  test(`a first load that failed resumes ${what}`, async (t) => {
    const { world, ids } = await shelved(t, FOUR);
    await world.post(OWNER, 'archive-comparison', { id: ids.演出 });
    const session = new Map([['opened', [ids.演出]], ['filter', { types: ['event'] }]]);
    const { route } = world;
    world.route = async () => ({ error: 'failed', status: 500 });
    const app = await open(t, world, OWNER, { session });
    await until(() => app.button('重试'));
    world.route = route;
    await again(app);
    await until(() => app.shelf() === '[演出]');
    assert.equal(app.button('已归档的对比').ariaPressed, 'true');
    assert.ok(app.button('筛选：活动') ?? app.doc.querySelector('[data-on]'));
    assert.deepEqual(app.errors, []);
  });

test('another comparison ends the show of the last one', async (t) => {
  const { app, ids, shows, listed } = await shelved(t, FOUR, { calm: false });
  await app.click('演出');
  await app.click('查看 演出甲 的详情');
  await app.click('选定');
  await app.add('只加地点');
  await until(() => app.doc.querySelector('[data-show]'));
  await app.click('晚餐');
  await shows('住处 [晚餐] 备选');
  await until(() => app.notices()[0] === '已归档“演出”撤销');
  assert.deepEqual([(await listed()).find(({ id }) => id === ids.演出).filed_at !== null, app.errors], [true, []]);
});

test('choosing one puts the comparison away, and only then', async (t) => {
  const { world, app, ids, shows, listed } = await shelved(t, FOUR);
  const trip = world.trips[TRIP];
  const choose = async (title, name) => {
    await app.click(title);
    await app.click(`查看 ${title}${name} 的详情`);
    await app.click('选定');
    await app.ask();
  };
  const filed = async () => (await listed()).filter(({ filed_at: at }) => at).map(({ title }) => title).join();
  const { route } = world;
  let refused = 1;
  world.route = (user, method, path, input) =>
    path === '/archive-comparison' && refused-- > 0 ? { error: 'failed', status: 500 } : route(user, method, path, input);
  await shows('住处 晚餐 演出 [备选]');
  await choose('演出', '甲');
  assert.equal(app.field('加入行程后，把这个对比归档').checked, true);
  await app.click('只加地点');
  // Added, not archived: only the second half is tried again.
  await until(() => /^演出甲 已加入行程，但对比“演出”没有归档：操作未完成，请重试。再试归档$/.test(app.notices()[0]));
  assert.deepEqual([trip.places.length, await filed()], [1, '']);
  await app.click('再试归档');
  await shows('住处 晚餐 [备选]');
  assert.deepEqual([trip.places.length, await filed()], [1, '演出']);
  await app.click('撤销');
  await shows('住处 晚餐 [演出] 备选');
  assert.deepEqual([app.notices()[0], trip.places.length, await filed()], ['已恢复对比“演出”。“演出甲”仍在行程里。', 1, '']);
  // With one in the trip already there may be more to come, so it is not ticked.
  await choose('演出', '乙');
  assert.equal(app.field('加入行程后，把这个对比归档').checked, false);
  await app.click('只加地点');
  await until(() => app.notices()[0] === '演出乙 已加入行程');
  assert.equal(await filed(), '');
  // What is not added is not archived either.
  await choose('晚餐', '甲');
  await world.post(FRIEND, 'archive', { ids: [(await world.get(OWNER, 'state', { id: ids.晚餐 })).comparison.candidates[0].id] });
  await app.click('只加地点');
  await until(() => app.text().includes('请先恢复'));
  assert.deepEqual([trip.places.length, await filed()], [2, '']);
  assert.deepEqual(app.errors, []);
});

test('an archived comparison gives a place, which is no choice', async (t) => {
  const { world, app, ids, shows, refresh } = await shelved(t, FOUR);
  const trip = world.trips[TRIP];
  const warned = () => [...app.doc.querySelectorAll('.warnings li')].map((node) => node.textContent);
  const answers = () => [...app.asks().querySelectorAll('footer button')].map((node) => node.textContent);
  const card = (name) => [...app.doc.querySelectorAll('.card')].find((node) => node.querySelector('strong').textContent === name);
  const chip = (name) => card(name).querySelector('.rise > .chip')?.textContent;
  // Somebody archives it while one is about to be chosen: that is said, and it goes on by the rules of an archived one.
  await app.click('演出');
  await app.click('查看 演出甲 的详情');
  await app.click('选定');
  await app.ask();
  await world.post(FRIEND, 'archive-comparison', { id: ids.演出 });
  await app.click('加入并创建预订');
  await until(() => answers().length === 2 && app.asks().textContent.includes('“演出”已经归档，但是您仍然可以把它添加为旅行地点。'));
  assert.deepEqual([answers(), trip.places.length], [['取消', '添加地点'], 0]);
  assert.doesNotMatch(app.asks().textContent, /预订？|把这个对比归档/);
  await app.click('添加地点', app.asks());
  await until(() => app.notices()[0] === '演出甲 已添加为旅行地点');
  assert.deepEqual([trip.places.length, trip.reservations, trip.days.flatMap(({ assignments }) => assignments)], [1, [], []]);
  await until(() => !app.doc.querySelector('dialog'));
  // It was archived without a choice, and adding a place is none either.
  await app.click('返回总览');
  await until(() => chip('演出甲') === '已添加地点');
  await app.click('查看 演出乙 的详情');
  await app.click('添加地点');
  await until(() => warned().length);
  assert.deepEqual(warned(), ['“演出”已经归档，但是您仍然可以把它添加为旅行地点。']);
  assert.equal(app.doc.querySelectorAll('dialog').length, 1, 'with no place to link, one window says it all');
  await app.click('取消');
  // Restored, it can be chosen after all, and only then another one is told that it has been decided.
  await app.click('恢复对比');
  await shows('住处 晚餐 [演出] 备选');
  await app.click('返回总览');
  await app.click('查看 演出甲 的详情');
  await app.click('选定');
  await app.add('只加地点', false);
  await until(() => app.notices()[0] === '演出甲 已加入行程');
  assert.equal(trip.places.length, 1);
  await world.post(FRIEND, 'archive-comparison', { id: ids.演出 });
  refresh();
  // Now it stands out, and has no need of a tag.
  await until(() => app.doc.querySelector('[data-lead] strong')?.textContent === '演出甲');
  assert.equal(chip('演出甲'), undefined);
  await app.click('查看 演出乙 的详情');
  await app.click('添加地点');
  await until(() => warned()[0] === '“演出”已经选定，但是您仍然可以把它添加为旅行地点。');
  assert.ok(app.asks());
  await app.click('取消');
  await until(() => !app.doc.querySelector('dialog'));
  // With one to link, that comes first, and what was said there is not said again.
  trip.places.push({ id: 90, name: '演出乙', address: null, lat: null, lng: null, website: null });
  await app.click('添加地点');
  await until(() => app.doc.querySelector('.linkable'));
  await app.click('添加地点', app.doc.querySelector('dialog'));
  await until(() => app.asks());
  assert.deepEqual([warned().length, app.asks().querySelector('.warnings')], [1, null]);
  assert.deepEqual(app.errors, []);
});

test('the days of a booking are asked for only where nobody knows them', async (t) => {
  const { world, app } = await shelved(t, [['住处', 'hotel', '2027-04-02'], ['备选', 'event']]);
  const trip = world.trips[TRIP];
  const choose = async (name) => {
    await app.click(`查看 ${name} 的详情`);
    await app.click('选定');
    return app.ask();
  };
  await choose('备选甲');
  await app.type('预订在哪一天', '103');
  await app.add('加入并创建预订', false);
  await until(() => trip.reservations.length === 1 && !app.doc.querySelector('dialog'));
  assert.deepEqual([trip.reservations[0].day_id, trip.reservations[0].reservation_time], [103, '2027-04-03']);
  await app.click('住处');
  // The first is known, and the second has to come after it. None of this stands in the way of the place alone.
  await choose('住处甲');
  assert.equal(app.field('入住').value, '102');
  assert.doesNotMatch(app.asks().textContent, /住宿日期一并写入/);
  for (const day of [null, '102']) {
    if (day) await app.type('退房', day);
    await app.click('加入并创建预订');
    await until(() => app.asks().textContent.includes(day ? '须晚于入住日' : '请选择退房日'));
  }
  await app.type('退房', '104');
  await app.add('加入并创建预订', false);
  await until(() => trip.accommodations.length === 1 && !app.doc.querySelector('dialog'));
  await choose('住处乙');
  await app.add('只加地点', false);
  await until(() => trip.places.length === 3);
  assert.deepEqual(trip.accommodations.map(({ start_day_id, end_day_id }) => [start_day_id, end_day_id]), [[102, 104]]);
  assert.deepEqual(app.errors, []);
});

test('a member who may not book is only asked about the place', async (t) => {
  const { world, app, refresh } = await shelved(t, FOUR.slice(1), { user: FRIEND, locale: 'en' });
  world.trips[TRIP].can = { reservation_edit: false };
  const [{ id }] = (await world.get(OWNER, 'state')).comparison.candidates;
  await world.post(OWNER, 'save-candidate', { id, lat: 43.06, lng: 141.35 });
  for (const user of [OWNER, FRIEND]) await world.post(user, 'opinion', { candidate_id: id, score: 8 });
  refresh();
  await until(() => /Avg 8/.test(app.text()));
  await app.click('View details of 备选甲');
  await app.click('Choose');
  // With nothing to know about it, there is only this one window.
  const { textContent } = await until(app.asks);
  assert.equal(app.doc.querySelectorAll('dialog').length, 1);
  assert.doesNotMatch(textContent, /booking/);
  await app.files(false, 'Archive this comparison afterwards');
  await app.click('Add place', app.asks());
  await until(() => app.notices()[0] === '备选甲 was added to the trip');
  assert.deepEqual([world.trips[TRIP].places.length, app.errors], [1, []]);
});
