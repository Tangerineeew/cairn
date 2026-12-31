import { sourceKey } from './platforms';
import { AUTO, isShared } from '../shared/lines.cjs';
import { t } from './i18n';
import type { Basis, Candidate, Comparison, Criterion, Member, Money, Rates, RatingValue, Stay, Value } from './api';

export type Reason = 'dates' | 'guests' | 'rooms' | 'tax' | 'rate';
// Of a price also whether it may be compared at all, and what it counts as when it is sorted, which is null without a rate.
export type Verdict = { best: boolean; reasons: Reason[]; converted: number | null; fair?: boolean; worth?: number | null };

// Archived candidates keep their data but take no part in prices, order or who still has to score.
export const unarchived = (candidates: Candidate[]) => candidates.filter(({ archived_at: at }) => !at);

// What a candidate has there. A checkbox is either checked or not, so it always has a value.
export const valueIn = ({ id, type }: Criterion, { values }: Candidate): Value | undefined =>
  values[id] ?? (type === 'bool' ? false : undefined);

// About as many Latin letters as it is wide: a Chinese one takes the room of two.
const wide = (text: string) => [...text].reduce((sum, letter) => sum + (/[\u2e80-\uffef]/.test(letter) ? 2 : 1), 0);
const SHORT = 24;
// What stands on one line: `beside` is a line somebody made, and the others follow from what is in them.
type Run<T> = { kind: 'line-of' | 'ticks' | 'whole' | 'beside'; line: string; criteria: T[] };
// Which criteria share a line, in the order they have: those that were put on one, and otherwise checkboxes with checkboxes, and what is
// short with what is short. A text counts as that until a candidate has a long one there, so it is told from what people write, not from
// which criterion it is.
export function runsOf<T extends Pick<Criterion, 'type' | 'label' | 'line'> & { id?: string }>(
  criteria: T[],
  candidates: Pick<Candidate, 'values'>[],
): Run<T>[] {
  const kindOf = ({ id, type, label, line }: T): Run<T>['kind'] => {
    if (line !== AUTO) return isShared(line) ? 'beside' : 'whole';
    if (type === 'bool') return 'ticks';
    if (!['number', 'stars', 'date', 'text'].includes(type) || wide(label) > SHORT) return 'whole';
    return candidates.some(({ values }) => type === 'text' && wide(String(values[id!] ?? '')) > SHORT) ? 'whole' : 'line-of';
  };
  const runs: Run<T>[] = [];
  // Everything but a number takes the room of two of them, and a line has that of five, for three criteria at most.
  const roomOf = ({ type }: T) => (type === 'number' ? 1 : 2);
  const fits = (all: T[]) => all.length <= 3 && all.reduce((sum, criterion) => sum + roomOf(criterion), 0) <= 5;
  for (const criterion of criteria) {
    const [kind, last] = [kindOf(criterion), runs.at(-1)];
    const joins = last?.kind === kind && last.line === criterion.line && kind !== 'whole';
    if (joins && (kind !== 'line-of' || fits([...last.criteria, criterion]))) last.criteria.push(criterion);
    else runs.push({ kind, line: criterion.line, criteria: [criterion] });
  }
  return runs;
}
// How many letters the longest name of them has.
export const longest = (names: string[]) => Math.max(0, ...names.map(wide));

const HALF = 7;
// Which of these facts share a line with the one beside them, and on which side: two short ones that follow each other. `text` is what a
// fact reads as, or null where that is more than a word.
export function halvesOf(texts: (string | null)[]) {
  const halves: (1 | 2 | undefined)[] = [];
  texts.forEach((text, index) => {
    const short = (at: number) => texts[at] !== null && texts[at] !== undefined && wide(texts[at]) <= HALF;
    halves[index] = halves[index - 1] === 1 ? 2 : short(index) && short(index + 1) ? 1 : undefined;
  });
  return halves;
}

// How a price reads as a total or per person, whichever is asked for: what to multiply it by, and which of the two it then is. Without a
// number of guests it stays as it was typed.
export function priced({ basis }: Criterion, price: Money, wanted: Basis | null, guests: number | null) {
  const own = basis ?? 'total';
  // A price per person holds for however many go.
  const people = own === 'person' ? guests : price.guests;
  if (!wanted || wanted === own || !people) return { times: 1, basis: own, people };
  return { times: own === 'person' ? people : 1 / people, basis: wanted, people };
}

export function nights({ from, to }: Pick<Stay, 'from' | 'to'>) {
  return from && to ? Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) : 0;
}

function convert({ amount, currency }: Money, { base, rates }: Rates) {
  if (currency === base) return amount;
  const rate = rates?.[currency];
  return rate ? amount / rate : null;
}

// The most important reason comes first: where there is little room, it is the only one shown.
function mismatch(price: Money, stay: Comparison): Reason[] {
  const reasons: Reason[] = [];
  if (price.from !== stay.date_from || price.to !== stay.date_to) reasons.push('dates');
  if (price.guests !== stay.guests) reasons.push('guests');
  if (price.rooms !== stay.rooms) reasons.push('rooms');
  return reasons;
}

// A price says that taxes are included, or nothing about them.
export const taxed = ({ tax }: Pick<Money, 'tax'>) => tax === 'included';

