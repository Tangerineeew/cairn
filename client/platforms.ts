import { PLATFORMS, platformOf, siteOf, type Platform, type Region } from '../shared/platforms.cjs';
import type { BookingTypeId } from '../shared/booking-types.cjs';
import { language, plain, t } from './i18n';

// Brands are not translated: they go by their Chinese name for whoever reads Simplified Chinese, and by the one in Latin letters.
const named = ([zh, en]: Platform['name']) => (language() === 'zh-CN' ? zh : en);
const nameOf = ({ name }: Platform) => named(name);
export const siteName = (link: string) => named(siteOf(link));

// A source is stored by the name it was offered under to whoever chose it, and read by the one it has for the reader. Any other name, also
// another one of a platform, is somebody's own and stays as it was written.
const OFFERED = new Map(PLATFORMS.flatMap((platform) => platform.name.slice(0, 2).map((name) => [name, platform] as const)));
export function sourceName(source: string) {
  const platform = OFFERED.get(source);
  return platform ? nameOf(platform) : source;
}

const domains = ({ links }: Platform) => links.filter((link) => !/[*/]/.test(link));
const wordsOf = (platform: Platform) => [...platform.name, ...domains(platform)];
const KNOWN = new Map(PLATFORMS.flatMap((platform) => platform.name.map((word) => [plain(word), platform] as const)));
// A site that was not in the table yet when a link to it was read is stored by its host.
export const platformNamed = (source: string) =>
  KNOWN.get(plain(source)) ?? (/^([a-z\d-]+\.)+[a-z]+$/.test(plain(source)) ? platformOf(`https://www.${plain(source)}/`) : undefined);
// The same for every way to write one platform, so that ratings from it are ranked together.
export const sourceKey = (source: string) => platformNamed(source)?.id ?? plain(source);

// What a source is offered as: its name, the heading it stands under, and what else it is found by.
type Offer = { id: string; text: string; finds: string; head?: string };
const offer = (name: string, head?: string): Offer => {
  const platform = platformNamed(name);
  return { id: name, text: sourceName(name), head, finds: platform ? wordsOf(platform).join(' ') : '' };
};
function once(offers: Offer[]) {
  const keys = offers.map(({ id }) => sourceKey(id));
  return offers.filter((_, index) => keys.indexOf(keys[index]) === index);
}

// As many as a small window and a phone show without scrolling.
const ROOM = 10;
type Context = { link: string | null; used: string[]; region?: Region; type: BookingTypeId };
function suiting({ region, type }: Context) {
  const suited = PLATFORMS.filter(({ types }) => types.includes(type));
  return {
    local: suited.filter((one) => region && one.region === region).map(nameOf),
    everywhere: suited.filter((one) => !one.region).map(nameOf),
    suited: suited.map(nameOf),
  };
}
// The site of the link and those used before are facts, so they are offered whatever the type; of the others only what suits it.
// Every group but the last takes at most half of the room that is left, so none of them pushes out the next.
export function offered(context: Context): Offer[] {
  const { link, used } = context;
  const { local, everywhere } = suiting(context);
  const groups: [string, string[]][] = [
    [t('来自链接', 'From the link'), link ? [siteName(link)] : []],
    [t('这个对比用过', 'Used in this comparison'), used],
    [t('当地平台', 'Local'), local],
    [t('跨国平台', 'International'), everywhere],
  ];
  return groups.reduce<Offer[]>((all, [head, names], index) => {
    const left = ROOM - all.length;
    const fresh = once([...all, ...names.map((name) => offer(name, head))]).slice(all.length);
    return [...all, ...fresh.slice(0, index < groups.length - 1 ? Math.ceil(left / 2) : left)];
  }, []);
}
// Everything that can be searched: the whole table, with what fits the candidate first, and what somebody wrote by hand.
export function searchable(context: Context) {
  const { local, everywhere, suited } = suiting(context);
  return once([...local, ...everywhere, ...suited, ...PLATFORMS.map(nameOf), ...context.used].map((name) => offer(name)));
}
