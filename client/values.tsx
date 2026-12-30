import { Dates, Dots, Field, Fields, Fold, Input, Row, Segmented, Select, Stepper, Tick, Words, type Option } from './ui';
import { nights, priced, taxed, type Reason, type Verdict } from './derive';
import { RatingRing, StarInput, Stars } from './marks';
import { aboutCurrency, asNumber, count, date, dateRange, daysSince, moment, money, notedOn, t } from './i18n';
import { criterionName, CriterionIcon, optionName } from './booking-type';
import { Chips, TagPicker } from './tags';
import { Site, SourceInput, type Sources } from './source';
import { sourceKey } from './platforms';
import type { ReactNode } from 'react';
import { LENGTHS, MAX_SCORE, SELECTABLE, type Tax } from '../shared/values.cjs';
import type { BookingType } from '../shared/booking-types.cjs';
import type { Basis, Comparison, Criterion, Money, Rates, RatingValue, Value } from './api';

const STALE_DAYS = 3;

const withTax = () => t('含税费', 'Taxes included');

export const guestsText = (guests: number) => t(`${guests} 人`, guests === 1 ? '1 guest' : `${guests} guests`);
const roomsText = (rooms: number) => t(`${rooms} 间`, rooms === 1 ? '1 room' : `${rooms} rooms`);

// Why a price does not compete, short enough to stand beside it on a card.
function reasonText(reason: Reason, price: Money) {
  const { guests, rooms } = price;
  return {
    dates: t('日期不同', 'other dates'),
    guests: guests ? guestsText(guests) : t('人数未填', 'no guests'),
    rooms: rooms ? roomsText(rooms) : t('房间数未填', 'no rooms'),
    tax: taxed(price) ? t('含税费', 'with tax') : t('未注明税费', 'tax not stated'),
    rate: t('缺少汇率', 'no rate'),
  }[reason];
}

const notRanked = () => t('不参与最低价：', 'Not ranked: ');

const each = () => t('每人', 'per person');
const basisNames = (): [Basis, string][] => [
  ['total', t('总额', 'Total')],
  ['person', t('人均', 'Per person')],
];

