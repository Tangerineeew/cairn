'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PLATFORMS, platformOf, readLink } = require('../server/links.cjs');
const { HOST } = require('../server/places.cjs');
const { pageInfo } = require('../shared/page-info.cjs');
const fs = require('node:fs');
const path = require('node:path');
const { PLATFORMS: SITES, isMap, isShort, siteOf } = require('../shared/platforms.cjs');
const { BOOKING_TYPES } = require('../shared/booking-types.cjs');
const { setup, network, withCandidate, manifest, OWNER, FRIEND, TRIP, STAY } = require('./host.cjs');

const log = { warn() {} };
const page = (ld, og = '') =>
  `<html><head>${og}<script type="application/ld+json">${typeof ld === 'string' ? ld : JSON.stringify(ld)}</script></head></html>`;
// Every time limit is over almost at once. The result has how long each would have been.
function hurried(t) {
  const limits = [];
  const wait = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, 'timeout', (limit) => {
    limits.push(limit);
    return wait(limit && 20);
  });
  // A signal alone does not keep Node running.
  const running = setTimeout(() => {}, 5000);
  t.after(() => clearTimeout(running));
  return limits;
}
const PICTURE = { headers: { 'content-type': 'image/jpeg' }, body: 'jpeg' };
const JALAN = 'https://www.jalan.net/yad000000/';

test('the manifest declares every host and the key', () => {
  assert.deepEqual(manifest.settings.map(({ key, scope, secret, required }) => [key, scope, secret, required]), [['amap_key', 'instance', true, undefined]]);
  const hosts = [...new Set([HOST, 'restapi.amap.com', 'maps.app.goo.gl', 'surl.amap.com', ...PLATFORMS.flatMap((platform) => [...platform.hosts, ...platform.images])])].sort();
  assert.deepEqual([...manifest.egress].sort(), hosts);
  const maps = hosts.filter((host) => isMap(`https://${host}/maps/`));
  assert.deepEqual(maps, ['maps.app.goo.gl', 'restapi.amap.com', 'surl.amap.com'], 'no page of a map is read');
  assert.deepEqual(maps.filter((host) => isShort(`https://${host}/a`)), SITES.flatMap(({ short }) => short ?? []));
  assert.deepEqual(
    manifest.permissions
      .filter((item) => item.startsWith('http:'))
      .map((item) => item.slice('http:outbound:'.length))
      .sort(),
    hosts,
  );
});

test('links are reduced to their listing', () => {
  for (const [link, platform, address] of [
    ['https://www.airbnb.com/rooms/123?check_in=2027-04-02&guests=2', 'airbnb', 'https://www.airbnb.com/rooms/123'],
    ['https://zh.airbnb.com/rooms/plus/123', 'airbnb', 'https://www.airbnb.com/rooms/123'],
    ['https://www.airbnb.co.uk/rooms/123', 'airbnb', 'https://www.airbnb.com/rooms/123'],
    ['https://www.jalan.net/yad000000/plan/?stayYear=2027', 'jalan', JALAN],
    [
      'https://jp.trip.com/hotels/a-hotel-detail-1/some-hotel/?checkIn=1',
      'trip',
      'https://www.trip.com/hotels/a-hotel-detail-1/some-hotel/',
    ],
    [
      'https://travel.rakuten.co.jp/HOTEL/100/review.html',
      'rakuten',
      'https://travel.rakuten.co.jp/HOTEL/100/100.html',
    ],
    [
      'https://hotel.travel.rakuten.co.jp/hotelinfo/plan/100',
      'rakuten',
      'https://travel.rakuten.co.jp/HOTEL/100/100.html',
    ],
    ['https://www.booking.com/hotel/jp/x.html', undefined, null],
    ['https://www.airbnb.com/s/Sprucetown', undefined, null],
    ['https://airbnb.com.evil.example/rooms/1', undefined, null],
    ['https://evil.example/www.jalan.net/yad000000/', undefined, null],
    ['http://127.0.0.1/rooms/1', undefined, null],
  ]) {
    const found = platformOf(link);
    assert.deepEqual([found.platform?.id, found.page], [platform, address], link);
  }
});

