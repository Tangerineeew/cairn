import { useEffect, useSyncExternalStore } from 'react';
import { get, post } from './api';
import type { Prepared } from './image';
import { PICTURE } from '../shared/values.cjs';

type Size = 'thumb' | 'full';
// Pictures never change, so what has been loaded is kept: all small copies, and the latest of the large ones.
const LARGE = 40;
const kept = { thumb: new Map<string, string>(), full: new Map<string, string>() };
const asked = new Set<string>();
const watching = new Set<() => void>();
let queue: string[] = [];
let waiting: string[] = [];
let loading = false;

const watch = (tell: () => void) => {
  watching.add(tell);
  return () => watching.delete(tell);
};
export function keep(id: string, size: Size, data: string) {
  kept[size].set(id, data);
  if (kept.full.size > LARGE) {
    const [oldest] = kept.full.keys();
    kept.full.delete(oldest);
    asked.delete(`full:${oldest}`);
  }
  watching.forEach((tell) => tell());
}

function ask(trip: string, id: string, size: Size) {
  if (asked.has(`${size}:${id}`) || kept[size].has(id)) return;
  asked.add(`${size}:${id}`);
  if (size === 'full')
    get<{ data: string }>('picture', trip, { id }).then(
      ({ data }) => keep(id, size, data),
      () => asked.delete(`full:${id}`),
    );
  // What is on screen together is asked for together.
  else if (waiting.push(id) === 1) window.setTimeout(() => void loadThumbs(trip));
}

// A dozen at a time and one request after another, the latest wish first: opening a card does not wait for the whole overview.
async function loadThumbs(trip: string) {
  queue = [...waiting, ...queue];
  waiting = [];
  if (loading) return;
  loading = true;
  while (queue.length) {
    const ids = queue.splice(0, PICTURE.candidate);
    try {
      const found = await get<Record<string, string>>('thumbs', trip, { ids: ids.join() });
      for (const [id, data] of Object.entries(found)) keep(id, 'thumb', data);
    } catch {
      for (const id of ids) asked.delete(`thumb:${id}`);
    }
  }
  loading = false;
}

// `wait` spares a request for what is only passed on the way to something else. Without one only what has been loaded already is shown.
export function usePicture(trip: string, id: string | undefined, size: Size = 'thumb', wait: number | null = 0) {
  const data = useSyncExternalStore(watch, () => (id ? kept[size].get(id) : undefined));
  useEffect(() => {
    if (!id || data || wait === null) return;
    if (!wait) return ask(trip, id, size);
    const timer = window.setTimeout(() => ask(trip, id, size), wait);
    return () => window.clearTimeout(timer);
  }, [trip, id, size, data, wait]);
  return data;
}

// Goes on after the parts that have arrived, so trying again after a failure does not start over.
export type Upload = { id: string; parts: number };
export async function upload(
  trip: string,
  candidate: string,
  { data, thumb, width, height }: Prepared,
  label: string,
  begun: Upload | undefined,
  onProgress: (upload: Upload, share: number) => void,
) {
  const of = Math.ceil(data.length / PICTURE.part);
  const about = { candidate_id: candidate, label: label || null, width, height, chars: data.length, thumb };
  const now = begun ?? { ...(await post<{ id: string }>('add-picture', trip, about)), parts: 0 };
  while (now.parts < of) {
    onProgress({ ...now }, now.parts / of);
    const from = now.parts * PICTURE.part;
    await post('add-part', trip, { id: now.id, part: now.parts, data: data.slice(from, from + PICTURE.part) });
    now.parts += 1;
  }
  keep(now.id, 'thumb', thumb);
  keep(now.id, 'full', data);
  return now.id;
}