// Whether prices read as totals or per person, once there is a price that several people share.
export function BasisSwitch({ comparison, basis, onBasis }: { comparison: Comparison; basis: Basis | null; onBasis: (basis: Basis) => void }) {
  const prices = comparison.criteria.filter(({ type }) => type === 'money');
  const shared = prices.some((criterion) =>
    comparison.candidates.some(({ values }) => {
      const price = values[criterion.id] as Money | undefined;
      return price && (priced(criterion, price, null, comparison.guests).people ?? 0) > 1;
    }),
  );
  if (!shared) return null;
  return <Segmented label={t('价格显示为', 'Show prices as')} options={basisNames()} value={basis ?? prices[0].basis ?? 'total'} onChange={onBasis} />;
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
      t(
        `每晚 ${money(amount / count, price.currency)}`,
        `${money(amount / count, price.currency)} a night`,
      ),
    );
  if (people && people > 1)
    parts.push(
      basis === 'person'
        ? t(`${people} 人共 ${money(amount * people, price.currency)}`, `${money(amount * people, price.currency)} for ${people}`)
        : t(`每人 ${money(amount / people, price.currency)}`, `${money(amount / people, price.currency)} each`),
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
        <div className="sub">{t(`记录于${moment(price.at)}`, `recorded ${moment(price.at)}`)}</div>
      )}
      {age >= STALE_DAYS && (
        <span className="chip warn">{t(`价格记录于 ${age} 天前`, `price from ${age} days ago`)}</span>
      )}
      {reasons.includes('dates') && price.from && price.to && (
        <div className="sub">{dateRange(price.from, price.to)}</div>
      )}
      {reasons.length > 0 && (
        <span className="chip warn">
          {notRanked()}
          {reasons.map((reason) => reasonText(reason, price)).join(t('、', ', '))}
        </span>
      )}
    </>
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
  // A price is an amount and what it holds for, which may stand apart. The amount alone still says why it does not compete.
  part?: 'amount' | 'terms';
  // A stay has a price per night.
  stay?: boolean;
  // How prices are to be shown, and for how many people the comparison is.
  view?: Basis | null;
  guests?: number | null;
  // Where candidates stand side by side.
  small?: boolean;
}) {
  const best = verdict?.best ? (
    <span className={criterion.type === 'money' ? 'mark' : 'mark chip'}>{criterion.type === 'money' ? t('最低价', 'lowest') : t('最佳', 'best')}</span>
  ) : null;
  switch (criterion.type) {
    case 'money': {
      const price = value as Money;
      const shown = priced(criterion, price, view, guests);
      return (
        <>
          {part !== 'terms' && (
            <div className={`price${verdict?.best ? ' best' : ''}`}>
              {money(price.amount * shown.times, price.currency)}
              {shown.basis === 'person' && <span className="sub"> {each()}</span>} {best}
            </div>
          )}
          {part === 'amount' && verdict?.reasons[0] && (
            <span className="sub">
              <span className="hide">{notRanked()}</span>
              {reasonText(verdict.reasons[0], price)}
            </span>
          )}
          {part !== 'terms' && view && view !== shown.basis && (
            <span className="sub">{t('人数未填，无法换算', 'no guests to convert by')}</span>
          )}
          {part !== 'amount' && <PriceDetails {...{ price, shown, verdict, base, stay }} />}
        </>
      );
    }
    case 'bool':
      return (
        <span className="box" role="img" data-on={value ? '' : undefined} aria-label={value ? t('已勾选', 'Checked') : t('未勾选', 'Not checked')} />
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
        price.source ? t(`来自 ${price.source}`, `on ${price.source}`) : '',
        price.at ? t(`记录于${notedOn(price.at)}`, `recorded ${notedOn(price.at)}`) : '',
      ].filter(Boolean);
      return `${money(price.amount, price.currency)}${t('（', ' (')}${parts.join(t('，', ', '))}${t('）', ')')}`;
    }
    case 'rating': {
      const { score, max, count: reviews, source } = value as RatingValue;
      return [`${score} / ${max}`, reviews ? t(`${count(reviews)} 条`, `${count(reviews)} reviews`) : '', source ?? '']
        .filter(Boolean)
        .join(' · ');
    }
    case 'stars':
      return t(`${value} 星`, value === 1 ? '1 star' : `${value} stars`);
    case 'bool':
      return value ? t('是', 'Yes') : t('否', 'No');
    case 'date':
      return date(String(value));
    case 'number':
      return [count(value as number), criterion.unit].filter(Boolean).join(' ');
    case 'choice':
      return optionName(criterion, String(value));
    case 'tags':
      return (value as string[]).map((option) => optionName(criterion, option)).join(t('、', ', '));
    default:
      return String(value);
  }
}

// Form state keeps what was typed; a number becomes one only when it is sent, so "1." and "" stay editable.
type Draft = Record<string, string>;
const show = (value: unknown) => (value === null || value === undefined ? '' : String(value));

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

// A rating is a score and what it is out of. The site alone is no rating yet, and is nobody's loss where a link has `named` it.
function ratingProblem(draft: Draft, named: boolean) {
  const [score, max, reviews] = [draft.score, draft.max, draft.count].map(asNumber);
  const typed = (name: string) => !!draft[name].trim();
  if (!['score', 'max', 'count'].some(typed) && (named || !typed('source'))) return undefined;
  if (!typed('score')) return t('请填写得分', 'Write the score');
  if (!typed('max')) return t('请填写满分', 'Write what it is out of');
  if (score === null || max === null || score < 0) return t('请填写数字', 'Write a number');
  if (max <= 0 || max > MAX_SCORE) return t(`满分须大于 0，最多 ${MAX_SCORE}`, `What it is out of is more than 0 and up to ${MAX_SCORE}`);
  if (score > max) return t('得分不能超过满分', 'The score cannot be more than what it is out of');
  if (typed('count') && !(Number.isInteger(reviews) && reviews! >= 0)) return t('评价条数应为整数', 'The number of reviews is a whole number');
  return undefined;
}