test('a link names its platform, and only a map is a map', () => {
  for (const [link, name, map = ['Google Maps', 'Amap'].includes(name)] of [
    ['https://www.booking.com/hotel/xx/a.html', 'Booking.com'],
    ['https://notbooking.com/hotel', 'notbooking.com'],
    ['https://booking.com.example.org/', 'booking.com.example.org'],
    ['https://zh.airbnb.com/rooms/1', 'Airbnb'],
    ['https://www.airbnb.co.uk/rooms/1', 'Airbnb'],
    ['https://abnb.me/abc', 'Airbnb'],
    ['https://www.tripadvisor.jp/Hotel_Review', 'Tripadvisor'],
    ['https://dpurl.cn/abc', 'Dianping'],
    ['https://hotels.ctrip.com/hotels/1.html', 'Ctrip'],
    ['https://travel.rakuten.co.jp/HOTEL/1/1.html', 'Rakuten Travel'],
    ['https://www.rakuten.co.jp/shop', 'rakuten.co.jp'],
    ['https://www.google.com/maps/place/a', 'Google Maps'],
    ['https://www.google.com/maps?q=1,2', 'Google Maps'],
    ['https://www.google.co.jp/maps', 'Google Maps'],
    ['https://maps.google.com/?q=1,2', 'Google Maps'],
    ['https://maps.app.goo.gl/abc', 'Google Maps'],
    ['https://goo.gl/maps/abc', 'Google Maps'],
    ['https://uri.amap.com/marker?position=1,2', 'Amap'],
    ['https://surl.amap.com/abc', 'Amap'],
    ['https://www.amap.com/place/a', 'Amap'],
    ['https://www.google.com/search?q=maps', 'google.com'],
    ['https://www.google.com/mapsearch', 'google.com'],
    ['https://www.google.com/travel/hotels', 'google.com'],
    ['https://goo.gl/abc', 'goo.gl'],
    ['https://example.com/www.google.com/maps/', 'example.com'],
    ['https://naver.me/a', 'NAVER', true],
    ['https://m.place.naver.com/place/1', 'NAVER', true],
    ['https://booking.naver.com/a', 'NAVER'],
    ['https://www.hoteis.com/ho100/', 'Hotels.com'],
    ['https://www.vrbo.com/100', 'Vrbo'],
    ['https://www.stayz.com.au/holiday-rental/p100', 'Vrbo'],
    ['https://notvrbo.com/100', 'notvrbo.com'],
    ['https://vrbo.com.example.org/100', 'vrbo.com.example.org'],
    ['https://www.opentable.co.uk/r/a', 'OpenTable'],
    ['https://www.opentable.com.au/r/a', 'OpenTable'],
    ['https://myopentable.com/r/a', 'myopentable.com'],
    ['https://www.thefork.fr/restaurant/a-r1', 'TheFork'],
    ['https://travel.yahoo.co.jp/00000001/', 'Yahoo! Travel'],
    ['https://paypaygourmet.yahoo.co.jp/place/a', 'PayPay Gourmet'],
    ['https://map.yahoo.co.jp/v3/place/a', 'map.yahoo.co.jp'],
    ['https://www.yahoo.co.jp/travel', 'yahoo.co.jp'],
    ['https://restaurant.ikyu.com/100000', 'Ikyu'],
    ['https://www.hotpepper.jp/strJ000000000/', 'Hot Pepper'],
    ['https://beauty.hotpepper.jp/slnH000000000/', 'beauty.hotpepper.jp'],
    ['https://r.gnavi.co.jp/a000000/', 'Rakuten Gurunavi'],
    ['https://www.tablecheck.com/ja/shops/a/reserve', 'TableCheck'],
    ['https://app.catchtable.co.kr/ct/shop/a', 'CatchTable'],
    ['https://inline.app/booking/a/b', 'inline'],
    ['https://www.openrice.com/zh/hongkong/r-a-r1', 'OpenRice'],
    ['https://guide.michelin.com/jp/ja/a/restaurant/b', 'Michelin Guide'],
    ['https://www.michelin.com/', 'michelin.com'],
    ['https://www.exploretock.com/a', 'Resy'],
    ['https://www.omakaseje.com/restaurants/a', 'OMAKASE'],
    ['https://reservation.dish.co/widget/a', 'DISH Reservation'],
    ['https://www.dishcult.com/restaurant/a', 'ResDiary'],
    ['https://www.zomato.com/a/b', 'District'],
    ['https://www.swiggy.com/dineout/a/b', 'Swiggy Dineout'],
    ['https://www.swiggy.com/restaurants/a-1/dineout', 'Swiggy Dineout'],
    ['https://www.swiggy.com/restaurants/a-1', 'swiggy.com'],
    ['https://www.swiggy.com/dineouts', 'swiggy.com'],
    ['https://travel.yandex.ru/hotels/a/b/', 'Yandex Travel'],
    ['https://yandex.ru/maps/a', 'yandex.ru'],
    ['https://www.wego.co.in/hotels', 'Wego'],
    ['https://www.despegar.com.ar/hoteles', 'Despegar'],
    ['https://www.firsttable.co.nz/restaurants/a', 'First Table'],
  ]) {
    assert.equal(siteOf(link)[1], name, link);
    assert.equal(isMap(link), map, link);
  }
});

