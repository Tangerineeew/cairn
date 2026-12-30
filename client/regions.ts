import type { Region } from '../shared/platforms.cjs';
import { regionAt } from '../shared/regions.cjs';

type Point = { lat: number | null; lng: number | null };

const CURRENCIES: Record<string, Region> = { CNY: 'CN', JPY: 'JP', KRW: 'KR' };

// Where a candidate is: by its coordinates, or by a script only one region writes. Without either it is where the others are, and the
// currency of the trip is the last thing to go by. A place that is known to be elsewhere is in none of these.
export function regionOf(own: Point & { words: string }, others: Point[], currency: string): Region | undefined {
  if (own.lat !== null && own.lng !== null) return regionAt(own);
  if (/[\u3041-\u30ff]/.test(own.words)) return 'JP';
  if (/[\uac00-\ud7af]/.test(own.words)) return 'KR';
  const placed = others.filter(({ lat, lng }) => lat !== null && lng !== null);
  return placed.length ? placed.map(regionAt).find(Boolean) : CURRENCIES[currency];
}
