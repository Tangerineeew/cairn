import { Dates, Dots, Field, Fields, Fold, Foot, Input, Segmented, Select, Stepper, Tick, Words, type Option } from './ui';
import { nights, priced, taxed, type Reason, type Verdict } from './derive';
import { RatingRing, reviewsText, StarInput, Stars } from './marks';
import {
  aboutCurrency,
  around,
  asNumber,
  clauses,
  count,
  date,
  dateRange,
  daysSince,
  labelled,
  list,
  money,
  notedOn,
  recordedAt,
  t,
  tFor,
  typedNumber,
} from './i18n';
import { criterionName, CriterionIcon, optionName } from './booking-type';
import { Chips, TagPicker } from './tags';
import { Site, SourceInput, type Sources } from './source';
import { sourceKey, sourceName } from './platforms';
import { isLink } from './shared-place';
import type { ReactNode } from 'react';
import { checkValue, LENGTHS, MAX_SCORE, SELECTABLE, type Tax } from '../shared/values.cjs';
import { datesFit, type BookingType } from '../shared/booking-types.cjs';
import type { Basis, Comparison, Criterion, Money, Rates, RatingValue, Value } from './api';

const STALE_DAYS = 3;

const withTax = () => t('含税费', 'Taxes included');

export const guestsText = (n: number) => t('{n} 人', '{n, plural, one {# guest} other {# guests}}', { n });
const roomsText = (n: number) => t('{n} 间', '{n, plural, one {# room} other {# rooms}}', { n });

// Why a price does not compete, short enough to stand beside it on a card.
function reasonText(reason: Reason, price: Money) {
  const { guests, rooms } = price;
  return {
    dates: t('日期不同', 'different dates'),
    guests: guests ? guestsText(guests) : t('人数未填', 'guests not set'),
    rooms: rooms ? roomsText(rooms) : t('房间数未填', 'rooms not set'),
    tax: taxed(price) ? t('含税费', 'taxes included') : t('未注明税费', 'taxes not stated'),
    rate: t('缺少汇率', 'no exchange rate'),
  }[reason];
}

const lowest = () => t('最低价', 'lowest');
const unshared = () => t('人数未填，无法换算', 'guests not set, cannot convert');
const notRanked = () => t('不参与最低价', 'Not ranked');

const each = () => t('每人', 'per person');
const basisNames = (): [Basis, string][] => [
  ['total', t('总额', 'Total')],
  ['person', t('人均', 'Per person')],
];

// Whether prices read as totals or per person, once there is a price that several people share.
export function BasisSwitch({
  comparison,
  basis,
  onBasis,
}: {
  comparison: Comparison;
  basis: Basis | null;
  onBasis: (basis: Basis) => void;
}) {
  const prices = comparison.criteria.filter(({ type }) => type === 'money');
  const shared = prices.some((criterion) =>
    comparison.candidates.some(({ values }) => {
      const price = values[criterion.id] as Money | undefined;
      return price && (priced(criterion, price, null, comparison.guests).people ?? 0) > 1;
    }),
  );
  if (!shared) return null;
  const shows = basis ?? prices[0].basis ?? 'total';
  return <Segmented label={t('价格显示为', 'Show prices as')} options={basisNames()} value={shows} onChange={onBasis} />;
}

