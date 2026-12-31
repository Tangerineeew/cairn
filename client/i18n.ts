import { createElement, Fragment, type ReactNode } from 'react';

// TREK's own codes, from shared/src/i18n/languages.ts of 5.3.1: `br` is Brazilian Portuguese and `gr` is Greek.
export const LOCALES = ['en', 'zh', 'zh-TW', 'de', 'es', 'fr', 'hu', 'nl', 'br', 'cs', 'pl', 'ru', 'it', 'ar', 'he',
  'et', 'sk', 'tr', 'az', 'id', 'ja', 'ko', 'th', 'uk', 'gr', 'sv', 'vi', 'ca'] as const;
export type Locale = (typeof LOCALES)[number];
type Messages = Record<string, string>;

let locale: Locale = 'en';
let messages: Messages = {};

export function localeOf(wanted = ''): Locale {
  const [code, ...rest] = wanted.toLowerCase().split(/[-_]/);
  if (code === 'zh') return rest.some((part) => ['tw', 'hk', 'mo', 'hant'].includes(part)) ? 'zh-TW' : 'zh';
  const known = { pt: 'br', el: 'gr' }[code] ?? code;
  return LOCALES.find((one) => one === known) ?? 'en';
}
export function setLocale(wanted: string | undefined, translated: Messages = {}) {
  locale = localeOf(wanted);
  messages = translated;
}
const TAGS: Partial<Record<Locale, string>> = { zh: 'zh-CN', br: 'pt-BR', gr: 'el' };
export const tagOf = (one: Locale) => TAGS[one] ?? one;
const tag = () => tagOf(locale);
export const language = tag;

// Only what this language needs is loaded: `locales/<code>.js` puts it into `cairnMessages`. A classic script, as the frame
// has no origin and may neither fetch nor import. Without it everything reads in English, or for Traditional Chinese in Simplified.
const loaded = new Map<Locale, Promise<Messages>>();
export function loadMessages(wanted: string | undefined): Promise<Messages> {
  const code = localeOf(wanted);
  if (code === 'en' || code === 'zh') return Promise.resolve({});
  const load = () =>
    new Promise<Messages>((resolve) => {
      const script = document.createElement('script');
      const done = (found: Messages) => {
        script.remove();
        resolve(found);
      };
      script.onload = () => done(window.cairnMessages?.[code] ?? {});
      script.onerror = () => {
        loaded.delete(code);
        done({});
      };
      script.src = `locales/${code}.js`;
      document.head.append(script);
    });
  if (!loaded.has(code)) loaded.set(code, load());
  return loaded.get(code)!;
}

// Chromium knows Azerbaijani by name only. Its numbers are written as in German, its lists and the names of currencies as in
// Turkish and its dates as in British English, with these words.
const AZ = {
  month: {
    short: 'yan fev mar apr may iyn iyl avq sen okt noy dek'.split(' '),
    long: 'yanvar fevral mart aprel may iyun iyul avqust sentyabr oktyabr noyabr dekabr'.split(' '),
  },
  weekday: {
    short: 'B.E. Ç.A. Ç. C.A. C. Ş. B.'.split(' '),
    long: ['bazar ertəsi', 'çərşənbə axşamı', 'çərşənbə', 'cümə axşamı', 'cümə', 'şənbə', 'bazar'],
  },
};
const BRITISH = { month: 'JanFebMarAprMayJunJulAugSepOctNovDec', weekday: 'MonTueWedThuFriSatSun' };
const numbering = () => (locale === 'az' ? 'de' : tag());
const listing = () => (locale === 'az' ? 'tr' : tag());
function dates(options: Intl.DateTimeFormatOptions, language = tag()) {
  if (language !== 'az') {
    const format = new Intl.DateTimeFormat(language, options);
    return { parts: (at: number | Date) => format.formatToParts(at), range: (from: Date, to: Date) => format.formatRange(from, to) };
  }
  const { weekday } = options;
  const format = new Intl.DateTimeFormat('en-GB', { ...options, ...(weekday && { weekday: weekday === 'long' ? 'long' : 'short' }) });
  const own = <Part extends { type: string; value: string }>(parts: Part[]) =>
    parts.map((part) => {
      if (part.type !== 'month' && part.type !== 'weekday') return part;
      const at = BRITISH[part.type].indexOf(part.value.slice(0, 3)) / 3;
      return { ...part, value: AZ[part.type][options[part.type] === 'long' ? 'long' : 'short'][at] ?? part.value };
    });
  return {
    parts: (at: number | Date) => own(format.formatToParts(at)),
    // Two days of a month stand close together.
    range: (from: Date, to: Date) => written(own(format.formatRangeToParts(from, to))).replace(/^(\d+)\s*–\s*(?=\d+ \D+$)/, '$1–'),
  };
}
const written = (parts: { value: string }[]) => parts.map(({ value }) => value).join('');
const dated = (at: number | Date, options: Intl.DateTimeFormatOptions, language?: string) => written(dates(options, language).parts(at));

