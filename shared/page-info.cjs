'use strict';

const { LENGTHS, readPhone, readEmail } = require('./values.cjs');

// Reads what a lodging or restaurant page says about itself. The server uses it on pages it fetched, the client on what the
// bookmark button copied, so both understand the same pages.
const TYPES = new Set([
  'Hotel',
  'LodgingBusiness',
  'VacationRental',
  'Hostel',
  'Motel',
  'Resort',
  'BedAndBreakfast',
  'Apartment',
  'House',
  'Restaurant',
  'FoodEstablishment',
  'CafeOrCoffeeShop',
  'BarOrPub',
  'Bakery',
  'LocalBusiness',
  'TouristAttraction',
]);

const text = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
// Number('') is 0, so an empty field has to be ruled out first.
const number = (value) =>
  value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
const list = (value) => (Array.isArray(value) ? value : value === null || value === undefined ? [] : [value]);

function nodes(value, depth = 0) {
  if (depth > 4) return [];
  return list(value)
    .filter((node) => node && typeof node === 'object')
    .flatMap((node) => (Array.isArray(node) ? nodes(node, depth + 1) : [node, ...nodes(node['@graph'], depth + 1)]));
}

function address(value) {
  if (typeof value !== 'object' || value === null) return text(value, LENGTHS.address);
  const parts = [value.addressRegion, value.addressLocality, value.streetAddress]
    .map((part) => text(part, 300))
    .filter(Boolean);
  // Some sites repeat the region and city inside the street line.
  return parts
    .filter(
      (part, index) =>
        !parts.some((other, at) => at !== index && other.includes(part) && (other !== part || at < index)),
    )
    .join(' ')
    .slice(0, LENGTHS.address);
}

function coordinates(node) {
  const map = /[?&]center=(-?[\d.]+)(?:,|%2c)(-?[\d.]+)/i.exec(typeof node.hasMap === 'string' ? node.hasMap : '');
  const lat = number(node.latitude ?? node.geo?.latitude ?? map?.[1]);
  const lng = number(node.longitude ?? node.geo?.longitude ?? map?.[2]);
  const valid = lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0);
  return valid ? { lat, lng } : { lat: null, lng: null };
}

// `latitude,longitude` as the page has it in other places. Where these differ, nothing tells which one is meant.
function pinned(at) {
  const [only, other] = new Set(list(at));
  const pair = other === undefined && typeof only === 'string' && /^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(only);
  return coordinates({ latitude: pair?.[1], longitude: pair?.[2] });
}

function rating(value) {
  const score = number(value?.ratingValue);
  const max = number(value?.bestRating) ?? 5;
  if (score === null || score <= 0 || score > max) return null;
  return { score, max, count: number(value.ratingCount ?? value.reviewCount) };
}

function image(value, base) {
  const first = list(value)[0];
  const raw = typeof first === 'object' ? (first?.url ?? first?.contentUrl) : first;
  if (typeof raw !== 'string' || !raw) return '';
  try {
    const url = new URL(raw, base);
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function pageInfo({ url, title = '', og = {}, ld = [], at = [] }) {
  const found = nodes(ld).filter((node) => list(node['@type']).some((type) => TYPES.has(type)));
  // The page's own subject comes with a rating or an address; "nearby" entries are usually bare names.
  const node = found.find((item) => item.address || item.aggregateRating) ?? found[0] ?? {};
  const told = coordinates(node);
  return {
    name: text(node.name, LENGTHS.name) || text(og.title, LENGTHS.name) || text(title, LENGTHS.name),
    address: address(node.address),
    ...(told.lat === null && found.length ? pinned(at) : told),
    phone: readPhone(node.telephone),
    email: readEmail(node.email),
    rating: rating(node.aggregateRating),
    image: image(node.image, url) || image(og.image, url),
  };
}

module.exports = { pageInfo };
