import type { CSSProperties } from 'react';
import {
  BOOKING_TYPES,
  BUILT_IN,
  keptLabel,
  partsOf,
  pictureLabel,
  PICTURES,
  type BookingType,
  type Words,
} from '../shared/booking-types.cjs';
import { Glyph, Icon, Menu } from './ui';
import { date, plain, t, tFor, timeRange } from './i18n';
import { CRITERION_ICONS, TYPE_ICONS } from './criterion-icons';
import { SELECTABLE } from '../shared/values.cjs';
import { AUTO } from '../shared/lines.cjs';
import type { Candidate, CriterionDraft } from './api';

// The words of the tables in `shared`, which are the same for different things: a type, a criterion and an option are called Parking.
type Use = 'type' | 'example' | 'top score' | 'booked for' | 'criterion' | 'option' | 'picture';
export const said = ([zh, en]: Words, use: Use) => tFor(use, zh, en);

// What a picture shows, as its reader calls it.
export function pictureName(label: string) {
  const words = pictureLabel(label);
  return words ? said(words, 'picture') : label;
}
export const keptPicture = (text: string) =>
  PICTURES.find((words) => plain(said(words, 'picture')) === plain(text))?.[1] ?? keptLabel(text);

// What a comparison starts from is stored in English, and was in Chinese for whoever read that until 2026-12-31. As long as nobody has
// renamed them, criteria and their options read in everybody's own language; any other word stays as it was typed.
type Named = Pick<CriterionDraft, 'label' | 'type'>;
type Optioned = Named & Pick<CriterionDraft, 'options'>;
const isOne = (words: Words, use: Use, text: string) => words.includes(text) || said(words, use) === text;
const builtIn = ({ label, type }: Named) => BUILT_IN.find((one) => one.type === type && isOne(one.label, 'criterion', label));
export function criterionName({ label, type }: Named) {
  const known = builtIn({ label, type });
  return known ? said(known.label, 'criterion') : label;
}
function builtInOption({ label, type, options }: Optioned, option: string) {
  if (!SELECTABLE.includes(type)) return undefined;
  const isOption = (pair: Words) => (word: string) => isOne(pair, 'option', word);
  // Known by its name, or by two of its options once it has another one: a single `None` says too little. One name may have had other
  // options before.
  return BUILT_IN.filter(
    (one) => one.options && (isOne(one.label, 'criterion', label) || one.options.filter((pair) => options.some(isOption(pair))).length > 1),
  ).flatMap((one) => one.options!).find((pair) => isOption(pair)(option));
}
export function optionName(criterion: Optioned, option: string) {
  const words = builtInOption(criterion, option);
  return words ? said(words, 'option') : option;
}
// The other way round: how what stands in a form is stored.
export const keptCriterion = (criterion: Named) => builtIn(criterion)?.label[1] ?? criterion.label;
export const keptOption = (criterion: Optioned, option: string) => builtInOption(criterion, option)?.[1] ?? option;

// One that nobody renamed has its own icon, any other that of its type. Beside a checkbox that would be a second one, so there it is only
// drawn where the icon says what is `typed` in.
export function CriterionIcon({ criterion, typed }: { criterion: Named; typed?: boolean }) {
  const own = CRITERION_ICONS[builtIn(criterion)?.icon ?? ''];
  return own || typed || criterion.type !== 'bool' ? <Glyph path={own ?? TYPE_ICONS[criterion.type]} /> : null;
}
export const TypeIcon = ({ type }: { type: BookingType }) => (
  <span className="type-icon" style={{ '--type': type.color } as CSSProperties}>
    <Glyph path={type.icon} />
  </span>
);

// Only fills in a new comparison: every criterion can be changed or removed after that.
export const startingCriteria = ({ criteria }: BookingType): CriterionDraft[] =>
  criteria.map(({ label, type, options = [], better = null, basis = 'total', unit = null }) => ({
    label: label[1],
    type,
    options: options.map(([, english]) => english),
    better,
    basis: type === 'money' ? basis : null,
    unit,
    line: AUTO,
  }));

// The icon of a comparison, which opens the list of types.
export const TypeMenu = ({ type, onChange }: { type: BookingType; onChange: (type: BookingType) => void }) => (
  <Menu
    label={t('类型：{type}', 'Type: {type}', { type: said(type.name, 'type') })}
    face={
      <>
        <TypeIcon type={type} />
        <Icon name="down" />
      </>
    }
    items={BOOKING_TYPES.map((one) => ({
      label: said(one.name, 'type'),
      icon: <TypeIcon type={one} />,
      on: one.id === type.id,
      run: () => onChange(one),
    }))}
  />
);

// When a candidate is booked for, in one line, or nothing when it is not. Beside opening hours it says what it is.
export function timesText(candidate: Candidate, { stay, hours }: BookingType) {
  if (!stay) {
    const [from, to] = [candidate.reservation_time, candidate.reservation_end_time].map(partsOf);
    const moment = (day: string | null, time: string | null) => [day && date(day), time].filter(Boolean).join(' ');
    // The day is named once when both are on it.
    const times = timeRange([moment(from.date, from.time), moment(to.date === from.date ? null : to.date, to.time)]);
    return times && hours ? `${said(hours.booked, 'booked for')} ${times}` : times;
  }
  const arrival = timeRange([candidate.check_in, candidate.check_in_end]);
  return [
    arrival && t('入住 {time}', 'Check-in {time}', { time: arrival }),
    candidate.check_out && t('退房截止 {time}', 'Check-out by {time}', { time: candidate.check_out }),
  ]
    .filter(Boolean)
    .join(' · ');
}
export const stayClocks = (): ['check_in' | 'check_in_end' | 'check_out', string][] => [
  ['check_in', t('入住时间', 'Check-in time')],
  ['check_in_end', t('入住截止', 'Check-in by')],
  ['check_out', t('退房截止', 'Check-out by')],
];
export const timesLabel = () => t('时间', 'Times');

// A few cards one behind the other, as candidates lie in a comparison.
export const Stack = ({ type }: { type?: BookingType }) => (
  <span className="stack" aria-hidden="true" style={{ '--type': type?.color } as CSSProperties}>
    <i />
    <i />
    <i>{type && <Glyph path={type.icon} />}</i>
  </span>
);

export function TypePicker({ onPick }: { onPick: (type: BookingType) => void }) {
  return (
    <div className="types">
      {BOOKING_TYPES.map((type) => (
        <button type="button" key={type.id} onClick={() => onPick(type)}>
          <Stack type={type} />
          <strong>{said(type.name, 'type')}</strong>
        </button>
      ))}
    </div>
  );
}
