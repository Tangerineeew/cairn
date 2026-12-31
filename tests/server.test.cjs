'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup, network, withCandidate, plugin, STAY, PRICE } = require('./host.cjs');
const { OWNER, FRIEND, THIRD, STRANGER, GUEST, TRIP, OTHER_TRIP } = require('./host.cjs');
const { PICTURE } = require('../shared/values.cjs');
const { checkWeek, clashOf, joined, parted, placeHours, runsOf } = require('../shared/hours.cjs');

// A day as `11:30-14:00 17:00-22:00`: two spans are lunch and dinner, and `/` is one that is not served. `x` is closed, and nothing is
// unknown.
function day(text) {
  if (text === 'x') return { closed: true };
  const [one, two] = text.split(' ').map((span) => {
    const [open, close] = span.split('-');
    return span === '/' ? undefined : { ...(open && { open }), ...(close && { close }) };
  });
  return { closed: false, ...(text.includes(' ') ? { ...(one && { lunch: one }), ...(two && { dinner: two }) } : one) };
}
// The first days as given, and the rest of the week as the last one.
const week = (...days) => Array.from({ length: 7 }, (_, at) => day(days[at] ?? days.at(-1)));

// The columns that candidates got after 0.1.0.
const ADDED = [
  ['candidates', 'opening_hours', '005_hours'],
  ...['phone', 'email'].map((column) => ['candidates', column, `005_${column}`]),
  ...['filed_at', 'filed_by'].map((column) => ['comparisons', column, `005_${column}`]),
  ['comparisons', 'travelers', '006_travelers'],
];
const dropAdded = ({ db, migrated }) =>
  ADDED.forEach(([table, column, name]) => {
    db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
    assert.ok(migrated.delete(name), name);
  });
const PLAN = { choose: true, book: true, notes: 'Total: 54,400' };

// Every route with a request that works, given a comparison with a candidate, one that is `filed` away, a picture of it, and the first part
// of another that FRIEND is sending. Whatever is added has to be listed here; `names` tells what of it says which comparison it is about.
const OTHER = 'no-such-id';
async function everyRoute(world, comparison = STAY) {
  const { id, candidateId, read } = await withCandidate(world, comparison);
  const { id: filedId } = await world.post(OWNER, 'save-candidate', { comparison_id: id, name: 'Filed' });
  await world.post(OWNER, 'archive', { ids: [filedId] });
  const criterion = (await read()).criteria[0].id;
  const shown = await world.picture(OWNER, candidateId);
  // An upload belongs to whoever began it, also if that is a member who may only read by now.
  const half = await world.picture(FRIEND, candidateId, { chars: 3 * PICTURE.part, upTo: 1 });
  const requests = {
    '/state': { id },
    '/thumbs': { ids: shown.id },
    '/picture': { id: shown.id },
    '/add-picture': { candidate_id: candidateId, width: 4, height: 3, chars: shown.data.length, thumb: shown.thumb },
    '/add-part': { id: half.id, part: 1, data: 'A'.repeat(PICTURE.part) },
    '/save-pictures': { candidate_id: candidateId, removed: [shown.id] },
    '/rates': {},
    '/choices': { candidate_id: candidateId },
    '/read': { url: 'https://example.com/' },
    '/search': { comparison_id: id, query: 'Tower' },
    '/save-comparison': { id, ...STAY, title: 'Changed', criteria: [{ label: 'New', type: 'text' }], removed: [criterion] },
    '/archive-comparison': { id },
    '/restore-comparison': { id },
    '/delete-comparison': { id },
    '/save-candidate': { id: candidateId, name: 'Changed' },
    '/archive': { ids: [candidateId] },
    '/restore': { ids: [filedId] },
    '/archive-reason': { id: filedId, reason: 'Too far' },
    '/delete-candidate': { id: filedId },
    '/opinion': { candidate_id: candidateId, score: 5 },
    '/sort': { comparison_id: id, by: 'custom', ids: [candidateId] },
    '/select': { candidate_id: candidateId, ...PLAN },
  };
  assert.deepEqual(plugin.routes.map(({ path }) => path).sort(), Object.keys(requests).sort());
  const names = ['id', 'ids', 'candidate_id', 'comparison_id'];
  const nameless = plugin.routes.map(({ path }) => path).filter((path) => !names.some((name) => name in requests[path]));
  assert.deepEqual(nameless, ['/rates', '/read'], 'these are about no comparison');
  const ask = ({ method, path }, userId, change = {}) =>
    world.route(userId, method, path, { [method === 'GET' ? 'query' : 'body']: { trip: TRIP, ...requests[path], ...change } });
  // The same request for something that never was.
  const lists = (path, name) => name === 'ids' && path !== '/thumbs';
  const unknown = (path) =>
    Object.fromEntries(names.filter((name) => name in requests[path]).map((name) => [name, lists(path, name) ? [OTHER] : OTHER]));
  const stored = () => TABLES.map((table) => world.db.prepare(`SELECT * FROM ${table}`).all());
  return { id, candidateId, criterion, ask, unknown, stored };
}
const TABLES = ['comparisons', 'criteria', 'candidates', 'cells', 'opinions', 'images', 'image_parts', 'trip_writes', 'sorts', 'placings'];

test('every route asks for membership and edit rights', async (t) => {
  const world = await setup(t);
  const { ask, stored } = await everyRoute(world);
  const open = new Set(['/state', '/thumbs', '/picture', '/add-part', '/rates', '/opinion', '/sort']);
  assert.ok(plugin.routes.every(({ auth }) => auth === true));
  const kept = () => stored().filter((_, index) => !['opinions', 'image_parts', 'sorts', 'placings'].includes(TABLES[index]));
  const before = kept();
  world.broadcasts = 0;

  for (const route of plugin.routes)
    assert.equal((await ask(route, STRANGER)).error, 'no_access', `stranger ${route.path}`);
  // An admin setting is what makes a member read-only in TREK; either edit right missing is enough.
  for (const right of ['canEditPlaces', 'canEditDays']) {
    world.trips[TRIP][right] = false;
    for (const route of plugin.routes)
      assert.equal(
        (await ask(route, FRIEND)).error,
        open.has(route.path) ? undefined : 'read_only',
        `read-only ${route.path}`,
      );
    delete world.trips[TRIP][right];
  }
  world.trips[TRIP].members = [OWNER];
  for (const route of plugin.routes)
    assert.equal((await ask(route, FRIEND)).error, 'no_access', `former member ${route.path}`);
  assert.deepEqual(kept(), before);
  assert.equal(world.broadcasts, 2, 'only the two scores told the others');
  assert.equal(world.trips[TRIP].places.length, 0);
});

test('a hidden comparison looks as if it never was', async (t) => {
  // Reading a page and a place search go out to the network, which has nothing here.
  network(t, {});
  for (const { path, method } of plugin.routes) {
    const route = { path, method };
    // Another member scores, so there is something to see. The trip's owner and somebody with every right to edit are told alike.
    // So is an admin of TREK.
    for (const [who, admins] of [[FRIEND, []], [OWNER, []], [FRIEND, [FRIEND]]]) {
      const world = await setup(t);
      world.trips[TRIP].members.push(THIRD);
      world.admins = new Set(admins);
      const empty = await world.get(who, 'state');
      const { ask, unknown, stored, id, candidateId } = await everyRoute(world);
      await world.post(THIRD, 'opinion', { candidate_id: candidateId, score: 9 });
      const hide = (travelers) => world.db.prepare('UPDATE comparisons SET travelers = ?').run(travelers && JSON.stringify(travelers));
      // Restoring puts everything as it was, so that each request finds what it is about.
      const once = stored();
      hide([THIRD]);
      const hidden = stored();
      world.broadcasts = 0;
      const answer = await ask(route, who);
      const never = await ask(route, who, unknown(path));
      assert.deepEqual(answer, never, `${path} for ${who}`);
      assert.deepEqual([stored(), world.broadcasts], [hidden, 0], `${path} changed something for ${who}`);
      if (path === '/state') assert.deepEqual(answer, empty, 'as if there were none');
      assert.deepEqual(world.errors, [], path);
      assert.doesNotMatch(world.logs.join(), new RegExp(`${STAY.title}|山见旅馆|Filed|${id}`), path);
      hide(null);
      assert.deepEqual(stored(), once);
      const allowed = await ask(route, who);
      // Only the one who began an upload can go on with it.
      if (path !== '/add-part' || who === FRIEND)
        assert.equal(allowed.error, path === '/search' ? 'search_failed' : undefined, `${path} for ${who}`);
      if (!['/rates', '/read', '/search'].includes(path) && !allowed.error)
        assert.notDeepEqual(allowed, never, `${path} tells them apart when it may`);
    }
  }
});

// `travelers` as it is stored, for whichever comparison there is.
const stored = (world) => JSON.parse(world.db.prepare('SELECT travelers FROM comparisons').get().travelers);
const OLD_GUEST = 6;
// As a form sends it that leaves the criteria alone.
const FORM = { ...STAY, criteria: [] };
test('a comparison is only for whoever was chosen, and never for nobody', async (t) => {
  const world = await setup(t);
  // Like a guest, but not one TREK made that way: somebody who took such a name, and a guest from before it gave them.
  world.trips[TRIP].members.push(THIRD, GUEST, OLD_GUEST);
  for (const username of ['guest-小满', '小满']) {
    world.users[OLD_GUEST] = { id: OLD_GUEST, username };
    const guests = (await world.get(OWNER, 'state')).members.filter(({ guest }) => guest).map(({ id }) => id);
    assert.deepEqual(guests, [GUEST], username);
  }
  // Whoever makes one is in it, whatever was sent.
  for (const [travelers, expected] of [
    [undefined, null],
    [null, null],
    [[THIRD], [FRIEND, THIRD]],
    [[], [FRIEND]],
    [[STRANGER], 'not_member'],
    ['2', 'invalid'],
    [['2'], 'invalid'],
  ]) {
    world.db.exec('DELETE FROM comparisons');
    const { error } = await world.post(FRIEND, 'save-comparison', { ...STAY, travelers });
    assert.deepEqual(error ?? stored(world), expected, `made for ${travelers}`);
  }

  world.db.exec('DELETE FROM comparisons');
  const { id } = await world.post(FRIEND, 'save-comparison', STAY);
  const put = (list) => world.db.prepare('UPDATE comparisons SET travelers = ?').run(list && JSON.stringify(list));
  const [a, b, c, g] = [OWNER, FRIEND, THIRD, GUEST];
  // How it stands, how it stood when the form was opened, what the form says, and what becomes of it.
  for (const [says, now, from, wanted, expected] of [
    ['a few of all', null, null, [a, b], [a, b]],
    ['one more', [a, b], [a, b], [a, b, c], [a, b, c]],
    ['one less', [a, b], [a, b], [b], [b]],
    ['everyone again', [b], [b], null, null],
    ['somebody else added one meanwhile', [a, b, c], [a, b], [a, b, g], [a, b, c, g]],
    ['somebody else took one out meanwhile', [b], [a, b], [a, b, c], [b, c]],
    ['both narrowed it down', [b, c], null, [a, b], [b]],
    ['somebody else opened it to everyone, one more', null, [a, b], [a, b, c], null],
    ['somebody else opened it to everyone, one less', null, [a, b], [b], [b, c, g, OLD_GUEST]],
    ['somebody who has left the trip stays on the list', [b, STRANGER], [b, STRANGER], [b, STRANGER, c], [b, STRANGER, c]],
    ['somebody of another trip', [b], [b], [b, STRANGER], 'not_member'],
    ['nobody', [b], [b], [], 'no_travelers'],
    ['only a guest', [b, g], [b, g], [g], 'no_travelers'],
    ['each took out the other', [b], [a, b], [a], 'no_travelers'],
    ['no list', [b], [b], 'all', 'invalid'],
  ]) {
    put(now);
    const { error } = await world.post(FRIEND, 'save-comparison', { ...FORM, id, title: says, travelers: wanted, travelers_from: from });
    const sorted = (list) => (Array.isArray(list) ? [...list].sort() : list);
    assert.deepEqual(sorted(error ?? stored(world)), sorted(expected), says);
    if (error) assert.deepEqual(stored(world), now, `${says}: refused as a whole`);
  }
  // Without it, as an older form sends it, nothing about it changes. The number of guests follows what came of both changes.
  put([a, b]);
  await world.post(FRIEND, 'save-comparison', { ...FORM, id, guests: 7 });
  assert.deepEqual(stored(world), [a, b]);
  const guestsAfter = async (count) => {
    put([a, b, c]);
    const change = { guests: count, travelers: [a, b, g], travelers_from: [a, b] };
    const { error } = await world.post(FRIEND, 'save-comparison', { ...FORM, id, ...change });
    assert.equal(error, undefined);
    return world.db.prepare('SELECT guests FROM comparisons').get().guests;
  };
  assert.deepEqual([await guestsAfter(3), await guestsAfter(5)], [4, 5]);
});

test('the owner gets back what nobody else can open', async (t) => {
  const world = await setup(t);
  const { members } = world.trips[TRIP];
  members.push(THIRD, GUEST);
  const { id, candidateId } = await withCandidate(world);
  world.db.prepare('UPDATE comparisons SET travelers = ?').run(JSON.stringify([THIRD, GUEST]));
  const seen = async () => {
    const found = [];
    for (const who of [OWNER, FRIEND, THIRD]) if ((await world.get(who, 'state')).comparison) found.push(who);
    return found;
  };
  const score = async (who) => (await world.post(who, 'opinion', { candidate_id: candidateId, score: 5 })).error;
  assert.deepEqual([await seen(), await score(OWNER), await score(THIRD)], [[THIRD], 'gone', undefined]);
  members.splice(members.indexOf(THIRD), 1);
  // The guest that is left can open nothing.
  assert.deepEqual([await seen(), await score(OWNER), await score(FRIEND)], [[OWNER], 'not_traveler', 'gone']);
  members.push(THIRD);
  assert.deepEqual(await seen(), [THIRD], 'back again');
  // An account that is deleted goes from the list, which does not make it one for everyone.
  await world.host(OWNER).run(plugin).deleteUserData(THIRD);
  assert.deepEqual([stored(world), await seen()], [[GUEST], [OWNER]]);
  assert.equal(world.db.prepare('SELECT COUNT(*) AS n FROM opinions').get().n, 0);
  await world.post(OWNER, 'save-comparison', { ...FORM, id, travelers: [FRIEND], travelers_from: [GUEST] });
  assert.deepEqual(await seen(), [FRIEND]);
});