// Why what was typed cannot be saved. An empty field is never a problem.
export function problemOf({ type }: Criterion, draft: Draft, named = false): string | undefined {
  if (type === 'rating') return ratingProblem(draft, named);
  const typed = (name: string) => !!draft[name]?.trim();
  const unreadable = (name: string) => typed(name) && asNumber(draft[name]) === null;
  if ((type === 'money' && ['amount', 'guests', 'rooms'].some(unreadable)) || (type === 'number' && unreadable('value')))
    return t('请填写数字', 'Write a number');
  if (type === 'money' && draft.from && draft.to && draft.to < draft.from)
    return t('结束日期不能早于开始日期', 'The end cannot be before the start');
  if (type === 'link' && typed('value') && !/^https?:\/\/\S+$/i.test(draft.value.trim()))
    return t('链接应以 http:// 或 https:// 开头', 'A link starts with http:// or https://');
  return undefined;
}

export function ValueInput({
  criterion,
  draft,
  onChange,
  currencies,
  sources,
  near,
  needed,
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
  needed?: boolean;
  problem?: string;
  booking: BookingType;
}) {
  const { stay, asks } = booking;
  const { id, type, unit } = criterion;
  const label = criterionName(criterion);
  const icon = <CriterionIcon criterion={criterion} />;
  const about = { label, icon, part: id, error: problem };
  const put = (name: string) => (value: string) => onChange({ [name]: value });
  const input = (name: string, props: Partial<Parameters<typeof Input>[0]> = {}) => (
    <Input value={draft[name]} wrong={!!problem} onChange={put(name)} {...props} />
  );
  if (type === 'money') {
    const summary = [
      draft.from && draft.to ? dateRange(draft.from, draft.to) : t('日期未填', 'no dates'),
      ...(asks.includes('guests')
        ? [draft.guests ? guestsText(Number(draft.guests)) : t('人数未填', 'no guests')]
        : []),
      ...(draft.rooms ? [roomsText(Number(draft.rooms))] : []),
    ];
    const person = criterion.basis === 'person';
    const holds = [...(person ? [] : summary), draft.source ? <Site name={draft.source} /> : person && t('未填写', 'not filled in')].filter(Boolean);
    const label = t('价格来源', 'Price from');
    return (
      <>
        <Fields {...about} hint={needed ? t('请按网页填写', 'Copy it from the page') : undefined}>
          {input('amount', { kind: 'amount', inputMode: 'decimal', 'aria-label': t('金额', 'Amount'), placeholder: '0' })}
          <Select search label={t('币种', 'Currency')} value={draft.currency} options={currencies} onChange={put('currency')} />
          <span className="sub">{criterion.basis === 'person' ? each() : t('总额', 'in total')}</span>
          <Tick label={withTax()} checked={draft.tax === 'included'} onChange={(checked) => put('tax')(checked ? 'included' : 'unknown')} />
        </Fields>
        <Fold label={person ? label : t('价格条件', 'Holds for')} holds={holds} open={!!problem && asNumber(draft.amount) !== null}>
          {!person && (
            <Row>
              <Dates
                nights={stay}
                ends={[
                  { label: stay ? t('入住', 'Check-in') : t('日期', 'Date'), value: draft.from, onChange: put('from') },
                  { label: stay ? t('退房', 'Check-out') : t('结束日期', 'End date'), value: draft.to, onChange: put('to') },
                ]}
              />
              {asks.includes('guests') && (
                <Field label={t('人数', 'Guests')}>
                  <Stepper label={t('人数', 'Guests')} value={draft.guests} onChange={put('guests')} />
                </Field>
              )}
              {asks.includes('rooms') && (
                <Field label={t('房间数', 'Rooms')}>
                  <Stepper label={t('房间数', 'Rooms')} value={draft.rooms} onChange={put('rooms')} />
                </Field>
              )}
            </Row>
          )}
          <div className="field">
            <span>{label}</span>
            <SourceInput label={label} sources={sources} value={draft.source} onChange={put('source')} />
          </div>
        </Fold>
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
        </span>
        <span>
          {input('count', { kind: 'count', 'aria-label': t('评价条数', 'Number of reviews') })}
          {t('条评价', 'reviews')}
        </span>
        <span className="source">
          {t('来自', 'on')}
          <SourceInput label={t('评分来源', 'Site the rating is from')} sources={sources} value={draft.source} onChange={put('source')} />
        </span>
      </Fields>
    );
  if (type === 'bool')
    return <Tick label={label} icon={icon} part={id} checked={draft.value === 'true'} onChange={(checked) => put('value')(checked ? 'true' : '')} />;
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
