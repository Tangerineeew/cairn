let locale = 'en';

export const setLocale = (next: string | undefined) => {
  locale = next || 'en';
};
const isChinese = () => locale.toLowerCase().startsWith('zh');
// Both languages stand at the call site, so neither can be forgotten.
export const t = (zh: string, en: string) => (isChinese() ? zh : en);
// For the English side: `1 day`, `2 days`.
export const many = (value: number, one: string, others = `${one}s`) => `${count(value)} ${value === 1 ? one : others}`;
export const isRtl = () => document.documentElement.dir === 'rtl';

export const language = () => tag();
const tag = () => (isChinese() ? 'zh-CN' : locale);

export function money(amount: number, currency: string) {
  return new Intl.NumberFormat(tag(), {
    style: 'currency',
    currency,
    maximumFractionDigits: amount >= 100 || Number.isInteger(amount) ? 0 : 2,
  }).format(amount);
}
export const count = (value: number, digits = 3) =>
  new Intl.NumberFormat(tag(), { maximumFractionDigits: digits }).format(value);

// Trip days are calendar dates, so they are formatted in UTC to stay on their day everywhere.
const day = () => new Intl.DateTimeFormat(tag(), { month: 'short', day: 'numeric', timeZone: 'UTC' });
export const date = (value: string) => day().format(new Date(value));
export const dateRange = (from: string, to: string) => day().formatRange(new Date(from), new Date(to));

// As it stands in a field, where the year counts.
const whole = (language: string) =>
  new Intl.DateTimeFormat(language, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
export const fullDate = (value: string) => whole(tag()).format(new Date(value));
export const monthName = (value: string, year = true) =>
  new Intl.DateTimeFormat(tag(), { month: year ? 'long' : 'short', timeZone: 'UTC', ...(year && { year: 'numeric' }) }).format(
    new Date(value),
  );
// From Monday on, as the first of 2024 was one.
export const dayName = (at: number, width: 'narrow' | 'short' | 'long' = 'short') =>
  new Intl.DateTimeFormat(tag(), { weekday: width, timeZone: 'UTC' }).format(Date.UTC(2024, 0, 1 + at));
// The days of a week from the one it begins with, which a browser may not know.
export function weekdays() {
  const locale = new Intl.Locale(tag()) as Intl.Locale & { getWeekInfo?: () => { firstDay: number } };
  const first = locale.getWeekInfo?.().firstDay ?? 1;
  return { first, names: Array.from({ length: 7 }, (_, index) => dayName(first - 1 + index, 'narrow')) };
}

// What a number has between its thousands and before its fraction in the language of the interface.
function separators() {
  const parts = new Intl.NumberFormat(tag(), { numberingSystem: 'latn' }).formatToParts(1234567.8);
  const [group, decimal] = ['group', 'decimal'].map((wanted) => parts.find(({ type }) => type === wanted)!.value);
  return { group, decimal };
}
// What people type. Each gives null for what it cannot make out: `12,50` is no number where the comma is between thousands.
export const asNumber = (text: string) => {
  const { group, decimal } = separators();
  const plain = text.normalize('NFKC').replace(/\s/g, '');
  const grouped = `\\d{1,3}(?:\\${group}\\d{2,3})*\\${group}\\d{3}`;
  const [, sign, whole, fraction = ''] = new RegExp(`^([+-]?)(\\d*|${grouped})(?:\\${decimal}(\\d*))?$`).exec(plain) ?? [];
  return whole || fraction ? Number(`${sign}${whole.replaceAll(group, '')}.${fraction}`) : null;
};
// The other way round, as it stands in a field.
export const typedNumber = (value: number) => String(value).replace('.', separators().decimal);

const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}]/gu, '');
const DAY = 86_400_000;
export const daysAfter = (value: string, days: number) => new Date(Date.parse(value) + days * DAY).toISOString().slice(0, 10);
// `2027-04-02`, `20270402`, `4/2`, `2 Apr` or `2027年4月2日`, in the order of the interface. Without a year it is the one nearest to `near`.
export function readDate(text: string, near: string): string | null {
  const plain = text.normalize('NFKC').replace(/^\s*(\d{4})(\d\d)(\d\d)\s*$/, '$1-$2-$3');
  const words = plain.split(/[^\p{L}]+/u).map(letters).filter((word) => word.length > 2);
  const named = Array.from({ length: 12 }, (_, month) => month).find((month) =>
    [tag(), 'en'].some((language) => {
      const part = whole(language).formatToParts(Date.UTC(2024, month, 1)).find(({ type }) => type === 'month')!;
      const name = letters(part.value);
      return name.length > 2 && words.some((word) => word.startsWith(name));
    }),
  );
  const numbers = (plain.match(/\d+/g) ?? []).map(Number);
  let order = whole(tag()).formatToParts(0).map(({ type }) => type).filter((type) => ['year', 'month', 'day'].includes(type));
  if (numbers[0] > 31) order = ['year', 'month', 'day'];
  if (named !== undefined) order = order.filter((type) => type !== 'month');
  if (numbers.length === order.length - 1) order = order.filter((type) => type !== 'year');
  if (numbers.length !== order.length) return null;
  const part = (type: string) => numbers[order.indexOf(type as (typeof order)[number])];
  let [month, day] = [named === undefined ? part('month') : named + 1, part('day')];
  if (month > 12 && day <= 12) [month, day] = [day, month];
  const on = (year: number) => {
    const at = new Date(Date.UTC(year, month - 1, day));
    return at.getUTCMonth() === month - 1 && at.getUTCDate() === day ? at.toISOString().slice(0, 10) : null;
  };
  const year = part('year');
  if (year !== undefined) return on(year < 100 ? 2000 + year : year);
  const away = (value: string) => Math.abs(Date.parse(value) - Date.parse(near));
  return (
    [-1, 0, 1]
      .flatMap((by) => on(Number(near.slice(0, 4)) + by) ?? [])
      .sort((a, b) => away(a) - away(b))[0] ?? null
  );
}

// `15:30`, `1530`, `9`, `3:30 pm` or `下午3点`.
export function readTime(text: string): string | null {
  const plain = text.normalize('NFKC').toLowerCase();
  const found = /^\D*(\d{1,2})(?:\s*[:.点點时時h]\s*(\d{1,2})?|(\d\d))?\D*$/.exec(plain);
  if (!found) return null;
  const half = /p\.?m|下午|晚/.test(plain) ? 12 : /a\.?m|上午|早/.test(plain) ? 0 : null;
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
  return { symbol: symbol === code ? '' : symbol, name: name(tag()), names: `${name('zh-CN')} ${name('en')}` };
}

const dayOf = (at: Date) => new Intl.DateTimeFormat(tag(), { month: 'short', day: 'numeric' }).format(at);

// Trip notes outlive “today”, so they get the plain day.
export const notedOn = (value: string) => dayOf(new Date(value));

export function moment(value: string) {
  const at = new Date(value);
  const now = new Date();
  const time = new Intl.DateTimeFormat(tag(), { hour: '2-digit', minute: '2-digit' }).format(at);
  if (at.toDateString() === now.toDateString()) return t(`今天 ${time}`, `today ${time}`);
  return dayOf(at);
}
export const daysSince = (value: string) => Math.floor((Date.now() - Date.parse(value)) / 86_400_000);

// A word as it is compared with others.
export const plain = (text: string) => text.normalize('NFKC').toLowerCase().trim();
