'use strict';

const { isClock } = require('./booking-types.cjs');

// The opening hours of a place, as seven days from Monday on. A day is `{ closed: true }`, one span as TREK has it (`{ closed: false, open,
// close }`), or two of them (`{ closed: false, lunch: { open, close }, dinner: { open, close } }`), of which one left out is not served. A
// time may be missing, and one that is not after the opening belongs to the next day.
const DAYS = 7;
const MEALS = ['lunch', 'dinner'];
const ALL_DAY = { open: '00:00', close: '23:59' };
// In between, most kitchens have their break.
const BREAK = '16:00';

const isAllDay = ({ open, close }) => open === ALL_DAY.open && (close === ALL_DAY.close || close === ALL_DAY.open);
const isSplit = (day) => MEALS.some((meal) => day[meal]);
const isBlank = (day) => !day.closed && !day.open && !day.close && !isSplit(day);
const isSame = (one, other) => JSON.stringify(one) === JSON.stringify(other);

// Each gives undefined for what is not one.
function spanOf(value) {
  if (typeof value !== 'object' || value === null) return undefined;
  const times = ['open', 'close'].flatMap((name) => (value[name] ? [[name, value[name]]] : []));
  return times.every(([, time]) => isClock(time)) ? Object.fromEntries(times) : undefined;
}
function dayOf(value) {
  if (typeof value?.closed !== 'boolean') return undefined;
  if (value.closed) return { closed: true };
  const meals = MEALS.map((meal) => [meal, value[meal] ? spanOf(value[meal]) : {}]).filter(([, one]) => !isSame(one, {}));
  const span = spanOf(value);
  if (!span || meals.some(([, one]) => !one) || (meals.length && !isSame(span, {}))) return undefined;
  return { closed: false, ...span, ...Object.fromEntries(meals) };
}

// What is wrong with a day of two spans, as the part to blame: lunch comes first, and neither runs into the other.
function clashOf({ lunch, dinner }) {
  if (!lunch || !dinner) return undefined;
  const [first, last] = [lunch.open ?? lunch.close, dinner.open ?? lunch.close];
  if (lunch.open && lunch.close && lunch.close <= lunch.open) return 'lunch.close';
  if (dinner.open && (lunch.close ? dinner.open < lunch.close : dinner.open <= lunch.open)) return 'dinner.open';
  if (dinner.close && dinner.close > first && dinner.close <= last) return 'dinner.close';
  return undefined;
}

// The week as it is stored, null when it says nothing, and undefined when it is not one.
function checkWeek(value) {
  if (!Array.isArray(value) || value.length !== DAYS) return undefined;
  const week = value.map(dayOf);
  if (week.some((day) => !day || clashOf(day))) return undefined;
  return week.every(isBlank) ? null : week;
}

// Two spans as one, from the first opening to the last closing, as TREK puts those of a day together in `weekFromPeriods`.
function joined({ lunch, dinner }) {
  const [open, close] = [(lunch ?? dinner)?.open, (dinner ?? lunch)?.close];
  return { ...(open && { open }), ...(close && { close }) };
}

// One span as two. What ends before the break is lunch and what begins after it dinner; one that goes on through it keeps its first and
// last time, so that only those of the break are left to fill in.
function parted({ open, close }) {
  const from = open ?? close;
  if (!from) return {};
  const span = { ...(open && { open }), ...(close && { close }) };
  if (from >= BREAK) return { dinner: span };
  return open && close && (close > BREAK || close <= open) ? { lunch: { open }, dinner: { close } } : { lunch: span };
}

// As a place of TREK takes it, which has one span a day. Null when there is nothing to say.
const placeHours = (week) =>
  week && JSON.stringify(week.map((day) => (isSplit(day) ? { closed: false, ...joined(day) } : day)));

// Days that follow each other and have the same hours, as one: `from` and `to` are their places in the week.
function runsOf(week) {
  const runs = [];
  week.forEach((day, at) => {
    if (runs.length && isSame(runs.at(-1).day, day)) runs.at(-1).to = at;
    else runs.push({ from: at, to: at, day });
  });
  return runs;
}

module.exports = { DAYS, MEALS, ALL_DAY, isAllDay, isSplit, isBlank, clashOf, checkWeek, joined, parted, placeHours, runsOf };