function PriceDetails({
  price,
  shown,
  verdict,
  base,
  stay,
}: {
  price: Money;
  shown: ReturnType<typeof priced>;
  verdict?: Verdict;
  base: string;
  stay: boolean;
}) {
  const { times, basis, people } = shown;
  const amount = price.amount * times;
  const count = stay ? nights(price) : 0;
  const parts: ReactNode[] = [];
  if (count > 1)
    parts.push(
      t('每晚 {price}', '{price} a night', { price: money(amount / count, price.currency) }),
    );
  if (people && people > 1)
    parts.push(
      basis === 'person'
        ? t('{n} 人共 {price}', '{price} for {n}', { n: people, price: money(amount * people, price.currency) })
        : t('每人 {price}', '{price} each', { price: money(amount / people, price.currency) }),
    );
  if (taxed(price)) parts.push(withTax());
  if (price.source) parts.push(<Site name={price.source} />);
  const reasons = verdict?.reasons ?? [];
  const age = price.at ? daysSince(price.at) : 0;
  return (
    <>
      {verdict?.converted != null && <div className="sub">≈ {money(verdict.converted * times, base)}</div>}
      {parts.length > 0 && (
        <div className="sub">
          <Dots text={parts} />
        </div>
      )}
      {price.at && age < STALE_DAYS && (
        <div className="sub">{recordedAt(price.at)}</div>
      )}
      {age >= STALE_DAYS && (
        <span className="chip warn">{t('价格记录于 {n} 天前', 'price from {n, plural, one {# day} other {# days}} ago', { n: age })}</span>
      )}
      {reasons.includes('dates') && price.from && price.to && (
        <div className="sub">{dateRange(price.from, price.to)}</div>
      )}
      {reasons.length > 0 && (
        <span className="chip warn">
          {labelled(notRanked(), list(reasons.map((reason) => reasonText(reason, price))))}
        </span>
      )}
    </>
  );
}

// Whether a price is the lowest, or else why it does not compete or is not shown as asked for: one line on the picture, so that names and
// prices stay in line from card to card.
type Noted = { criterion: Criterion; price: Money; verdict: Verdict; view: Basis | null; guests: number | null };
export function PriceNote({ criterion, price, verdict, view, guests }: Noted) {
  const [reason] = verdict.reasons;
  if (verdict.best) return <span className="chip good note">{lowest()}</span>;
  const other = view && priced(criterion, price, view, guests).basis !== view;
  if (!reason && !other) return null;
  return (
    <span className="chip note">
      {!other && <span className="hide">{labelled(notRanked(), '')}</span>}
      {other ? unshared() : reasonText(reason, price)}
    </span>
  );
}

export function ShownValue({
  criterion,
  value,
  verdict,
  base,
  part,
  stay = false,
  view = null,
  guests = null,
  small,
}: {
  criterion: Criterion;
  value: Value;
  verdict?: Verdict;
  base: string;
  // A price is an amount and what it holds for, which may stand apart. A small amount alone leaves what there is to say about it to a
  // `PriceNote`.
  part?: 'amount' | 'terms';
  // A stay has a price per night.
  stay?: boolean;
  // How prices are to be shown, and for how many people the comparison is.
  view?: Basis | null;
  guests?: number | null;
  // Where candidates stand side by side.
  small?: boolean;
}) {
  const [mark, word] = criterion.type === 'money' ? ['mark', lowest()] : ['mark chip', t('最佳', 'best')];
  const best = verdict?.best ? <span className={mark}>{word}</span> : null;
  const noted = small && part === 'amount';
  switch (criterion.type) {
    case 'money': {
      const price = value as Money;
      const shown = priced(criterion, price, view, guests);
      return (
        <>
          {part !== 'terms' && (
            <div className={`price${verdict?.best ? ' best' : ''}`}>
              {money(price.amount * shown.times, price.currency)}
              {shown.basis === 'person' && <span className="sub"> {small ? t('每人', 'each') : each()}</span>} {!noted && best}
            </div>
          )}
          {part !== 'terms' && !noted && view && view !== shown.basis && <span className="sub">{unshared()}</span>}
          {part !== 'amount' && <PriceDetails {...{ price, shown, verdict, base, stay }} />}
        </>
      );
    }
    case 'bool':
      return value ? (
        <span className="box" role="img" data-on="" aria-label={t('已勾选', 'Checked')} />
      ) : (
        <span className="box" role="img" aria-label={t('未勾选', 'Not checked')} />
      );
    case 'choice':
    case 'tags':
      return <Chips criterion={criterion} chosen={[value as string | string[]].flat()} />;
    case 'link':
      return (
        <button type="button" className="link" onClick={() => window.trek.openExternal(String(value))}>
          {new URL(String(value)).hostname.replace(/^www\./, '')}
        </button>
      );
    case 'stars':
      return (
        <span className="rating">
          <Stars value={value as number} /> {best}
        </span>
      );
    case 'rating':
      return <RatingRing value={value as RatingValue} small={small} best={best} />;
    default:
      return (
        <span>
          <span className={verdict?.best ? 'best' : ''}>{plainValue(criterion, value)}</span> {best}
        </span>
      );
  }
}