export const isRtl = () => document.documentElement.dir === 'rtl';
const RTL = /[\u0590-\u08ff\ufb1d-\ufefc]/;
// So that a name keeps its own direction, and the punctuation around it that of the sentence. Left out where all runs one way.
const reversed = () => locale === 'ar' || locale === 'he';
const isolated = (text: string) => (reversed() || RTL.test(text) ? `\u2068${text}\u2069` : text);

// Without that, for what leaves the interface.
export const bare = (text: string) => text.replace(/[\u200f\u2068\u2069]/g, '');

export type Vars = Record<string, string | number>;
const shown = (value: string | number) => (typeof value === 'number' ? count(value) : isolated(value));
// `{name}`, or `{n, plural, one {# day} other {# days}}` with the plural forms the language has; `#` is the number.
const SLOT = /\{(\w+)(?:, plural,((?: \w+ \{(?:[^{}]|\{\w+\})*\})+))?\}/g;
const FORM = / (\w+) \{((?:[^{}]|\{\w+\})*)\}/g;
const filled = (text: string, vars: Vars, rules: string): string =>
  text.replace(SLOT, (slot, name: string, forms?: string) => {
    if (!(name in vars)) return slot;
    if (!forms) return shown(vars[name]);
    const said = Object.fromEntries([...forms.matchAll(FORM)].map(([, form, words]) => [form, words]));
    const words = said[new Intl.PluralRules(rules).select(Number(vars[name]))] ?? said.other;
    return filled(words.replace('#', () => shown(vars[name])), vars, rules);
  });
function say(key: string, zh: string, en: string, vars?: Vars) {
  const own = messages[key];
  const [text, rules] = locale === 'zh' || (locale === 'zh-TW' && !own) ? [zh, 'zh'] : own ? [own, tag()] : [en, 'en'];
  return vars ? filled(text, vars, rules) : text;
}
// Both languages stand at the call site, so neither can be forgotten. The English is the key of all others, in client/locales.
export const t = (zh: string, en: string, vars?: Vars) => say(en, zh, en, vars);
// For English words that mean something else elsewhere: `use` says which one this is.
export const tFor = (use: string, zh: string, en: string, vars?: Vars) => say(`${en} [${use}]`, zh, en, vars);
// The words around something that is no text, such as a field, in the order the language has them.
export const around = (sentence: string, parts: Record<string, ReactNode>) =>
  createElement(Fragment, null, ...sentence.split(/\{(\w+)\}/).map((part, index) => (index % 2 ? parts[part] : part)));

