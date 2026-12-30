import type { CSSProperties } from 'react';
import { BOOKING_TYPES, BUILT_IN, partsOf, pictureLabel, type BookingType, type Words } from '../shared/booking-types.cjs';
import { Glyph, Icon, Menu } from './ui';
import { date, t } from './i18n';
import { CRITERION_ICONS, TYPE_ICONS } from './criterion-icons';
import { SELECTABLE } from '../shared/values.cjs';
import { AUTO } from '../shared/lines.cjs';
import type { Candidate, Category, CriterionDraft } from './api';

export const said = ([zh, en]: Words) => t(zh, en);

// What a picture shows, as its reader calls it.
export function pictureName(label: string) {
  const words = pictureLabel(label);
  return words ? said(words) : label;
}

// The criteria a comparison starts from are stored in the language of whoever made it. As long as nobody has renamed them, they and
// their options read in everybody's own; any other word stays as it was typed.
type Named = Pick<CriterionDraft, 'label' | 'type'>;
const builtIn = ({ label, type }: Named) => BUILT_IN.find((one) => one.type === type && one.label.includes(label));
export function criterionName({ label, type }: Named) {
  const known = builtIn({ label, type });
  return known ? said(known.label) : label;
}
// One that nobody renamed has its own icon, any other that of its type. Beside a checkbox that would be a second one, so there it is only
// drawn where the icon says what is `typed` in.
export function CriterionIcon({ criterion, typed }: { criterion: Named; typed?: boolean }) {
  const own = CRITERION_ICONS[builtIn(criterion)?.icon ?? ''];
  return own || typed || criterion.type !== 'bool' ? <Glyph path={own ?? TYPE_ICONS[criterion.type]} /> : null;
}
export function optionName({ label, type, options }: Named & Pick<CriterionDraft, 'options'>, option: string) {
  if (!SELECTABLE.includes(type)) return option;
  // Known by its name, or by two of its options once it has another one: a single `None` says too little.
  const words = BUILT_IN.find(
    (one) => one.options && (one.label.includes(label) || one.options.filter((pair) => pair.some((word) => options.includes(word))).length > 1),
  )?.options!.find((pair) => pair.includes(option));
  return words ? said(words) : option;
}

export const TypeIcon = ({ type }: { type: BookingType }) => (
  <span className="type-icon" style={{ '--type': type.color } as CSSProperties}>
    <Glyph path={type.icon} />
  </span>
);

// Only fills in a new comparison: every criterion can be changed or removed after that.
export const startingCriteria = ({ criteria }: BookingType): CriterionDraft[] =>
  criteria.map(({ label, type, options = [], better = null, basis = 'total', unit = null }) => ({
    label: said(label),
    type,
    options: options.map(said),
    better,
    basis: type === 'money' ? basis : null,
    unit,
    line: AUTO,
  }));

// The categories belong to whoever runs this TREK, who may have renamed or deleted the ones it came with.
export function usualCategory({ category: [icon, english], name }: BookingType, categories: Category[]) {
  const names = [english, ...name].map((word) => word.toLowerCase());
  return (
    categories.find((one) => names.includes(one.name.toLowerCase())) ?? categories.find((one) => one.icon === icon)
  )?.id;
}

// The icon of a comparison, which opens the list of types.
export const TypeMenu = ({ type, onChange }: { type: BookingType; onChange: (type: BookingType) => void }) => (
  <Menu
    label={t(`类型：${said(type.name)}`, `Type: ${said(type.name)}`)}
    face={
      <>
        <TypeIcon type={type} />
        <Icon name="down" />
      </>
    }
    items={BOOKING_TYPES.map((one) => ({
      label: said(one.name),
      icon: <TypeIcon type={one} />,
      on: one.id === type.id,
      run: () => onChange(one),
    }))}
  />
);

// The times of a candidate in one line, or nothing when it has none.
export function timesText(candidate: Candidate, { stay }: BookingType) {
  if (!stay) {
    const [from, to] = [candidate.reservation_time, candidate.reservation_end_time].map(partsOf);
    const moment = (day: string | null, time: string | null) => [day && date(day), time].filter(Boolean).join(' ');
    // The day is named once when both are on it.
    return [moment(from.date, from.time), moment(to.date === from.date ? null : to.date, to.time)]
      .filter(Boolean)
      .join(' – ');
  }
  const arrival = [candidate.check_in, candidate.check_in_end].filter(Boolean).join(' – ');
  return [
    arrival && t(`入住 ${arrival}`, `Check-in ${arrival}`),
    candidate.check_out && t(`退房 ${candidate.check_out}`, `Check-out ${candidate.check_out}`),
  ]
    .filter(Boolean)
    .join(' · ');
}
export const stayClocks = (): ['check_in' | 'check_in_end' | 'check_out', string][] => [
  ['check_in', t('入住时间', 'Check-in time')],
  ['check_in_end', t('入住截止', 'Check-in until')],
  ['check_out', t('退房时间', 'Check-out time')],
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
          <strong>{said(type.name)}</strong>
        </button>
      ))}
    </div>
  );
}
