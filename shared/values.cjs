'use strict';

const TYPES = ['text', 'number', 'stars', 'bool', 'choice', 'tags', 'date', 'money', 'rating', 'link'];
// The types answered with options: one of them, or any number.
const SELECTABLE = ['choice', 'tags'];
// A price says that taxes are included, or nothing about them: `unknown`. What was stored as `excluded` until 2026-12-29 reads as that too.
const TAX = ['unknown', 'included', 'excluded'];
// The types whose values have a lowest and a highest.
const RANKED = ['number', 'stars', 'money', 'rating', 'date'];
// What the candidates can be sorted by. The first is what everybody starts from, the last is a member's own order.
const SORTS = ['average', 'price', 'rating', 'added', 'custom'];
// How many stars there are to give. None at all is the same as not filled in.
const STARS = 5;
// The highest full score a rating may have.
const MAX_SCORE = 1000;
// The most characters each text takes. TREK takes no more than this for the name, address, website, phone, email and
// notes of a place.
const LENGTHS = {
  title: 120,
  label: 60,
  option: 60,
  unit: 12,
  name: 200,
  url: 2000,
  website: 500,
  address: 500,
  phone: 50,
  email: 254,
  notes: 1000,
  text: 1000,
  source: 80,
  query: 200,
  reason: 300,
  tripNotes: 2000,
};
// TREK 5.3.1 gives a plugin 256 MiB for its whole database, shared by every trip on the server, and takes request bodies up to 100 kB.
// So a picture is kept as text, sent in parts that fit such a body, next to a small copy for the overview.
const QUOTA = 256 * 2 ** 20;
const PICTURE = {
  // The longest side in pixels: the picture of an open candidate is at most 810 wide, and twice that is sharp on a 2x screen.
  side: 1600,
  chars: 360_000,
  part: 90_000,
  small: 480,
  smallChars: 60_000,
  label: 30,
  // More than one looks through. Even at their largest, 40 candidates with 6 each fit into what one trip may use.
  candidate: 12,
  // An eighth is left for everything that is not a picture, and no trip takes more than half of the rest.
  all: (QUOTA * 7) / 8,
  trip: (QUOTA * 7) / 16,
};

// How many options a criterion has at most, and how many colours they take turns in, as in Fieldnotes.
const OPTIONS = { max: 50, colours: 8 };

const string = (value, max) =>
  typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : undefined;
const finite = (value, min, max) => (typeof value === 'number' && value >= min && value <= max ? value : undefined);
const whole = (value, min, max) => (Number.isInteger(value) ? finite(value, min, max) : undefined);
const isDate = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().startsWith(value);
const isHttp = (value) => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};
// The same rule as `isEmail` in shared/src/place/place-hours.ts of TREK 5.3.1, which refuses a whole place for one that breaks it.
function isEmail(value) {
  const at = value.indexOf('@');
  return at > 0 && at === value.lastIndexOf('@') && !/\s/.test(value) && value.slice(at + 2, -1).includes('.');
}
// What a place of the trip takes, trimmed. A number to call is not checked any further, as in TREK: people write extensions and hours to
// it.
const checkPhone = (value) => string(value, LENGTHS.phone);
const checkEmail = (value) => {
  const email = string(value, LENGTHS.email);
  return email && isEmail(email) ? email : undefined;
};
// The same from a page or a shared text, or nothing: half a number is worse than none. A page may have a list of them, or a link.
const firstOf = (value) => (Array.isArray(value) ? value[0] : value);
const readPhone = (value) => {
  const phone = checkPhone(String(firstOf(value) ?? '').replace(/^\s*tel:/i, '').replace(/\s+/g, ' ')) ?? '';
  return /(?:\d\D*){5}/.test(phone) ? phone : '';
};
const readEmail = (value) => checkEmail(String(firstOf(value) ?? '').replace(/^\s*mailto:/i, '')) ?? '';
// The link as a place in the trip gets it, or null for none. What makes one too long is its query, which the page can do without.
function websiteOf(link) {
  if (!link || link.length <= LENGTHS.website) return link || null;
  const { origin, pathname } = new URL(link);
  return origin.length + pathname.length <= LENGTHS.website ? origin + pathname : null;
}
// Optional parts of a value: absent is fine, present has to be valid.
const optional = (value, check) => (value === null || value === undefined || value === '' ? null : check(value));

const CHECKS = {
  text: (value) => string(value, LENGTHS.text),
  number: (value) => finite(value, -1e9, 1e9),
  stars: (value) => whole(value, 1, STARS),
  bool: (value) => (typeof value === 'boolean' ? value : undefined),
  choice: (value, { options }) => (options.includes(value) ? value : undefined),
  tags: (value, { options }) =>
    Array.isArray(value) && value.length && new Set(value).size === value.length && value.every((one) => options.includes(one))
      ? value
      : undefined,
  date: (value) => (isDate(value) ? value : undefined),
  link: (value) => (string(value, LENGTHS.url) && isHttp(value) ? value.trim() : undefined),
  money: (value) =>
    complete({
      amount: finite(value?.amount, 0, 1e10),
      currency: /^[A-Z]{3}$/.test(value?.currency) ? value.currency : undefined,
      from: optional(value?.from, (date) => (isDate(date) ? date : undefined)),
      to: optional(value?.to, (date) => (isDate(date) ? date : undefined)),
      guests: optional(value?.guests, (count) => whole(count, 1, 99)),
      rooms: optional(value?.rooms, (count) => whole(count, 1, 99)),
      tax: TAX.includes(value?.tax) ? value.tax : undefined,
      source: optional(value?.source, (site) => string(site, LENGTHS.source)),
    }),
  rating: (value) =>
    complete({
      score: finite(value?.score, 0, value?.max),
      max: value?.max > 0 ? finite(value.max, 0, MAX_SCORE) : undefined,
      count: optional(value?.count, (count) => whole(count, 0, 1e9)),
      source: optional(value?.source, (site) => string(site, LENGTHS.source)),
    }),
};

function complete(value) {
  return Object.values(value).includes(undefined) ? undefined : value;
}

// The stored form of one cell, or undefined when it does not fit its criterion.
const checkValue = (criterion, value) => CHECKS[criterion.type](value, criterion);

// What a stored value becomes once its criterion has changed and its options got the names in `names`; `whole` is whether all of it fits.
function carried(criterion, value, names = new Map()) {
  const list = [value].flat().map((one) => names.get(one) ?? one);
  if (criterion.type === 'tags') {
    // Two may have the same name by now.
    const all = [...new Set(list)];
    const kept = all.filter((one) => criterion.options.includes(one));
    return { value: kept.length ? kept : undefined, whole: kept.length === all.length };
  }
  const one = list.length === 1 ? list[0] : undefined;
  const now = checkValue(criterion, criterion.type === 'text' && Array.isArray(value) ? list.join(', ') : one);
  return { value: now, whole: now !== undefined };
}

module.exports = {
  TYPES,
  SELECTABLE,
  RANKED,
  SORTS,
  STARS,
  MAX_SCORE,
  LENGTHS,
  PICTURE,
  OPTIONS,
  string,
  finite,
  whole,
  isDate,
  isHttp,
  checkPhone,
  checkEmail,
  readPhone,
  readEmail,
  websiteOf,
  optional,
  checkValue,
  carried,
};