// `Name` inside an English sentence is `name`. Other languages keep their nouns as they are.
export const inside = (words: string) => (locale === 'en' ? words.toLowerCase() : words);
// What stands between the first two of three, such as `, `, `、` or ` و`.
export function list(items: string[]) {
  const [, between] = new Intl.ListFormat(listing(), { type: 'conjunction' }).formatToParts(['a', 'b', 'c']);
  return items.map(isolated).join(between.value);
}
export const quoted = (name: string) => t('“{name}”', '“{name}”', { name });
// Chinese puts names in quotes right behind each other.
export const quotedList = (names: string[]) => (locale.startsWith('zh') ? names.map(quoted).join('') : list(names.map(quoted)));
export const labelled = (label: string, text: string) => t('{label}：{text}', '{label}: {text}', { label, text });
type Said = (string | false | null | undefined)[];
const said = (all: Said) => all.filter((text) => text) as string[];
const joined = (all: Said, two: (first: string, rest: string) => string) =>
  said(all).reduce((first, rest) => (first ? two(first, rest) : rest), '');
export const clauses = (all: Said) => joined(all, (first, rest) => t('{first}，{rest}', '{first}, {rest}', { first, rest }));
export const statements = (all: Said) => joined(all, (first, rest) => t('{first}；{rest}', '{first}; {rest}', { first, rest }));
// As it stands in a field, to be taken apart again.
export const typedList = (items: string[]) => items.join(locale.startsWith('zh') ? '，' : ', ');
export const stopped = (text: string) => t('{text}。', '{text}.', { text });
// One sentence after another, without a space where the script has none.
export const sentences = (all: Said) => said(all).join(/^(zh|ja)/.test(locale) ? '' : ' ');

export function money(amount: number, currency: string) {
  const parts = new Intl.NumberFormat(numbering(), {
    style: 'currency',
    currency,
    maximumFractionDigits: amount >= 100 || Number.isInteger(amount) ? 0 : 2,
  }).formatToParts(amount);
  // Or `JP¥` would turn into `¥JP` among words that run from the right.
  return parts.map(({ type, value }) => (type === 'currency' ? isolated(value) : value)).join('');
}
export const count = (value: number, digits = 3) =>
  new Intl.NumberFormat(numbering(), { maximumFractionDigits: digits }).format(value);

// Trip days are calendar dates, so they are formatted in UTC to stay on their day everywhere.
const DAY_OF = { month: 'short', day: 'numeric', timeZone: 'UTC' } as const;
export const date = (value: string) => dated(new Date(value), DAY_OF);
export const dateRange = (from: string, to: string) => dates(DAY_OF).range(new Date(from), new Date(to));

// From one time to another. Digits alone would run from the left, unlike the words around them.
export function timeRange(ends: (string | null)[]) {
  const range = ends.filter(Boolean).join(' – ');
  return range && reversed() ? `\u200f${range}` : range;
}

// As it stands in a field, where the year counts.
const WHOLE = { year: 'numeric', ...DAY_OF } as const;
export const fullDate = (value: string) => dated(new Date(value), WHOLE);
// The number of the year alone, as the language counts them.
export const yearName = (value: string) => dates(WHOLE).parts(new Date(value)).find(({ type }) => type === 'year')!.value;
export const monthName = (value: string, year = true) =>
  dated(new Date(value), { month: year ? 'long' : 'short', timeZone: 'UTC', ...(year && { year: 'numeric' }) });
// From Monday on, as the first of 2024 was one.
export const dayName = (at: number, width: 'narrow' | 'short' | 'long' = 'short') =>
  dated(Date.UTC(2024, 0, 1 + at), { weekday: width, timeZone: 'UTC' });
// The days of a week from the one it begins with, which a browser may not know.
export function weekdays() {
  const locale = new Intl.Locale(tag()) as Intl.Locale & { getWeekInfo?: () => { firstDay: number } };
  const first = locale.getWeekInfo?.().firstDay ?? 1;
  return { first, names: Array.from({ length: 7 }, (_, index) => dayName(first - 1 + index, 'narrow')) };
}