test("another trip's comparisons stay out of reach", async (t) => {
  const world = await setup(t);
  const { id, candidateId, ask, unknown, stored } = await everyRoute(world);
  const before = stored();
  // This person belongs to both trips, so only the plugin's own check stands in the way.
  for (const route of plugin.routes.filter(({ path }) => !['/rates', '/read'].includes(path))) {
    const there = (change) => ask(route, FRIEND, { trip: OTHER_TRIP, ...change });
    assert.deepEqual(await there(), await there(unknown(route.path)), route.path);
  }
  for (const [action, change] of [
    ['opinion', { candidate_id: candidateId, comment: 'x' }],
    ['save-candidate', { comparison_id: id, name: 'x' }],
  ])
    assert.equal((await world.post(FRIEND, action, { trip: OTHER_TRIP, ...change })).error, 'gone', action);
  assert.deepEqual(stored(), before);
});

test("the state carries each person's own rights", async (t) => {
  const world = await setup(t);
  const member = await world.get(FRIEND, 'state');
  assert.deepEqual(
    [member.me, member.can_edit, member.members],
    [
      FRIEND,
      true,
      [
        { id: OWNER, name: '安', place: 0, guest: false },
        { id: FRIEND, name: '宁', place: 1, guest: false },
      ],
    ],
  );
  const { id: foreign } = await withCandidate(world);
  const { id: own } = await world.route(FRIEND, 'POST', '/save-comparison', { body: { ...STAY, trip: OTHER_TRIP } });
  const elsewhere = await world.route(FRIEND, 'GET', '/state', { query: { trip: OTHER_TRIP, id: foreign } });
  assert.deepEqual([elsewhere.comparison.id, elsewhere.comparisons.length], [own, 1], 'nothing from another trip');
  // Too busy is no answer, so the tab asks again; only what TREK refuses to tell stays unknown.
  const [busy, refusal] = ['HOST_ERROR: rate limit exceeded', 'RESOURCE_FORBIDDEN: no access to user 1'];
  for (const [at, says, action, expected] of [
    ['users.getById', busy, 'state', 'busy'],
    ['users.getById', refusal, 'state', '#1'],
    ['rates.get', busy, 'rates', 'busy'],
  ]) {
    world.fault = { at, when: 'before', says };
    const reply = await world.get(FRIEND, action);
    assert.equal(reply.error ?? reply.members[0].name, expected, `${at} ${says}`);
  }
  world.fault = { at: 'places.update', when: 'before' };
  assert.equal((await world.post(FRIEND, 'save-comparison', STAY)).error, 'failed', 'no answer is not a refusal');
  world.trips[TRIP].canEditPlaces = false;
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 61_000 });
  assert.deepEqual(
    [(await world.get(FRIEND, 'state')).can_edit, (await world.get(OWNER, 'state')).can_edit],
    [false, true],
  );
});

test('the type decides which dates and numbers count', async (t) => {
  const world = await setup(t);
  const [day, next] = ['2027-04-02', '2027-04-03'];
  // What is kept of the second date, the guests and the rooms, or the error.
  for (const [type, from, to, kept] of [
    ['hotel', day, next, [next, 2, 1]],
    ['hotel', day, day, 'invalid'],
    ['hotel', next, day, 'invalid'],
    ['hotel', day, null, [null, 2, 1]],
    ['hotel', null, day, [day, 2, 1]],
    ['parking', day, next, [next, null, null]],
    ['tour', day, day, [day, 2, null]],
    ['event', next, day, 'invalid'],
    ['restaurant', day, next, [null, 2, null]],
    ['train', day, next, 'invalid'],
  ]) {
    const { id, error } = await world.post(OWNER, 'save-comparison', { ...STAY, type, date_from: from, date_to: to });
    const found = error ?? (await world.get(OWNER, 'state', { id })).comparison;
    assert.deepEqual(error ?? [found.date_to, found.guests, found.rooms], kept, `${type} ${from} ${to}`);
  }
});

test('values are checked against their criterion', async (t) => {
  const world = await setup(t);
  const types = ['text', 'number', 'stars', 'bool', 'choice', 'tags', 'date', 'money', 'rating', 'link'];
  const { id, candidateId, read } = await withCandidate(world, {
    ...STAY,
    criteria: types.map((type) => ({ label: type, type, ...(['choice', 'tags'].includes(type) && { options: ['a', 'b'] }) })),
  });
  const criteria = Object.fromEntries((await read()).criteria.map((criterion) => [criterion.type, criterion.id]));
  for (const [type, good, bad] of [
    ['text', ['walk'], ['', 5, 'x'.repeat(1001)]],
    ['number', [0, 25.5], ['25', false, Infinity]],
    ['stars', [1, 5], [0, 6, 2.5, '3']],
    ['bool', [true, false], ['yes', 1]],
    ['choice', ['a', 'c'], ['', ' c', 'x'.repeat(61), ['a', 'b']]],
    ['tags', [['b'], ['b', 'a', 'c']], [[], 'a', ['a', 'a'], [''], [5]]],
    ['date', ['2027-04-02'], ['2027-02-30', '2 April', '2027-4-2']],
    ['link', ['https://example.com/a'], ['javascript:alert(1)', 'example.com']],
    [
      'money',
      [PRICE, { amount: 0, currency: 'EUR', tax: 'unknown' }],
      [
        { ...PRICE, amount: -1 },
        { ...PRICE, currency: 'yen' },
        { ...PRICE, tax: 'maybe' },
        { ...PRICE, guests: 1.5 },
        { ...PRICE, from: 'soon' },
        54400,
      ],
    ],
    [
      'rating',
      [
        { score: 8.7, max: 10, count: 1204, source: 'Booking.com' },
        { score: 4.5, max: 5 },
        { score: 0, max: 7 },
      ],
      [{ score: 8.7, max: 5 }, { max: 5 }, { score: 0, max: 0 }, { score: 1, max: 1001 }, 4.5],
    ],
  ]) {
    const save = (value) =>
      world.post(OWNER, 'save-candidate', { id: candidateId, values: { [criteria[type]]: value } });
    for (const value of bad) assert.equal((await save(value)).error, 'invalid', `${type} ${JSON.stringify(value)}`);
    for (const value of good) {
      assert.equal((await save(value)).error, undefined, `${type} ${JSON.stringify(value)}`);
      const stored = (await read()).candidates[0].values[criteria[type]];
      if (typeof value === 'object') for (const [name, part] of Object.entries(value)) assert.equal(stored[name], part);
      else assert.equal(stored, value);
    }
    await save(null);
    assert.ok(!(criteria[type] in (await read()).candidates[0].values), `${type} cleared`);
  }
  // What was typed for a candidate is one of the options from then on, with the next colour.
  const typed = async () =>
    (await read()).criteria.filter(({ type }) => ['choice', 'tags'].includes(type)).map(({ options, colors }) => [options, colors]);
  assert.deepEqual(await typed(), Array(2).fill([['a', 'b', 'c'], [0, 1, 2]]));
  // Two people at once: neither takes the other's away, nor is the same one there twice.
  await Promise.all(
    [['d', 'e'], ['e', 'f']].map((tags) => world.post(OWNER, 'save-candidate', { id: candidateId, values: { [criteria.tags]: tags } })),
  );
  assert.deepEqual((await typed())[1], [['a', 'b', 'c', 'd', 'e', 'f'], [0, 1, 2, 3, 4, 5]]);
  const many = Array.from({ length: 48 }, (_, index) => `more ${index}`);
  assert.equal((await world.post(OWNER, 'save-candidate', { id: candidateId, values: { [criteria.tags]: many } })).error, 'too_many');
  for (const bad of [
    { website: 'javascript:alert(1)' },
    { website: 'file:///etc/passwd' },
    { check_in: '25:00' },
    { phone: '1'.repeat(51) },
    ...['inn', '@example.com', 'inn@example', 'inn@.com', 'inn@example.', 'a@b@example.com', 'in n@example.com', `${'x'.repeat(243)}@example.com`].map((email) => ({ email })),
    { reservation_time: '2027-02-30' },
    { reservation_time: '7 pm' },
    { opening_hours: week('9:00-17:00') },
    { opening_hours: week('09:00-24:00') },
    { opening_hours: week('17:00-22:00 11:30-14:00') },
    { opening_hours: week('x').slice(1) },
    { opening_hours: week('x').map(() => 'closed') },
    { opening_hours: week('11:00-14:00 /').map((one) => ({ ...one, open: '09:00' })) },
    { opening_hours: JSON.stringify(week('x')) },
    { lat: 91, lng: 0 },
    { lat: 36 },
    { name: '' },
  ]) {
    assert.equal(
      (await world.post(OWNER, 'save-candidate', { id: candidateId, ...bad })).error,
      'invalid',
      JSON.stringify(bad),
    );
  }
  // As TREK takes them.
  for (const good of [
    { phone: ' +81 (0)11-000-0000 ext. 2 ', email: ' inn@mail.example.com ' },
    { phone: '1'.repeat(50), email: `${'x'.repeat(242)}@example.com` },
    { phone: null, email: '' },
  ]) {
    assert.equal((await world.post(OWNER, 'save-candidate', { id: candidateId, ...good })).error, undefined);
    const { phone, email } = (await read()).candidates[0];
    assert.deepEqual([phone, email], [good.phone?.trim() ?? null, good.email.trim() || null]);
  }
  // Seven days are kept as they are, without what is empty in them, and a week that says nothing is none.
  for (const [sent, kept] of [
    [week('x', '09:00-', '11:30-14:00 17:00-01:00', '/ 17:00-22:00')],
    [week('09:00-17:00').map((one) => ({ ...one, note: 'x', lunch: null, dinner: {} })), week('09:00-17:00')],
    [week('x').map((one) => ({ ...one, open: '09:00' })), week('x')],
    [week(''), null],
    [week('x')],
    [null],
  ]) {
    assert.equal((await world.post(OWNER, 'save-candidate', { id: candidateId, opening_hours: sent })).error, undefined);
    assert.deepEqual((await read()).candidates[0].opening_hours, kept === undefined ? sent : kept);
  }
  // What is left open comes from the comparison, so the end is held against that as well.
  const { candidateId: visit } = await withCandidate(world, { ...STAY, type: 'event', date_to: null });
  for (const [start, end, error] of [
    ['2027-04-02T19:00', '2027-04-02T19:00', 'invalid'],
    ['2027-04-02', '2027-04-01T09:00', 'invalid'],
    ['22:00', '01:00', 'invalid'],
    [null, '2027-04-01T09:00', 'invalid'],
    ['19:00', '2027-04-02T18:00', 'invalid'],
    ['19:00', '2027-04-03T01:00', undefined],
    [null, '2027-04-02T18:00', undefined],
  ])
    assert.equal(
      (await world.post(OWNER, 'save-candidate', { id: visit, reservation_time: start, reservation_end_time: end })).error,
      error,
      `${start} ${end}`,
    );
  const another = { ...STAY, id, criteria: [{ id: criteria.text, label: 'text', type: 'number' }] };
  assert.equal((await world.post(OWNER, 'save-comparison', another)).error, undefined, 'with nothing filled in, the type may change');
});

test('an edit touches only its own fields', async (t) => {
  const world = await setup(t);
  const { candidateId, read } = await withCandidate(world);
  const [money, meals] = (await read()).criteria.map(({ id }) => id);
  const save = (userId, values, more = {}) =>
    world.post(userId, 'save-candidate', { id: candidateId, ...more, values });
  await save(OWNER, { [money]: PRICE }, { notes: 'uphill', opening_hours: week('x', '09:00-17:00') });
  const first = (await read()).candidates[0];
  await new Promise((resolve) => setTimeout(resolve, 5));
  await save(FRIEND, { [money]: PRICE, [meals]: 'Breakfast' });
  const second = (await read()).candidates[0];
  assert.deepEqual(
    [second.values[money], second.values[meals], second.notes, second.name, second.opening_hours],
    [first.values[money], 'Breakfast', 'uphill', '山见旅馆', week('x', '09:00-17:00')],
  );
  await save(OWNER, { [money]: { ...PRICE, amount: 50000 } });
  assert.notEqual((await read()).candidates[0].values[money].at, first.values[money].at);
});