// Names what is left of the price where its amount stands apart.
export const termsLabel = () => t('价格明细', 'Price details');

// One line of text for a value: in the table, and in the notes written to the trip.
export function plainValue(criterion: Criterion, value: Value): string {
  switch (criterion.type) {
    case 'money': {
      const price = value as Money;
      const parts = [
        price.from && price.to ? dateRange(price.from, price.to) : '',
        price.guests ? guestsText(price.guests) : '',
        criterion.basis === 'person' ? each() : '',
        taxed(price) ? withTax() : '',
        price.source ? t('来自 {site}', 'on {site}', { site: sourceName(price.source) }) : '',
        price.at ? t('记录于{date}', 'recorded {date}', { date: notedOn(price.at) }) : '',
      ].filter(Boolean);
      return t('{price}（{details}）', '{price} ({details})', { price: money(price.amount, price.currency), details: clauses(parts) });
    }
    case 'rating': {
      const { score, max, count: reviews, source } = value as RatingValue;
      return [`${score} / ${max}`, reviews ? reviewsText(reviews) : '', source ? sourceName(source) : '']
        .filter(Boolean)
        .join(' · ');
    }
    case 'stars':
      return t('{n} 星', '{n, plural, one {# star} other {# stars}}', { n: value as number });
    case 'bool':
      return value ? t('是', 'Yes') : t('否', 'No');
    case 'date':
      return date(String(value));
    case 'number':
      return [count(value as number), criterion.unit].filter(Boolean).join(' ');
    case 'choice':
      return optionName(criterion, String(value));
    case 'tags':
      return list((value as string[]).map((option) => optionName(criterion, option)));
    default:
      return String(value);
  }
}

// Form state keeps what was typed; a number becomes one only when it is sent, so "1." and "" stay editable.
type Draft = Record<string, string>;
const show = (value: unknown) => (typeof value === 'number' ? typedNumber(value) : String(value ?? ''));

export function draftOf(
  criterion: Criterion,
  value: Value | undefined,
  comparison: Comparison,
  currency: string,
): Draft {
  if (criterion.type === 'money') {
    const person = criterion.basis === 'person';
    const price = (value as Money | undefined) ?? {
      amount: '',
      currency,
      tax: 'unknown',
      source: null,
      from: person ? null : comparison.date_from,
      to: person ? null : comparison.date_to,
      guests: person ? null : comparison.guests,
      rooms: person ? null : comparison.rooms,
    };
    return Object.fromEntries(
      ['amount', 'currency', 'tax', 'source', 'from', 'to', 'guests', 'rooms'].map((name) => [
        name,
        show(price[name as keyof typeof price]),
      ]),
    );
  }
  if (criterion.type === 'rating') {
    const rating = value as RatingValue | undefined;
    return {
      score: show(rating?.score),
      max: show(rating?.max),
      count: show(rating?.count),
      source: show(rating?.source),
    };
  }
  if (criterion.type === 'bool') return { value: value === true ? 'true' : '' };
  // No option has a line break in it.
  if (criterion.type === 'tags') return { value: ((value as string[] | undefined) ?? []).join('\n') };
  return { value: show(value) };
}

