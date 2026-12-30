import type { Candidate } from './api';
import manifest from '../trek-plugin.json';

type Place = Pick<Candidate, 'name' | 'address' | 'lat' | 'lng'>;

// Public links only, in the formats these pages document (read 2026-12-28):
// https://developers.google.com/maps/documentation/urls/get-started
// https://developer.apple.com/documentation/mapkit/unified-map-urls
// https://lbs.amap.com/api/uri-api/guide/mobile-web/point and /guide/search/search
export function mapLinks({ name, address, lat, lng }: Place) {
  const words = [name, address].filter(Boolean).join(' ');
  const known = lat !== null && lng !== null;
  const link = (base: string, query: Record<string, string>) => `${base}?${new URLSearchParams(query)}`;
  return {
    google: link('https://www.google.com/maps/search/', { api: '1', query: known ? `${lat},${lng}` : words }),
    apple: known
      ? link('https://maps.apple.com/place', { coordinate: `${lat},${lng}`, name })
      : link('https://maps.apple.com/search', { query: words }),
    // Amap reads coordinates as GCJ-02 unless told otherwise; ours are WGS84.
    amap: known
      ? link('https://uri.amap.com/marker', { position: `${lng},${lat}`, name, coordinate: 'wgs84', src: manifest.id })
      : link('https://uri.amap.com/search', { keyword: words, view: 'map', src: manifest.id }),
  };
}

// Where its places in Korea are, which no other search knows as well. Only a link: the plugin itself asks nothing of it.
export const inNaver = (words: string) => `https://map.naver.com/p/search/${encodeURIComponent(words)}`;

// Both coordinates out of one text, as maps copy them: `43.1, 141.4` or `43.1° N, 141.4° E`.
export function pointOf(text: string): [string, string] | null {
  const plain = text.normalize('NFKC').replace(/−/g, '-');
  const number = /([-+]?\d+(?:\.\d+)?)\s*°?\s*([NSEW])?/gi;
  const parts = [...plain.matchAll(number)].map(([, size, side = '']) => ({
    size: /[SW]/i.test(side) ? `-${size}` : size,
    east: /[EW]/i.test(side),
  }));
  if (parts.length !== 2 || /[^\s,;、()]/.test(plain.replace(number, ''))) return null;
  const [first, second] = parts[0].east ? [parts[1], parts[0]] : parts;
  return [first.size, second.size];
}