test('the criteria are saved together with their comparison', async (t) => {
  const world = await setup(t);
  const { id, candidateId, read } = await withCandidate(world);
  const [price, meals, rating] = (await read()).criteria.map((criterion) => criterion.id);
  const choice = { id: meals, label: 'Meals', type: 'choice', options: ['None', 'Breakfast'] };
  await world.post(OWNER, 'save-candidate', { id: candidateId, values: { [meals]: 'Breakfast', [price]: PRICE } });
  const save = (more) => world.post(OWNER, 'save-comparison', { ...STAY, id, criteria: undefined, ...more });
  const shown = async () => (await read()).criteria.map(({ label }) => label).join();
  // Each step: what is sent, and then the criteria in order, or why it is refused.
  for (const [what, change, expected] of [
    ['only the comparison', { title: 'B' }, 'Total,Meals,Rating'],
    ['another order', { criteria: [{ id: rating }, { id: price }, { id: meals }] }, 'Rating,Total,Meals'],
    ['a new one, and one renamed', { criteria: [{ ...choice, label: 'Food' }, { label: 'Walk', type: 'text' }] }, 'Food,Walk,Rating,Total'],
    ['an option in use taken out', { criteria: [{ ...choice, options: ['None', 'Dinner'] }] }, 'option_used'],
    ['the same, said to be for another candidate', { criteria: [{ ...choice, options: ['None', 'Dinner'], clears: ['x'] }] }, 'option_used'],
    ['a type it does not fit', { criteria: [{ ...choice, type: 'number' }] }, 'option_used'],
    ['names that are no pairs', { criteria: [{ ...choice, renamed: ['None'] }] }, 'invalid'],
    ['no name', { criteria: [{ type: 'text' }] }, 'invalid'],
    ['a unit that is a sentence', { criteria: [{ label: 'Size', type: 'number', unit: 'square metres' }] }, 'invalid'],
    ['too many', { criteria: Array(37).fill({ label: 'A', type: 'text' }) }, 'too_many'],
    ['not a list', { criteria: 'all' }, 'invalid'],
    ['one taken out', { criteria: [{ id: rating }], removed: [price] }, 'Rating,Food,Walk'],
    ['one that is gone', { criteria: [{ id: price }, { id: rating }] }, 'Rating,Food,Walk'],
  ]) {
    const before = await read();
    const { error } = await save(change);
    assert.equal(error ?? (await shown()), expected, what);
    if (error) assert.deepEqual(await read(), before, what);
  }
  assert.deepEqual((await read()).candidates[0].values, { [meals]: 'Breakfast' }, 'its values go with it, the others stay');
  // What the candidate has there after each change of the criterion, one after another.
  for (const [what, change, value] of [
    ['two options trade their names', { options: ['Breakfast', 'None'], renamed: [['None', 'Breakfast'], ['Breakfast', 'None']] }, 'None'],
    ['a new name', { options: ['Breakfast', 'Nothing'], renamed: [['None', 'Nothing']] }, 'Nothing'],
    ['a text keeps the word', { type: 'text' }, 'Nothing'],
    ['a choice that has the word', { options: ['Nothing', 'Dinner'] }, 'Nothing'],
    ['tags have it as one of them', { type: 'tags', options: ['Nothing', 'Dinner'] }, ['Nothing']],
    ['one of them renamed', { type: 'tags', options: ['Nil', 'Dinner'], renamed: [['Nothing', 'Nil']] }, ['Nil']],
    ['a choice again', { options: ['Nil', 'Dinner'] }, 'Nil'],
    ['its option removed, and the candidate named', { options: ['Lunch', 'Dinner'], clears: [candidateId] }, undefined],
  ]) {
    assert.equal((await save({ criteria: [{ ...choice, ...change }] })).error, undefined, what);
    assert.deepEqual((await read()).candidates[0].values[meals], value, what);
  }
  const tags = { ...choice, type: 'tags', options: ['a', 'b', 'c'], colors: [5, 0, 7] };
  await save({ criteria: [tags] });
  await world.post(OWNER, 'save-candidate', { id: candidateId, values: { [meals]: ['a', 'b'] } });
  const fewer = { ...tags, options: ['c', 'b'], colors: [7, 0] };
  assert.equal((await save({ criteria: [fewer] })).error, 'option_used');
  await save({ criteria: [{ ...fewer, clears: [candidateId] }] });
  const after = await read();
  assert.deepEqual(after.candidates[0].values[meals], ['b'], 'only the tag that was removed goes');
  assert.deepEqual(after.criteria.find((one) => one.id === meals).colors, [7, 0], 'a colour stays with its option');
  // The name of the one that was removed: the candidate had both.
  await world.post(OWNER, 'save-candidate', { id: candidateId, values: { [meals]: ['b', 'c'] } });
  await save({ criteria: [{ ...tags, options: ['b'], colors: [0], renamed: [['c', 'b']] }] });
  assert.deepEqual((await read()).candidates[0].values[meals], ['b'], 'once, not twice');
  const other = await withCandidate(world);
  await save({ removed: (await other.read()).criteria.map((criterion) => criterion.id) });
  assert.equal((await other.read()).criteria.length, 3, 'nothing of another comparison');

  // As many as there may be, all at once: TREK takes 100 statements.
  const options = ['a', 'b', 'c'];
  const full = await withCandidate(world, { ...STAY, criteria: Array(40).fill({ label: 'A', type: 'tags', options }) });
  const { id: second } = await world.post(OWNER, 'save-candidate', { comparison_id: full.id, name: 'B' });
  const all = (await full.read()).criteria;
  for (const [candidate, value] of [[full.candidateId, ['a']], [second, ['b']]])
    await world.post(OWNER, 'save-candidate', { id: candidate, values: Object.fromEntries(all.map((one) => [one.id, value])) });
  const change = { options: ['x', 'c'], renamed: [['a', 'x']], clears: [second] };
  await save({ id: full.id, criteria: all.map((one) => ({ ...one, ...change })) });
  const held = async () => (await full.read()).candidates.map((one) => Object.values(one.values).flat().join(''));
  assert.deepEqual(await held(), ['x'.repeat(40), ''], 'every one of them changed');
  const replaced = { criteria: Array(35).fill({ label: 'B', type: 'text' }), removed: all.slice(5).map((one) => one.id) };
  assert.equal((await save({ id: full.id, ...replaced })).error, undefined, 'most of them replaced');
  assert.deepEqual([await held(), (await full.read()).criteria.length], [['x'.repeat(5), ''], 40]);
});

test('what somebody else deletes in between is gone, and leaves nothing', async (t) => {
  const removed = { comparison: 'comparison', candidate: 'candidate' };
  // What is asked for, the statement that comes too late, and what was deleted right before it.
  for (const [action, input, before, what] of [
    ['save-candidate', ({ candidateId, price }) => ({ id: candidateId, name: 'B', values: { [price]: PRICE } }), /UPDATE candidates/, removed.candidate],
    ['save-candidate', ({ candidateId, price }) => ({ id: candidateId, values: { [price]: PRICE } }), /INSERT INTO cells/, removed.candidate],
    ['save-candidate', ({ id }) => ({ comparison_id: id, name: 'B' }), /INSERT INTO candidates/, removed.comparison],
    ['save-comparison', ({ id }) => ({ ...STAY, id, criteria: [{ label: 'B', type: 'text' }] }), /INSERT INTO criteria/, removed.comparison],
    ['add-picture', ({ candidateId, thumb }) => ({ candidate_id: candidateId, width: 4, height: 3, chars: 9, thumb }), /INSERT INTO images/, removed.candidate],
    ['opinion', ({ candidateId }) => ({ candidate_id: candidateId, score: 5 }), /INSERT INTO opinions/, removed.candidate],
    ['opinion', ({ candidateId }) => ({ candidate_id: candidateId, comment: 'x' }), /UPDATE opinions/, removed.candidate],
    ['select', ({ candidateId }) => ({ candidate_id: candidateId, ...PLAN }), /INSERT INTO trip_writes/, removed.candidate],
    ['select', ({ candidateId }) => ({ candidate_id: candidateId, ...PLAN }), /place_floor = /, removed.candidate],
    ['save-candidate', ({ candidateId, meals }) => ({ id: candidateId, values: { [meals]: 'Brunch' } }), /INSERT INTO cells/, removed.candidate],
  ]) {
    const step = `${action} ${before}`;
    const world = await setup(t);
    const { id, candidateId, read } = await withCandidate(world);
    const { thumb } = await world.picture(OWNER, candidateId);
    await world.post(OWNER, 'opinion', { candidate_id: candidateId, score: 1 });
    const act = async () => {
      await world.post(FRIEND, 'archive', { ids: [candidateId] });
      const reply = await world.post(FRIEND, `delete-${what}`, { id: what === removed.candidate ? candidateId : id });
      assert.equal(reply.error, undefined, step);
    };
    const { criteria } = await read();
    const body = input({ id, candidateId, thumb, price: criteria[0].id, meals: criteria[1].id });
    world.meanwhile = { before, act };
    assert.equal((await world.post(OWNER, action, body)).error, 'gone', step);
    const tables = ['candidates', 'images', 'image_parts', 'cells', 'opinions', 'trip_writes'];
    if (what === removed.comparison) tables.push('criteria');
    assert.deepEqual(tables.filter((table) => world.db.prepare(`SELECT 1 FROM ${table}`).get()), [], step);
    assert.equal(world.trips[TRIP].places.length, 0, step);
    if (what === removed.candidate)
      assert.deepEqual(world.db.prepare('SELECT options FROM criteria ORDER BY position').all().map((one) => JSON.parse(one.options)), criteria.map((one) => one.options), step);
  }
});

test('what is written is not called gone, and what is not is named', async (t) => {
  // A criterion that somebody deletes, or turns into another type, before the request and right before it is written.
  for (const existing of [true, false])
    for (const change of ['removed', 'number'])
      for (const before of [null, /INSERT INTO cells/]) {
        const step = `${existing} ${change} ${before}`;
        const world = await setup(t);
        const { id, candidateId, read } = await withCandidate(world);
        const [price, meals] = (await read()).criteria.map((criterion) => criterion.id);
        const act = () =>
          world.post(FRIEND, 'save-comparison', {
            ...{ ...STAY, id },
            ...(change === 'removed' ? { criteria: undefined, removed: [meals] } : { criteria: [{ id: price }, { id: meals, label: 'Meals', type: change }] }),
          });
        if (before) world.meanwhile = { before, act };
        else if (change === 'removed') await act();
        else continue;
        const reply = await world.post(OWNER, 'save-candidate', {
          ...(existing ? { id: candidateId } : { comparison_id: id }),
          ...{ name: 'B', values: { [price]: PRICE, [meals]: 'Brunch' } },
        });
        assert.deepEqual([reply.error, reply.unsaved], [undefined, [meals]], step);
        const saved = await read();
        const { name, values } = saved.candidates.find((one) => one.id === reply.id);
        assert.deepEqual([name, Object.keys(values)], ['B', [price]], step);
        assert.deepEqual(saved.criteria.find((one) => one.id === meals)?.options ?? [], [], step);
      }
  // A candidate deleted once its place is in the trip: the trip gets the rest of it.
  const world = await setup(t);
  const { candidateId } = await withCandidate(world);
  world.meanwhile = {
    before: /SET place_id = /,
    act: async () => {
      await world.post(FRIEND, 'archive', { ids: [candidateId] });
      await world.post(FRIEND, 'delete-candidate', { id: candidateId });
    },
  };
  const added = await world.post(OWNER, 'select', { candidate_id: candidateId, ...PLAN });
  assert.deepEqual(added, { already: false, kept: false, left: false, booking: 'new' });
  assert.deepEqual([world.trips[TRIP].places.length, world.trips[TRIP].accommodations.length], [1, 1]);
});

test('only changes before it is in the trip count', async (t) => {
  for (const [change, refusal] of [["travelers = '[2]'", 'gone'], ["filed_at = '2027-01-01'", 'filed']])
    for (const [before, late] of [[/INSERT INTO trip_writes/, false], [/SET place_id = /, true]])
      for (const type of ['hotel', 'restaurant']) {
        const step = `${change} ${before} ${type}`;
        const world = await setup(t);
        const { candidateId } = await withCandidate(world, { ...STAY, type });
        const trip = world.trips[TRIP];
        world.meanwhile = { before, act: () => world.db.prepare(`UPDATE comparisons SET ${change}`).run() };
        const answer = await world.post(OWNER, 'select', { candidate_id: candidateId, ...PLAN, booking_notes: 'Travelers: A' });
        const booked = [...trip.accommodations, ...trip.reservations].map(({ notes }) => notes);
        const written = trip.places.map(({ notes }) => notes);
        if (late) assert.deepEqual([answer.booking, written, booked], ['new', [PLAN.notes], ['Travelers: A']], step);
        else assert.deepEqual([answer.error, trip.places, booked], [refusal, [], []], step);
        assert.equal(world.db.prepare('SELECT locked_until FROM trip_writes').get().locked_until, null, step);
      }
});

test('criteria share a line as long as they are neighbours', async (t) => {
  const world = await setup(t);
  const add = (label, line) => ({ label, type: 'text', ...(line !== undefined && { line }) });
  const four = [add('A', 'x'), add('B', 'x'), add('C', 'whole'), add('D')];
  const { id, candidateId, read } = await withCandidate(world, { ...STAY, criteria: four });
  const ids = async () => Object.fromEntries((await read()).criteria.map((one) => [one.label, one.id]));
  // Each criterion with those it shares a line with, or `!` for a whole one.
  const shown = async () => {
    const { criteria } = await read();
    return criteria.map(({ label, line }) => {
      if (['auto', 'whole'].includes(line)) return label + (line === 'whole' ? '!' : '');
      const all = criteria.filter((one) => one.line === line);
      assert.equal(line, all[0].id, 'a line is called after its first');
      return `${label}(${all.map((one) => one.label).join('')})`;
    }).join(' ');
  };
  assert.equal(await shown(), 'A(AB) B(AB) C! D', 'as it was made');
  const { A, B, C, D } = await ids();
  await world.post(OWNER, 'save-candidate', { id: candidateId, values: { [A]: 'a', [B]: 'b' } });
  const save = (criteria, more = {}) => world.post(OWNER, 'save-comparison', { ...STAY, id, criteria, ...more });
  for (const [what, criteria, expected, more] of [
    ['nothing said of the lines', [{ id: A }, { id: B, ...add('B') }, { id: C }, { id: D }], 'A(AB) B(AB) C! D'],
    ['only a line changed', [{ id: A }, { id: B }, { id: C, line: 'n' }, { id: D, line: 'n' }], 'A(AB) B(AB) C(CD) D(CD)'],
    ['one with nobody beside it', [{ id: A }, { id: B, line: 'other' }, { id: C }, { id: D }], 'A B C(CD) D(CD)'],
    ['one line in two places', [{ id: A, line: 'n' }, { id: C, line: 'auto' }, { id: B, line: 'n' }, { id: D, line: 'auto' }], 'A C B D'],
    ['a line too long', [{ id: A, line: 'x'.repeat(65) }], 'invalid'],
    ['a line of words', [{ id: A, line: 'A and B' }], 'invalid'],
    ['a line that is a number', [{ id: A, line: 1 }], 'invalid'],
    ['none', [{ id: A, line: null }], 'invalid'],
    ['a new one that says nonsense', [{ ...add('N'), line: '' }], 'invalid'],
    // Two people at once: the one who saves last has the say about the lines, and loses nothing the other one added or filled in.
    ['the other one', [{ id: A, line: 'n' }, { ...add('N'), line: 'n' }, { id: B }, { id: C }, { id: D }], 'A(AN) N(AN) B C D'],
    ['and then the last one, who has not seen it', [{ id: A }, { id: C }, { id: B, line: 'm' }, { id: D, line: 'm' }], 'A C B(BD) D(BD) N'],
    ['one of a line taken out', [{ id: A }, { id: C }, { id: B }], 'A C B N', { removed: [D] }],
  ]) {
    const { error } = await save(criteria, more);
    assert.equal(error ?? (await shown()), expected, what);
  }
  assert.deepEqual((await read()).candidates[0].values, { [A]: 'a', [B]: 'b' });
});

test('what 0.1.0 stored gets its colours, no lines, and was chosen', async (t) => {
  const world = await setup(t);
  const { candidateId, read } = await withCandidate(world);
  await world.post(OWNER, 'select', { candidate_id: candidateId, ...PLAN });
  world.db.exec('ALTER TABLE trip_writes DROP COLUMN chosen');
  for (const column of ['unit', 'colors', 'line']) world.db.exec(`ALTER TABLE criteria DROP COLUMN ${column}`);
  dropAdded(world);
  world.migrated.clear();
  await plugin.onLoad(world.host(OWNER).userlessCtx);
  assert.deepEqual((await read()).criteria.map(({ options, colors, unit, line }) => [options, colors, unit, line]), [
    [[], [], null, 'auto'],
    [['None', 'Breakfast'], [0, 1], null, 'auto'],
    [[], [], null, 'auto'],
  ]);
  assert.equal((await read()).candidates[0].chosen, true);
});

