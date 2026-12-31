import { Fragment, useContext, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Dots, Foot, Glyph, Icon, Phone, Time, tip } from './ui';
import { timesText } from './booking-type';
import { clauses, dayName, labelled, list, statements, t, timeRange } from './i18n';
import { CRITERION_ICONS } from './criterion-icons';
import { ALL_DAY, clashOf, DAYS, isAllDay, isBlank, isSplit, joined, MEALS, parted, runsOf } from '../shared/hours.cjs';
import type { Meal, OpenDay, Span, Week } from '../shared/hours.cjs';
import type { BookingType } from '../shared/booking-types.cjs';
import type { Candidate } from './api';

// In the words of TREK's own form for a place.
export const hoursLabel = () => t('营业时间', 'Opening hours');
const closed = () => t('休息', 'Closed');
const allDay = () => t('24 小时营业', 'Open 24 hours');
const mealName = (meal: Meal) => (meal === 'lunch' ? t('午餐', 'Lunch') : t('晚餐', 'Dinner'));

const spanText = ({ open, close }: Span) => (open || close ? timeRange([open ?? '…', close ?? '…']) : '–');
function dayTexts(day: OpenDay) {
  if (day.closed) return [closed()];
  if (isAllDay(day)) return [allDay()];
  return isSplit(day) ? MEALS.flatMap((meal) => (day[meal] ? [`${mealName(meal)} ${spanText(day[meal])}`] : [])) : [spanText(day)];
}
function daysText(from: number, to: number) {
  if (to - from === DAYS - 1) return t('每天', 'Every day');
  if (from === to) return dayName(from);
  const [first, last] = [from, to].map((day) => dayName(day));
  return to - from > 1 ? t('{from}至{to}', '{from}–{to}', { from: first, to: last }) : list([first, last]);
}
const linesOf = (week: Week) => runsOf(week).map(({ from, to, day }) => ({ days: daysText(from, to), hours: dayTexts(day), day }));

// All of it in one line, for the notes in the trip.
export const hoursText = (week: Week) =>
  statements(
    linesOf(week).map(({ days, hours, day }) =>
      day.closed ? t('{days}休息', '{days} Closed', { days }) : `${days} ${clauses(hours)}`,
    ),
  );

const Hours = ({ week }: { week: Week }) => (
  <span className="hours">
    {linesOf(week).map(({ days, hours }) => (
      <Fragment key={days}>
        <span>{days} </span>
        <span>
          {hours.map((text) => (
            <span key={text}>{text} </span>
          ))}
        </span>
      </Fragment>
    ))}
  </span>
);

// When a candidate is open, and below that what it is booked for; nothing when it has neither.
export function timesOf(candidate: Candidate, type: BookingType) {
  const week = type.hours && candidate.opening_hours;
  const booked = timesText(candidate, type);
  if (!week && !booked) return null;
  return (
    <>
      {week && <Hours week={week} />}
      {booked && <Dots text={booked} />}
    </>
  );
}

// What is entered for a day. Each way to fill it in keeps its own times, so a switch that is turned back brings them back.
type Entry = { state: 'open' | 'closed' | 'allDay'; split: boolean; one: Span; lunch: Span; dinner: Span };
type Entries = Entry[] | null;

export const entriesOf = (week: Week | null): Entries =>
  week &&
  week.map((day) => {
    const { closed, open, close, lunch = {}, dinner = {} } = day;
    const around = !closed && isAllDay(day);
    const state = closed ? 'closed' : around ? 'allDay' : 'open';
    return { state, split: isSplit(day), one: around ? {} : { open, close }, lunch, dinner };
  });
const filled = (span: Span) => !!(span.open || span.close);
const given = ({ open, close }: Span): Span => ({ ...(open && { open }), ...(close && { close }) });
const mealsOf = ({ lunch, dinner }: Entry) => ({
  ...(filled(lunch) && { lunch: given(lunch) }),
  ...(filled(dinner) && { dinner: given(dinner) }),
});
function dayOf(entry: Entry): OpenDay {
  if (entry.state === 'closed') return { closed: true };
  if (entry.state === 'allDay') return { closed: false, ...ALL_DAY };
  return { closed: false, ...(entry.split ? mealsOf(entry) : given(entry.one)) };
}
// As it is stored, in which an empty week is none.
export function weekOf(entries: Entries): Week | null {
  const week = entries?.map(dayOf) ?? [];
  return week.every(isBlank) ? null : week;
}

const isSame = (one: Span, other: Span) => JSON.stringify(given(one)) === JSON.stringify(given(other));
function divided(entry: Entry): Entry {
  if (entry.split) return entry.state === 'open' ? { ...entry, split: false, one: joined(mealsOf(entry)) } : { ...entry, state: 'open' };
  // The two it was made of before, unless it has been changed since.
  const back = isSame(joined(mealsOf(entry)), entry.one);
  return { ...entry, state: 'open', split: true, ...(!back && { lunch: {}, dinner: {}, ...parted(given(entry.one)) }) };
}

