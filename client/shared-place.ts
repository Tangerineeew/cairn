import { pointOf } from './maps';
import { sharedText, titleIn } from './share-text';
import { fromAmap } from '../shared/gcj.cjs';
import { regionAt } from '../shared/regions.cjs';
import { LENGTHS, readEmail, readPhone } from '../shared/values.cjs';
import { isMap, platformOf } from '../shared/platforms.cjs';
import type { PageInfo } from '../shared/page-info.cjs';

// What a map says about a place, in the text its app shares and in the address of a link or of where a short one leads. No page of a map
// is read. No map documents its text, so it is read by what the lines look like, and what is in doubt is left out.

// `far`: the coordinates are beyond what there is, as when they are the wrong way round. `shifted`: Google draws mainland China displaced.
// `centre`: there is only the middle of the map.
type Doubt = 'far' | 'shifted' | 'centre';
export type Shared = Pick<PageInfo, 'name' | 'address' | 'lat' | 'lng' | 'phone' | 'email' | 'rating'> & {
  url: string;
  text: boolean;
  doubt?: Doubt;
};
export type Unread = 'several' | 'unknown';

// More than any app shares.
const MOST = 4000;
const LINK = /https?:\/\/(?:[^\s/]+\/maps\/(?:place|search)\/[^\s<>"，。、；！？【】《》「」]+|[\x21-\x7e]+)/gi;
export const isLink = (text: string) => /^https?:\/\/\S+$/i.test(text.trim()) && URL.canParse(text.trim());

// `[네이버 지도]` or a line that only names the map.
const MAP = String.raw`(?:지도|맵|地图|地圖|マップ|\bmaps?\b)`;
const TAG = new RegExp(String.raw`^\s*[[【(（][^\]】)）]*${MAP}[^\]】)）]*[\]】)）]\s*`, 'i');
const HEADER = new RegExp(String.raw`^(?:naver|네이버|google|구글|谷歌|高德|amap|gaode|kakao|카카오)?\s*${MAP}$`, 'i');
const LABEL = /^(?:(地址|地點|住所|주소|address)|(名称|名稱|店名|이름|name)|(电话|電話|전화|tel|phone)|(邮箱|電子郵件|邮件|이메일|メール|e-?mail)|(?:营业时间|営業時間|영업시간|hours))\s*[:：]\s*/i;
// Without a word for it, only a number that is dialled as it stands: a postcode is shorter.
const CALL = /^(?=[+0])(?:[\s()-]*[+\d]){9,}[\s()-]*$/;
const PIN = /^(?:dropped pin|已放置的图钉|標示的位置|마커로 표시된 위치)$/i;
const RATING = /(\d(?:\.\d)?)\s*[★⭐]|(?:[★⭐☆]+|评分|評分|별점|평점|\brating)\s*[:：]?\s*(\d(?:\.\d)?)(?![\d.,]*\d)(?:\s*\/\s*(5|10)(?!\d))?/iu;
// What is neither a name nor an address: a heading, a price, a score or a number to call.
const NEITHER = [HEADER, PIN, RATING, /^[¥￥₩$€]|^[+\d\s()-]+$|^\d+°/, /^(?:复制|複製)/];

const CJK = /[\u3040-\u9fff\uac00-\ud7af]/;
const KOREAN = /^(?:(?:대한민국|한국)\s+)?(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주|충청[북남]도|전라[북남]도|경상[북남]도)(?:특별시|광역시|특별자치시|특별자치도|도|시)?\s+(?:\S+[시군구읍면](?:\s|$)|\S+[로길동리]\s*\d)/;
const AREA = /省|自治[区州]|特别行政区|[市区區县縣県府郡町村镇鎮乡鄉]|街道/g;
const ROAD_NUMBER = /[路街道巷弄段町]\s*[\d〇一二三四五六七八九十]+\s*(?:号|號|弄|番|-\d)|丁目|番地/;
const NUMBER = /\d+\s*(?:号|號|弄|番)|\d+-\d+/;
const STREET = /\b(?:st|street|rd|road|ave|avenue|blvd|boulevard|lane|ln|dr|drive|way|square|sq|highway|hwy|rue|via|calle|plaza|platz|quai)\b|(?:stra(?:ß|ss)e|str\.|weg)(?=\s|,|$)|-(?:ro|gil|gu|dong|si|do|ku|cho|shi)\b/i;
const POSTCODE = /\b\d{4,6}(?:-\d{3,4})?\b|\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}\b/;

// How much a line looks like an address: 0 not at all, 1 somewhat, 2 clearly. What stands in brackets tells which branch a place is.
function addressed(line: string) {
  const text = line.replace(/[(（][^)）]*[)）]/g, ' ').trim();
  if (KOREAN.test(text) || /^〒/.test(text) || /(?:^|\s)\S+[로길]\s*\d+(?:-\d+)?(?:\s|$)/.test(text)) return 2;
  if (/[\u3040-\u9fff]/.test(text)) {
    const areas = text.match(AREA)?.length ?? 0;
    if (ROAD_NUMBER.test(text) || (areas && NUMBER.test(text))) return 2;
    return (areas > 1 && /[省市区區县縣県府郡町村镇鎮乡鄉]$/.test(text)) || (areas && /[路街道巷弄]$/.test(text)) ? 1 : 0;
  }
  if (!/\d/.test(text)) return 0;
  return [/,/, /^\d/, /\s\d{1,3}[a-z]?$/i, STREET, POSTCODE].filter((sign) => sign.test(text)).length > 1 ? 2 : 0;
}