test('every row of the platforms is complete', () => {
  const logos = fs.readdirSync(path.join(__dirname, '../client/logos')).sort();
  assert.deepEqual(SITES.filter(({ logo }) => logo).map(({ id }) => `${id}.webp`).sort(), logos);
  const words = SITES.flatMap(({ name, links }) => [...new Set([...name, ...links].map((word) => word.normalize('NFKC').toLowerCase()))]);
  assert.equal(new Set(words).size, words.length, 'no name or link stands for two');
  const types = BOOKING_TYPES.map(({ id }) => id);
  for (const { id, name, links, types: suited } of SITES) {
    assert.ok(name.length > 1 && links.length && suited.length && suited.every((type) => types.includes(type)), id);
    for (const link of links) {
      const address = link.replace('*', 'com').replace('*', 'a').replace(/^([^/]+)$/, '$1/');
      for (const own of [address, `m.${address}`]) assert.equal(siteOf(`https://${own}`)[1], name[1], own);
      for (const other of [`not${address}`, address.replace('/', '.example.org/')])
        assert.notEqual(siteOf(`https://${other}`)[1], name[1], other);
    }
  }
});

test('private addresses are recognised in every notation', async (t) => {
  const reached = (address, times) =>
    t.test(address || 'nothing', async (inner) => {
      const asked = network(inner, {}, { 'www.jalan.net': [address] });
      await readLink(JALAN, log);
      assert.equal(asked.length, times);
    });
  for (const address of [
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fe80::1',
    'fd00::1',
    '::ffff:127.0.0.1',
    '::ffff:8.8.8.8',
    '64:ff9b::7f00:1',
    '2002:7f00:1::',
    '2001:db8::1',
    'localhost',
    '',
  ])
    await reached(address, 0);
  for (const address of ['93.184.216.34', '2606:4700:4700::1111']) await reached(address, 1);
});

test("a read stays on the platform's public hosts", async (t) => {
  const redirect = (location) => ({ status: 302, headers: { location } });
  for (const [what, pages, addresses, reached] of [
    ['redirect into the network', { [JALAN]: redirect('https://127.0.0.1/admin') }, {}, 1],
    ['redirect to metadata', { [JALAN]: redirect('http://169.254.169.254/latest/meta-data/') }, {}, 1],
    ['redirect to plain http', { [JALAN]: redirect('http://www.jalan.net/yad000000/') }, {}, 1],
    ['redirect to another site', { [JALAN]: redirect('https://evil.example/') }, {}, 1],
    ['redirect to another port', { [JALAN]: redirect('https://www.jalan.net:8443/') }, {}, 1],
    ['redirect with credentials', { [JALAN]: redirect('https://a:b@www.jalan.net/') }, {}, 1],
    ['endless redirects', { [JALAN]: redirect(JALAN) }, {}, 4],
    ['a private DNS answer', { [JALAN]: { body: page({}) } }, { 'www.jalan.net': ['10.0.0.5'] }, 0],
    [
      'one private answer among public ones',
      { [JALAN]: { body: page({}) } },
      { 'www.jalan.net': ['93.184.216.34', '::1'] },
      0,
    ],
    ['a refusal', { [JALAN]: { status: 403 } }, {}, 1],
    ['something other than a page', { [JALAN]: { headers: { 'content-type': 'application/pdf' }, body: 'x' } }, {}, 1],
    ['a page that is too large', { [JALAN]: { body: 'x'.repeat(6_000_001) } }, {}, 1],
    ['a page without details', { [JALAN]: { body: '<title>Jalan</title>' } }, {}, 1],
  ]) {
    await t.test(what, async (inner) => {
      const asked = network(inner, pages, addresses);
      assert.deepEqual(await readLink(JALAN, log), { platform: 'jalan', site: 'Jalan', failed: true });
      assert.equal(asked.length, reached);
    });
  }
  await t.test('an unsupported site is never contacted', async (inner) => {
    const asked = network(inner, {});
    assert.deepEqual(await readLink('https://www.booking.com/hotel/jp/x.html', log), {
      platform: null,
      site: 'Booking.com',
    });
    assert.equal(asked.length, 0);
  });
});

