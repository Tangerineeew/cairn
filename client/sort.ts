import { sourceKey } from './platforms';
import { criterionName } from './booking-type';
import { judge, ranked, tally, unarchived } from './derive';
import { t } from './i18n';
import type { SortBy } from '../shared/values.cjs';
import type { Candidate, Comparison, Member, Rates, RatingValue } from './api';

// `ids` is the order somebody made by hand, which stays while they look at another.
export type Sort = { by: SortBy; down: boolean; ids: string[] };
type Offer = { by: SortBy; name: string; note?: string };
// How each comes first: the best, the cheapest and the newest on top.
export const startOf = (by: SortBy) => ({ by, down: by !== 'price' && by !== 'custom' });

const criterionOf = ({ criteria }: Comparison, by: SortBy) =>
  criteria.find(({ type }) => type === { price: 'money', rating: 'rating' }[by as string]);

// Ratings of different sites are never converted, so those of one site stand together: first the site that most candidates have, and last
// those that say no site.
function sitesOf(candidates: Candidate[], id: string) {
  const siteOf = (candidate: Candidate) => {
    const { source, max } = (candidate.values[id] ?? {}) as Partial<RatingValue>;
    return source ? `${sourceKey(source)}/${max}` : '';
  };
  const counts = new Map<string, number>();
  for (const one of candidates) if (one.values[id]) counts.set(siteOf(one), (counts.get(siteOf(one)) ?? 0) + 1);
  const sites = [...counts.keys()].sort((a, b) => +!a - +!b || counts.get(b)! - counts.get(a)!);
  return { sites, siteOf };
}

// What this comparison can be sorted by: a price or a rating once two candidates have one.
export function offersOf(comparison: Comparison, rates: Rates): Offer[] {
  const live = unarchived(comparison.candidates);
  const filled = (['price', 'rating'] as const).flatMap((by): Offer[] => {
    const criterion = criterionOf(comparison, by);
    if (!criterion || live.filter(({ values }) => criterion.id in values).length < 2) return [];
    const apart =
      by === 'price'
        ? live.some(({ id }) => judge(criterion, comparison, rates).get(id)?.fair === false) &&
          t('条件不同的价格不能直接比，排在后面', 'Prices on different terms cannot be compared directly, so they come last')
        : sitesOf(live, criterion.id).sites.length > 1 &&
          t('不同网站的评分不能直接比，按网站分开排', 'Ratings from different sites cannot be compared directly, so each site is sorted separately');
    return [{ by, name: criterionName(criterion), note: apart || undefined }];
  });
  return [
    { by: 'average', name: t('平均分', 'Average score') },
    ...filled,
    { by: 'added', name: t('添加时间', 'Date added') },
    { by: 'custom', name: t('自定义', 'Custom'), note: t('拖动卡片即可调整', 'Drag the cards into place') },
  ];
}

// What has no value comes last, either way round. Ties keep the order they were added in.
export function sorted(comparison: Comparison, members: Member[], rates: Rates, { by, down, ids }: Sort): Candidate[] {
  const { candidates } = comparison;
  const added = [...candidates].sort((a, b) => a.position - b.position);
  const criterion = criterionOf(comparison, by);
  // The part of the list it belongs in, and where in that.
  let keyOf: (candidate: Candidate) => [number, number] = ({ position }) => [0, position];
  if (by === 'custom') keyOf = ({ id }) => [ids.includes(id) ? 0 : 1, ids.indexOf(id)];
  if (by === 'average')
    keyOf = (candidate) => {
      const { average, refused } = tally(candidate, members);
      return refused ? [2, 0] : average === null ? [1, 0] : [0, average];
    };
  if (by === 'price' && criterion) {
    const verdicts = judge(criterion, comparison, rates);
    keyOf = ({ id }) => {
      const { fair, worth = null } = verdicts.get(id) ?? {};
      return worth === null ? [fair === undefined ? 3 : 2, 0] : [fair ? 0 : 1, worth];
    };
  }
  if (by === 'rating' && criterion) {
    const { sites, siteOf } = sitesOf(unarchived(candidates), criterion.id);
    keyOf = (candidate) => {
      const rating = candidate.values[criterion.id] as RatingValue | undefined;
      const site = sites.indexOf(siteOf(candidate));
      return rating && site >= 0 ? [site, rating.source ? rating.score : 0] : [sites.length, 0];
    };
  }
  const keys = new Map(candidates.map((candidate) => [candidate.id, keyOf(candidate)]));
  // By average, those that somebody refused keep the order they have among themselves.
  return (by === 'average' ? ranked(candidates, members) : added).sort((a, b) => {
    const [left, right] = [keys.get(a.id)!, keys.get(b.id)!];
    return left[0] - right[0] || (left[1] - right[1]) * (down ? -1 : 1);
  });
}