// `Riverside Tower 서울 …` or `河边塔 云杉省…`, as when the lines were joined: the address begins with the area it is in.
const AREA_FIRST = /^(?:(?:대한민국|한국|中国|日本)\s*)?(?:〒|\S{1,8}?(?:省|市|自治区|特别行政区|[区區县縣県都府])\S)/;
function parted(line: string) {
  if (/^[^\d,]+,\s*\d/.test(line)) {
    const [, head, rest] = /^([^\d,]+),\s*(.*)$/.exec(line)!;
    return !STREET.test(head) && addressed(rest) === 2 ? [head, rest] : [line];
  }
  for (const { index, 0: gap } of line.matchAll(/[\s，]+/g)) {
    const [head, rest] = [line.slice(0, index), line.slice(index + gap.length)];
    if (/^(?:대한민국|한국|中国|日本)$/.test(head) || (AREA_FIRST.test(line) && addressed(line) === 2)) break;
    if ((KOREAN.test(rest) || AREA_FIRST.test(rest)) && addressed(rest) === 2 && !addressed(head)) return [head, rest];
  }
  return [line];
}

const clean = (text: string) =>
  text
    .replace(/\r\n?|[\u2028\u2029\u0085]/g, '\n')
    .replace(/\t|\u00a0/g, ' ')
    // Invisible: control characters, marks of the writing direction and the like.
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '');

function placeIn(text: string) {
  let [name, address, phone, email] = ['', '', '', ''];
  const rest: { text: string; address: number }[] = [];
  for (const raw of text.split('\n').flatMap((line) => parted(line.replace(TAG, '').trim()))) {
    const line = raw.trim();
    const label = LABEL.exec(line);
    const words = label ? line.slice(label[0].length) : line;
    if (label?.[3] || CALL.test(line)) phone ||= readPhone(words);
    if (label ? label[4] : line.includes('@')) email ||= readEmail(words);
    if (words === email) continue;
    const said = titleIn(words)?.trim();
    if (!said) continue;
    if (label?.[1]) address ||= said;
    else if (label?.[2]) name ||= said;
    else if (!label && !pointOf(line) && !NEITHER.some((kind) => kind.test(line))) rest.push({ text: said, address: addressed(said) });
  }
  const most = Math.max(...rest.map((line) => line.address), 0);
  const at = address || !most ? -1 : rest.findIndex((line) => line.address === most);
  if (at >= 0) {
    // One in Latin letters may go on in the next line.
    const more = CJK.test(rest[at].text) ? [] : rest.slice(at + 1);
    const end = more.findIndex((line) => line.address < 2);
    address = [rest[at], ...more.slice(0, end < 0 ? undefined : end)].map((line) => line.text).join(', ');
  }
  // The name comes before the address. After it only where a city on a line of its own could not be mistaken for one.
  const before = at < 0 ? rest : rest.slice(0, at);
  const after = at < 0 || !CJK.test(address) ? [] : rest.slice(at + 1);
  name ||= [...before, ...after].find((line) => (address ? line.address < 2 : !line.address))?.text ?? '';
  const found = RATING.exec(text);
  const [score, max] = [Number(found?.[1] ?? found?.[2] ?? 0), Number(found?.[3] ?? 5)];
  return { name, address, phone, email, rating: score > 0 && score <= max ? { score, max, count: null } : null };
}

// `address` only where the link keeps it apart from the name.
type InLink = { words: string; address?: string; point?: { lat: number; lng: number }; doubt?: Doubt };
const none: InLink = { words: '' };
function located(pair: readonly [string, string] | null, words = ''): InLink {
  if (!pair) return { words };
  const [lat, lng] = pair.map(Number);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return { words, doubt: 'far' };
  return lat || lng ? { words, point: { lat, lng } } : { words };
}
const decoded = (text: string) => {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return '';
  }
};

// https://developers.google.com/maps/documentation/urls/get-started documents `query`; `q` and `ll` are its older form. That `!3d…!4d…` is
// the place and `@…` the middle of the map is known from use only (read 2026-12-30).
function inGoogle({ pathname, searchParams }: URL): InLink {
  if (/\/maps\/(?:dir|placelists)\b/.test(pathname) || searchParams.has('daddr')) return none;
  const path = decoded(pathname);
  const words = /\/maps\/(?:place|search)\/([^/@]+)/.exec(path)?.[1] || searchParams.get('query') || searchParams.get('q') || '';
  const pins = [...new Set([...path.matchAll(/!3d(-?[\d.]+)!4d(-?[\d.]+)/g)].map(([, lat, lng]) => `${lat},${lng}`))];
  const pair = pins.length ? (pins.length === 1 ? pointOf(pins[0]) : null) : (pointOf(words) ?? pointOf(searchParams.get('ll') ?? ''));
  const found = located(pair, pointOf(words) || /^\d+°/.test(words) ? '' : words);
  if (found.point && regionAt(found.point) === 'CN') return { ...found, doubt: 'shifted' };
  return !pair && /\/@-?[\d.]+,-?[\d.]+/.test(path) ? { ...found, doubt: 'centre' } : found;
}
const fromChina = (found: InLink): InLink =>
  found.point && regionAt(found.point) === 'CN' ? { ...found, point: fromAmap(found.point.lat, found.point.lng) } : found;