test('a short link of a map is asked once', async (t) => {
  const [google, amap] = ['https://maps.app.goo.gl/AbCd1234', 'https://surl.amap.com/AbCd1234'];
  const place = 'https://www.google.com/maps/place/River+Inn/@42.0,140.0,8z/data=!4m2!3d43.13!4d141.46?entry=tts';
  const wb = 'http://wb.amap.com/?p=B000000000%2C25.02%2C103.65%2C%E6%B2%B3%E8%BE%B9%E5%A1%94&src=pc_share';
  const to = (location, status = 302) => ({ status, headers: { location }, body: 'never read' });
  // The link, the answer, where it leads or nothing, and how often anything was asked.
  for (const [what, link, answer, target, times = 1, addresses] of [
    ['Google', google, to(place), place],
    ['Amap, to plain http', amap, to(wb), wb],
    ['another kind of redirect', google, to(place, 307), place],
    ['written with http and a query', 'http://maps.app.goo.gl/AbCd1234?g_st=x', to(place), place],
    ['another site', google, to('https://evil.example/maps/place/A'), null],
    ['the other map', google, to(wb), null],
    ['a page that asks for consent', google, to('https://consent.google.com/ml?continue=https://www.google.com/maps/place/A'), null],
    ['the front page', google, to('https://www.google.com/'), null],
    ['another short link', google, to('https://maps.app.goo.gl/EfGh5678'), null],
    ['the same link again', amap, to(amap), null],
    ['into the network', google, to('https://127.0.0.1/maps/place/A'), null],
    ['metadata', amap, to('http://169.254.169.254/latest/'), null],
    ['not a web address', google, to('javascript:alert(1)'), null],
    ['not an address at all', google, to('http://['), null],
    ['a redirect to nowhere', google, { status: 302 }, null],
    ['no redirect', google, { body: 'x' }, null],
    ['a dead link', amap, { status: 404 }, null],
    ['no answer in time', google, { hangs: true }, null],
    ['a private DNS answer', google, to(place), null, 0, { 'maps.app.goo.gl': ['10.0.0.5'] }],
  ]) {
    await t.test(what, async (inner) => {
      const limits = hurried(inner);
      const [asked, said] = [network(inner, { [new URL(link).hostname]: answer }, addresses), []];
      const [platform, site] = link === amap ? ['amap', 'Amap'] : ['google-maps', 'Google Maps'];
      assert.deepEqual(await readLink(link, { warn: (line) => said.push(line) }), { platform, site, ...(target ? { target } : { failed: true }) });
      assert.deepEqual(limits, Array(times).fill(10_000));
      assert.deepEqual(asked, times ? [link.replace('http:', 'https:')] : []);
      assert.deepEqual([said.length, /AbCd|EfGh|place|p=/.test(said.join())], [target ? 0 : 1, false], 'the log does not say which link it was');
    });
  }
  for (const link of ['https://goo.gl/maps/AbCd1234', 'https://naver.me/AbCd1234', 'https://maps.app.goo.gl/', wb, place])
    await t.test(`never asked: ${link.slice(0, 40)}`, async (inner) => {
      const asked = network(inner, {});
      assert.equal((await readLink(link, log)).platform, null);
      assert.equal(asked.length, 0);
    });
});