test('stars that were numbers become stars', async (t) => {
  const world = await setup(t);
  // What two candidates had, and what the criterion and its values are then. One value that is no number of stars leaves it as it was.
  for (const [label, values, type, kept] of [
    ['星级', [4, 0], 'stars', [4, undefined]],
    ['Stars', [5, null], 'stars', [5, undefined]],
    ['星级', [null, null], 'stars', [undefined, undefined]],
    ['星级', [3.5, 0], 'number', [3.5, 0]],
    ['Stars', [4, 7], 'number', [4, 7]],
    ['楼层', [4, 0], 'number', [4, 0]],
  ]) {
    const { id, candidateId, read } = await withCandidate(world, { ...STAY, criteria: [{ label, type: 'number', unit: '颗', better: 'high' }] });
    const [{ id: criterion }] = (await read()).criteria;
    const { id: other } = await world.post(OWNER, 'save-candidate', { comparison_id: id, name: 'B' });
    for (const [index, candidate] of [candidateId, other].entries())
      await world.post(OWNER, 'save-candidate', { id: candidate, values: { [criterion]: values[index] } });
    for (const name of ['003_stars', '003_unrated']) world.migrated.delete(name);
    await plugin.onLoad(world.host(OWNER).userlessCtx);
    const { criteria, candidates } = await read();
    assert.deepEqual([criteria[0].type, criteria[0].better, candidates.map((one) => one.values[criterion])], [type, 'high', kept], `${label} ${values}`);
    assert.equal(criteria[0].unit, type === 'stars' ? null : '颗');
  }
});

test('opening hours leave the criteria where nobody wrote any', async (t) => {
  const world = await setup(t);
  const hours = (label, line) => ({ label, type: 'text', ...(line && { line }) });
  const pay = (label, options) => ({ label, type: 'tags', options });
  const [zh, en] = [['现金', '信用卡', '交通卡', '扫码支付'], ['Cash', 'Credit card', 'Transit card', 'QR payment']];
  const now = [['移动支付/电子钱包', '银行卡', '现金', '交通系预付卡'], ['Mobile payment / e-wallet', 'Bank card', 'Cash', 'Prepaid transit card']];
  const [a, b, c] = ['a', 'b', 'c'].map((label) => ({ label, type: 'number' }));
  const on = (line, ...list) => list.map((one) => ({ ...one, line }));
  // The type, its criteria, the one that is filled in, and what becomes of the others: those that are left, their lines, and the options.
  const cases = [
    ['restaurant', [a, hours('营业时间'), b], null, 'a b'],
    ['restaurant', [b, a, hours('Opening hours')], null, 'b a'],
    ['parking', [hours('营业时间'), a], null, 'a'],
    ['restaurant', [a, hours('营业时间')], '营业时间', 'a 营业时间'],
    ['restaurant', [hours('Hours'), { label: '营业时间', type: 'link' }], null, 'Hours 营业时间'],
    ['hotel', [hours('营业时间'), pay('支付方法', zh)], null, '营业时间 支付方法', zh],
    ['event', [hours('Opening hours')], null, 'Opening hours'],
    // On a line somebody made, whoever is left alone there stands as any other; two of them stay together.
    ['restaurant', [...on('x', a, hours('营业时间')), b], null, 'a b'],
    ['restaurant', on('x', hours('营业时间'), a, b), null, 'a=b'],
    ['restaurant', [...on('x', a, hours('营业时间'), b), c], null, 'a=b c'],
    ['restaurant', [...on('x', a, b), hours('营业时间'), { ...c, line: 'whole' }], null, 'a=b c!'],
    ['restaurant', [pay('支付方法', zh)], null, '支付方法', now[0]],
    ['restaurant', [pay('Payment', en)], null, 'Payment', now[1]],
    ['restaurant', [pay('支付方法', zh)], '支付方法', '支付方法', zh],
    ['restaurant', [pay('Payment', [...en, 'Cheque'])], null, 'Payment', [...en, 'Cheque']],
    ['restaurant', [pay('支付方法', [...zh].reverse())], null, '支付方法', [...zh].reverse()],
    ['restaurant', [pay('怎么付', zh)], null, '怎么付', zh],
  ];
  const made = [];
  for (const [type, criteria, filled] of cases) {
    const { id, candidateId, read } = await withCandidate(world, { ...STAY, type, criteria });
    const one = (await read()).criteria.find(({ label }) => label === filled);
    const value = one?.type === 'text' ? '11–22' : [one?.options[0]];
    if (one) await world.post(OWNER, 'save-candidate', { id: candidateId, values: { [one.id]: value } });
    // Also what is archived counts as filled in.
    if (one) await world.post(OWNER, 'archive', { ids: [candidateId] });
    made.push({ id, read });
  }
  const cells = () => world.db.prepare('SELECT * FROM cells ORDER BY candidate_id, criterion_id').all();
  const before = cells();
  dropAdded(world);
  for (const _ of ['first', 'again']) {
    const adds = ADDED.map(([, , name]) => name);
    for (const name of world.migrated) if (name.startsWith('005') && !adds.includes(name)) world.migrated.delete(name);
    await plugin.onLoad(world.host(OWNER).userlessCtx);
    for (const [index, [type, , , left, options]] of cases.entries()) {
      const { criteria, candidates } = await made[index].read();
      const shown = criteria.map(({ label, line }, at) => {
        const joins = at > 0 && line === criteria[at - 1].line && !['auto', 'whole'].includes(line);
        return `${at ? (joins ? '=' : ' ') : ''}${label}${line === 'whole' ? '!' : ''}`;
      });
      assert.equal(shown.join(''), left, `${index} ${type}`);
      const shared = criteria.filter(({ line }) => !['auto', 'whole'].includes(line));
      const alone = shared.filter(({ line }) => shared.filter((other) => other.line === line).length < 2);
      assert.deepEqual(alone, [], `${index} ${type}`);
      const { options: kept, colors } = criteria.at(-1) ?? {};
      if (options) assert.deepEqual([kept, colors], [options, options.map((_, at) => at)], `${index} ${type}`);
      assert.equal(candidates[0].opening_hours, null);
    }
    assert.deepEqual(cells(), before, 'nothing that was filled in is lost');
  }
});

test('lunch and dinner become one span and back', () => {
  // A span, and what it is as two. The other way round gives the same span.
  for (const [one, two] of [
    ['11:30-14:00', '11:30-14:00 /'],
    ['11:30-16:00', '11:30-16:00 /'],
    ['17:00-22:00', '/ 17:00-22:00'],
    ['16:00-02:00', '/ 16:00-02:00'],
    // It goes on through the break, so what is left to fill in are the times of that.
    ['11:00-22:00', '11:00- -22:00'],
    ['11:00-02:00', '11:00- -02:00'],
    ['11:00-11:00', '11:00- -11:00'],
    ['11:30-', '11:30- /'],
    ['18:00-', '/ 18:00-'],
    ['-14:00', '-14:00 /'],
    ['-22:00', '/ -22:00'],
  ]) {
    const { closed: _, ...span } = day(one);
    const { closed: __, ...meals } = day(two);
    assert.deepEqual([parted(span), joined(meals)], [meals, span], one);
  }
  assert.deepEqual([parted({}), joined({})], [{}, {}]);
  // What is wrong with two spans, and what TREK gets for those that are right: from the first opening to the last closing.
  for (const [two, wrong, one] of [
    ['11:30-14:00 17:00-22:00', undefined, '11:30-22:00'],
    ['11:30-14:00 14:00-22:00', undefined, '11:30-22:00'],
    ['11:30-14:00 17:00-01:00', undefined, '11:30-01:00'],
    ['11:30-14:00 17:00-', undefined, '11:30-'],
    ['11:30- -22:00', undefined, '11:30-22:00'],
    ['11:30-14:00 /', undefined, '11:30-14:00'],
    ['/ 17:00-01:00', undefined, '17:00-01:00'],
    ['00:00-10:00 18:00-00:00', undefined, '00:00-00:00'],
    ['00:00-10:00 18:00-02:00', 'dinner.close'],
    ['00:00-10:00 18:00-22:00', undefined, '00:00-22:00'],
    ['11:30-18:00 17:00-22:00', 'dinner.open'],
    ['17:00-22:00 11:30-14:00', 'dinner.open'],
    ['11:30- 11:30-', 'dinner.open'],
    ['14:00-11:30 17:00-22:00', 'lunch.close'],
    ['11:30-14:00 17:00-12:00', 'dinner.close'],
    ['11:30-14:00 -13:00', 'dinner.close'],
    ['11:30-14:00 -01:00', undefined, '11:30-01:00'],
  ]) {
    assert.equal(clashOf(day(two)), wrong, two);
    assert.deepEqual(checkWeek(week(two, 'x')), wrong ? undefined : week(two, 'x'), two);
    if (one) assert.deepEqual(JSON.parse(placeHours(week(two, 'x'))), week(one, 'x'), two);
  }
  // The same hours on days that follow each other, by their places in the week.
  for (const [days, runs] of [
    [['09:00-17:00'], '0-6'],
    [['x', '09:00-17:00', '09:00-17:00', 'x', '09:00-17:00'], '0-0 1-2 3-3 4-6'],
    [['09:00-17:00', '09:00-17:00 /'], '0-0 1-6'],
  ])
    assert.equal(runsOf(week(...days)).map(({ from, to }) => `${from}-${to}`).join(' '), runs);
});

test('pictures arrive in parts and stay in order', async (t) => {
  const world = await setup(t);
  const { candidateId, read } = await withCandidate(world);
  const shown = async () => (await read()).candidates[0].pictures.map(({ id, label }) => [id, label]);
  const post = (action, body) => world.post(OWNER, action, body);
  const big = await world.picture(OWNER, candidateId, { text: 'big', label: '客房', chars: 2.5 * PICTURE.part, upTo: 2 });
  world.broadcasts = 0;
  assert.deepEqual(await shown(), [], 'nothing shows before it is complete');
  assert.equal((await world.post(FRIEND, 'add-part', { id: big.id, part: 2, data: 'AAAA' })).error, 'gone');
  const last = { id: big.id, part: 2, data: big.data.slice(2 * PICTURE.part) };
  // The answer to the first may have been lost on its way.
  for (const _ of ['first', 'again']) assert.deepEqual(await post('add-part', last), { ready: true });
  assert.equal((await world.get(FRIEND, 'picture', { id: big.id })).data, big.data);
  const [lobby, own] = [
    await world.picture(OWNER, candidateId, { text: 'lobby', label: 'LOBBY' }),
    await world.picture(FRIEND, candidateId, { text: 'own', label: ' 露台 ' }),
  ];
  assert.deepEqual(await shown(), [
    [big.id, 'Room'],
    [lobby.id, 'Lobby'],
    [own.id, '露台'],
  ]);
  assert.deepEqual(await world.get(FRIEND, 'thumbs', { ids: `${big.id},${own.id},x` }), {
    [big.id]: big.thumb,
    [own.id]: own.thumb,
  });

  // Whoever arranged them did not know of the last one yet.
  await post('save-pictures', { candidate_id: candidateId, order: [lobby.id, big.id], labels: { [big.id]: '' } });
  const arranged = [
    [lobby.id, 'Lobby'],
    [big.id, null],
    [own.id, '露台'],
  ];
  assert.deepEqual(await shown(), arranged);
  await post('archive', { ids: [candidateId] });
  await post('restore', { ids: [candidateId] });
  assert.deepEqual(await shown(), arranged, 'the archive changes nothing');
  // What an earlier version stored reads as what says the same today, or as it was.
  for (const [stored, reads] of [['Meals', 'Dining'], ['Interior', 'Ambience'], ['Room', 'Room'], ['Venue', 'Venue']]) {
    world.db.prepare('UPDATE images SET label = ? WHERE id = ?').run(stored, big.id);
    assert.equal((await shown())[1][1], reads);
  }
  // The pictures of another candidate are not for this one to arrange.
  const { id: elsewhere, candidateId: other } = await withCandidate(world);
  const foreign = [];
  for (const label of ['A', 'B']) foreign.push((await world.picture(OWNER, other, { label })).id);
  const rows = () => world.db.prepare('SELECT id, position, label FROM images WHERE candidate_id = ?').all(other);
  const untouched = rows();
  await post('save-pictures', { candidate_id: candidateId, order: [foreign[1]], removed: [foreign[0]], labels: { [foreign[1]]: 'C' } });
  assert.deepEqual(rows(), untouched);
  // Nor do those of a hidden comparison come along with others.
  world.db.prepare('UPDATE comparisons SET travelers = ? WHERE id = ?').run(JSON.stringify([FRIEND]), elsewhere);
  assert.deepEqual(await world.get(OWNER, 'thumbs', { ids: [own.id, ...foreign].join() }), { [own.id]: own.thumb });
  assert.deepEqual(await shown(), [arranged[0], [big.id, 'Venue'], arranged[2]]);
  await post('save-pictures', { candidate_id: candidateId, removed: [big.id] });
  assert.equal((await world.get(OWNER, 'picture', { id: big.id })).error, 'gone');
  assert.deepEqual(await shown(), [arranged[0], arranged[2]]);

  const about = { candidate_id: candidateId, width: 4, height: 3, chars: 9, thumb: own.thumb };
  for (const bad of [
    { thumb: 'https://example.com/a.jpg' },
    { thumb: 'data:image/svg+xml;base64,PHN2Zz4=' },
    { thumb: own.thumb.padEnd(PICTURE.smallChars + 4, 'A') },
    { chars: PICTURE.chars + 1 },
    { width: PICTURE.side + 1 },
    { label: 'x'.repeat(PICTURE.label + 1) },
  ])
    assert.equal((await post('add-picture', { ...about, ...bad })).error, 'invalid', JSON.stringify(bad).slice(0, 60));
  const { id: half } = await post('add-picture', about);
  // The last is a picture, but more than the 9 characters that were announced and counted.
  for (const bad of [{ part: 0, data: 'AAAA' }, { part: 4, data: 'AAAA' }, { part: -1, data: 'AAAA' }, { part: 0, data: own.thumb }])
    assert.equal((await post('add-part', { id: half, ...bad })).error, 'invalid', JSON.stringify(bad));
});