function inAmap({ hostname, pathname, searchParams }: URL): InLink {
  // Where the short links of the app lead: `p=id,latitude,longitude,name,address`, and the address may have commas. Amap documents neither
  // this nor its coordinates; they are taken for GCJ-02 as everywhere else in Amap (seen 2026-12-30).
  if (hostname === 'wb.amap.com') {
    const [, lat = '', lng = '', name = '', ...address] = (searchParams.get('p') ?? '').split(',').map((part) => part.trim());
    // Without both in their place, nothing tells what the other parts are.
    if (![lat, lng].every((part) => /^(?:-?\d+(?:\.\d+)?)?$/.test(part))) return none;
    return { ...fromChina(located(lat && lng ? [lat, lng] : null, name)), address: address.join(',') };
  }
  // https://lbs.amap.com/api/uri-api/guide/mobile-web/point (read 2026-12-30): the longitude comes first, in GCJ-02 unless it says WGS84.
  if (hostname !== 'uri.amap.com' || pathname !== '/marker') return none;
  const [, lng, lat] = /^\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*$/.exec(searchParams.get('position') ?? '') ?? [];
  const system = searchParams.get('coordinate') || 'gaode';
  const found = located(lat && ['gaode', 'wgs84'].includes(system) ? [lat, lng] : null, searchParams.get('name') ?? '');
  return system === 'gaode' ? fromChina(found) : found;
}
const READERS: Record<string, (url: URL) => InLink> = { 'google-maps': inGoogle, amap: inAmap };
const exact = (degrees: number) => Number(degrees.toFixed(6));

function inLink(url: string) {
  const { words, address, point, doubt } = (url && READERS[platformOf(url)?.id ?? '']?.(new URL(url))) || none;
  const [said, where] = [words, address ?? ''].map((text) => clean(text).replace(/\s+/g, ' ').trim());
  const { name, address: found } = address === undefined ? placeIn(said) : { name: said, address: where };
  return { name, address: found, lat: point ? exact(point.lat) : null, lng: point ? exact(point.lng) : null, doubt };
}
// What was written comes before what the link says.
const joined = (url: string, told: Pick<Shared, 'name' | 'address' | 'phone' | 'email' | 'rating' | 'text'>, link: string): Shared => {
  const linked = inLink(link);
  const [name, address] = (['name', 'address'] as const).map((part) => (told[part] || linked[part]).slice(0, LENGTHS[part]));
  const { phone, email, rating, text } = told;
  return { ...linked, url, name, address, phone, email, rating, text };
};
// The same with what is said by the address a short link leads to. The link stays the one that was pasted: the other names who shared it.
export const ledTo = (shared: Shared, target: string) => joined(shared.url, shared, target);

// A link, or the text an app shares with one in it. A name from another site is only taken where the text is shared, not written.
export function readShared(pasted: string): Shared | Unread {
  const text = clean(pasted).trim();
  if (!text || text.length > MOST) return 'unknown';
  const inText = () => (text.match(LINK) ?? []).map((link) => link.replace(/[)\]}>,.;:!?'"]+$/, '')).filter((link) => URL.canParse(link));
  const links = isLink(text) ? [text] : [...new Set(inText())];
  // A place may come with its own website.
  const maps = links.filter(isMap);
  const url = links.length > 1 ? (maps.length === 1 ? maps[0] : null) : (links[0] ?? '');
  if (url === null) return 'several';
  const [before, after] = url ? [text.slice(0, text.indexOf(url)), text.slice(text.indexOf(url) + url.length)] : [text, ''];
  const lines = `${before}\n${after}`.replace(LINK, '\n');
  const written = !text.includes('\n') && !!url && !TAG.test(text);
  const shared = written && !isMap(url) ? sharedText(before, after) : null;
  // Words that go on after the link, or a sentence that ends before it, are somebody's own.
  const own = written && (isMap(url) ? (/[\p{L}\p{N}]{2}/u.test(after) && !sharedText(before, after)) || /。/.test(before) : !shared);
  const told = own ? placeIn('') : shared ? { ...placeIn(''), name: shared.title ?? '' } : placeIn(lines);
  if (!url && !told.address && !TAG.test(text)) return 'unknown';
  if (!url && !told.name && !told.address) return 'unknown';
  return joined(url, { ...told, text: !!(told.name || told.address) }, url);
}
