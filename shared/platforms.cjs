'use strict';

const ALL = ['hotel', 'restaurant', 'event', 'tour', 'parking', 'other'];
const TRAVEL = ['hotel', 'event', 'tour'];
const OUTINGS = ['event', 'tour'];

// Every platform a price or a rating is known to come from, one row each, in the order they are offered.
// name:   in Chinese and in English, then whatever else people write or search for.
// links:  domains, with what lies below them; `*` is .com or any other ending, and a path narrows it down.
// maps:   which of its links are a map, whose places are not sold there: all of them, or those with these domains.
// short:  the host of links that only lead to one of its places. The server asks it where, and nothing else.
// region: whose people it is mostly for. Without one it is offered everywhere.
// logo:   client/logos/<id>.webp, on a light `plate` where a dark page would swallow it.
const PLATFORMS = [
  { id: 'booking', name: ['Booking.com', 'Booking.com', '缤客'], links: ['booking.com'], types: TRAVEL, logo: 'plain' },
  { id: 'agoda', name: ['Agoda', 'Agoda', '安可达'], links: ['agoda.com'], types: TRAVEL, logo: 'plain' },
  { id: 'trip', name: ['Trip.com', 'Trip.com'], links: ['trip.com'], types: TRAVEL, logo: 'plain' },
  { id: 'google-maps', name: ['Google 地图', 'Google Maps', '谷歌地图', 'Googleマップ', '구글 지도'], links: ['google.*/maps', 'maps.google.*', 'maps.app.goo.gl', 'goo.gl/maps'], maps: true, short: 'maps.app.goo.gl', types: ALL, logo: 'plain' },
  { id: 'tripadvisor', name: ['Tripadvisor', 'Tripadvisor', '猫途鹰'], links: ['tripadvisor.*'], types: ['hotel', 'restaurant', 'event', 'tour'], logo: 'plain' },
  { id: 'airbnb', name: ['Airbnb', 'Airbnb', '爱彼迎'], links: ['airbnb.*', 'abnb.me'], types: TRAVEL, logo: 'plain' },
  { id: 'getyourguide', name: ['GetYourGuide', 'GetYourGuide'], links: ['getyourguide.*'], types: OUTINGS, logo: 'plain' },
  { id: 'klook', name: ['Klook', 'Klook', '客路'], links: ['klook.com'], types: TRAVEL, logo: 'plain' },
  { id: 'viator', name: ['Viator', 'Viator'], links: ['viator.com'], types: OUTINGS, logo: 'plate' },
  { id: 'kkday', name: ['KKday', 'KKday'], links: ['kkday.com'], types: OUTINGS },
  { id: 'expedia', name: ['Expedia', 'Expedia', '亿客行'], links: ['expedia.*'], types: TRAVEL, logo: 'plain' },
  { id: 'hotels', name: ['Hotels.com', 'Hotels.com', '好订网'], links: ['hotels.com'], types: ['hotel'], logo: 'plain' },
  { id: 'ctrip', name: ['携程旅行', 'Ctrip', '携程', 'xiecheng'], links: ['ctrip.com'], region: 'CN', types: TRAVEL, logo: 'plain' },
  { id: 'meituan', name: ['美团', 'Meituan'], links: ['meituan.com'], region: 'CN', types: ['hotel', 'restaurant', 'event', 'tour'], logo: 'plain' },
  { id: 'dianping', name: ['大众点评', 'Dianping'], links: ['dianping.com', 'dpurl.cn'], region: 'CN', types: ['hotel', 'restaurant', 'event', 'tour'] },
  { id: 'fliggy', name: ['飞猪旅行', 'Fliggy', '飞猪', 'feizhu'], links: ['fliggy.com', 'alitrip.com'], region: 'CN', types: TRAVEL, logo: 'plain' },
  { id: 'qunar', name: ['去哪儿旅行', 'Qunar', '去哪儿'], links: ['qunar.com'], region: 'CN', types: TRAVEL, logo: 'plain' },
  { id: 'tongcheng', name: ['同程旅行', 'Tongcheng Travel', '同程', 'LY.com'], links: ['ly.com', '17u.cn'], region: 'CN', types: TRAVEL, logo: 'plate' },
  { id: 'amap', name: ['高德地图', 'Amap', '高德', 'Gaode'], links: ['amap.com'], maps: true, short: 'surl.amap.com', region: 'CN', types: ALL },
  { id: 'jalan', name: ['Jalan', 'Jalan', 'じゃらん'], links: ['jalan.net'], region: 'JP', types: TRAVEL, logo: 'plain' },
  { id: 'rakuten-travel', name: ['乐天旅游', 'Rakuten Travel', '楽天トラベル'], links: ['travel.rakuten.co.jp'], region: 'JP', types: TRAVEL, logo: 'plain' },
  { id: 'ikyu', name: ['一休.com', 'Ikyu'], links: ['ikyu.com'], region: 'JP', types: ['hotel', 'restaurant'] },
  { id: 'tabelog', name: ['Tabelog', 'Tabelog', '食べログ'], links: ['tabelog.com'], region: 'JP', types: ['restaurant'], logo: 'plain' },
  { id: 'naver', name: ['NAVER', 'NAVER', '네이버'], links: ['naver.com', 'naver.me'], maps: ['map.naver.com', 'place.naver.com', 'naver.me'], region: 'KR', types: ALL, logo: 'plain' },
  { id: 'nol', name: ['NOL', 'NOL', '놀', '야놀자', 'Yanolja', 'Interpark'], links: ['yanolja.com', 'nol.com', 'nol.interpark.com', 'tickets.interpark.com'], region: 'KR', types: TRAVEL, logo: 'plain' },
  { id: 'yeogi', name: ['여기어때', 'Yeogi', 'Goodchoice'], links: ['yeogi.com', 'goodchoice.kr'], region: 'KR', types: TRAVEL, logo: 'plain' },
];

const patternOf = (link) => {
  const [host, path] = link.split('/');
  const domain = host.replace(/\./g, '\\.').replace('*', '(com|[a-z]{2}|com?\\.[a-z]{2})');
  return new RegExp(`^([^/]+\\.)?${domain}/${path ? `${path}([/?]|$)` : ''}`);
};
const PATTERNS = PLATFORMS.flatMap((platform) => platform.links.map((link) => [patternOf(link), platform]));

const placeOf = (link) => {
  const { hostname, pathname, search } = new URL(link);
  return hostname + pathname + search;
};
const platformOf = (link) => PATTERNS.find(([pattern]) => pattern.test(placeOf(link)))?.[1];
function isMap(link) {
  const maps = platformOf(link)?.maps;
  return Array.isArray(maps) ? maps.some((one) => patternOf(one).test(placeOf(link))) : !!maps;
}
const isShort = (link) => platformOf(link)?.short === new URL(link).hostname && new URL(link).pathname !== '/';

// The name of the site a link leads to, in Chinese and in English. One that is not in the table goes by its host.
function siteOf(link) {
  const host = new URL(link).hostname.replace(/^www\./, '');
  const [zh, en] = platformOf(link)?.name ?? [host, host];
  return [zh, en];
}

module.exports = { PLATFORMS, isMap, isShort, platformOf, siteOf };