test('pictures have limits, and a broken upload leaves nothing', async (t) => {
  const world = await setup(t);
  const { id, candidateId } = await withCandidate(world);
  const { id: other } = await world.post(OWNER, 'save-candidate', { comparison_id: id, name: 'B' });
  const rows = (table) => world.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  for (let count = 0; count < PICTURE.candidate; count += 1) await world.picture(OWNER, candidateId, { upTo: 1 });
  assert.equal((await world.picture(OWNER, candidateId)).error, 'too_many_pictures');
  const resize = (size) => world.db.prepare('UPDATE images SET size = ? WHERE position = 0').run(size);
  resize(PICTURE.trip);
  assert.equal((await world.picture(OWNER, other)).error, 'trip_full');
  world.db.exec('UPDATE comparisons SET trip_id = 99');
  resize(PICTURE.all);
  const { candidateId: elsewhere } = await withCandidate(world);
  assert.equal((await world.picture(OWNER, elsewhere)).error, 'full');
  resize(1);
  await world.picture(OWNER, elsewhere, { chars: 2 * PICTURE.part, upTo: 1 });
  assert.deepEqual([rows('images'), rows('image_parts')], [PICTURE.candidate + 1, PICTURE.candidate + 1]);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 3_601_000 });
  await world.picture(OWNER, elsewhere);
  assert.deepEqual([rows('images'), rows('image_parts')], [PICTURE.candidate + 1, PICTURE.candidate + 1]);
});

test('deleting a candidate or comparison leaves nothing behind', async (t) => {
  const world = await setup(t);
  const { id, candidateId, read } = await withCandidate(world);
  const [money] = (await read()).criteria;
  await world.post(OWNER, 'save-candidate', {
    id: candidateId,
    values: { [money.id]: PRICE },
  });
  await world.picture(OWNER, candidateId);
  await world.picture(FRIEND, candidateId, { chars: 2 * PICTURE.part, upTo: 1 });
  await world.post(FRIEND, 'opinion', { candidate_id: candidateId, score: 8 });
  await world.post(OWNER, 'select', { candidate_id: candidateId, ...PLAN });
  await world.post(FRIEND, 'sort', { comparison_id: id, by: 'custom', ids: [candidateId] });
  const rows = (table) => world.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  assert.equal((await world.post(OWNER, 'delete-candidate', { id: candidateId })).error, 'not_archived');
  assert.equal(rows('candidates'), 1);
  await world.post(FRIEND, 'archive', { ids: [candidateId] });
  await world.post(OWNER, 'delete-candidate', { id: candidateId });
  assert.deepEqual(
    ['candidates', 'images', 'image_parts', 'cells', 'opinions', 'placings', 'trip_writes', 'comparisons', 'criteria', 'sorts'].map(rows),
    [0, 0, 0, 0, 0, 0, 0, 1, 3, 1],
  );
  await world.post(OWNER, 'delete-comparison', { id });
  assert.deepEqual(['comparisons', 'criteria', 'sorts'].map(rows), [0, 0, 0]);
  assert.equal(world.trips[TRIP].places.length, 1, 'the trip keeps what was added');
});

test('a deleted trip takes its comparisons with it', async (t) => {
  const world = await setup(t);
  const tables = [
    ...['comparisons', 'criteria', 'candidates', 'images', 'image_parts'],
    ...['cells', 'opinions', 'placings', 'sorts', 'trip_writes'],
  ];
  const stored = () => tables.map((table) => world.db.prepare(`SELECT * FROM ${table}`).all());
  const fill = async (trip, day) => {
    const post = (path, body) => world.route(FRIEND, 'POST', path, { body: { trip, ...body } });
    const { id } = await post('/save-comparison', STAY);
    const { comparison } = await world.route(FRIEND, 'GET', '/state', { query: { trip, id } });
    const { id: candidate } = await post('/save-candidate', {
      comparison_id: id,
      name: 'A',
      values: { [comparison.criteria[0].id]: PRICE },
    });
    await world.picture(FRIEND, candidate, { trip });
    await post('/opinion', { candidate_id: candidate, score: 8 });
    await post('/sort', { comparison_id: id, by: 'custom', ids: [candidate] });
    const chosen = await post('/select', { candidate_id: candidate, choose: true, book: true, start_day_id: day, end_day_id: day + 1 });
    assert.equal(chosen.error, undefined);
  };
  await fill(OTHER_TRIP, 201);
  const others = stored();
  assert.ok(others.every((rows) => rows.length));
  await fill(TRIP, 101);
  const both = stored();
  const app = world.host(OWNER).run(plugin);
  for (const [event, tripId] of [
    ...[undefined, null, 0, -1, 1.5, NaN, String(TRIP)].map((id) => ['trip:deleted', id]),
    ['trip:deleted', 999],
    ['trip:updated', TRIP],
    ['place:deleted', TRIP],
  ]) {
    await app.event(event, { tripId });
    assert.deepEqual(stored(), both, `${event} ${tripId}`);
  }
  for (const time of ['first', 'again']) {
    await app.event('trip:deleted', { tripId: TRIP });
    assert.deepEqual(stored(), others, time);
  }
  assert.deepEqual(
    plugin.events.map(({ on }) => on),
    ['trip:deleted'],
  );
});

test('an archived candidate comes back unchanged', async (t) => {
  const world = await setup(t);
  const { id, candidateId: first, read } = await withCandidate(world);
  const { id: second } = await world.post(OWNER, 'save-candidate', { comparison_id: id, name: 'B' });
  const other = await withCandidate(world);
  const ids = [first, second];
  const { id: apart, candidateId: hidden } = await withCandidate(world);
  await world.post(FRIEND, 'archive', { ids: [hidden] });
  world.db.prepare('UPDATE comparisons SET travelers = ? WHERE id = ?').run(JSON.stringify([FRIEND]), apart);
  const select = { candidate_id: first, ...PLAN };
  // Each step: who asks for what, the error it gets, and who then has archived A and B, and why.
  for (const [user, action, input, error, a, b] of [
    [OWNER, 'archive-reason', { id: first, reason: 'x' }, 'not_archived', null, null],
    ...[undefined, [], 'x', Array.from({ length: 41 }, (_, index) => `${index}`)].map((bad) => [
      OWNER,
      'archive',
      { ids: bad },
      'invalid',
      null,
      null,
    ]),
    [OWNER, 'archive', { ids: ['nothing'] }, 'gone', null, null],
    [OWNER, 'archive', { ids: [first], reasons: { [first]: 'x'.repeat(301) } }, 'invalid', null, null],
    // One that somebody deleted meanwhile leaves the others alone.
    [FRIEND, 'archive', { ids: [first, 'nothing'] }, undefined, [FRIEND, null], null],
    [
      OWNER,
      'archive',
      { ids: [...ids, hidden], reasons: { [first]: 'mine', [second]: 'Too far', [hidden]: 'mine' } },
      undefined,
      [FRIEND, null],
      [OWNER, 'Too far'],
    ],
    [OWNER, 'archive-reason', { id: first, reason: 'No lift' }, undefined, [FRIEND, 'No lift'], [OWNER, 'Too far']],
    [
      OWNER,
      'archive-reason',
      { id: first, reason: 'x'.repeat(301) },
      'invalid',
      [FRIEND, 'No lift'],
      [OWNER, 'Too far'],
    ],
    [OWNER, 'archive-reason', { id: second, reason: '' }, undefined, [FRIEND, 'No lift'], [OWNER, null]],
    [OWNER, 'select', select, 'archived', [FRIEND, 'No lift'], [OWNER, null]],
    [FRIEND, 'opinion', { candidate_id: first, score: 7 }, undefined, [FRIEND, 'No lift'], [OWNER, null]],
    // Nor does one of a comparison that is not for them.
    [OWNER, 'restore', { ids: [...ids, hidden] }, undefined, null, null],
    [OWNER, 'restore', { ids: [hidden] }, 'gone', null, null],
    [OWNER, 'restore', { ids }, undefined, null, null],
    [OWNER, 'select', select, undefined, null, null],
  ]) {
    const reply = await world.post(user, action, input);
    const step = `${action} ${JSON.stringify(input)}`.slice(0, 120);
    assert.equal(reply.error, error, step);
    const { candidates } = await read();
    const kept = candidates.map((candidate) => [candidate.archived_by, candidate.archive_reason]);
    assert.deepEqual(kept, [a ?? [null, null], b ?? [null, null]], step);
    assert.deepEqual(
      candidates.map((candidate) => !!candidate.archived_at),
      [!!a, !!b],
      step,
    );
    // Whoever asked learns whose archive it became.
    if (Array.isArray(reply))
      assert.deepEqual(
        reply.map((row) => [row.id, row.archived_by]).sort(),
        candidates
          .filter((row) => input.ids.includes(row.id))
          .map((row) => [row.id, row.archived_by])
          .sort(),
        step,
      );
  }
  const [back] = (await read()).candidates;
  assert.deepEqual([back.id, back.position, back.opinions[0].score], [first, 0, 7], 'back where it was, scores kept');
  assert.equal((await other.read()).candidates[0].archived_at, null);
  const [kept] = (await world.get(FRIEND, 'state', { id: apart })).comparison.candidates;
  assert.deepEqual([kept.archived_by, kept.archive_reason], [FRIEND, null]);
  assert.deepEqual(world.trips[TRIP].places.length, 1);
});

test('an archived comparison keeps all it has and can still be edited', async (t) => {
  const world = await setup(t);
  const { id, candidateId, read } = await withCandidate(world);
  const last = await withCandidate(world, { ...STAY, title: 'Last' });
  const listed = async (one = id) => (await world.get(OWNER, 'state')).comparisons.find((other) => other.id === one);
  const filed = async () => (await listed()).filed_by;
  await world.post(FRIEND, 'opinion', { candidate_id: candidateId, score: 8 });
  const before = await read();
  assert.deepEqual((await listed()).candidates, ['山见旅馆']);
  // Who asks for what, and who has archived it then. Two at once leave it with the first.
  for (const [user, action, by] of [
    [FRIEND, 'archive-comparison', FRIEND],
    [OWNER, 'archive-comparison', FRIEND],
    [OWNER, 'restore-comparison', null],
    [FRIEND, 'restore-comparison', null],
    [OWNER, 'archive-comparison', OWNER],
  ]) {
    assert.equal((await world.post(user, action, { id })).filed_by, by, `${user} ${action}`);
    assert.equal(await filed(), by);
  }
  assert.deepEqual({ ...(await read()), filed_at: null, filed_by: null }, before);
  // It is put away, not locked: whoever is at work on it can finish.
  for (const [user, action, input] of [
    [FRIEND, 'opinion', { candidate_id: candidateId, score: 9 }],
    [OWNER, 'save-comparison', { ...STAY, id, criteria: [], title: 'Renamed' }],
    [OWNER, 'save-candidate', { id: candidateId, name: 'B' }],
    [OWNER, 'save-candidate', { comparison_id: id, name: 'C' }],
  ])
    assert.equal((await world.post(user, action, input)).error, undefined, action);
  assert.deepEqual([(await listed()).title, await filed()], ['Renamed', OWNER]);
  // Without one that is asked for, the latest that is not archived opens, or none.
  const opens = async (query) => (await world.get(OWNER, 'state', query)).comparison?.title ?? null;
  assert.deepEqual([await opens(), await opens({ id })], ['Last', 'Renamed']);
  await world.post(OWNER, 'archive-comparison', { id: last.id });
  assert.deepEqual([await opens(), await opens({ id: 'gone' })], [null, null]);
  // All of them count towards the limit.
  const row = world.db.prepare('INSERT INTO comparisons (id, trip_id, title, type, created_at, filed_at) VALUES (?, ?, ?, ?, ?, ?)');
  for (let count = 2; count < 50; count += 1) row.run(`c${count}`, TRIP, 'x', 'hotel', '2027', '2027');
  assert.equal((await world.post(OWNER, 'save-comparison', STAY)).error, 'too_many_comparisons');
  await world.post(OWNER, 'delete-comparison', { id });
  for (const action of ['archive-comparison', 'restore-comparison']) assert.equal((await world.post(OWNER, action, { id })).error, 'gone', action);
});

test('an archived comparison only gives places, and what was chosen stays so', async (t) => {
  for (const type of ['hotel', 'restaurant']) {
    const world = await setup(t);
    const trip = world.trips[TRIP];
    const times = type === 'hotel' ? { check_in: '15:00' } : { reservation_time: '19:00' };
    const dated = { ...STAY, type, date_to: type === 'hotel' ? STAY.date_to : null };
    const { id, candidateId: first, read } = await withCandidate(world, dated, times);
    const ids = { A: first };
    for (const name of ['B', 'C']) ids[name] = (await world.post(OWNER, 'save-candidate', { comparison_id: id, name, ...times })).id;
    const send = (name, more) => world.post(OWNER, 'select', { candidate_id: ids[name], notes: 'N', ...more });
    const stops = () => trip.days.flatMap(({ assignments }) => assignments).length;
    // How many places, stops, and stays or bookings the trip has.
    const has = () => [trip.places.length, stops(), trip.accommodations.length + trip.reservations.length];
    const chosen = async () => (await read()).candidates.filter((one) => one.chosen).map((one) => one.name).join();
    // The booking of the last one fails, so only its place gets there.
    await send('A', PLAN);
    world.fault = { at: type === 'hotel' ? 'accommodations.create' : 'reservations.create', when: 'before' };
    assert.equal((await send('C', PLAN)).error, 'failed');
    const before = has();
    await world.post(FRIEND, 'archive-comparison', { id });
    for (const more of [PLAN, { choose: true }, { book: true }, { start_day_id: 102 }, { end_day_id: 104 }])
      assert.equal((await send('B', more)).error, 'filed', JSON.stringify(more));
    assert.deepEqual(has(), before);
    assert.deepEqual(await send('B'), { already: false, kept: false, left: false, booking: null });
    assert.deepEqual(has(), [before[0] + 1, before[1], before[2]], 'a place and nothing else');
    assert.deepEqual([trip.places.at(-1).notes, trip.places.at(-1).place_time], ['N', undefined]);
    // Its place is there, and that is all it can get here. The rest is for when it is restored.
    assert.deepEqual([await send('B'), await send('C')], [{ already: true }, { already: true }]);
    const marks = async () => (await read()).candidates.map((one) => `${one.in_trip} ${one.chosen}`);
    assert.deepEqual([await marks(), await chosen()], [['done true', 'done false', 'partial false'], '山见旅馆']);
    await world.post(OWNER, 'restore-comparison', { id });
    for (const name of ['B', 'C'])
      assert.deepEqual(await send(name, PLAN), { already: false, kept: false, left: false, booking: 'new' }, name);
    assert.deepEqual([await marks(), await chosen(), trip.places.length], [Array(3).fill('done true'), '山见旅馆、B、C'.replaceAll('、', ','), 3]);
    trip.places = [];
    assert.equal(await chosen(), '', 'gone from the trip');
  }
});