test("each platform's page gives what it has", async (t) => {
  const rating = (ratingValue, more) => ({ '@type': 'AggregateRating', ratingValue, ...more });
  for (const [link, body, picture, expected] of [
    [
      'https://www.airbnb.com/rooms/123',
      page({
        '@type': 'VacationRental',
        name: '河边町家',
        latitude: 43.1,
        longitude: 141.4,
        image: ['https://a0.muscache.com/im/a.jpg'],
        address: { addressLocality: 'Sprucetown' },
        aggregateRating: rating(4.9, { ratingCount: 342 }),
        telephone: '000-0000',
      }),
      'https://a0.muscache.com/im/a.jpg?im_w=1440',
      { name: '河边町家', address: 'Sprucetown', lat: 43.1, lng: 141.4, rating: { score: 4.9, max: 5, count: 342 }, phone: '000-0000' },
    ],
    // A raw line break inside a string, as Jalan writes them.
    [
      JALAN,
      page(
        '{"@type":"Hotel","name":"山见\n旅馆","image":"https://cdn.jalan.jp/a.jpg","address":{"addressRegion":"云杉县","addressLocality":"石桥市","streetAddress":"1-2"},"aggregateRating":{"ratingValue":"4.5","reviewCount":"827"}}',
      ),
      'https://cdn.jalan.jp/a.jpg',
      {
        name: '山见 旅馆',
        address: '云杉县 石桥市 1-2',
        lat: null,
        lng: null,
        rating: { score: 4.5, max: 5, count: 827 },
      },
    ],
    [
      'https://www.trip.com/hotels/a-hotel-detail-1/b/',
      page({
        '@graph': [
          { '@type': 'BreadcrumbList' },
          {
            '@type': 'Hotel',
            name: '站前酒店',
            image: 'https://ak-d.tripcdn.com/a.jpg',
            address: 'Sprucetown',
            aggregateRating: rating(8.7, { bestRating: 10 }),
          },
        ],
      }),
      'https://ak-d.tripcdn.com/a.jpg',
      { name: '站前酒店', address: 'Sprucetown', lat: null, lng: null, rating: { score: 8.7, max: 10, count: null } },
    ],
    [
      'https://travel.rakuten.co.jp/HOTEL/100/100.html',
      page(
        {},
        '<meta property="og:title" content="楽天トラベル: 山荘 &amp; 温泉 宿泊予約 "><meta property="og:image" content="https://trvimg.r10s.jp/a.jpg">',
      ),
      'https://trvimg.r10s.jp/a.jpg',
      { name: '山荘 & 温泉', address: '', lat: null, lng: null, rating: null },
    ],
  ]) {
    await t.test(link, async (inner) => {
      const asked = network(inner, { [link]: { body }, [picture]: PICTURE });
      const { platform, site, image, ...info } = await readLink(link, log);
      assert.deepEqual(info, { phone: '', email: '', ...expected });
      assert.equal(image, 'data:image/jpeg;base64,anBlZw==');
      assert.deepEqual(asked, [link, picture]);
    });
  }
  await t.test('a picture from elsewhere is left out and the rest is kept', async (inner) => {
    const asked = network(inner, {
      [JALAN]: { body: page({ '@type': 'Hotel', name: 'A', address: 'B', image: 'https://evil.example/a.jpg' }) },
    });
    const result = await readLink(JALAN, log);
    assert.deepEqual([result.name, result.image, asked.length], ['A', '', 1]);
  });
  await t.test('Windows-31J text is decoded', async (inner) => {
    const body = Buffer.concat([
      Buffer.from(
        '<meta charset="Windows-31J"><script type="application/ld+json">{"@type":"Hotel","address":"x","name":"',
      ),
      Buffer.from([0x8e, 0x52, 0x90, 0xec]),
      Buffer.from('"}</script>'),
    ]);
    network(inner, { [JALAN]: { headers: { 'content-type': 'text/html' }, body } });
    assert.equal((await readLink(JALAN, log)).name, '山川');
  });
});

test('details are found in real page shapes', () => {
  const read = (ld) => pageInfo({ url: 'https://www.agoda.com/a', ld });
  assert.deepEqual(
    read([
      {
        '@type': 'Hotel',
        name: 'A',
        image: '//pix8.agoda.net/a.jpg',
        hasMap: 'https://maps.example/?center=10.5%2c20.5&zoom=1',
        address: { addressRegion: 'Spruce', streetAddress: '1-2 West, Spruce' },
      },
    ]),
    {
      name: 'A',
      address: '1-2 West, Spruce',
      lat: 10.5,
      lng: 20.5,
      phone: '',
      email: '',
      rating: null,
      image: 'https://pix8.agoda.net/a.jpg',
    },
  );
  for (const ld of [
    [null],
    ['x'],
    [{ '@type': 'Hotel', name: { a: 1 }, image: 'javascript:x', aggregateRating: { ratingValue: 9, bestRating: 5 } }],
    [{ '@type': 'Hotel', latitude: '', longitude: 'x' }],
  ]) {
    assert.deepEqual(read(ld), { name: '', address: '', lat: null, lng: null, phone: '', email: '', rating: null, image: '' });
  }
  // A number or an address is taken whole or not at all.
  for (const [telephone, email, expected] of [
    ['tel:+81-11-000-0000', 'mailto:inn@example.com', ['+81-11-000-0000', 'inn@example.com']],
    [['011 000\n0000', '2'], [' a@example.com '], ['011 000 0000', 'a@example.com']],
    ['1'.repeat(51), 'inn@example', ['', '']],
    ['n/a', { a: 1 }, ['', '']],
    [{ a: 12345678 }, null, ['', '']],
  ]) {
    const { phone, email: found } = read([{ '@type': 'Hotel', name: 'A', telephone, email }]);
    assert.deepEqual([phone, found], expected, JSON.stringify(telephone));
  }
  // Coordinates from the heading of a page: only for a page that is about a place, where it has none itself, and never a guess.
  const hotel = { '@type': 'Hotel', name: 'A', address: 'B' };
  for (const [at, expected, ld = hotel] of [
    [['43.1,141.4'], [43.1, 141.4]],
    [['43.1,141.4', '43.1,141.4'], [43.1, 141.4]],
    [[' -42.88, 147.32 '], [-42.88, 147.32]],
    [['43.1,141.4'], [10.5, 20.5], { ...hotel, latitude: 10.5, longitude: 20.5 }],
    [['43.1,141.4'], [null, null], { '@type': 'WebSite' }],
    ...[['43.1,141.4', '43.2,141.3'], ['141.4,43.1'], ['43.1,181'], ['0,0'], ['43.1'], ['43.1,141.4,5'], ['1e1,2e1'], ['43.1;141.4'], [''], [{}], [null], [], {}, 7, null, undefined].map((bad) => [bad, [null, null]]),
  ]) {
    const { lat, lng } = pageInfo({ url: 'https://www.booking.com/a', ld: [ld], at });
    assert.deepEqual([lat, lng], expected, JSON.stringify(at));
  }
});

