'use strict';

const ALL = ['hotel', 'restaurant', 'event', 'tour', 'parking', 'other'];
const TRAVEL = ['hotel', 'event', 'tour'];
const LEISURE = ['hotel', 'restaurant', 'event', 'tour'];
const OUTINGS = ['event', 'tour'];

// Every platform a price or a rating is known to come from, one row each, in the order they are offered.
// name:   in Chinese and in English, then whatever else people write or search for.
// links:  domains, with what lies below them; `*` is .com or any other ending. A path narrows it down, and there `*` is any one step.
// maps:   which of its links are a map, whose places are not sold there: all of them, or those with these domains.
// short:  the host of links that only lead to one of its places. The server asks it where, and nothing else.
// region: where it is offered. Without one it is offered everywhere, and with `none` it is only there for a search.
// logo:   client/logos/<id>.webp, on a light `plate` where a dark page would swallow it.
const PLATFORMS = [
  { id: 'booking', name: ['Booking.com', 'Booking.com', '缤客'], links: ['booking.com'], types: TRAVEL, logo: 'plain' },
  { id: 'agoda', name: ['Agoda', 'Agoda', '安可达'], links: ['agoda.com'], types: TRAVEL, logo: 'plain' },
  { id: 'trip', name: ['Trip.com', 'Trip.com'], links: ['trip.com'], types: TRAVEL, logo: 'plain' },
  { id: 'google-maps', name: ['Google 地图', 'Google Maps', '谷歌地图', 'Googleマップ', '구글 지도'], links: ['google.*/maps', 'maps.google.*', 'maps.app.goo.gl', 'goo.gl/maps'], maps: true, short: 'maps.app.goo.gl', types: ALL, logo: 'plain' },
  { id: 'tripadvisor', name: ['Tripadvisor', 'Tripadvisor', '猫途鹰'], links: ['tripadvisor.*'], types: LEISURE, logo: 'plain' },
  { id: 'airbnb', name: ['Airbnb', 'Airbnb', '爱彼迎'], links: ['airbnb.*', 'abnb.me'], types: TRAVEL, logo: 'plain' },
  { id: 'getyourguide', name: ['GetYourGuide', 'GetYourGuide'], links: ['getyourguide.*'], types: OUTINGS, logo: 'plain' },
  { id: 'klook', name: ['Klook', 'Klook', '客路'], links: ['klook.com'], types: TRAVEL, logo: 'plain' },
  { id: 'viator', name: ['Viator', 'Viator'], links: ['viator.com'], types: OUTINGS, logo: 'plate' },
  { id: 'kkday', name: ['KKday', 'KKday'], links: ['kkday.com'], types: OUTINGS, logo: 'plain' },
  { id: 'expedia', name: ['Expedia', 'Expedia', '亿客行'], links: ['expedia.*'], types: TRAVEL, logo: 'plain' },
  { id: 'hotels', name: ['Hotels.com', 'Hotels.com', '好订网'], links: ['hotels.com', 'hoteis.com'], types: ['hotel'], logo: 'plain' },
  { id: 'vrbo', name: ['Vrbo', 'Vrbo', 'Stayz', 'Bookabach', 'Abritel', 'FeWo-direkt'], links: ['vrbo.com', 'stayz.com.au', 'bookabach.co.nz', 'abritel.fr', 'fewo-direkt.de'], types: ['hotel'], logo: 'plain' },
  { id: 'hostelworld', name: ['Hostelworld', 'Hostelworld'], links: ['hostelworld.com'], types: ['hotel'], logo: 'plain' },
  { id: 'traveloka', name: ['Traveloka', 'Traveloka'], links: ['traveloka.com'], types: TRAVEL, logo: 'plain' },
  { id: 'opentable', name: ['OpenTable', 'OpenTable'], links: ['opentable.*'], types: ['restaurant'], logo: 'plain' },
  { id: 'thefork', name: ['TheFork', 'TheFork', 'LaFourchette', 'ElTenedor'], links: ['thefork.*', 'lafourchette.com', 'eltenedor.es'], types: ['restaurant'], logo: 'plain' },
  { id: 'tiqets', name: ['Tiqets', 'Tiqets'], links: ['tiqets.com'], types: OUTINGS, logo: 'plain' },
  { id: 'ctrip', name: ['携程旅行', 'Ctrip', '携程', 'xiecheng'], links: ['ctrip.com'], region: 'CN', types: TRAVEL, logo: 'plain' },
  { id: 'meituan', name: ['美团', 'Meituan'], links: ['meituan.com'], region: 'CN', types: LEISURE, logo: 'plain' },
  { id: 'dianping', name: ['大众点评', 'Dianping'], links: ['dianping.com', 'dpurl.cn'], region: 'CN', types: LEISURE, logo: 'plain' },
  { id: 'fliggy', name: ['飞猪旅行', 'Fliggy', '飞猪', 'feizhu'], links: ['fliggy.com', 'alitrip.com'], region: 'CN', types: TRAVEL, logo: 'plain' },
  { id: 'qunar', name: ['去哪儿旅行', 'Qunar', '去哪儿'], links: ['qunar.com'], region: 'CN', types: TRAVEL, logo: 'plain' },
  { id: 'tongcheng', name: ['同程旅行', 'Tongcheng Travel', '同程', 'LY.com'], links: ['ly.com', '17u.cn'], region: 'CN', types: TRAVEL, logo: 'plate' },
  { id: 'amap', name: ['高德地图', 'Amap', '高德', 'Gaode'], links: ['amap.com'], maps: true, short: 'surl.amap.com', region: 'CN', types: ALL, logo: 'plain' },
  { id: 'jalan', name: ['Jalan', 'Jalan', 'じゃらん'], links: ['jalan.net'], region: 'JP', types: TRAVEL, logo: 'plain' },
  { id: 'rakuten-travel', name: ['乐天旅游', 'Rakuten Travel', '楽天トラベル'], links: ['travel.rakuten.co.jp'], region: 'JP', types: TRAVEL, logo: 'plain' },
  { id: 'tabelog', name: ['Tabelog', 'Tabelog', '食べログ'], links: ['tabelog.com'], region: 'JP', types: ['restaurant'], logo: 'plain' },
  { id: 'ikyu', name: ['一休.com', 'Ikyu'], links: ['ikyu.com'], region: 'JP', types: ['hotel', 'restaurant'], logo: 'plain' },
  { id: 'yahoo-travel', name: ['Yahoo!トラベル', 'Yahoo! Travel'], links: ['travel.yahoo.co.jp'], region: 'JP', types: ['hotel'], logo: 'plain' },
  { id: 'jtb', name: ['JTB', 'JTB'], links: ['jtb.co.jp'], region: 'JP', types: TRAVEL, logo: 'plain' },
  { id: 'hotpepper', name: ['Hot Pepper', 'Hot Pepper', 'ホットペッパーグルメ', 'HotPepper Gourmet'], links: ['www.hotpepper.jp'], region: 'JP', types: ['restaurant'], logo: 'plain' },
  { id: 'gurunavi', name: ['楽天ぐるなび', 'Rakuten Gurunavi', '乐天 Gurunavi', 'ぐるなび'], links: ['gnavi.co.jp'], region: 'JP', types: ['restaurant'], logo: 'plain' },
  { id: 'tablecheck', name: ['TableCheck', 'TableCheck', 'テーブルチェック'], links: ['tablecheck.com'], region: 'JP', types: ['restaurant'], logo: 'plain' },
  { id: 'naver', name: ['NAVER', 'NAVER', '네이버'], links: ['naver.com', 'naver.me'], maps: ['map.naver.com', 'place.naver.com', 'naver.me'], region: 'KR', types: ALL, logo: 'plain' },
  { id: 'nol', name: ['NOL', 'NOL', '놀', '야놀자', 'Yanolja', 'Interpark'], links: ['yanolja.com', 'nol.com', 'nol.interpark.com', 'tickets.interpark.com'], region: 'KR', types: TRAVEL, logo: 'plain' },
  { id: 'yeogi', name: ['여기어때', 'Yeogi', 'Goodchoice'], links: ['yeogi.com', 'goodchoice.kr'], region: 'KR', types: TRAVEL, logo: 'plain' },
  { id: 'myrealtrip', name: ['MyRealTrip', 'MyRealTrip', '마이리얼트립'], links: ['myrealtrip.com'], region: 'KR', types: TRAVEL, logo: 'plain' },
  { id: 'catchtable', name: ['CatchTable', 'CatchTable', '캐치테이블'], links: ['catchtable.co.kr'], region: 'KR', types: ['restaurant'], logo: 'plain' },
  { id: 'tabling', name: ['Tabling', 'Tabling', '테이블링'], links: ['tabling.co.kr'], region: 'KR', types: ['restaurant'], logo: 'plain' },
  { id: 'diningcode', name: ['DiningCode', 'DiningCode', '다이닝코드'], links: ['diningcode.com'], region: 'KR', types: ['restaurant'], logo: 'plain' },
  { id: 'eztravel', name: ['易遊網', 'ezTravel', '易游网'], links: ['eztravel.com.tw'], region: 'CN-TW', types: TRAVEL, logo: 'plain' },
  { id: 'lion-travel', name: ['雄獅旅遊', 'Lion Travel', '雄狮旅游'], links: ['liontravel.com'], region: 'CN-TW', types: TRAVEL, logo: 'plain' },
  { id: 'asiayo', name: ['AsiaYo', 'AsiaYo'], links: ['asiayo.com'], region: 'CN-TW', types: TRAVEL, logo: 'plain' },
  { id: 'eztable', name: ['EZTABLE', 'EZTABLE', '簡單桌', '简单桌'], links: ['eztable.com'], region: 'CN-TW', types: ['restaurant'], logo: 'plain' },
  { id: 'inline', name: ['inline', 'inline'], links: ['inline.app'], region: 'CN-TW', types: ['restaurant'], logo: 'plain' },
  { id: 'ifoodie', name: ['愛食記', 'iFoodie', '爱食记'], links: ['ifoodie.tw'], region: 'CN-TW', types: ['restaurant'], logo: 'plain' },
  { id: 'openrice', name: ['OpenRice', 'OpenRice', '開飯喇', '开饭喇'], links: ['openrice.com'], region: 'CN-HK', types: ['restaurant'], logo: 'plain' },
  { id: 'wing-on-travel', name: ['永安旅遊', 'Wing On Travel', '永安旅游'], links: ['wingontravel.com'], region: 'CN-HK', types: TRAVEL, logo: 'plain' },
  { id: 'michelin', name: ['米其林指南', 'Michelin Guide', 'ミシュランガイド', '미쉐린 가이드'], links: ['guide.michelin.com'], region: 'none', types: ['hotel', 'restaurant'], logo: 'plain' },
  { id: 'resy', name: ['Resy', 'Resy', 'Tock'], links: ['resy.com', 'exploretock.com'], region: 'none', types: ['restaurant'], logo: 'plain' },
  { id: 'retty', name: ['Retty', 'Retty', 'レッティ'], links: ['retty.me'], region: 'none', types: ['restaurant'], logo: 'plain' },
  { id: 'hitosara', name: ['ヒトサラ', 'Hitosara'], links: ['hitosara.com'], region: 'none', types: ['restaurant'], logo: 'plain' },
  { id: 'ozmall', name: ['OZmall', 'OZmall', 'オズモール'], links: ['ozmall.co.jp'], region: 'none', types: ['hotel', 'restaurant'], logo: 'plain' },
  { id: 'paypay-gourmet', name: ['PayPayグルメ', 'PayPay Gourmet'], links: ['paypaygourmet.yahoo.co.jp'], region: 'none', types: ['restaurant'], logo: 'plain' },
  { id: 'omakase', name: ['OMAKASE', 'OMAKASE', 'OMAKASE JE', 'OMAKASE Japan Eatinerary'], links: ['omakase.in', 'omakaseje.com'], region: 'none', types: ['restaurant'], logo: 'plate' },
  { id: 'pocket-concierge', name: ['Pocket Concierge', 'Pocket Concierge', 'ポケットコンシェルジュ'], links: ['pocket-concierge.jp'], region: 'none', types: ['restaurant'], logo: 'plate' },
  { id: 'siksin', name: ['Siksin', 'Siksin', '식신'], links: ['siksinhot.com'], region: 'none', types: ['restaurant'], logo: 'plain' },
  { id: 'funnow', name: ['FunNow', 'FunNow'], links: ['myfunnow.com'], region: 'none', types: LEISURE, logo: 'plain' },
  { id: 'diningcity', name: ['鼎食聚', 'DiningCity'], links: ['diningcity.cn', 'diningcity.hk'], region: 'none', types: ['restaurant'], logo: 'plain' },
  { id: 'zenchef', name: ['Zenchef', 'Zenchef'], links: ['zenchef.com'], region: 'none', types: ['restaurant'] },
  { id: 'dish', name: ['DISH Reservation', 'DISH Reservation'], links: ['dish.co'], region: 'none', types: ['restaurant'] },
  { id: 'covermanager', name: ['CoverManager', 'CoverManager'], links: ['covermanager.com'], region: 'none', types: ['restaurant'] },
  { id: 'dinnerbooking', name: ['DinnerBooking', 'DinnerBooking'], links: ['dinnerbooking.com'], region: 'none', types: ['restaurant'] },
  { id: 'bokabord', name: ['Bokabord', 'Bokabord'], links: ['bokabord.se'], region: 'none', types: ['restaurant'] },
  { id: 'resdiary', name: ['ResDiary', 'ResDiary', 'Dish Cult'], links: ['resdiary.com', 'dishcult.com'], region: 'none', types: ['restaurant'] },
  { id: 'chope', name: ['Chope', 'Chope'], links: ['chope.co'], region: 'none', types: ['restaurant'] },
  { id: 'eatigo', name: ['Eatigo', 'Eatigo'], links: ['eatigo.com'], region: 'none', types: ['restaurant'] },
  { id: 'hungryhub', name: ['Hungry Hub', 'Hungry Hub'], links: ['hungryhub.com'], region: 'none', types: ['restaurant'] },
  { id: 'wongnai', name: ['Wongnai', 'Wongnai', 'วงใน'], links: ['wongnai.com'], region: 'none', types: ['restaurant'] },
  { id: 'pasgo', name: ['PasGo', 'PasGo'], links: ['pasgo.vn'], region: 'none', types: ['restaurant'] },
  { id: 'district', name: ['District', 'District', 'Zomato'], links: ['district.in', 'zomato.com'], region: 'none', types: ['restaurant'] },
  { id: 'swiggy-dineout', name: ['Swiggy Dineout', 'Swiggy Dineout'], links: ['swiggy.com/dineout', 'swiggy.com/restaurants/*/dineout'], region: 'none', types: ['restaurant'] },
  { id: 'eazydiner', name: ['EazyDiner', 'EazyDiner'], links: ['eazydiner.com'], region: 'none', types: ['restaurant'] },
  { id: 'ontopo', name: ['Ontopo', 'Ontopo'], links: ['ontopo.com'], region: 'none', types: ['restaurant'] },
  { id: 'eatapp', name: ['Eat App', 'Eat App'], links: ['eatapp.co'], region: 'none', types: ['restaurant'] },
  { id: 'dineplan', name: ['Dineplan', 'Dineplan'], links: ['dineplan.com'], region: 'none', types: ['restaurant'] },
  { id: 'tagme', name: ['Tagme', 'Tagme'], links: ['tagme.com.br'], region: 'none', types: ['restaurant'] },
  { id: 'firsttable', name: ['First Table', 'First Table'], links: ['firsttable.*'], region: 'none', types: ['restaurant'] },
  { id: 'restoclub', name: ['Restoclub', 'Restoclub', 'Рестоклуб'], links: ['restoclub.ru'], region: 'none', types: ['restaurant'] },
  { id: 'tomesto', name: ['ToMesto', 'ToMesto', 'ТоМесто'], links: ['tomesto.ru'], region: 'none', types: ['restaurant'] },
  { id: 'tiket', name: ['tiket.com', 'tiket.com'], links: ['tiket.com'], region: 'none', types: TRAVEL },
  { id: 'mytour', name: ['Mytour', 'Mytour'], links: ['mytour.vn'], region: 'none', types: ['hotel'] },
  { id: 'makemytrip', name: ['MakeMyTrip', 'MakeMyTrip'], links: ['makemytrip.com'], region: 'none', types: TRAVEL },
  { id: 'goibibo', name: ['Goibibo', 'Goibibo'], links: ['goibibo.com'], region: 'none', types: ['hotel'] },
  { id: 'oyo', name: ['OYO', 'OYO', 'OYO Rooms'], links: ['oyorooms.com'], region: 'none', types: ['hotel'] },
  { id: 'wego', name: ['Wego', 'Wego'], links: ['wego.*', 'wegotravel.jp'], region: 'none', types: ['hotel'] },
  { id: 'almosafer', name: ['Almosafer', 'Almosafer', 'المسافر'], links: ['almosafer.com'], region: 'none', types: TRAVEL },
  { id: 'gathern', name: ['Gathern', 'Gathern', 'جاذر إن'], links: ['gathern.co'], region: 'none', types: ['hotel'] },
  { id: 'etstur', name: ['Etstur', 'Etstur'], links: ['etstur.com'], region: 'none', types: TRAVEL },
  { id: 'tatilbudur', name: ['Tatilbudur', 'Tatilbudur'], links: ['tatilbudur.com'], region: 'none', types: TRAVEL },
  { id: 'jolly', name: ['Jolly', 'Jolly', 'Jolly Tur'], links: ['jollytur.com'], region: 'none', types: TRAVEL },
  { id: 'ostrovok', name: ['Ostrovok', 'Ostrovok', 'Островок'], links: ['ostrovok.ru'], region: 'none', types: ['hotel'] },
  { id: 'yandex-travel', name: ['Yandex Travel', 'Yandex Travel', 'Яндекс Путешествия'], links: ['travel.yandex.ru'], region: 'none', types: ['hotel'] },
  { id: 'sutochno', name: ['Sutochno', 'Sutochno', 'Суточно.ру'], links: ['sutochno.ru'], region: 'none', types: ['hotel'] },
  { id: 'holidaycheck', name: ['HolidayCheck', 'HolidayCheck'], links: ['holidaycheck.*'], region: 'none', types: ['hotel'] },
  { id: 'check24', name: ['Check24', 'Check24'], links: ['check24.de'], region: 'none', types: ['hotel'] },
  { id: 'szallas', name: ['Szallas', 'Szallas', 'Szállás.hu'], links: ['szallas.hu'], region: 'none', types: ['hotel'] },
  { id: 'travelist', name: ['Travelist', 'Travelist'], links: ['travelist.pl'], region: 'none', types: ['hotel'] },
  { id: 'slevomat', name: ['Slevomat', 'Slevomat'], links: ['slevomat.cz'], region: 'none', types: LEISURE },
  { id: 'despegar', name: ['Despegar', 'Despegar', 'Decolar'], links: ['despegar.*', 'decolar.com'], region: 'none', types: TRAVEL },
  { id: 'lekkeslaap', name: ['LekkeSlaap', 'LekkeSlaap'], links: ['lekkeslaap.co.za'], region: 'none', types: ['hotel'] },
  { id: 'hotels-ng', name: ['Hotels.ng', 'Hotels.ng'], links: ['hotels.ng'], region: 'none', types: ['hotel'] },
  { id: 'wakanow', name: ['Wakanow', 'Wakanow'], links: ['wakanow.com'], region: 'none', types: TRAVEL },
  { id: 'wotif', name: ['Wotif', 'Wotif'], links: ['wotif.*'], region: 'none', types: TRAVEL },
  { id: 'bookme', name: ['Bookme', 'Bookme'], links: ['bookme.co.nz'], region: 'none', types: ['restaurant', 'event', 'tour'] },
];

const patternOf = (link) => {
  const [host, ...path] = link.split('/');
  const domain = host.replace(/\./g, '\\.').replace('*', '(com|[a-z]{2}|com?\\.[a-z]{2})');
  return new RegExp(`^([^/]+\\.)?${domain}/${path.length ? `${path.join('/').replace('*', '[^/]+')}([/?]|$)` : ''}`);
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