// Prices count as comparable when they are for the comparison's own dates, guests and rooms and treat taxes alike: those with
// taxes included as soon as there is one, or else those that say nothing about them. The rest keep their place in the table, with the
// reason they are left out. An archived one never competes, but its price is explained in the same way.
function judgePrices(criterion: Criterion, comparison: Comparison, rates: Rates): Map<string, Verdict> {
  const all = comparison.candidates.flatMap((candidate) => {
    const price = candidate.values[criterion.id] as Money | undefined;
    return price
      ? [
          {
            id: candidate.id,
            live: !candidate.archived_at,
            price,
            converted: convert(price, rates),
            reasons: criterion.basis === 'person' ? [] : mismatch(price, comparison),
          },
        ]
      : [];
  });
  const rows = all.filter(({ live }) => live);
  const withTax = rows.some(({ price, reasons }) => !reasons.length && taxed(price));
  // One shared currency needs no rate.
  const shared = new Set(rows.map(({ price }) => price.currency)).size === 1;
  for (const { price, converted, reasons } of all) {
    if (taxed(price) !== withTax) reasons.push('tax');
    if (converted === null && !(shared && price.currency === rows[0].price.currency)) reasons.push('rate');
  }
  const best = winners(
    rows
      .filter(({ reasons }) => !reasons.length)
      .map(({ id, price, converted }) => ({ id, score: shared ? price.amount : converted! })),
    criterion.better,
  );
  return new Map(
    all.map(({ id, price, converted, reasons }) => [
      id,
      {
        best: best.has(id),
        reasons: criterion.better ? reasons : [],
        converted: price.currency === rates.base ? null : converted,
        fair: !reasons.length,
        worth: shared ? price.amount : converted,
      },
    ]),
  );
}

// A single value, or values that are all equal, has no best one.
function winners(rows: { id: string; score: number }[], better: Criterion['better']) {
  const scores = rows.map(({ score }) => score);
  const top = better === 'low' ? Math.min(...scores) : Math.max(...scores);
  if (!better || new Set(scores).size < 2) return new Set<string>();
  return new Set(rows.filter(({ score }) => score === top).map(({ id }) => id));
}

export function judge(criterion: Criterion, comparison: Comparison, rates: Rates): Map<string, Verdict> {
  if (criterion.type === 'money') return judgePrices(criterion, comparison, rates);
  const filled = unarchived(comparison.candidates).flatMap((candidate) =>
    criterion.id in candidate.values ? [{ id: candidate.id, value: candidate.values[criterion.id] }] : [],
  );
  let rows: { id: string; score: number }[] = [];
  if (['number', 'stars'].includes(criterion.type)) rows = filled.map(({ id, value }) => ({ id, score: value as number }));
  if (criterion.type === 'date') rows = filled.map(({ id, value }) => ({ id, score: Date.parse(value as string) }));
  if (criterion.type === 'rating') {
    const ratings = filled.map(({ id, value }) => ({ id, value: value as RatingValue }));
    // Sites rate differently, so scores are only ranked within one site and one scale.
    const scales = new Set(ratings.map(({ value }) => `${sourceKey(value.source ?? '')}/${value.max}`));
    if (scales.size === 1 && ratings.every(({ value }) => value.source))
      rows = ratings.map(({ id, value }) => ({ id, score: value.score }));
  }
  const best = winners(rows, criterion.better);
  return new Map(filled.map(({ id }) => [id, { best: best.has(id), reasons: [], converted: null }]));
}

// Only people still on the trip count.
export function tally(candidate: Candidate, members: Member[]) {
  const people = new Set(members.map(({ id }) => id));
  const scores = candidate.opinions.filter(({ user_id }) => people.has(user_id)).map(({ score }) => score);
  return {
    scored: scores.length,
    average: scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null,
    refused: scores.includes(0),
  };
}

// By average, then what nobody has scored, then what someone gave a 0. Ties keep the order they were added in.
export function ranked(candidates: Candidate[], members: Member[]) {
  const keys = new Map(
    candidates.map((candidate) => {
      const { average, refused } = tally(candidate, members);
      return [candidate.id, [refused ? 1 : 0, -(average ?? -1), candidate.position]];
    }),
  );
  return [...candidates].sort((a, b) => {
    const [left, right] = [keys.get(a.id)!, keys.get(b.id)!];
    return left.map((value, index) => value - right[index]).find(Boolean) ?? 0;
  });
}

// The one candidate ahead of all others, if there is one.
export function leader(candidates: Candidate[], members: Member[]) {
  const [first, second] = ranked(unarchived(candidates), members).map((candidate) => ({
    id: candidate.id,
    ...tally(candidate, members),
  }));
  if (!first || first.average === null || first.refused) return null;
  return second && !second.refused && second.average === first.average ? null : first.id;
}

export const undecided = (candidate: Candidate, members: Member[]) =>
  members.filter(({ id }) => !candidate.opinions.some((opinion) => opinion.user_id === id));

// Whoever did something, by the name they have in the trip.
export const memberName = (members: Member[], by: number | null) =>
  members.find(({ id }) => id === by)?.name ?? t('已离开的成员', 'A former member');

// The candidates a comparison was decided for. One that was only added as a place, once it was archived, is none of them.
export const chosenOf = (candidates: Candidate[]) => candidates.filter(({ chosen }) => chosen);

// Members who still have a candidate to score.
export const waiting = (candidates: Candidate[], members: Member[]) =>
  members.filter((member) => unarchived(candidates).some((candidate) => undecided(candidate, [member]).length));

// Dots that would touch on the shared scale go to the next lane, so equal scores never cover each other.
export function lanes(scores: number[]) {
  const ends: number[] = [];
  return scores.map((score) => {
    const free = ends.findIndex((end) => score > end);
    const lane = free < 0 ? ends.length : free;
    ends[lane] = score;
    return lane;
  });
}
