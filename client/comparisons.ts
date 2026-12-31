import { BOOKING_TYPES, bookingType, partsOf, type BookingTypeId } from '../shared/booking-types.cjs';
import { said, timesText } from './booking-type';
import { matching } from './ui';
import { date, dateRange, daysAfter, list, monthName, plain, t } from './i18n';
import { going, namesOf } from './travelers';
import type { Candidate, Comparison, ComparisonFields, Filed, Listing, Member } from './api';

type Dated = Pick<ComparisonFields, 'date_from' | 'date_to'>;
// The switcher, the search, the filter and the archive all tell from these which comparisons there are, whether they are archived, and
// when they are for.
export const shelved = <T extends Filed>(all: T[]) => all.filter(({ filed_at: at }) => !at);
export const filed = <T extends Filed>(all: T[]) =>
  all.filter(({ filed_at: at }) => at).sort((a, b) => b.filed_at!.localeCompare(a.filed_at!));
// One looks at either the one half or the other, never at both.
export type Half = 'shelved' | 'filed';
export const HALVES = { shelved, filed };
export const halfOf = ({ filed_at: at }: Filed): Half => (at ? 'filed' : 'shelved');

// The first and the last day. One that has only one of them is for that day.
function spanOf({ date_from: from, date_to: to }: Dated) {
  const [first, last] = [from ?? to, to ?? from];
  return first && last ? ([first, last] as const) : null;
}
export function datesOf(one: Dated) {
  const span = spanOf(one);
  return span && (span[0] === span[1] ? date(span[0]) : dateRange(...span));
}

// The day or days that something chosen is for: its own if it has one, or else those of its comparison. Of a stay the nights are enough.
export function whenText(candidate: Candidate, comparison: Comparison) {
  const type = bookingType(comparison.type);
  const own = type.stay ? '' : timesText(candidate, type);
  const dated = own && partsOf(candidate.reservation_time).date;
  return [!dated && datesOf(comparison), own].filter(Boolean).join(' · ');
}

// No types stand for all of them. `undated` lets in those without a date.
export type Filter = { from: string; to: string; undated: boolean; types: BookingTypeId[] };
export const NO_FILTER: Filter = { from: '', to: '', undated: false, types: [] };
const daysIn = ({ from, to }: Filter) => spanOf({ date_from: from || null, date_to: to || null });
export const isOn = (filter: Filter) => !!daysIn(filter) || filter.undated || filter.types.length > 0;
// A stay from the 3rd to the 5th is found by each of the three days.
export function passes(filter: Filter, one: Listing) {
  if (filter.types.length && !filter.types.includes(one.type)) return false;
  const [wanted, span] = [daysIn(filter), spanOf(one)];
  if (!wanted && !filter.undated) return true;
  return span ? !!wanted && span[0] <= wanted[1] && span[1] >= wanted[0] : filter.undated;
}
// In words, for the button that opens it.
export function filterText(filter: Filter) {
  const days = daysIn(filter);
  return [
    list(typesOf([], filter).map(({ name }) => said(name, 'type'))),
    days && datesOf({ date_from: days[0], date_to: days[1] }),
    filter.undated && t('没有日期', 'No date'),
  ].filter(Boolean).join(' · ');
}
// Those there are, and those that are chosen already.
export const typesOf = (all: Listing[], { types }: Filter) =>
  BOOKING_TYPES.filter(({ id }) => types.includes(id) || all.some(({ type }) => type === id));

// Every day of it, in the ways people write one. No trip is longer than a year.
function daysText(one: Dated) {
  const span = spanOf(one);
  if (!span) return '';
  const words = new Set<string>();
  for (let day = span[0], left = 366; day <= span[1] && left; day = daysAfter(day, 1), left -= 1) {
    const [, month, number] = day.split('-').map(Number);
    for (const word of [day, `${month}/${number}`, date(day), monthName(day)]) words.add(word);
  }
  return [...words].join(' ');
}
// `people` are those it is for, unless that is everyone: their names would find every other one.
export type Found = Listing & { text: string; finds: string; people: Member[]; hit?: string; who?: string };
export const findable = (all: Listing[], members: Member[]): Found[] =>
  all.map((one) => ({
    ...one,
    people: one.travelers ? going(one, members) : [],
    text: one.title,
    finds: [one.type, ...bookingType(one.type).name, said(bookingType(one.type).name, 'type'), daysText(one)].join(' '),
  }));

// First what is found by itself, then what is found by a candidate or a traveler, whom `hit` and `who` name; the archived ones
// after all others.
export function search(all: Found[], typed: string): Found[] {
  const own = new Set(matching(all, typed).map(({ id }) => id));
  const words = plain(typed).split(/\s+/);
  const said = (name: string) => words.some((word) => plain(name).includes(word));
  const wider = all.map((one) => ({ ...one, finds: [one.finds, ...one.candidates, namesOf(one.people)].join(' ') }));
  const named = matching(wider, typed).map((one) => {
    if (own.has(one.id)) return one;
    return { ...one, hit: list(one.candidates.filter(said)), who: namesOf(one.people.filter(({ name }) => said(name))) };
  });
  const place = ({ id, filed_at: at }: Found) => (at ? 2 : 0) + (own.has(id) ? 0 : 1);
  return named.sort((a, b) => place(a) - place(b));
}

const RECENT = 6;
// What to offer before anything is typed: those opened last, then the newest. The one that is open is no way to go anywhere.
export function recent(all: Found[], opened: string[], at?: string): Found[] {
  const place = ({ id }: Found) => (id === at ? Infinity : opened.includes(id) ? opened.indexOf(id) : opened.length);
  const list = [...all].reverse().sort((a, b) => place(a) - place(b) || 0).slice(0, RECENT);
  return [...shelved(list), ...list.filter(({ filed_at: gone }) => gone)];
}