test('repeated choosing adds a stay once', async (t) => {
  const world = await setup(t);
  const { candidateId, read } = await withCandidate(world, STAY, { lat: 10.125, lng: 20.25 });
  const trip = world.trips[TRIP];
  const select = (userId = OWNER, more = {}) =>
    world.post(userId, 'select', { candidate_id: candidateId, ...PLAN, ...more });
  for (const days of [
    { start_day_id: 104, end_day_id: 102 },
    { start_day_id: 102, end_day_id: 102 },
    { start_day_id: 202, end_day_id: 203 },
  ])
    assert.equal((await select(OWNER, days)).error, 'stay_days');
  assert.equal(trip.places.length, 0);
  const answers = await Promise.all([select(), select(), select(FRIEND)]);
  assert.equal(answers.filter((answer) => answer.already === false).length, 1);
  assert.ok(answers.every((answer) => answer.already !== undefined || answer.error === 'writing'));
  assert.deepEqual(await select(FRIEND), { already: true });
  assert.equal(trip.places.length, 1);
  assert.equal(trip.accommodations.length, 1);
  const { name, address, lat, lng, website, notes } = trip.places[0];
  assert.deepEqual(
    { name, address, lat, lng, website, notes },
    {
      name: '山见旅馆',
      address: '云杉县石桥市',
      lat: 10.125,
      lng: 20.25,
      website: 'https://www.jalan.net/yad000000/',
      notes: PLAN.notes,
    },
  );
  assert.deepEqual(
    [trip.accommodations[0].place_id, trip.accommodations[0].start_day_id, trip.accommodations[0].end_day_id],
    [trip.places[0].id, 102, 104],
  );
  assert.equal((await read()).candidates[0].in_trip, 'done');

  // Removed in the trip: only what is missing comes back.
  trip.accommodations.length = 0;
  assert.equal((await read()).candidates[0].in_trip, 'partial');
  await select();
  assert.deepEqual([trip.places.length, trip.accommodations.length], [1, 1]);
  trip.places.length = 0;
  trip.accommodations.length = 0;
  assert.equal((await read()).candidates[0].in_trip, 'none');
  await select();
  assert.deepEqual([trip.places.length, trip.accommodations.length], [1, 1]);
});

test('the next try finishes an interrupted write', async (t) => {
  for (const [type, steps, left] of [
    ['hotel', ['accommodations.create'], [1, 0, 0]],
    ['event', ['itinerary.assign', 'reservations.create'], [0, 1, 1]],
  ]) {
    for (const at of ['places.create', ...steps]) {
      for (const [when, change] of [
        ['before', {}],
        ['after', {}],
        ['after', { name: '改名旅馆', website: 'https://example.com/' }],
      ]) {
        const step = `${type} ${at} ${when} ${change.name ?? ''}`;
        const world = await setup(t);
        const { candidateId, read } = await withCandidate(world, { ...STAY, type });
        const trip = world.trips[TRIP];
        // Someone's own places, with the same name but another link or none, must not be mistaken for ours.
        const theirs = (id, website) => trip.places.unshift({ id, trip_id: TRIP, name: '山见旅馆', website });
        theirs(1, null);
        const select = () => world.post(OWNER, 'select', { candidate_id: candidateId, ...PLAN });
        world.fault = { at, when };
        assert.equal((await select()).error, 'failed', step);
        theirs(900, 'www.example.com');
        assert.notEqual((await read()).candidates[0].in_trip, 'done');
        await world.post(OWNER, 'save-candidate', { id: candidateId, ...change });
        assert.deepEqual(await select(), { already: false, kept: false, left: false, booking: 'new' }, step);
        assert.equal(trip.places.length, 3, step);
        const stops = trip.days.flatMap(({ assignments }) => assignments);
        assert.deepEqual([trip.accommodations.length, stops.length, trip.reservations.length], left, step);
        assert.equal((await read()).candidates[0].in_trip, 'done');
      }
    }
  }
});

test('another try moves only what Cairn sent', async (t) => {
  const own = (trip) => ({ place_id: trip.places[0].id });
  const stop = (trip, day) => trip.days.find(({ id }) => id === day).assignments[0];
  // The type, what fails at first, what somebody does in the trip before the next try, and then the stays or the days, the day of each
  // booking, and whether there is more than Cairn may touch.
  for (const [what, type, fault, change, days, booked, kept, again] of [
    ['its answer was lost', 'hotel', ['accommodations.create', 'after'], null, ['101-103'], [], false],
    ['it was never made', 'hotel', ['accommodations.create', 'before'], null, ['101-103'], [], false],
    ['moving it failed', 'hotel', ['accommodations.create', 'after'], null, ['101-103'], [], false, ['accommodations.update', 'before']],
    ['it moved, and the answer was lost', 'hotel', ['accommodations.create', 'after'], null, ['101-103'], [], false, ['accommodations.update', 'after']],
    ['somebody wrote a note', 'hotel', ['accommodations.create', 'after'], (trip) => { trip.accommodations[0].notes = 'Late'; }, ['102-104', '101-103'], [], true],
    ['somebody confirmed it', 'hotel', ['accommodations.create', 'after'], (trip) => { trip.accommodations[0].confirmation = 'X1'; }, ['102-104', '101-103'], [], true],
    ['somebody moved it', 'hotel', ['accommodations.create', 'after'], (trip) => { trip.accommodations[0].end_day_id = 103; }, ['102-103', '101-103'], [], true],
    ['somebody moved it to the same dates', 'hotel', ['accommodations.create', 'after'], (trip) => { Object.assign(trip.accommodations[0], { start_day_id: 101, end_day_id: 103, notes: 'x' }); }, ['101-103'], [], false],
    ['somebody added another', 'hotel', ['accommodations.create', 'after'], (trip) => { trip.accommodations.push({ id: 90, ...own(trip), start_day_id: 103, end_day_id: 104, notes: null }); }, ['101-103', '103-104'], [], true],
    ['the booking failed', 'event', ['reservations.create', 'before'], null, [101], [101], false],
    ['its answer was lost', 'event', ['reservations.create', 'after'], null, [101], [101], false],
    ['moving it failed', 'event', ['reservations.create', 'after'], null, [101], [101], false, ['reservations.update', 'before']],
    ['the old day was still there', 'event', ['reservations.create', 'after'], null, [101], [101], false, ['itinerary.unassign', 'before']],
    ['somebody confirmed the booking', 'event', ['reservations.create', 'after'], (trip) => { trip.reservations[0].confirmation_number = 'X1'; }, [101, 102], [102, 101], true],
    ['somebody wrote a note', 'event', ['reservations.create', 'before'], (trip) => { stop(trip, 102).notes = 'Early'; }, [101, 102], [101], true],
    ['somebody goes along', 'event', ['reservations.create', 'before'], (trip) => { stop(trip, 102).participants = [{ user_id: 2 }]; }, [101, 102], [101], true],
    ['somebody booked for that day', 'event', ['reservations.create', 'before'], (trip) => { trip.reservations.push({ id: 90, place_id: null, assignment_id: stop(trip, 102).id }); }, [101, 102], [undefined, 101], true],
    ['somebody goes twice', 'event', ['reservations.create', 'before'], (trip) => { trip.days[2].assignments.push({ id: 90, ...own(trip) }); }, [101, 103], [101], true],
    // Nothing tells such a stop from one that somebody else put there.
    ['nobody knows whose stop it is', 'event', ['itinerary.assign', 'after'], null, [101, 102], [101], true],
  ]) {
    const step = `${type}: ${what}`;
    const world = await setup(t);
    const { candidateId, read } = await withCandidate(world, { ...STAY, type });
    const trip = world.trips[TRIP];
    const select = (start, end, notes = 'Total: 54,400\n\nN') =>
      world.post(OWNER, 'select', { candidate_id: candidateId, ...PLAN, notes, start_day_id: start, end_day_id: end });
    world.fault = { at: fault[0], when: fault[1] };
    // Cairn once wrote notes without the blank line. What it sent then is still known as its own.
    const before = 'Total: 54,400\nN';
    assert.equal((await select(102, 104, before)).error, 'failed', step);
    change?.(trip);
    if (again) {
      world.fault = { at: again[0], when: again[1] };
      assert.equal((await select(103, 104)).error, 'failed', step);
    }
    const { already, kept: more } = await select(101, 103);
    assert.deepEqual([already, more], [false, kept], step);
    if (!kept) assert.ok([...trip.accommodations, ...trip.reservations].every(({ notes }) => notes !== before), step);
    const visits = trip.days.flatMap((day) => day.assignments.map(() => day.id));
    assert.deepEqual(type === 'hotel' ? trip.accommodations.map((stay) => `${stay.start_day_id}-${stay.end_day_id}`) : visits, days, step);
    assert.deepEqual(trip.reservations.map((booking) => booking.day_id), booked, step);
    assert.equal((await read()).candidates[0].in_trip, 'done', step);
  }
});

test('each type is written with the keys of TREK', async (t) => {
  const world = await setup(t);
  const trip = world.trips[TRIP];
  const pick = (row, like) => Object.fromEntries(Object.keys(like).map((name) => [name, row?.[name]]));
  const contact = { phone: '000-0000', email: 'a@example.com' };
  const own = { name: 'A', website: 'https://example.com/a', address: 'Sprucetown', lat: 43.1, lng: 141.4, ...contact };
  const clocks = { check_in: '15:00', check_in_end: '22:00', check_out: '10:00' };
  const at = (reservation_time, reservation_end_time = null) => ({ reservation_time, reservation_end_time });
  // As its admin has left them. The one for anything else was deleted.
  const categories = { hotel: 1, restaurant: 2, event: 6, tour: 6, parking: 11, other: null };
  const PLACE = { choose: true };
  const BOOK = { choose: true, book: true };
  // Type and dates of the comparison, times of the candidate, what is chosen; then the day it is on, or `ask` where that has to be asked
  // for before it is booked; the times on the place and on the booking; and the opening hours the place gets, of the types that have some.
  for (const [type, dates, times, choice, on, placed, booked, open] of [
    ['hotel', [2, 4], clocks, BOOK, null, [], null],
    ['hotel', [2, 4], clocks, PLACE, null, [], null],
    ['hotel', [null], clocks, PLACE, 'ask', [], null],
    ['hotel', [3], clocks, { ...BOOK, start_day_id: 102, end_day_id: 104 }, 'ask', [], null],
    ['restaurant', [2], at('19:00', '21:00'), PLACE, 102, ['19:00', '21:00'], null],
    ['restaurant', [2], { opening_hours: week('x', '11:30-14:00 17:00-01:00') }, PLACE, 102, [null, null], null, week('x', '11:30-01:00')],
    ['parking', [2], { opening_hours: week('00:00-23:59', '08:00-') }, PLACE, 102, [null, null], null, week('00:00-23:59', '08:00-')],
    ['event', [2], { opening_hours: week('x') }, PLACE, 102, [null, null], null],
    ['restaurant', [2], at('19:00', '21:00'), BOOK, 102, ['19:00', '21:00'], ['2T19:00', '2T21:00']],
    ['restaurant', [null], at('19:00', '21:00'), { ...BOOK, start_day_id: 103 }, 'ask', ['19:00', '21:00'], ['3T19:00', '3T21:00']],
    ['event', [1], at('2027-04-02T18:00', '2027-04-03T01:00'), BOOK, 102, ['18:00', null], ['2T18:00', '3T01:00']],
    ['event', [1], at('2027-04-02T18:00', '2027-04-03T01:00'), PLACE, 102, ['18:00', null], null],
    // Of several days nobody said which, so only a booking for all of them is on the first.
    ['tour', [2, 3], {}, BOOK, 102, [null, null], ['2', '3']],
    ['tour', [2, 3], {}, PLACE, null, [null, null], null],
    ['tour', [2, 3], at('2027-04-03T09:00'), PLACE, 103, ['09:00', null], null],
    ['tour', [3, 3], {}, PLACE, 103, [null, null], null],
    ['parking', [2, 4], at('08:00', '18:00'), BOOK, 102, ['08:00', null], ['2T08:00', '4T18:00']],
    ['other', [null, 3], {}, PLACE, 103, [null, null], null],
    ['other', [null], {}, PLACE, 'ask', [null, null], null],
    ['other', [null], {}, BOOK, 'ask', [null, null], [null, null]],
    ['other', [2], at(null, '18:00'), BOOK, 102, [null, '18:00'], ['2', '2T18:00']],
    // Not a day of the trip.
    ['other', [9], {}, BOOK, null, [null, null], ['9', null]],
  ]) {
    const step = `${type} ${JSON.stringify(dates)} ${JSON.stringify(times)} ${JSON.stringify(choice)}`;
    const day = on === 'ask' ? (choice.start_day_id ?? null) : on;
    const date = (day) => (day ? `2027-04-0${day}` : null);
    Object.assign(trip, { places: [], accommodations: [], reservations: [] });
    trip.days.forEach((day) => (day.assignments = []));
    const { candidateId, read } = await withCandidate(
      world,
      { ...STAY, type, date_from: date(dates[0]), date_to: date(dates[1]) },
      { ...own, ...times },
    );
    const send = () => world.post(FRIEND, 'select', { candidate_id: candidateId, notes: 'N', ...choice });
    assert.equal((await world.get(FRIEND, 'choices', { candidate_id: candidateId })).booked.undated, on === 'ask', step);
    assert.deepEqual(await send(), { already: false, kept: false, left: false, booking: choice.book ? 'new' : null }, step);
    assert.deepEqual(await send(), { already: true }, step);
    const [place] = trip.places;
    const [place_time, end_time] = placed;
    const expected = { ...own, notes: 'N', category_id: categories[type], place_time, end_time };
    assert.deepEqual(pick(place, expected), expected, step);
    assert.deepEqual('opening_hours' in place ? JSON.parse(place.opening_hours) : undefined, open, step);
    assert.deepEqual(trip.days.flatMap(({ id, assignments }) => assignments.map(() => id)), type === 'hotel' || !day ? [] : [day], step);
    const nights = { ...clocks, start_day_id: 102, end_day_id: 104 };
    assert.deepEqual(trip.accommodations.map((stay) => pick(stay, nights)), type === 'hotel' && choice.book ? [nights] : [], step);
    const [booking] = trip.reservations;
    assert.equal(!!booking, !!booked, step);
    if (booked) {
      const [reservation_time, reservation_end_time] = booked.map((value) => value && `2027-04-0${value}`);
      const wanted = {
        ...{ title: 'A', type, status: 'pending', location: own.address, url: own.website, notes: 'N' },
        ...{ place_id: place.id, day_id: day, reservation_time, reservation_end_time },
      };
      assert.deepEqual(pick(booking, wanted), wanted, step);
      trip.reservations.length = 0;
      assert.equal((await read()).candidates[0].in_trip, 'partial', step);
    }
  }
});