export function valueOf(criterion: Criterion, draft: Draft): Value | null {
  switch (criterion.type) {
    case 'money':
      return asNumber(draft.amount) === null
        ? null
        : {
            amount: asNumber(draft.amount)!,
            currency: draft.currency,
            tax: draft.tax as Tax,
            source: draft.source || null,
            from: draft.from || null,
            to: draft.to || null,
            guests: asNumber(draft.guests),
            rooms: asNumber(draft.rooms),
          };
    case 'rating':
      return asNumber(draft.score) === null
        ? null
        : {
            score: asNumber(draft.score)!,
            max: asNumber(draft.max)!,
            count: asNumber(draft.count),
            source: draft.source || null,
          };
    case 'number':
      return asNumber(draft.value);
    case 'stars':
      return Number(draft.value) || null;
    case 'bool':
      // Not checked is the same as never touched.
      return draft.value === 'true' || null;
    case 'tags':
      return draft.value ? draft.value.split('\n') : null;
    default:
      return draft.value.trim() || null;
  }
}

// Why what was typed cannot be saved, and which parts of it are to blame.
export type Problem = { text: string; parts: string[] };

// A rating is a score and what it is out of. The site alone is no rating yet, and is nobody's loss where a link has `named` it.
function ratingProblem(draft: Draft, named: boolean): Problem | undefined {
  const [score, max, reviews] = [draft.score, draft.max, draft.count].map(asNumber);
  const typed = (name: string) => !!draft[name].trim();
  if (!['score', 'max', 'count'].some(typed) && (named || !typed('source'))) return undefined;
  if (!typed('score')) return { text: t('请填写得分', 'Enter the score'), parts: ['score'] };
  if (!typed('max')) return { text: t('请填写满分', 'Enter the maximum score'), parts: ['max'] };
  if (score === null || score < 0) return { text: t('请填写数字', 'Enter a number'), parts: ['score'] };
  if (max === null) return { text: t('请填写数字', 'Enter a number'), parts: ['max'] };
  if (max <= 0 || max > MAX_SCORE)
    return {
      text: t('满分须大于 0，最多 {max}', 'The maximum must be more than 0 and no more than {max}', { max: String(MAX_SCORE) }),
      parts: ['max'],
    };
  if (score > max) return { text: t('得分不能超过满分', 'The score cannot be higher than the maximum'), parts: ['score'] };
  if (typed('count') && !(Number.isInteger(reviews) && reviews! >= 0))
    return { text: t('评价条数应为整数', 'The number of reviews must be a whole number'), parts: ['count'] };
  return undefined;
}

// A price holds for a stay, so its dates are those of one. The rest is as the server checks it, one part after the other.
function priceProblem(draft: Draft, booking: BookingType): Problem | undefined {
  const [amount, guests, rooms] = [draft.amount, draft.guests, draft.rooms].map(asNumber);
  const free = { amount: 0, currency: 'XXX', tax: 'unknown' } as const;
  const fits = (part: Partial<Money>) => checkValue({ type: 'money', options: [] }, { ...free, ...part }) !== undefined;
  if (draft.amount.trim() && (amount === null || !fits({ amount })))
    return {
      text: (amount ?? 0) < 0 ? t('金额不能是负数', 'The amount cannot be negative') : numberProblem(amount),
      parts: ['amount'],
    };
  const counts = Object.entries({ guests, rooms })
    .filter(([name, value]) => draft[name].trim() && (value === null || !fits({ [name]: value })))
    .map(([name]) => name);
  if (counts.length) return { text: t('请填写 1 到 99', 'Enter a number from 1 to 99'), parts: counts };
  if (datesFit(booking, draft.from, draft.to)) return undefined;
  return {
    text: booking.stay
      ? t('退房日须晚于入住日', 'Check-out must be after check-in')
      : t('结束日期不能早于开始日期', 'The end date cannot be before the start date'),
    parts: ['to'],
  };
}
const numberProblem = (value: number | null) =>
  value === null ? t('请填写数字', 'Enter a number') : t('数字超出范围', 'This number is out of range');

export const linkProblem = (text: string) =>
  !isLink(text)
    ? t('请填写以 http:// 或 https:// 开头的完整链接', 'Enter a full link that starts with http:// or https://')
    : text.trim().length > LENGTHS.url
      ? t('链接最多 {max} 个字符', 'A link can have up to {max} characters', { max: String(LENGTHS.url) })
      : undefined;

