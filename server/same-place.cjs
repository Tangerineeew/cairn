'use strict';

const { plain } = require('./hans.cjs');
const { DAYS } = require('../shared/hours.cjs');
const { websiteOf } = require('../shared/values.cjs');

// Which places of the trip may be the one a candidate is about. Nothing here is certain, so the person chooses; one that is only like it
// must not be offered, and what is offered is chosen from the start only where the name is the same and the spot does not say otherwise.

// Two maps put one place this far apart at most, and beyond the second it is another branch.
const NEAR_M = 150;
const ASTRAY_M = 1000;
const M_PER_DEGREE = 111_195;

function metres(one, other) {
  if ([one, other].some(({ lat, lng }) => !Number.isFinite(lat) || !Number.isFinite(lng))) return null;
  const across = (one.lng - other.lng) * Math.cos((one.lat * Math.PI) / 180);
  return Math.round(Math.hypot(one.lat - other.lat, across) * M_PER_DEGREE);
}

// What a kind of place calls itself, simplified as `plain` has it.
const KINDS = {
  hotel: ['酒店', '旅馆', '宾馆', '旅店', '民宿', 'ホテル', '호텔', 'hotel', 'hostel', 'ryokan', 'guesthouse'],
  restaurant: ['餐厅', '餐馆', '饭店', '食堂', '咖啡馆', '咖啡厅', '咖啡店', 'レストラン', 'カフェ', '식당', '카페', 'restaurant', 'cafe'],
  parking: ['停车场', '停车库', '驻车场', 'パーキング', '주차장', 'parking', 'carpark'],
};
// Has other places inside, so `… restaurant` after the name of one is not that place itself.
const HOUSES = [
  ...['塔', '大厦', '大楼', '百货', '商场', '广场', '购物', '车站', '机场', '博物馆', '美术馆', '公园', 'タワー', 'ビル', '타워', '백화점'],
  ...['tower', 'building', 'mall', 'plaza', 'store', 'station', 'airport', 'museum', 'park'],
];
const BRANCH = /(?:本店|支店|分店|总店|店|branch|본점|지점|점)$/;

// Whether the longer name is the shorter one with its branch, its street or its kind of place behind or before it.
function isWithin(candidate, place, type) {
  const [short, long] = [candidate, place].map(({ name }) => plain(name)).sort((one, other) => one.length - other.length);
  // Two characters are a name in Chinese, not in Latin letters.
  if (short.length < (/^[\x00-\x7f]*$/.test(short) ? 4 : 2) || !long.includes(short)) return false;
  const more = long.replace(short, '');
  if (/\p{N}/u.test(more)) return false;
  const others = Object.entries(KINDS).flatMap(([kind, words]) => (kind === type ? [] : words));
  if (KINDS[type]?.includes(more)) return ![...others, ...HOUSES].some((word) => short.includes(word));
  const street = more.replace(BRANCH, '');
  return !street || (street.length > 1 && [candidate, place].some(({ address }) => plain(address ?? '').includes(street)));
}

// Where a link leads, without what only says where it was found. The front page of a site is that of all its branches.
function pageOf(link) {
  let url;
  try {
    url = new URL(websiteOf(link));
  } catch {
    return null;
  }
  for (const name of [...url.searchParams.keys()]) if (/^(?:utm_|gclid$|fbclid$)/.test(name)) url.searchParams.delete(name);
  const path = url.pathname.replace(/\/+$/, '') + url.search;
  return path && url.hostname.replace(/^www\./, '') + path;
}

const numbersIn = (address) => (address ?? '').normalize('NFKC').match(/\d+/g) ?? [];
function atOtherNumber(one, other) {
  const [mine, theirs] = [one, other].map(({ address }) => numbersIn(address));
  return mine.length > 0 && theirs.length > 0 && !mine.some((number) => theirs.includes(number));
}

// Those that may be it, the likeliest first; `same` for one that is taken to be it.
function matching(candidate, places, type) {
  const [name, page] = [plain(candidate.name), pageOf(candidate.website)];
  return places
    .flatMap((place) => {
      const distance = metres(candidate, place);
      if (distance > ASTRAY_M) return [];
      const near = distance !== null && distance <= NEAR_M;
      const named = !!name && plain(place.name) === name;
      if (!named && !(page && pageOf(place.website) === page) && !(near && isWithin(candidate, place, type))) return [];
      return [{ place, distance, same: named && (near || (distance === null && !atOtherNumber(candidate, place))) }];
    })
    .sort((one, other) => other.same - one.same || (one.distance ?? ASTRAY_M) - (other.distance ?? ASTRAY_M));
}

const isBlank = (value) => value === null || value === undefined || String(value).trim() === '';
// TREK keeps them as text. What cannot be read is somebody's all the same.
function saysNoHours(value) {
  if (isBlank(value)) return true;
  try {
    const week = JSON.parse(value);
    return Array.isArray(week) && week.length === DAYS && week.every((day) => !day.closed && !day.open && !day.close);
  } catch {
    return false;
  }
}
// What a place has nothing in, which is all that may be written into one that somebody else made.
const gapsOf = (place) => [
  ...(isBlank(place.lat) && isBlank(place.lng) ? ['lat', 'lng'] : []),
  ...(saysNoHours(place.opening_hours) ? ['opening_hours'] : []),
  ...['address', 'website', 'phone', 'email', 'category_id', 'notes'].filter((name) => isBlank(place[name])),
];

module.exports = { matching, metres, gapsOf };