// Arabic, Persian and Thai digits as 0 to 9, with the marks that go along with them.
const latin = (text: string) =>
  text
    .normalize('NFKC')
    .replace(/[\u0660-\u0669\u06f0-\u06f9\u0e50-\u0e59]/g, (digit) => String(digit.charCodeAt(0) & 15))
    .replace(/[\u061c\u200e\u200f\u2066-\u2069]/g, '');
// What a number has between its thousands and before its fraction in the language of the interface.
function separators() {
  const parts = new Intl.NumberFormat(numbering(), { numberingSystem: 'latn' }).formatToParts(1234567.8);
  const [group, decimal] = ['group', 'decimal'].map((wanted) => parts.find(({ type }) => type === wanted)!.value);
  return { group, decimal };
}
// What people type. Each gives null for what it cannot make out: `12,50` is no number where the comma is between thousands.
export const asNumber = (text: string) => {
  const { group, decimal } = separators();
  const plain = latin(text).replace(/\s/g, '').replace('\u2212', '-').replaceAll('\u066c', group).replace('\u066b', decimal);
  const grouped = `\\d{1,3}(?:\\${group}\\d{2,3})*\\${group}\\d{3}`;
  const [, sign, whole, fraction = ''] = new RegExp(`^([+-]?)(\\d*|${grouped})(?:\\${decimal}(\\d*))?$`).exec(plain) ?? [];
  return whole || fraction ? Number(`${sign}${whole.replaceAll(group, '')}.${fraction}`) : null;
};
// The other way round, as it stands in a field.
export const typedNumber = (value: number) => String(value).replace('.', separators().decimal);

// Letters with their marks, which Thai has many of. A dot between two of them only shortens the word.
const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}]/gu, '');
const wordsOf = (text: string) => text.toLowerCase().replace(/\.(?=\p{L})/gu, '').split(/[^\p{L}\p{M}]+/u).filter(Boolean);
// Every name of each month, short and long, by itself and as it stands in a date, where Hebrew has a letter in front of it.
// One that several share says nothing: Vietnamese calls them all `thg`, with a number.
const known = new Map<string, string[][]>();
function monthsOf(language: string) {
  if (known.has(language)) return known.get(language)!;
  const names = (month: number) =>
    (['short', 'long'] as const).flatMap((width) =>
      [{ month: width }, { year: 'numeric', month: width, day: 'numeric' } as const].map((format) => {
        const parts = dates({ ...format, timeZone: 'UTC' }, language).parts(Date.UTC(2024, month, 1));
        const name = letters(parts.find(({ type }) => type === 'month')!.value);
        return [name, ...wordsOf(parts.map(({ value }) => value).join('')).filter((word) => word.includes(name))];
      }).flat(),
    );
  const all = Array.from({ length: 12 }, (_, month) => [...new Set(names(month))]);
  const own = all.map((names, month) =>
    names.filter((name) => name.length > 1 && !all.some((other, at) => at !== month && other.includes(name))),
  );
  known.set(language, own);
  return own;
}
// The month a word begins with, by the longest name that fits.
function monthIn(words: string[], language: string) {
  const found = monthsOf(language).flatMap((names, month) =>
    names.filter((name) => words.some((word) => word.startsWith(name))).map((name) => ({ month, length: name.length })),
  );
  return found.sort((a, b) => b.length - a.length)[0]?.month;
}
const DAY = 86_400_000;
export const daysAfter = (value: string, days: number) => new Date(Date.parse(value) + days * DAY).toISOString().slice(0, 10);
// `2027-04-02`, `20270402`, `4/2`, `2 Apr` or `2027年4月2日`, in the order of the interface. Without a year it is the one nearest to `near`.
export function readDate(text: string, near: string): string | null {
  const plain = latin(text).replace(/^\s*(\d{4})(\d\d)(\d\d)\s*$/, '$1-$2-$3');
  const words = wordsOf(plain);
  const named = monthIn(words, tag()) ?? monthIn(words, 'en');
  const numbers = (plain.match(/\d+/g) ?? []).map(Number);
  let order = dates(WHOLE).parts(0).map(({ type }) => type).filter((type) => ['year', 'month', 'day'].includes(type));
  if (numbers[0] > 31) order = ['year', 'month', 'day'];
  if (named !== undefined) order = order.filter((type) => type !== 'month');
  if (numbers.length === order.length - 1) order = order.filter((type) => type !== 'year');
  if (numbers.length !== order.length) return null;
  const part = (type: string) => numbers[order.indexOf(type as (typeof order)[number])];
  let [month, day] = [named === undefined ? part('month') : named + 1, part('day')];
  if (month > 12 && day <= 12) [month, day] = [day, month];
  // Thai is 543 years ahead of ours, and people there type either.
  const ahead = Number(latin(yearName('2000-01-01')).replace(/\D/g, '')) - 2000;
  const on = (year: number) => {
    const at = new Date(Date.UTC(year, month - 1, day));
    return at.getUTCMonth() === month - 1 && at.getUTCDate() === day ? at.toISOString().slice(0, 10) : null;
  };
  const year = part('year');
  if (year !== undefined) {
    if (year >= 100) return on(year > 2400 ? year - ahead : year);
    return on(ahead ? 2500 + year - ahead : 2000 + year);
  }
  const away = (value: string) => Math.abs(Date.parse(value) - Date.parse(near));
  return (
    [-1, 0, 1]
      .flatMap((by) => on(Number(near.slice(0, 4)) + by) ?? [])
      .sort((a, b) => away(a) - away(b))[0] ?? null
  );
}