// An empty field is never a problem.
export function problemOf({ type }: Criterion, draft: Draft, booking: BookingType, named = false): Problem | undefined {
  if (type === 'rating') return ratingProblem(draft, named);
  if (type === 'money') return priceProblem(draft, booking);
  if (!draft.value?.trim()) return undefined;
  const number = asNumber(draft.value);
  const text =
    type === 'link'
      ? linkProblem(draft.value)
      : type === 'number' && (number === null || checkValue({ type, options: [] }, number) === undefined)
        ? numberProblem(number)
        : undefined;
  return text ? { text, parts: ['value'] } : undefined;
}

export function ValueInput({
  criterion,
  draft,
  onChange,
  currencies,
  sources,
  near,
  problem,
  booking,
}: {
  criterion: Criterion;
  draft: Draft;
  // What changed of it. Two parts can change at once, so neither may carry an old copy of the other.
  onChange: (part: Draft) => void;
  currencies: Option[];
  // Which sites it may be from.
  sources: Sources;
  // Where its calendar begins.
  near?: string;
  problem?: Problem;
  booking: BookingType;
}) {
  const { stay, asks } = booking;
  const { id, type, unit } = criterion;
  const label = criterionName(criterion);
  const icon = <CriterionIcon criterion={criterion} />;
  const told = (...names: string[]) => (problem?.parts.some((part) => names.includes(part)) ? problem.text : undefined);
  const about = { label, icon, part: id, error: told('value') };
  const put = (name: string) => (value: string) => onChange({ [name]: value });
  const input = (name: string, props: Partial<Parameters<typeof Input>[0]> = {}) => (
    <Input value={draft[name]} wrong={!!told(name)} onChange={put(name)} {...props} />
  );
  const from = (label: string) => (
    <span className="source">
      {around(tFor('field', '来自{site}', 'on {site}'), {
        site: <SourceInput label={label} sources={sources} value={draft.source} onChange={put('source')} />,
      })}
    </span>
  );
  if (type === 'money') {
    const summary = [
      draft.from && draft.to ? dateRange(draft.from, draft.to) : t('日期未填', 'dates not set'),
      ...(asks.includes('guests')
        ? [draft.guests ? guestsText(asNumber(draft.guests) ?? 0) : t('人数未填', 'guests not set')]
        : []),
      ...(draft.rooms ? [roomsText(asNumber(draft.rooms) ?? 0)] : []),
    ];
    const person = criterion.basis === 'person';
    return (
      <>
        <Fields {...about}>
          <span className="sum">
            {input('amount', { kind: 'amount', inputMode: 'decimal', 'aria-label': t('金额', 'Amount'), placeholder: '0' })}
            <Foot error={told('amount')} />
          </span>
          <Select search label={t('币种', 'Currency')} value={draft.currency} options={currencies} onChange={put('currency')} />
          <span className="sub">{person ? each() : t('总额', 'in total')}</span>
          <Tick label={withTax()} checked={draft.tax === 'included'} onChange={(checked) => put('tax')(checked ? 'included' : 'unknown')} />
          {from(t('价格来源', 'Price source'))}
        </Fields>
        {!person && (
          <Fold label={t('价格条件', 'Price terms')} holds={summary} open={!!problem && !told('amount')}>
            <div className="row">
              <Dates
                nights={stay}
                ends={[
                  {
                    label: stay ? t('入住', 'Check-in') : t('日期', 'Date'),
                    value: draft.from,
                    wrong: told('from'),
                    onChange: put('from'),
                  },
                  {
                    label: stay ? t('退房', 'Check-out') : t('结束日期', 'End date'),
                    value: draft.to,
                    wrong: told('to'),
                    onChange: put('to'),
                  },
                ]}
              />
              {asks.includes('guests') && (
                <Field label={t('人数', 'Guests')} error={told('guests')}>
                  <Stepper label={t('人数', 'Guests')} value={draft.guests} wrong={!!told('guests')} onChange={put('guests')} />
                </Field>
              )}
              {asks.includes('rooms') && (
                <Field label={t('房间数', 'Rooms')} error={told('rooms')}>
                  <Stepper label={t('房间数', 'Rooms')} value={draft.rooms} wrong={!!told('rooms')} onChange={put('rooms')} />
                </Field>
              )}
            </div>
          </Fold>
        )}
      </>
    );
  }
  if (type === 'rating')
    return (
      <Fields {...about}>
        <span className="score-of">
          {input('score', { kind: 'score', 'aria-label': t('得分', 'Score'), placeholder: t('得分', 'Score') })}
          /
          {input('max', { kind: 'score', 'aria-label': t('满分', 'Out of'), placeholder: t('满分', 'Max') })}
          <Foot error={told('score', 'max')} />
        </span>
        <span>
          {around(t('{count} 条评价', '{n, plural, one {{count} review} other {{count} reviews}}', { n: asNumber(draft.count) ?? 0 }), {
            count: input('count', { kind: 'count', 'aria-label': t('评价条数', 'Number of reviews') }),
          })}
          <Foot error={told('count')} />
        </span>
        {from(t('评分来源', 'Rating source'))}
      </Fields>
    );
  if (type === 'bool')
    return (
      <Tick
        label={label}
        icon={icon}
        part={id}
        checked={draft.value === 'true'}
        onChange={(checked) => put('value')(checked ? 'true' : '')}
      />
    );
  if (type === 'stars')
    return (
      <Fields {...about}>
        <StarInput label={label} value={Number(draft.value)} onChange={(stars) => put('value')(stars ? String(stars) : '')} />
      </Fields>
    );
  if (SELECTABLE.includes(type))
    return (
      <Fields {...about}>
        <TagPicker
          criterion={criterion}
          chosen={draft.value ? draft.value.split('\n') : []}
          onChange={(chosen) => put('value')(chosen.join('\n'))}
        />
      </Fields>
    );
  if (type === 'number')
    return (
      <Fields {...about}>
        <span>
          {input('value', { kind: 'number', 'aria-label': label })}
          {unit}
        </span>
      </Fields>
    );
  if (type === 'date')
    return (
      <div className="on" data-part={id}>
        <Dates ends={[{ label, icon, value: draft.value, onChange: put('value') }]} near={near} />
      </div>
    );
  return (
    <Field {...about}>
      {type === 'text' ? (
        <Words value={draft.value} max={LENGTHS.text} onChange={put('value')} />
      ) : (
        input('value', { kind: 'link', placeholder: 'https://' })
      )}
    </Field>
  );
}