// The tower of these tests, and points north of it: a degree of latitude is 111,195 m.
const TOWER = { lat: 43.06, lng: 141.35 };
const north = (metres) => ({ lat: 43.06 + metres / 111_195, lng: 141.35 });

test('only what is the same place is offered instead of a new one', async (t) => {
  const world = await setup(t);
  const trip = world.trips[TRIP];
  const nowhere = { lat: null, lng: null };
  const page = 'https://example.com/river-inn';
  // The type, the candidate and a place of the trip, and whether that is not offered, offered, or offered and chosen already.
  for (const [what, type, mine, theirs, expected] of [
    ['the same name and spot', 'hotel', { name: '山见旅馆', ...TOWER }, { name: '山见旅馆', ...north(100) }, 'chosen'],
    ['the name in another script, width and case', 'restaurant', { name: '河邊 ＣＡＦＥ', ...TOWER }, { name: '河边Cafe', ...TOWER }, 'chosen'],
    ['the same name, without coordinates', 'hotel', { name: '山见旅馆', ...nowhere }, { name: '山见旅馆', ...TOWER }, 'chosen'],
    ['the same name, without coordinates, at another number', 'restaurant', { name: '罗森', address: '河边路3号', ...nowhere }, { name: '罗森', address: '河边路18号' }, 'offered'],
    ['the same name further down the road', 'restaurant', { name: '罗森', ...TOWER }, { name: '罗森', ...north(400) }, 'offered'],
    ['another shop of the chain', 'restaurant', { name: '罗森', ...TOWER }, { name: '罗森', ...north(1500) }, null],
    ['another shop of the chain, by its name', 'restaurant', { name: '罗森 河边店', ...TOWER }, { name: '罗森 车站店', ...north(80) }, null],
    ['a name of signs only', 'other', { name: '★', ...TOWER }, { name: '☆', ...TOWER }, null],
    ['the same page', 'hotel', { name: 'River Inn', website: `${page}/?utm_source=x`, ...TOWER }, { name: '河边旅馆', website: 'http://www.example.com/river-inn', ...north(300) }, 'offered'],
    ['the same page, far away', 'hotel', { name: 'River Inn', website: page, ...TOWER }, { name: '河边旅馆', website: page, ...north(3000) }, null],
    ['another page of the same site', 'hotel', { name: 'River Inn', website: `${page}?id=1`, ...TOWER }, { name: '河边旅馆', website: `${page}?id=2`, ...TOWER }, null],
    ['the front page of a chain', 'restaurant', { name: 'A', website: 'https://example.com/', ...TOWER }, { name: 'B', website: 'https://example.com', ...north(300) }, null],
    ['a link that is none', 'hotel', { name: 'River Inn', ...TOWER }, { name: '河边旅馆', website: 'n/a', ...TOWER }, null],
    ['the branch after the name', 'restaurant', { name: '河边小馆', ...TOWER }, { name: '河边小馆（本店）', ...TOWER }, 'offered'],
    ['the street after the name', 'restaurant', { name: 'Sunrise Cafe Riverside Branch', address: '12 Riverside', ...TOWER }, { name: 'Sunrise Cafe', ...TOWER }, 'offered'],
    ['the kind of place after the name', 'hotel', { name: '山见', ...TOWER }, { name: '山见ホテル', ...TOWER }, 'offered'],
    ['a longer name, further away', 'hotel', { name: '山见', ...TOWER }, { name: '山见酒店', ...north(300) }, null],
    ['a longer name, without coordinates', 'hotel', { name: '山见', ...nowhere }, { name: '山见酒店', ...TOWER }, null],
    ['a shop inside the building', 'restaurant', { name: '云杉百货 河边咖啡', address: '河边路3号', ...TOWER }, { name: '云杉百货', address: '河边路3号', ...TOWER }, null],
    ['the restaurant of a hotel', 'restaurant', { name: '山见旅馆餐厅', ...TOWER }, { name: '山见旅馆', ...TOWER }, null],
    ['the restaurant of a tower', 'restaurant', { name: '河边塔餐厅', ...TOWER }, { name: '河边塔', ...TOWER }, null],
    ['the car park of a hotel', 'hotel', { name: '山见旅馆', ...TOWER }, { name: '山见旅馆停车场', ...TOWER }, null],
    ['another floor', 'restaurant', { name: '河边小馆', ...TOWER }, { name: '河边小馆2店', address: '2', ...TOWER }, null],
    ['a name of one letter', 'restaurant', { name: 'A', ...TOWER }, { name: 'A店', ...TOWER }, null],
    ['two shops in one building', 'restaurant', { name: '河边咖啡', ...TOWER }, { name: '石桥面馆', ...TOWER }, null],
  ]) {
    trip.places = [{ id: 7, trip_id: TRIP, address: null, website: null, ...theirs }];
    const { candidateId } = await withCandidate(world, { ...STAY, type }, { website: null, address: null, ...mine });
    const { places, chosen } = await world.get(OWNER, 'choices', { candidate_id: candidateId });
    assert.equal(chosen ? 'chosen' : places.length ? 'offered' : null, expected, what);
  }
  // The likeliest first, with what tells them apart.
  trip.places = [
    { id: 1, trip_id: TRIP, name: '山见旅馆', address: 'far', ...north(500) },
    { id: 2, trip_id: TRIP, name: '山见酒店', address: '', website: page, phone: ' ', notes: '', ...TOWER },
    { id: 3, trip_id: TRIP, name: '山见旅馆', address: 'near', ...north(50), phone: '1', email: 'a@example.com', website: page, notes: 'x', category_id: 1, opening_hours: '?' },
  ];
  const { candidateId } = await withCandidate(world, STAY, { website: page, ...TOWER });
  const { places, chosen, made } = await world.get(OWNER, 'choices', { candidate_id: candidateId });
  assert.deepEqual([chosen, made], [3, null]);
  assert.deepEqual(places, [
    { id: 3, name: '山见旅馆', address: 'near', distance: 50, mapped: true },
    { id: 2, name: '山见酒店', address: null, distance: 0, mapped: true },
    { id: 1, name: '山见旅馆', address: 'far', distance: 500, mapped: true },
  ]);
});

test('a place of the trip gets what it lacks and keeps the rest', async (t) => {
  const world = await setup(t);
  const trip = world.trips[TRIP];
  const contact = { phone: '000-0000', email: 'inn@example.com' };
  const own = { address: '河边路3号', ...TOWER, website: 'https://example.com/inn', ...contact };
  const hours = JSON.stringify(week('09:00-17:00'));
  const empty = { address: null, lat: null, lng: null, website: '', phone: null, email: ' ', opening_hours: null, category_id: null, notes: null };
  const filled = { address: 'X', lat: 1, lng: 2, website: 'https://x.example/', phone: '1', email: 'x@example.com', opening_hours: '[]?', category_id: 1, notes: 'Mine' };
  const gained = { ...own, opening_hours: hours, category_id: 2, notes: 'N' };
  for (const [what, theirs, expected] of [
    ['nothing in it', empty, gained],
    ['everything in it', filled, filled],
    ['some of it', { ...empty, phone: '1', notes: 'Mine' }, { ...gained, phone: '1', notes: 'Mine' }],
    ['a latitude alone', { ...empty, lat: 1 }, { ...gained, lat: 1, lng: null }],
    ['a week that says nothing', { ...filled, opening_hours: JSON.stringify(week('')) }, { ...filled, opening_hours: hours }],
  ]) {
    trip.places = [{ id: 7, trip_id: TRIP, name: 'River Inn', ...theirs, place_time: '08:00' }];
    const times = { opening_hours: week('09:00-17:00'), reservation_time: '19:00' };
    const { candidateId, read } = await withCandidate(world, { ...STAY, type: 'restaurant' }, { ...own, ...times });
    const select = (more) => world.post(OWNER, 'select', { candidate_id: candidateId, place_id: 7, choose: true, notes: 'N', ...more });
    assert.deepEqual(await select(), { already: false, kept: false, left: false, booking: null }, what);
    assert.deepEqual(trip.places, [{ id: 7, trip_id: TRIP, name: 'River Inn', ...expected, place_time: '08:00' }], what);
    assert.equal((await read()).candidates[0].in_trip, 'done');
  }
  // What somebody writes while it is being added counts as there: it is looked at again right before.
  trip.places = [{ id: 7, trip_id: TRIP, name: 'River Inn', ...empty }];
  const { candidateId } = await withCandidate(world, STAY, own);
  world.meanwhile = { before: /accommodation_id/, act: () => Object.assign(trip.places[0], { notes: 'Just now' }) };
  await world.post(OWNER, 'select', { candidate_id: candidateId, ...PLAN, place_id: 7 });
  assert.deepEqual([trip.places[0].notes, trip.places[0].phone], ['Just now', own.phone]);
});

test('the trip gets a link as long as it takes one', async (t) => {
  const world = await setup(t);
  const site = 'https://www.booking.com/hotel/jp/x.html';
  for (const [link, website] of [
    [`${site}?a=1`, `${site}?a=1`],
    [`${site}?a=${'x'.repeat(500)}`, site],
    [`https://www.booking.com/${'x'.repeat(500)}`, null],
    [null, null],
  ]) {
    const { candidateId } = await withCandidate(world, STAY, { website: link });
    await world.post(OWNER, 'select', { candidate_id: candidateId, choose: true });
    assert.equal(world.trips[TRIP].places.at(-1).website, website);
  }
});

test('a linked place that is gone is refused', async (t) => {
  const world = await setup(t);
  const trip = world.trips[TRIP];
  const { candidateId, read } = await withCandidate(world);
  const select = (place_id) => world.post(OWNER, 'select', { candidate_id: candidateId, ...PLAN, place_id });
  for (const id of [7, 'x', 0]) assert.equal((await select(id)).error, id === 7 ? 'place_gone' : 'invalid');
  assert.deepEqual([trip.places.length, trip.accommodations.length, (await read()).candidates[0].in_trip], [0, 0, 'none']);
  assert.equal((await select(null)).error, undefined, 'the lock is free again');
});

test('what somebody has at their own place is used or left, never changed', async (t) => {
  const THEIRS = [90, 190];
  const plain = { notes: null, check_in: null, check_in_end: null, check_out: null };
  const stay = (id, start_day_id, end_day_id, more) => ({ id, trip_id: TRIP, place_id: 7, start_day_id, end_day_id, ...plain, ...more });
  const mine = { trip_id: TRIP, place_id: 7, title: 'Mine', type: 'other' };
  const booking = (id, day, more) => ({ id, ...mine, reservation_time: `2027-04-0${day}`, ...more });
  const whose = (id) => (THEIRS.includes(id) ? 'theirs' : 'ours');
  const span = ({ id, place_id, start_day_id, end_day_id }) => `${whose(id)} at ${place_id} ${start_day_id}-${end_day_id}`;
  const dated = ({ id, place_id, reservation_time }) => `${whose(id)} at ${place_id} ${reservation_time?.slice(0, 10)}`;
  const visit = (day, { id, place_id }) => `${whose(id)} at ${place_id} on ${day}`;
  // Place 7 and 8 are somebody's. Each try is where, from which day to which, what fails in it, and whether it is booked, or null for
  // somebody who deletes the bookings. Then what the trip has, and what the last answer says about it.
  for (const [what, type, before, tries, expected, says] of [
    ['their stay on these dates', 'hotel', { accommodations: [stay(90, 101, 103)] }, [[7, 101, 103]], ['theirs at 7 101-103'], { booking: 'there' }],
    ['their stay on other dates', 'hotel', { accommodations: [stay(90, 101, 102)] }, [[7, 102, 104]], ['theirs at 7 101-102', 'ours at 7 102-104'], {}],
    // It reads exactly as Cairn would have sent it.
    ['their stay was used, and the dates change', 'hotel', { accommodations: [stay(90, 101, 103)] }, [[7, 101, 103, ['places.update', 'before']], [7, 102, 104]], ['theirs at 7 101-103', 'ours at 7 102-104'], {}],
    ['ours was made, and the dates change', 'hotel', {}, [[7, 101, 103, ['places.update', 'before']], [7, 102, 104]], ['ours at 7 102-104'], {}],
    ['nobody knows whose stay it is', 'hotel', {}, [[7, 101, 103, ['accommodations.create', 'after']], [7, 102, 104]], ['ours at 7 101-103', 'ours at 7 102-104'], { kept: true }],
    ['its answer was lost', 'hotel', {}, [[7, 101, 103, ['accommodations.create', 'after']], [7, 101, 103]], ['ours at 7 101-103'], {}],
    ['another place of theirs', 'hotel', {}, [[7, 101, 103, ['places.update', 'before']], [8, 101, 103]], ['ours at 8 101-103'], {}],
    ['another place, with their stay at the first', 'hotel', { accommodations: [stay(90, 101, 103)] }, [[7, 101, 103, ['places.update', 'before']], [8, 101, 103]], ['theirs at 7 101-103', 'ours at 8 101-103'], {}],
    ['a new place after theirs', 'hotel', {}, [[7, 101, 103, ['places.update', 'before']], [null, 101, 103]], ['ours at 9 101-103'], {}],
    ['theirs after a new place', 'hotel', {}, [[null, 101, 103, ['accommodations.create', 'after']], [7, 101, 103]], ['ours at 7 101-103'], { left: true }],
    ['theirs in between', 'hotel', {}, [[null, 101, 103, ['accommodations.create', 'before']], [7, 101, 103, ['places.update', 'before']], [null, 101, 103]], ['ours at 9 101-103'], {}],
    ['a new place whose answer was lost, then theirs, then the new one', 'hotel', {}, [[null, 101, 103, ['places.create', 'after']], [7, 101, 103, ['places.update', 'before']], [null, 101, 103]], ['ours at 9 101-103'], {}],
    // Without a booking there is no stay either. One that an earlier try left is said.
    ['their stay, and the place only', 'hotel', { accommodations: [stay(90, 101, 103)] }, [[7, null, null, null, false]], ['theirs at 7 101-103'], { booking: null }],
    ['ours was made, then the place only', 'hotel', {}, [[7, 101, 103, ['places.update', 'before']], [7, null, null, null, false]], ['ours at 7 101-103'], { booking: null, kept: true }],
    ['ours at a new place, then the place only', 'hotel', {}, [[null, 101, 103, ['accommodations.create', 'after']], [null, null, null, null, false]], ['ours at 9 101-103'], { booking: null, kept: true }],
    ['their booking on this day', 'event', { reservations: [booking(90, 2)] }, [[7, 102]], ['theirs at 7 2027-04-02', 'ours at 7 on 102'], { booking: 'there' }],
    ['their booking on another day', 'event', { reservations: [booking(90, 1)] }, [[7, 102]], ['theirs at 7 2027-04-01', 'ours at 7 2027-04-02', 'ours at 7 on 102'], {}],
    ['their booking on the stop', 'event', { stops: [102], reservations: [booking(90, 2, { place_id: null, assignment_id: 190 })] }, [[7, 102]], ['theirs at null 2027-04-02', 'theirs at 7 on 102'], { booking: 'there' }],
    ['their stop was used, and the day changes', 'event', { stops: [102] }, [[7, 102, null, ['places.update', 'before']], [7, 103]], ['ours at 7 2027-04-03', 'theirs at 7 on 102', 'ours at 7 on 103'], {}],
    ['our stop, and the day changes', 'event', {}, [[7, 102, null, ['places.update', 'before']], [7, 103]], ['ours at 7 2027-04-03', 'ours at 7 on 103'], {}],
    ['nobody knows whose stop it is', 'event', {}, [[7, 102, null, ['itinerary.assign', 'after']], [7, 103]], ['ours at 7 2027-04-03', 'ours at 7 on 102', 'ours at 7 on 103'], { kept: true }],
    ['nobody knows whose stop it is, and another place', 'event', {}, [[7, 102, null, ['itinerary.assign', 'after']], [8, 102]], ['ours at 8 2027-04-02', 'ours at 7 on 102', 'ours at 8 on 102'], { kept: true }],
    ['nobody knows whose stop it is, and its booking is deleted', 'event', {}, [[7, 102, null, ['itinerary.assign', 'after']], [7, 102], null, [7, 103]], ['ours at 7 2027-04-03', 'ours at 7 on 102', 'ours at 7 on 103'], { kept: true }],
    ['our stop at another place', 'event', {}, [[7, 102, null, ['places.update', 'before']], [8, 102]], ['ours at 8 2027-04-02', 'ours at 8 on 102'], {}],
  ]) {
    const world = await setup(t);
    const trip = world.trips[TRIP];
    const { stops = [], ...rows } = before;
    Object.assign(trip, { places: [7, 8].map((id) => ({ id, trip_id: TRIP, name: `Place ${id}` })) }, structuredClone(rows));
    for (const day of stops) trip.days.find(({ id }) => id === day).assignments.push({ id: 190, day_id: day, place_id: 7, notes: null });
    const { candidateId } = await withCandidate(world, { ...STAY, type }, { name: 'New' });
    let answer;
    for (const next of tries) {
      if (!next) trip.reservations = [];
      if (!next) continue;
      const [place_id, start_day_id, end_day_id = null, fault, book = true] = next;
      if (fault) world.fault = { at: fault[0], when: fault[1] };
      answer = await world.post(OWNER, 'select', { candidate_id: candidateId, place_id, start_day_id, end_day_id, choose: true, book });
      assert.equal(answer.error, fault ? 'failed' : undefined, what);
      if (!fault) assert.equal(world.fault, null, what);
    }
    const has = type === 'hotel'
      ? trip.accommodations.map(span)
      : [...trip.reservations.map(dated), ...trip.days.flatMap((day) => day.assignments.map((stop) => visit(day.id, stop)))];
    assert.deepEqual(has.sort(), [...expected].sort(), what);
    assert.ok(trip.places.length <= 3, `${what}: one new place at most`);
    assert.deepEqual(answer, { already: false, kept: false, left: false, booking: 'new', ...says }, what);
    for (const [kind, list] of Object.entries(rows))
      for (const row of list) assert.deepEqual(trip[kind].find(({ id }) => id === row.id), row, what);
  }
});

