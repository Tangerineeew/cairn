import { useMemo, useRef, useState } from 'react';
import { notify } from './ui';
import { offersOf, sorted, startOf, type Sort } from './sort';
import { post, type Comparison, type Member, type Rates } from './api';
import { t } from './i18n';

const START: Sort = { ...startOf('average'), ids: [] };

// The order somebody has the candidates in, which is theirs alone. It is settled when a comparison is opened or on request, so nothing
// moves under a hand that just scored.
type On = { trip: string; comparison: Comparison; members: Member[]; rates: Rates };
export function useSort({ trip, comparison, members, rates }: On) {
  const { id, sort: stored } = comparison;
  // What was chosen here is newer than what is loaded, for each comparison; `kept` is what TREK has taken of it.
  const [mine, setMine] = useState<Record<string, Sort | undefined>>({});
  const kept = useRef<Record<string, Sort>>({});
  const saved = mine[id] ?? stored;
  const offers = useMemo(() => offersOf(comparison, rates), [comparison, rates.base, rates.rates]);
  const sort = saved && offers.some(({ by }) => by === saved.by) ? saved : START;
  const best = useMemo(
    () => sorted(comparison, members, rates, sort).map(({ id }) => id),
    [comparison, members, rates.base, rates.rates, sort],
  );
  const custom = sort.by === 'custom';
  // The rates arrive a little later than the prices.
  const priced = sort.by === 'price' && !!rates.rates;
  const key = JSON.stringify([id, sort.by, sort.down, custom && sort.ids, priced, !comparison.candidates.length]);
  const [order, setOrder] = useState({ key: '', ids: best });
  if (order.key !== key) setOrder({ key, ids: best });

  // One after another, so that the last one stands.
  const line = useRef<Promise<unknown>>(Promise.resolve());
  function put(next: Sort) {
    setMine((now) => ({ ...now, [id]: next }));
    const { ids, ...how } = next;
    const body = { comparison_id: id, ...how, ...(ids.length && { ids }) };
    line.current = line.current
      .then(() => post('sort', trip, body))
      .then(() => void (kept.current[id] = next))
      .catch((failure: Error) => {
        notify('error', failure.message);
        setMine((now) => (now[id] === next ? { ...now, [id]: kept.current[id] } : now));
      });
  }
  return {
    offers,
    sort,
    order: order.key === key ? order.ids : best,
    best,
    again: () => setOrder({ key, ids: best }),
    // The order made by hand is still there when somebody comes back to it, and starts from what they see.
    choose: (next: Pick<Sort, 'by' | 'down'>) => put({ ...next, ids: next.by === 'custom' && !sort.ids.length ? order.ids : sort.ids }),
    arrange(ids: string[]) {
      put({ ...startOf('custom'), ids });
      if (custom) return;
      notify('success', t('已改为自定义排序。', 'Now in custom order.'), { label: t('撤销', 'Undo'), run: () => put(sort) });
    },
  };
}
export type SortState = ReturnType<typeof useSort>;