// `15:30`, `1530`, `9`, `3:30 pm` or `下午3点`.
export function readTime(text: string): string | null {
  const plain = latin(text).toLowerCase();
  const found = /^\D*(\d{1,2})(?:\s*[:.点點时時h]\s*(\d{1,2})?|(\d\d))?\D*$/.exec(plain);
  if (!found) return null;
  const [am, pm] = [3, 15].map((hour) => {
    const parts = dates({ hour: 'numeric', hour12: true, timeZone: 'UTC' }).parts(hour * 3_600_000);
    return letters(parts.find(({ type }) => type === 'dayPeriod')!.value);
  });
  const said = letters(plain);
  const half = /pm|下午|晚/.test(said) || said.includes(pm) ? 12 : /am|上午|早/.test(said) || said.includes(am) ? 0 : null;
  const hour = half === null || Number(found[1]) > 12 ? Number(found[1]) : (Number(found[1]) % 12) + half;
  const minute = Number(found[2] ?? found[3] ?? 0);
  return hour < 24 && minute < 60 ? [hour, minute].map((part) => String(part).padStart(2, '0')).join(':') : null;
}

// Its symbol where it has one of its own, and its name in the language of the interface and in both that people search in.
export function aboutCurrency(code: string) {
  const symbol = new Intl.NumberFormat('en', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' })
    .formatToParts(0)
    .find(({ type }) => type === 'currency')!.value;
  const name = (language: string) => new Intl.DisplayNames(language, { type: 'currency' }).of(code) ?? code;
  return { symbol: symbol === code ? '' : symbol, name: name(listing()), names: `${name('zh-CN')} ${name('en')}` };
}

const dayOf = (at: Date) => dated(at, { month: 'short', day: 'numeric' });

// Trip notes outlive “today”, so they get the plain day.
export const notedOn = (value: string) => dayOf(new Date(value));

export function recordedAt(value: string) {
  const at = new Date(value);
  const now = new Date();
  const time = dated(at, { hour: '2-digit', minute: '2-digit' });
  return at.toDateString() === now.toDateString()
    ? t('记录于今天 {time}', 'recorded today at {time}', { time })
    : t('记录于{date}', 'recorded {date}', { date: dayOf(at) });
}
export const daysSince = (value: string) => Math.floor((Date.now() - Date.parse(value)) / 86_400_000);

// A word as it is compared with others.
export const plain = (text: string) => text.normalize('NFKC').toLowerCase().trim();
