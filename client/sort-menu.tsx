import { Menu } from './ui';
import { startOf } from './sort';
import { inside, t } from './i18n';
import type { SortState } from './use-sort';

// What the cards are sorted by, and which way round. It stands on its own, beside the cards and not in the bar above them.
export function SortMenu({ sorting, stale }: { sorting: SortState; stale: boolean }) {
  const { offers, sort, choose, again } = sorting;
  const { by, down } = sort;
  const { name } = offers.find((offer) => offer.by === by)!;
  const [high, low] =
    by === 'added'
      ? [t('最新的在前', 'Newest first'), t('最早的在前', 'Oldest first')]
      : [t('从高到低', 'High to low'), t('从低到高', 'Low to high')];
  const way = inside(down ? high : low);
  const ways = [
    { label: high, down: true },
    { label: low, down: false },
  ];
  return (
    <div className="sorts">
      {stale && (
        <button type="button" className="link" onClick={again}>
          {t('重新排序', 'Sort again')}
        </button>
      )}
      <Menu
        label={
          by === 'custom'
            ? t('排序：{name}', 'Sorted by: {name}', { name })
            : t('排序：{name}，{way}', 'Sorted by: {name}, {way}', { name, way })
        }
        icon={by === 'custom' ? 'grip' : down ? 'descending' : 'ascending'}
        text={name}
        items={[
          ...offers.map((offer) => ({
            label: offer.name,
            under: offer.note,
            on: offer.by === by,
            run: () => offer.by !== by && choose(startOf(offer.by)),
          })),
          ...(by === 'custom'
            ? []
            : ways.map((one, index) => ({
                label: one.label,
                apart: !index,
                on: one.down === down,
                run: () => one.down !== down && choose({ by, down: one.down }),
              }))),
        ]}
      />
    </div>
  );
}