test('a booking takes its own right, and ends after it starts', async (t) => {
  const world = await setup(t);
  const trip = world.trips[TRIP];
  const { candidateId } = await withCandidate(world, { ...STAY, type: 'tour' });
  const { candidateId: inn } = await withCandidate(world);
  trip.can = { reservation_edit: false };
  const select = (more) => world.post(FRIEND, 'select', { candidate_id: candidateId, choose: true, ...more });
  assert.deepEqual(
    [
      (await world.get(FRIEND, 'choices', { candidate_id: candidateId })).can_book,
      (await world.get(OWNER, 'choices', { candidate_id: candidateId })).can_book,
    ],
    [false, true],
  );
  for (const [more, error, places] of [
    [{ book: true }, 'no_booking', 0],
    [{ candidate_id: inn, book: true }, 'no_booking', 0],
    [{}, undefined, 1],
  ]) {
    assert.equal((await select(more)).error, error);
    assert.equal(trip.places.length, places);
  }
  assert.deepEqual([trip.reservations, trip.accommodations], [[], []]);
  // The dates of the comparison moved past the end of this one since it was saved.
  const { id, candidateId: late } = await withCandidate(world, { ...STAY, type: 'event', date_to: null }, { reservation_end_time: '2027-04-02T18:00' });
  await world.post(OWNER, 'save-comparison', { ...STAY, id, criteria: undefined, type: 'event', date_from: '2027-04-04', date_to: null });
  assert.equal((await world.post(OWNER, 'select', { candidate_id: late, choose: true, book: true })).error, 'booking_times');
  assert.equal(trip.places.length, 1);
});

test('only a stale lock can be taken over', async (t) => {
  const world = await setup(t);
  const { candidateId } = await withCandidate(world);
  const lock = (until) =>
    world.db
      .prepare(
        'INSERT INTO trip_writes (candidate_id, token, locked_until) VALUES (?, ?, ?) ON CONFLICT (candidate_id) DO UPDATE SET locked_until = excluded.locked_until',
      )
      .run(candidateId, 'gone', until);
  const select = () => world.post(OWNER, 'select', { candidate_id: candidateId, ...PLAN });
  lock(Date.now() + 60_000);
  assert.equal((await select()).error, 'writing');
  lock(Date.now() - 1);
  world.fault = { at: 'places.create', when: 'after', busy: 1 };
  assert.equal((await select()).error, 'failed');
  const added = { already: false, kept: false, left: false, booking: 'new' };
  assert.deepEqual(await select(), added, 'released although TREK refused the first try');
});

test('the picture that stands for a comparison is one of its own', async (t) => {
  const world = await setup(t);
  const { id, candidateId: first } = await withCandidate(world);
  const cover = async () => (await world.get(FRIEND, 'state')).comparisons.find((one) => one.id === id).cover;
  const add = async (name) => (await world.post(OWNER, 'save-candidate', { comparison_id: id, name })).id;
  const [second, third] = [await add('灯笼小馆'), await add('石桥旅舍')];
  assert.equal(await cover(), null);
  const { id: broken } = await world.picture(OWNER, first, { chars: PICTURE.part * 2, upTo: 1 });
  assert.ok(broken);
  assert.equal(await cover(), null, 'one that has not arrived');
  const { id: later } = await world.picture(OWNER, third);
  assert.equal(await cover(), later);
  const { id: front } = await world.picture(OWNER, second, { text: 'front' });
  await world.picture(OWNER, second, { text: 'back' });
  assert.equal(await cover(), front);
  // The one in the trip goes before the others, and an archived one is out.
  await world.post(OWNER, 'select', { candidate_id: third, ...PLAN });
  assert.equal(await cover(), later);
  await world.post(OWNER, 'archive', { ids: [third] });
  assert.equal(await cover(), front);
  await world.post(OWNER, 'archive', { ids: [second] });
  assert.equal(await cover(), null);
});

test('scores and reasons follow their rules', async (t) => {
  const world = await setup(t);
  const { candidateId, read } = await withCandidate(world);
  const send = async (change) => {
    const { error } = await world.route(FRIEND, 'POST', '/opinion', {
      body: { trip: TRIP, candidate_id: candidateId, ...change },
    });
    return [error, (await read()).candidates[0].opinions];
  };
  const stored = (score, comment = null) => [{ user_id: FRIEND, score, comment }];
  for (const [change, error, opinions] of [
    [{ comment: 'too early' }, 'gone', []],
    ...[-1, 11, 7.5, '7', true, undefined, 'want'].map((score) => [{ score }, 'invalid', []]),
    [{ score: 0 }, undefined, stored(0)],
    [{ comment: 'stairs' }, undefined, stored(0, 'stairs')],
    [{ score: 10 }, undefined, stored(10, 'stairs')],
    [{ comment: 'x'.repeat(301) }, 'invalid', stored(10, 'stairs')],
    [{ comment: '' }, undefined, stored(10)],
    [{ score: null }, undefined, []],
  ])
    assert.deepEqual(await send(change), [error, opinions], JSON.stringify(change));
});

test('everyone has an order of their own', async (t) => {
  const world = await setup(t);
  const { id, candidateId: a, read } = await withCandidate(world);
  const add = async (name) => (await world.post(OWNER, 'save-candidate', { comparison_id: id, name })).id;
  const [b, c] = [await add('B'), await add('C')];
  const { candidateId: elsewhere } = await withCandidate(world);
  world.trips[TRIP].canEditPlaces = false;
  assert.equal((await read()).sort, null, 'nothing to start with');
  world.broadcasts = 0;
  // What a member who may only read asks for, and how it stands then. The order made by hand outlasts another choice.
  for (const [input, expected] of [
    [{ by: 'price', down: true }, { by: 'price', down: true, ids: [] }],
    [{ by: 'custom', ids: [c, a, b] }, { by: 'custom', down: false, ids: [c, a, b] }],
    [{ by: 'added', down: true }, { by: 'added', down: true, ids: [c, a, b] }],
    [{ by: 'custom' }, { by: 'custom', down: false, ids: [c, a, b] }],
    // What is gone, or of another comparison, has no place in it.
    [{ by: 'custom', ids: [b, 'gone', elsewhere, a] }, { by: 'custom', down: false, ids: [b, a] }],
    [{ by: 'name' }, 'invalid'],
    [{ by: 'custom', ids: 'a' }, 'invalid'],
    [{ by: 'custom', ids: [a, a] }, 'invalid'],
    [{ by: 'custom', ids: Array.from({ length: 41 }, (_, at) => at) }, 'invalid'],
  ]) {
    const { error } = await world.post(FRIEND, 'sort', { comparison_id: id, ...input });
    assert.deepEqual(error ?? (await read(FRIEND)).sort, expected, JSON.stringify(input));
  }
  assert.deepEqual([(await read()).sort, world.broadcasts], [null, 0], 'nobody else is told, or sees it');
  await world.post(OWNER, 'sort', { comparison_id: id, by: 'custom', ids: [a, b, c] });
  delete world.trips[TRIP].canEditPlaces;
  await world.post(OWNER, 'archive', { ids: [b] });
  await world.post(OWNER, 'delete-candidate', { id: b });
  assert.deepEqual([(await read(FRIEND)).sort.ids, (await read()).sort.ids], [[a], [a, c]]);
  assert.deepEqual((await read()).candidates.map(({ added_at: at }) => at), [null, null]);
});

test("a deleted account's traces go with it, and nobody else's", async (t) => {
  const world = await setup(t);
  for (const [user, name, reason] of [[OWNER, '山见旅馆', 'Too far'], [FRIEND, '河边塔', 'Too dear']]) {
    const { id } = await world.post(user, 'save-comparison', { ...STAY, title: name });
    const { id: candidateId } = await world.post(user, 'save-candidate', { comparison_id: id, name });
    for (const [other, score] of [[OWNER, 0], [FRIEND, 7]])
      for (const change of [{ score }, { comment: `by ${other}` }]) await world.post(other, 'opinion', { candidate_id: candidateId, ...change });
    await world.post(user, 'select', { candidate_id: candidateId, ...PLAN });
    await world.post(user, 'archive', { ids: [candidateId], reasons: { [candidateId]: reason } });
    await world.picture(user, candidateId, { label: name });
    await world.post(user, 'archive-comparison', { id });
    for (const by of ['custom', 'price'])
      for (const who of [OWNER, FRIEND])
        await world.post(who, 'sort', { comparison_id: id, by, ids: by === 'custom' ? [candidateId] : [] });
  }
  const app = world.host(OWNER).run(plugin);
  const dump = await app.exportUserData(OWNER);
  assert.deepEqual(
    {
      opinions: dump.opinions.map(({ candidate, score, comment }) => [candidate, score, comment]),
      comparisons: dump.comparisons.map(({ title }) => title),
      candidates: dump.candidates.map(({ name }) => name),
      archived: dump.archived.map((row) => row.archive_reason),
      archived_comparisons: dump.archived_comparisons.map(({ title, filed_at: at }) => [title, !!at]),
      pictures: dump.pictures.map(({ candidate, label, picture }) => [candidate, label, !!picture]),
      sorts: dump.sorts.map((row) => ({ ...row })),
    },
    {
      opinions: [['山见旅馆', 0, 'by 1'], ['河边塔', 0, 'by 1']],
      comparisons: ['山见旅馆'],
      candidates: ['山见旅馆'],
      archived: ['Too far'],
      archived_comparisons: [['山见旅馆', true]],
      pictures: [['山见旅馆', '山见旅馆', true]],
      sorts: ['山见旅馆', '河边塔'].map((title) => ({ title, sorted_by: 'price', down: 0, by_hand: [title] })),
    },
  );
  // Of what is not for them any more they get back what they gave, without the words others may have changed since.
  world.db.prepare('UPDATE comparisons SET travelers = ?').run(JSON.stringify([FRIEND]));
  const less = await app.exportUserData(OWNER);
  const said = less.opinions.map(({ candidate, score, comment }) => [candidate, score, comment]);
  assert.deepEqual(said, [[null, 0, 'by 1'], [null, 0, 'by 1']]);
  assert.equal(less.pictures[0].picture, dump.pictures[0].picture);
  assert.doesNotMatch(JSON.stringify(less), /山见旅馆|河边塔|Too far|travelers/);
  await app.deleteUserData(OWNER);
  await app.deleteUserData(OWNER);
  for (const [table, column, left] of [
    ['opinions', 'user_id', [FRIEND, FRIEND]],
    ['sorts', 'user_id', [FRIEND, FRIEND]],
    ['placings', 'user_id', [FRIEND, FRIEND]],
    ['comparisons', 'created_by', [null, FRIEND]],
    ['comparisons', 'filed_by', [null, FRIEND]],
    ['candidates', 'created_by', [null, FRIEND]],
    ['candidates', 'archived_by', [null, FRIEND]],
    ['images', 'created_by', [null, FRIEND]],
    ['trip_writes', 'done_by', [null, FRIEND]],
  ]) {
    const rows = world.db.prepare(`SELECT ${column} AS who FROM ${table} ORDER BY who`).all();
    assert.deepEqual(rows.map(({ who }) => who), left, `${table}.${column}`);
  }
});
