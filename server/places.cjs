'use strict';

const { fail } = require('./common.cjs');
const { searchAmap } = require('./amap.cjs');
const { fetchAllowed } = require('./fetch.cjs');
const { regionAt } = require('../shared/regions.cjs');
const { LENGTHS, finite, readPhone, readEmail } = require('../shared/values.cjs');

// The public index behind TREK's own place search, asked as server/src/nest/maps/trek-places.client.ts does in TREK 5.3.1. Without a key
// everyone shares one allowance. All it gets is the words, the language and a point that is about a kilometre exact.
const HOST = 'places.liketrek.com';
const RESULTS = 10;
const MAX_BYTES = 1_000_000;
// As in TREK, the point only helps while everything lies within one region.
const MAX_RADIUS_KM = 60;
const KM_PER_DEGREE = 111;
const LANGUAGE = /^[A-Za-z]{2,3}([_-][A-Za-z0-9]{2,8}){0,2}$/;

function middleOf(known) {
  if (!known.length) return null;
  const span = (name) => {
    const all = known.map((place) => place[name]);
    return { middle: (Math.min(...all) + Math.max(...all)) / 2, wide: (Math.max(...all) - Math.min(...all)) * KM_PER_DEGREE };
  };
  const [lat, lng] = [span('lat'), span('lng')];
  const radius = Math.hypot(lat.wide, lng.wide * Math.cos((lat.middle * Math.PI) / 180)) / 2;
  return radius <= MAX_RADIUS_KM ? { lat: lat.middle.toFixed(2), lng: lng.middle.toFixed(2) } : null;
}

const words = (value) => (typeof value === 'string' ? value.trim() : '');
// The regions of China where an address ends with its city, however the index names them.
const TO_THE_CITY = /^(TWN?|HKG?|MO|MAC|taiwan|hong kong|maca[ou])\b/i;
function countryName(code, lang) {
  try {
    return new Intl.DisplayNames([lang ?? 'en', 'en'], { type: 'region' }).of(code) ?? '';
  } catch {
    return words(code);
  }
}

function placeOf(hit, lang) {
  const osm = hit.source === 'openstreetmap';
  const { freeform, locality, postcode, region, country } = hit.address ?? {};
  const rest = TO_THE_CITY.test(words(country))
    ? [locality || region]
    : [locality, postcode, region, country && countryName(country, lang)];
  const parts = osm ? [hit.locality] : [freeform, ...rest];
  const local = words(hit.local_name);
  return {
    name: words(hit.name).slice(0, LENGTHS.name),
    // What is written on the building, where that is another word.
    local: local === words(hit.name) ? '' : local.slice(0, LENGTHS.name),
    address: [...new Set(parts.map(words).filter(Boolean))].join(', ').slice(0, LENGTHS.address),
    lat: hit.lat,
    lng: hit.lng,
    phone: readPhone(hit.contact?.phone),
    email: readEmail(hit.contact?.email),
    source: osm ? 'osm' : 'trek',
  };
}

// The parser quotes what it cannot read, and results do not belong in a log.
function listOf(bytes) {
  try {
    const { results } = JSON.parse(bytes.toString('utf8'));
    if (Array.isArray(results)) return results;
  } catch {
    // Said below.
  }
  throw new Error('No list of results.');
}

async function searchIndex(query, language, point, log) {
  const lang = typeof language === 'string' && LANGUAGE.test(language) ? language : undefined;
  const asked = new URLSearchParams({ q: query, limit: RESULTS, sources: 'index,osm', ...(lang && { lang }), ...point });
  try {
    const { bytes } = await fetchAllowed(`https://${HOST}/v1/search?${asked}`, {
      hosts: [HOST],
      accept: 'application/json',
      types: ['application/json'],
      maxBytes: MAX_BYTES,
    });
    const results = listOf(bytes);
    const places = results.filter((hit) => hit && typeof hit === 'object').map((hit) => placeOf(hit, lang));
    return places.filter(({ name, lat, lng }) => name && finite(lat, -90, 90) !== undefined && finite(lng, -180, 180) !== undefined);
  } catch (error) {
    log.warn(`No place search: ${error.message}`);
    return fail(502, error.answered === 429 ? 'search_quota' : 'search_failed', 'The place search did not answer.');
  }
}

// Who is asked, as in TREK: Amap first for a point in mainland China, if there is a key, and then the index. Without a point Amap is only
// asked about what the index does not know. Everywhere else it is not asked at all.
async function searchPlaces(query, language, places, { config, log }) {
  const known = places.filter(({ lat, lng }) => Number.isFinite(lat) && Number.isFinite(lng));
  const point = middleOf(known);
  const regions = point ? [regionAt({ lat: Number(point.lat), lng: Number(point.lng) })] : known.map(regionAt);
  const naver = regions.includes('KR') || /\p{Script=Hangul}/u.test(query);
  const key = typeof config.amap_key === 'string' ? config.amap_key.trim() : '';
  const inAmap = () => searchAmap(query, point, key, log);
  const inIndex = () => searchIndex(query, language, point, log);
  if (!key || !(regions.includes('CN') || !known.length)) return { places: await inIndex(), naver };
  if (point) {
    const found = await inAmap();
    return { places: found.length ? found : await inIndex(), naver };
  }
  // What went wrong with the index only matters if Amap does not know the place either.
  const [found, problem] = await inIndex().then((all) => [all], (error) => [[], error]);
  const more = found.length ? found : await inAmap();
  if (!more.length && problem) throw problem;
  return { places: more, naver };
}

module.exports = { HOST, searchPlaces };
