'use strict';

const { fail } = require('./common.cjs');
const { simplified } = require('./hans.cjs');
const { fetchAllowed } = require('./fetch.cjs');
const { toAmap, fromAmap } = require('../shared/gcj.cjs');
const { LENGTHS, finite } = require('../shared/values.cjs');

// Amap's place search, https://lbs.amap.com/api/webservice/guide/api-advanced/newpoisearch (read 2026-12-30), with the key of the admin.
// That key is part of the address, so no address and nothing that Amap or the parser wrote may get into a message or a log.
const HOST = 'restapi.amap.com';
const TIMEOUT_MS = 5000;
const MAX_BYTES = 1_000_000;
const PAGE = 25;
const RESULTS = 10;
const RADIUS_M = 50_000;
const KEYWORDS = 80;

// What an admin can do something about, from https://lbs.amap.com/api/webservice/guide/tools/info.
const REASONS = [
  [['10001', '10013'], 'the key is not valid'],
  [['10009'], 'the key is for another platform; it has to be one for “Web服务”'],
  [['10005', '10006', '10007', '10008'], 'the key is restricted to other servers, or wants a signature'],
  [['10002', '10012', '10041', '20011'], 'the key may not use this search'],
  [['10003', '10044', '40000', '40002'], 'the allowance is used up'],
  [['10004', '10010', '10014', '10015', '10019', '10020', '10021', '10029'], 'too many requests at once'],
];

// Letters and digits only, in one script and one case.
const plain = (text) => simplified(text.normalize('NFKC').toLowerCase()).replace(/[^\p{L}\p{N}]/gu, '');
const pieces = (text) => text.split(/[^\p{L}\p{N}]+/u).map(plain).filter(Boolean);
// A place may be written with its province, city or district before it, with or without what kind of area that is.
const areasOf = ({ pname, cityname, adname }) =>
  [pname, cityname, adname].map((name) => plain(textOf(name))).filter(Boolean)
    .flatMap((name) => [name, name.replace(/(特别行政区|自治区|自治州|自治县|地区|省|市|区|县|旗)$/, '')])
    .filter((name) => name.length > 1);
const withoutAreas = (piece, areas) => {
  const area = areas.find((name) => piece.startsWith(name) && piece !== name);
  return area ? [piece, ...withoutAreas(piece.slice(area.length), areas)] : [piece];
};

// Amap answers with something even if nothing fits. So every word has to be in the name or be the area it lies in, and one of them has to
// be in the name; only a word with a number, as in a street address, may be in the address instead. A name that is part of a longer word
// counts once it is most of that: `东方明珠` for `东方明珠塔`, but not `西湖` for `西湖音乐喷泉`.
function answers(query, poi) {
  const areas = areasOf(poi);
  const names = withoutAreas(plain(textOf(poi.name)), areas);
  const address = plain(textOf(poi.address));
  const isMostOf = (name, word) => word.includes(name) && name.length * 3 >= word.length * 2;
  const isNamed = (word) =>
    names[0].includes(word) || names.some((name) => isMostOf(name, word)) || (/\d/.test(word) && address.includes(word));
  const named = (piece) => withoutAreas(piece, areas).some(isNamed);
  const asked = pieces(query);
  return asked.some(named) && asked.every((piece) => named(piece) || areas.includes(piece));
}

// Where a field is empty, Amap sends an empty list.
const textOf = (value) => (typeof value === 'string' ? value.trim() : '');
// Whatever else it knows is left to the other search.
const isMainland = ({ adcode }) => /^[1-6]\d{5}$/.test(textOf(adcode));

function placeOf(poi) {
  const [lng, lat] = textOf(poi.location).split(',').map((part) => finite(part === '' ? NaN : Number(part), -180, 180));
  if (lat === undefined || lng === undefined) return null;
  const area = [...new Set([poi.pname, poi.cityname, poi.adname].map(textOf))].join('');
  return {
    name: textOf(poi.name).slice(0, LENGTHS.name),
    local: '',
    address: (area + textOf(poi.address)).slice(0, LENGTHS.address),
    ...fromAmap(lat, lng),
    source: 'amap',
  };
}

function listOf(bytes) {
  let answer;
  try {
    answer = JSON.parse(bytes.toString('utf8'));
  } catch {
    fail(502, 'search_failed', 'the answer is not readable');
  }
  if (answer?.status === '1' && Array.isArray(answer.pois)) return answer.pois.filter((poi) => poi && typeof poi === 'object');
  const code = /^\d{5}$/.test(answer?.infocode) ? answer.infocode : 'none';
  const reason = REASONS.find(([codes]) => codes.includes(code))?.[1] ?? 'it refused the search';
  return fail(502, 'search_failed', `${reason} (infocode ${code})`);
}

// One request: around the point, or everywhere in China without one. No answer is as good as an empty one, but the log says why.
async function searchAmap(query, point, key, log) {
  const around = point && toAmap(Number(point.lat), Number(point.lng));
  const asked = new URLSearchParams({
    keywords: query.slice(0, KEYWORDS),
    page_size: PAGE,
    ...(around && { location: `${around.lng.toFixed(6)},${around.lat.toFixed(6)}`, radius: RADIUS_M, sortrule: 'weight' }),
    key,
  });
  try {
    const { bytes } = await fetchAllowed(`https://${HOST}/v5/place/${around ? 'around' : 'text'}?${asked}`, {
      hosts: [HOST],
      accept: 'application/json',
      types: ['application/json'],
      maxBytes: MAX_BYTES,
      timeout: TIMEOUT_MS,
    });
    const fitting = listOf(bytes).filter((poi) => isMainland(poi) && answers(query, poi));
    return fitting.map(placeOf).filter((place) => place?.name).slice(0, RESULTS);
  } catch (error) {
    // Only what was written here; whatever else went wrong is told by its kind.
    const known = error.code === 'search_failed' || error.code === 'read_failed';
    const late = [error.name, error.cause?.name].includes('TimeoutError');
    log.warn(`No search in Amap: ${known ? error.message : late ? 'no answer in time' : 'no connection'}`);
    return [];
  }
}

module.exports = { HOST, searchAmap };