test('a failed read does not stop saving', async (t) => {
  const world = await setup(t);
  const asked = network(t, { [JALAN]: { status: 500 } });
  assert.equal((await world.post(FRIEND, 'read', { url: JALAN })).failed, true);
  const { id } = await world.post(OWNER, 'save-comparison', { title: 'A', type: 'other' });
  assert.ok((await world.post(FRIEND, 'save-candidate', { comparison_id: id, name: 'By hand', website: JALAN })).id);
  const [saved] = (await world.get(OWNER, 'state', { id })).comparison.candidates;
  assert.deepEqual([saved.name, saved.website, saved.site, asked.length], ['By hand', JALAN, 'Jalan', 1]);
  for (const url of ['javascript:alert(1)', 'ftp://www.jalan.net/', 'nothing', ''])
    assert.equal((await world.post(OWNER, 'read', { url })).error, 'invalid');
});

test('a place search sends the words, the language and about where, and nothing else', async (t) => {
  const world = await setup(t);
  const { id, candidateId } = await withCandidate(world, { ...STAY, title: 'Secret weekend' });
  const { trips } = world;
  const at = (lat, lng) => ({ id: 1, name: 'Hidden inn', lat, lng });
  const hit = (more) => ({ name: '塔', source: 'overture', lat: 43.0, lng: 141.4, ...more });
  const good = [
    hit({ local_name: 'Tower', address: { freeform: '1-2', locality: 'Sprucetown', country: 'JP' }, contact: { phone: '011-000-0000', email: 'tower@example.com', website: null } }),
    hit({ source: 'openstreetmap', locality: '云杉县' }),
  ];
  // What the trip and the candidate have, what is asked for besides the words, and what comes back.
  for (const [what, places, own, lang, sent, reply, expected] of [
    ['nothing to go by', [], null, 'zh', 'lang=zh', { body: JSON.stringify({ results: good }) }, ['塔 / Tower / 1-2, Sprucetown, 日本 / 011-000-0000 / tower@example.com', '塔 /  / 云杉县 /  / ']],
    [
      'an address ends with its city',
      [],
      null,
      'zh',
      'lang=zh',
      {
        body: JSON.stringify({
          results: [
            { country: 'TW', locality: '云杉市', region: '中国台湾', postcode: '100' },
            { country: 'tw', locality: '云杉市' },
            { country: 'HK', region: '中国香港' },
            { country: 'HKG', locality: '云杉区', region: '中国香港' },
            { country: 'MO', locality: '石桥' },
            { country: 'Macau, China', locality: '石桥' },
            { country: 'CN', locality: '云杉市', region: '松木省' },
            { country: 'MZ', locality: '石桥' },
          ].map((address) => hit({ address: { freeform: '1-2', ...address } })),
        }),
      },
      ['云杉市', '云杉市', '中国香港', '云杉区', '石桥', '石桥', '云杉市, 松木省, 中国', '石桥, 莫桑比克'].map((rest) => `塔 /  / 1-2, ${rest} /  / `),
    ],
    ['the places of the trip', [at(43.0234, 141.4876), at(43.1, 141.5)], null, 'en', 'lang=en&lat=43.06&lng=141.49', { body: '{"results":[]}' }, []],
    ['the other candidates come first', [at(10, 10)], [43.1, 141.4], 'en', 'lang=en&lat=43.10&lng=141.40', { body: '{"results":[]}' }, []],
    ['places far apart', [at(43, 141), at(48, 2)], null, 'en', 'lang=en', { body: '{"results":[]}' }, []],
    ['no language of ours', [], null, 'x"&a=1', '', { body: '{"results":[]}' }, []],
    ['a result without a place', [], null, 'zh', 'lang=zh', { body: JSON.stringify({ results: [hit({ lat: null }), hit({ name: '' }), null] }) }, []],
    ['an empty allowance', [], null, 'zh', 'lang=zh', { status: 429 }, 'search_quota'],
    ['no answer', [], null, 'zh', 'lang=zh', { status: 500 }, 'search_failed'],
    ['no list', [], null, 'zh', 'lang=zh', { body: '{}' }, 'search_failed'],
  ])
    await t.test(what, async (inner) => {
      trips[TRIP].places = places;
      await world.post(OWNER, 'save-candidate', { id: candidateId, lat: own?.[0] ?? null, lng: own?.[1] ?? null });
      const url = `https://${HOST}/v1/search?q=${encodeURIComponent('塔')}&limit=10&sources=index%2Cosm${sent && `&${sent}`}`;
      const asked = network(inner, { [url]: { headers: { 'content-type': 'application/json' }, ...reply } });
      const answer = await world.post(FRIEND, 'search', { comparison_id: id, query: ' 塔 ', lang });
      assert.deepEqual(asked, [url]);
      const line = ({ name, local, address, phone, email }) => [name, local, address, phone, email].join(' / ');
      assert.deepEqual(answer.error ?? answer.places.map(line), expected);
      // The same for everybody: no key, no cookie, nobody's name.
      const headers = { accept: 'application/json', 'accept-language': 'en', 'user-agent': 'Mozilla/5.0 (compatible; TREK plugin link preview)' };
      assert.deepEqual(asked.headers, [headers]);
    });
  assert.equal((await world.post(FRIEND, 'search', { comparison_id: id, query: ' ' })).error, 'invalid');
});