// The rate list also carries crypto coins.
const known = new Set(Intl.supportedValuesOf('currency'));
const isMoney = (code: string) => known.has(code);

const valuesOf = <T extends Value>({ candidates, criteria }: Comparison, wanted: Criterion['type']) =>
  candidates.flatMap(({ values }) => criteria.flatMap(({ id, type }) => (type === wanted && values[id] ? [values[id] as T] : [])));
// The sites these prices and ratings are from, those named most often first.
export function sourcesFrom(comparison: Comparison) {
  const values = [...valuesOf<RatingValue>(comparison, 'rating'), ...valuesOf<Money>(comparison, 'money')];
  const all = values.flatMap(({ source }) => source ?? []);
  const times = (name: string) => all.filter((one) => sourceKey(one) === sourceKey(name)).length;
  return [...new Set(all)].sort((a, b) => times(b) - times(a));
}

// The one of the trip, then what this comparison already uses, then all there are.
export function currenciesFrom(rates: Rates, comparison: Comparison): Option[] {
  const near = [...new Set([rates.base, ...valuesOf<Money>(comparison, 'money').map(({ currency }) => currency)])];
  const rest = (rates.rates ? Object.keys(rates.rates).filter(isMoney) : [...known]).filter((code) => !near.includes(code));
  return [...near, ...rest.sort()].map((code, index) => {
    const { symbol, name, names } = aboutCurrency(code);
    return { id: code, text: [code, symbol].filter(Boolean).join(' '), also: name, finds: names, last: index === near.length - 1 };
  });
}