// By day and part, as `0.dinner.open`.
export function hoursProblems(entries: Entries) {
  const texts = {
    'lunch.close': t('午餐须在晚餐前结束', 'Lunch must end before dinner starts'),
    'dinner.open': t('晚餐须在午餐结束后开始', 'Dinner must start after lunch ends'),
    'dinner.close': t('晚餐须在次日午餐前结束', 'Dinner must end before lunch the next day'),
  };
  return Object.fromEntries(
    (weekOf(entries) ?? []).flatMap((day, index) => {
      const part = clashOf(day);
      return part ? [[`${index}.${part}`, texts[part]]] : [];
    }),
  );
}

// The week as TREK has it in its form for a place, with lunch and dinner apart where there are `meals`.
export function HoursField({
  entries,
  meals,
  problems,
  onChange,
}: {
  entries: Entries;
  meals: boolean;
  problems: Record<string, string>;
  onChange: (entries: Entries) => void;
}) {
  const phone = useContext(Phone);
  const box = useRef<HTMLDivElement>(null);
  // Adding and removing take away the button that was pressed, so the focus goes to what is there instead.
  const moved = useRef(false);
  const put = (next: Entries) => {
    moved.current = true;
    onChange(next);
  };
  useLayoutEffect(() => {
    if (moved.current) box.current!.querySelector<HTMLElement>(entries && !phone ? 'input' : 'button')?.focus();
    moved.current = false;
  }, [!entries]);
  if (!entries)
    return (
      <div ref={box}>
        <button type="button" className="unset" onClick={() => put(entriesOf(Array(DAYS).fill({ closed: false })))}>
          <Icon name="plus" />
          {t('添加营业时间', 'Add opening hours')}
        </button>
      </div>
    );
  const set = (at: number, change: Partial<Entry>) =>
    onChange(entries.map((entry, index) => (index === at ? { ...entry, ...change } : entry)));
  const splits = meals || entries.some(({ split }) => split);
  const copies = t('将星期一的时间用于每一天', 'Use Monday\'s hours for every day');
  const removes = t('移除营业时间', 'Remove opening hours');
  return (
    <div ref={box} className="week-of" role="group" aria-label={hoursLabel()}>
      <div className="head">
        <span>{hoursLabel()}</span>
        <button
          type="button"
          className="round"
          aria-label={copies}
          {...tip(copies)}
          onClick={() => onChange(entries.map(() => entries[0]))}
        >
          <Icon name="copy" />
        </button>
        <button type="button" className="round" aria-label={removes} {...tip(removes)} onClick={() => put(null)}>
          <Icon name="close" />
        </button>
      </div>
      <div className="week">
        {entries.map((entry, index) => {
          const name = dayName(index, 'long');
          const toggle = (on: boolean, label: string, face: ReactNode, change: Partial<Entry>) => (
            <button
              type="button"
              role="switch"
              aria-checked={on}
              aria-label={labelled(name, label)}
              {...tip(label)}
              onClick={() => set(index, change)}
            >
              {face}
            </button>
          );
          const is = (state: Entry['state']) => entry.state === state;
          const end = (part: 'one' | Meal, end: 'open' | 'close', word: string) => (
            <Time
              label={[name, part !== 'one' && mealName(part), word].filter(Boolean).join(' ')}
              value={entry[part][end] ?? ''}
              wrong={!!problems[`${index}.${part}.${end}`]}
              onChange={(time) => set(index, { [part]: { ...entry[part], [end]: time } })}
            />
          );
          return (
            <div key={index} className="day" role="group" aria-label={name}>
              <b>{dayName(index)}</b>
              <div className="open-of">
                {!is('open') && <span className="sub">{is('closed') ? closed() : allDay()}</span>}
                {is('open') &&
                  (entry.split ? MEALS : (['one'] as const)).map((part) => (
                    <span key={part} className="span-of">
                      {part !== 'one' && <span className="meal">{mealName(part)}</span>}
                      {end(part, 'open', part === 'one' ? t('开门', 'opens') : t('开始', 'starts'))}
                      <i>–</i>
                      {end(part, 'close', part === 'one' ? t('关门', 'closes') : t('结束', 'ends'))}
                      <Foot error={problems[`${index}.${part}.open`] ?? problems[`${index}.${part}.close`]} />
                    </span>
                  ))}
              </div>
              <div className="switches">
                {splits && toggle(is('open') && entry.split, t('分午餐和晚餐', 'Separate lunch and dinner'), t('午晚', 'L/D'), divided(entry))}
                {toggle(is('allDay'), allDay(), '24h', { state: is('allDay') ? 'open' : 'allDay' })}
                {toggle(is('closed'), closed(), <Glyph path={CRITERION_ICONS.door} />, { state: is('closed') ? 'open' : 'closed' })}
              </div>
            </div>
          );
        })}
      </div>
      {splits && (
        <p className="sub">
          {t(
            '有午休时，按“午晚”分开填写。留空的一餐表示不营业。',
            'If it closes between lunch and dinner, press “L/D”. A meal left empty counts as closed.',
          )}
        </p>
      )}
    </div>
  );
}