test('with a key, Amap is asked for mainland China and its answers are checked', async (t) => {
  const KEY = 'fictional key & 1';
  const AMAP = 'restapi.amap.com';
  const world = await setup(t);
  const { id } = await withCandidate(world);
  const json = (body, more) => ({ headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), ...more });
  const poi = (name, more) => ({ name, location: '121.494468,31.238015', pname: '上海市', cityname: '上海市', adname: '黄浦区', adcode: '310101', address: [], ...more });
  const pois = (...all) => json({ status: '1', infocode: '10000', pois: all });
  const refused = (infocode) => json({ status: '0', infocode, info: `see https://${AMAP}/?key=${KEY}` });
  const index = json({ results: [{ name: 'Known', source: 'overture', lat: 1, lng: 2 }] });
  const nothing = json({ results: [] });
  const [shanghai, beijing, seoul, busan] = [[31.24, 121.49], [39.91, 116.4], [37.57, 126.98], [35.18, 129.08]];
  const search = async (inner, { key = KEY, at = [shanghai], amap = pois(poi('外滩')), other = index, query = '外滩' }) => {
    world.config = key === null ? {} : { amap_key: key };
    world.logs.length = 0;
    world.trips[TRIP].places = at.map(([lat, lng]) => ({ id: 1, name: 'Hidden inn', lat, lng }));
    const asked = network(inner, { [AMAP]: amap, [HOST]: other });
    const answer = await world.post(FRIEND, 'search', { comparison_id: id, query, lang: 'zh' });
    assert.ok(![JSON.stringify(answer), ...world.logs].some((text) => /key=|fictional|restapi[^ ]*\?/.test(text)), 'the key stays here');
    return { asked, answer, hosts: asked.map((url) => new URL(url).hostname), names: answer.places?.map(({ name }) => name) ?? answer.error };
  };

  // Who is asked, in this order, and whose answer it is.
  for (const [what, given, hosts, names, naver = false] of [
    ['no key', { key: null }, [HOST], ['Known']],
    ['an empty key', { key: ' ' }, [HOST], ['Known']],
    ['the mainland', {}, [AMAP], ['外滩']],
    ['the mainland, where Amap knows nothing', { amap: pois() }, [AMAP, HOST], ['Known']],
    ['Seoul', { at: [seoul] }, [HOST], ['Known'], true],
    ['Korea, far apart', { at: [seoul, busan] }, [HOST], ['Known'], true],
    ...[['Fukuoka', 33.59, 130.4], ['Hanoi', 21.03, 105.85], ['Taipei, Taiwan, China', 25.03, 121.56], ['Hong Kong, China', 22.28, 114.16]].map(([city, ...point]) => [city, { at: [point] }, [HOST], ['Known']]),
    ['nothing to go by', { at: [] }, [HOST], ['Known']],
    ['nothing to go by and not in the index', { at: [], other: nothing }, [HOST, AMAP], ['外滩']],
    ['nothing to go by and no index', { at: [], other: { status: 500 } }, [HOST, AMAP], ['外滩']],
    ['nobody answers', { at: [], other: { status: 429 }, amap: { status: 500 } }, [HOST, AMAP], 'search_quota'],
    ['Taipei, Taiwan, China and Hong Kong, China', { at: [[25.03, 121.56], [22.28, 114.16]] }, [HOST], ['Known']],
    ['the mainland, far apart', { at: [shanghai, beijing], other: nothing }, [HOST, AMAP], ['外滩']],
    ['words in Korean', { key: null, at: [], other: nothing, query: '남산' }, [HOST], [], true],
  ])
    await t.test(what, async (inner) => {
      const found = await search(inner, given);
      assert.deepEqual([found.hosts, found.names, found.answer.naver ?? false], [hosts, names, naver]);
    });

  await t.test('what Amap gets, and what becomes of its answer', async (inner) => {
    const { asked, answer } = await search(inner, { amap: pois(poi('外滩', { address: '中山东一路' })) });
    const { pathname, searchParams } = new URL(asked[0]);
    assert.deepEqual([pathname, Object.fromEntries(searchParams)], ['/v5/place/around', { keywords: '外滩', page_size: '25', location: '121.494468,31.238015', radius: '50000', sortrule: 'weight', key: KEY }]);
    const [{ lat, lng, ...place }] = answer.places;
    assert.deepEqual(place, { name: '外滩', local: '', address: '上海市黄浦区中山东一路', phone: '', email: '', source: 'amap' });
    assert.ok(Math.abs(lat - 31.24) < 2e-5 && Math.abs(lng - 121.49) < 2e-5, `${lat}, ${lng}`);
  });
  await t.test('without a point', async (inner) => {
    const { asked } = await search(inner, { at: [], other: nothing });
    const { pathname, searchParams } = new URL(asked[1]);
    assert.deepEqual([pathname, Object.fromEntries(searchParams)], ['/v5/place/text', { keywords: '外滩', page_size: '25', key: KEY }]);
  });

  // Which names answer which words; the rest is as if Amap had found nothing.
  await t.test('only what fits', async (inner) => {
    for (const [query, name, fits, more] of [
      ['上海外滩', '外滩', true],
      ['上海外滩', '上海博物馆', false],
      ['上海 外滩', '外滩观景平台', true],
      ['上海外灘', '外滩', true],
      ['東方明珠塔', '东方明珠', true],
      ['西湖音乐喷泉', '西湖', false],
      ['故宫博物院', '故宫博物院(午门)', true],
      ['丽江古城', '丽江古城', true, { pname: '云南省', cityname: '丽江市', adname: '古城区', adcode: '530702' }],
      ['M50', 'M50创意园', true],
      ['m50 创意园', 'Ｍ５０创意园', true],
      ['798', '798艺术区', true],
      ['Blue Note', 'BLUE NOTE Shanghai', true],
      ['Blue Note', 'Blue Frog', false],
      ['中山东一路18号', '某某大楼', true, { address: '中山东一路18号' }],
      ['中山东一路', '某某大楼', false, { address: '中山东一路18号' }],
      // A number lets only the word it is in be found in the address.
      ['徐家汇 9号线', '某某大楼', false, { address: '徐家汇9号线出口' }],
      ['徐家汇 9号线', '徐家汇站', true, { address: '9号线;11号线' }],
      ['上海', '上海', true],
      ['!?', '外滩', false],
      ['外滩', '外滩', false, { adcode: '810000' }],
      ['外滩', '外滩', false, { location: [] }],
      ['外滩', '外滩', false, { location: '121.4' }],
    ])
      assert.deepEqual((await search(inner, { query, amap: pois(poi(name, more), null) })).names, [fits ? name : 'Known'], `${query} / ${name}`);
  });

  // The search goes on without Amap, and the admin can read why it had to.
  await t.test('what goes wrong', async (inner) => {
    hurried(inner);
    for (const [amap, reason] of [
      [refused('10001'), /key is not valid.*10001/],
      [refused('10009'), /another platform/],
      [refused('10044'), /allowance is used up/],
      [refused('10021'), /too many requests/],
      [refused(KEY), /refused the search \(infocode none\)/],
      [json(null), /refused/],
      [json({}, { body: `<${KEY}` }), /not readable/],
      [{ status: 500 }, /answered 500/],
      [{ hangs: true }, /no answer in time/],
      [{ error: new Error(`https://${AMAP}/?key=${KEY}`) }, /no connection/],
    ]) {
      const { names, hosts } = await search(inner, { amap });
      assert.deepEqual([names, hosts, world.logs.length], [['Known'], [AMAP, HOST], 1], String(reason));
      assert.match(world.logs[0], reason);
    }
  });
});
