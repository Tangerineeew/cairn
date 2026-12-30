import { PLATFORMS, siteOf, type Platform, type Region } from '../shared/platforms.cjs';
import type { BookingTypeId } from '../shared/booking-types.cjs';
import { plain, t } from './i18n';

const nameOf = ({ name: [zh, en] }: Platform) => t(zh, en);

// Before the table some sites were stored by their domain.
const domains = ({ links }: Platform) => links.filter((link) => !/[*/]/.test(link));
const wordsOf = (platform: Platform) => [...platform.name, ...domains(platform)];
const KNOWN = new Map(PLATFORMS.flatMap((platform) => wordsOf(platform).map((word) => [plain(word), platform] as const)));
export const platformNamed = (source: string) => KNOWN.get(plain(source));
// The same for every way to write one platform, so that ratings from it are ranked together.
export const sourceKey = (source: string) => platformNamed(source)?.id ?? plain(source);

// What a source is offered as: its name, the heading it stands under, and what else it is found by.
export type Offer = { id: string; text: string; finds: string; head?: string };
const offer = (name: string, head?: string): Offer => {
  const platform = platformNamed(name);
  return { id: name, text: name, head, finds: platform ? wordsOf(platform).join(' ') : '' };
};
const once = (offers: Offer[]) =>
  offers.filter(({ id }, index) => offers.findIndex((one) => sourceKey(one.id) === sourceKey(id)) === index);

// As many as a small window and a phone show without scrolling.
const ROOM = 8;
// The site of the link and those used before are facts, so they are offered whatever the type; of the others only what suits it.
// Every group but the last takes at most half of the room that is left, so none of them pushes out the next.
type Context = { link: string | null; used: string[]; region?: Region; type: BookingTypeId };
export function offered({ link, used, region, type }: Context): Offer[] {
  const suited = PLATFORMS.filter(({ types }) => types.includes(type));
  const groups: [string, string[]][] = [
    [t('来自链接', 'From the link'), link ? [t(...siteOf(link))] : []],
    [t('这个对比用过', 'Used in this comparison'), used],
    [t('当地平台', 'Local'), suited.filter((one) => region && one.region === region).map(nameOf)],
    [t('跨国平台', 'International'), suited.filter((one) => !one.region).map(nameOf)],
  ];
  return groups.reduce<Offer[]>((all, [head, names], index) => {
    const left = ROOM - all.length;
    const fresh = once([...all, ...names.map((name) => offer(name, head))]).slice(all.length);
    return [...all, ...fresh.slice(0, index < groups.length - 1 ? Math.ceil(left / 2) : left)];
  }, []);
}
// Everything that can be searched: the whole table, whatever the type and the region, and what somebody wrote by hand.
export const searchable = (used: string[]) => once([...PLATFORMS.map(nameOf), ...used].map((name) => offer(name)));
