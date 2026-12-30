'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup, withCandidate, plugin, OWNER, FRIEND, STRANGER, TRIP, OTHER_TRIP, STAY, PRICE } = require('./host.cjs');
const { PICTURE } = require('../shared/values.cjs');

const PLAN = { start_day_id: 102, end_day_id: 104, notes: 'Total: 54,400' };

test('every route asks for membership and edit rights', async (t) => {
  const world = await setup(t);
  const { id, candidateId, read } = await withCandidate(world);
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
    '/choices': {},
    '/read': { url: 'https://example.com/' },
    '/search': { comparison_id: id, query: 'Tower' },
    '/save-comparison': { id, ...STAY, title: 'Changed', criteria: [{ label: 'New', type: 'text' }], removed: [criterion] },
    '/delete-comparison': { id },
    '/save-candidate': { id: candidateId, name: 'Changed' },
    '/archive': { ids: [candidateId] },
    '/restore': { ids: [candidateId] },
    '/archive-reason': { id: candidateId, reason: 'Too far' },
    '/delete-candidate': { id: candidateId },
    '/opinion': { candidate_id: candidateId, score: 5 },
    '/select': { candidate_id: candidateId, ...PLAN },
  };
  const open = new Set(['/state', '/thumbs', '/picture', '/add-part', '/rates', '/opinion']);
  assert.deepEqual(plugin.routes.map(({ path }) => path).sort(), Object.keys(requests).sort());
  assert.ok(plugin.routes.every(({ auth }) => auth === true));
  const ask = ({ method, path }, userId) =>
    world.route(userId, method, path, { [method === 'GET' ? 'query' : 'body']: { trip: TRIP, ...requests[path] } });
  const stored = () =>
    ['comparisons', 'criteria', 'candidates', 'images', 'trip_writes'].map((table) =>
      world.db.prepare(`SELECT * FROM ${table}`).all(),
    );
  const before = stored();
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
  assert.deepEqual(stored(), before);
  assert.equal(world.broadcasts, 2, 'only the two scores told the others');
  assert.equal(world.trips[TRIP].places.length, 0);
});

test("another trip's comparisons stay out of reach", async (t) => {
  const world = await setup(t);
  const { id, candidateId } = await withCandidate(world);
  const { id: pictureId } = await world.picture(FRIEND, candidateId);
  const { id: half } = await world.picture(FRIEND, candidateId, { chars: 2 * PICTURE.part, upTo: 1 });
  assert.deepEqual(
    await world.route(FRIEND, 'GET', '/thumbs', { query: { trip: OTHER_TRIP, ids: pictureId } }),
    {},
    'no small copy either',
  );
  // This person belongs to both trips, so only the plugin's own check stands in the way: every route that names something is asked, and
  // those that name nothing of a trip are listed here.
  const inputs = {
    '/picture': [{ id: pictureId }],
    '/add-picture': [{ candidate_id: candidateId }],
    '/add-part': [{ id: half, part: 1, data: 'AAAA' }],
    '/save-pictures': [{ candidate_id: candidateId, removed: [pictureId] }],
    '/opinion': [{ candidate_id: candidateId, score: 5 }, { candidate_id: candidateId, comment: 'x' }],
    '/save-comparison': [{ ...STAY, id }],
    '/save-candidate': [{ id: candidateId, name: 'x' }, { comparison_id: id, name: 'x' }],
    '/delete-candidate': [{ id: candidateId }],
    '/search': [{ comparison_id: id, query: 'x' }],
    '/archive': [{ ids: [candidateId] }],
    '/restore': [{ ids: [candidateId] }],
    '/archive-reason': [{ id: candidateId, reason: 'x' }],
    '/delete-comparison': [{ id }],
    '/select': [{ candidate_id: candidateId, start_day_id: 202, end_day_id: 203 }],
  };
  const others = ['/state', '/thumbs', '/rates', '/choices', '/read'];
  for (const { method, path } of plugin.routes.filter((route) => !others.includes(route.path)))
    for (const input of inputs[path] ?? [{}]) {
      const reply = await world.route(FRIEND, method, path, {
        [method === 'GET' ? 'query' : 'body']: { trip: OTHER_TRIP, ...input },
      });
      assert.equal(reply.error, 'gone', path);
    }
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
        { id: OWNER, name: '安' },
        { id: FRIEND, name: '宁' },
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
    { reservation_time: '2027-02-30' },
    { reservation_time: '7 pm' },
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
  await save(OWNER, { [money]: PRICE }, { notes: 'uphill' });
  const first = (await read()).candidates[0];
  await new Promise((resolve) => setTimeout(resolve, 5));
  await save(FRIEND, { [money]: PRICE, [meals]: 'Breakfast' });
  const second = (await read()).candidates[0];
  assert.deepEqual(
    [second.values[money], second.values[meals], second.notes, second.name],
    [first.values[money], 'Breakfast', 'uphill', '山见旅馆'],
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
  assert.deepEqual(await world.post(OWNER, 'select', { candidate_id: candidateId, ...PLAN }), { already: false, kept: false });
  assert.deepEqual([world.trips[TRIP].places.length, world.trips[TRIP].accommodations.length], [1, 1]);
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

test('what 0.1.0 stored gets its colours, and no lines', async (t) => {
  const world = await setup(t);
  const { read } = await withCandidate(world);
  for (const column of ['unit', 'colors', 'line']) world.db.exec(`ALTER TABLE criteria DROP COLUMN ${column}`);
  world.migrated.clear();
  await plugin.onLoad(world.host(OWNER).userlessCtx);
  assert.deepEqual((await read()).criteria.map(({ options, colors, unit, line }) => [options, colors, unit, line]), [
    [[], [], null, 'auto'],
    [['None', 'Breakfast'], [0, 1], null, 'auto'],
    [[], [], null, 'auto'],
  ]);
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
  const { candidateId: other } = await withCandidate(world);
  const foreign = [];
  for (const label of ['A', 'B']) foreign.push((await world.picture(OWNER, other, { label })).id);
  const rows = () => world.db.prepare('SELECT id, position, label FROM images WHERE candidate_id = ?').all(other);
  const untouched = rows();
  await post('save-pictures', { candidate_id: candidateId, order: [foreign[1]], removed: [foreign[0]], labels: { [foreign[1]]: 'C' } });
  assert.deepEqual(rows(), untouched);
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
  const rows = (table) => world.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  assert.equal((await world.post(OWNER, 'delete-candidate', { id: candidateId })).error, 'not_archived');
  assert.equal(rows('candidates'), 1);
  await world.post(FRIEND, 'archive', { ids: [candidateId] });
  await world.post(OWNER, 'delete-candidate', { id: candidateId });
  assert.deepEqual(
    ['candidates', 'images', 'image_parts', 'cells', 'opinions', 'trip_writes', 'comparisons', 'criteria'].map(rows),
    [0, 0, 0, 0, 0, 0, 1, 3],
  );
  await world.post(OWNER, 'delete-comparison', { id });
  assert.deepEqual(['comparisons', 'criteria'].map(rows), [0, 0]);
  assert.equal(world.trips[TRIP].places.length, 1, 'the trip keeps what was added');
});

test('a deleted trip takes its comparisons with it', async (t) => {
  const world = await setup(t);
  const tables = ['comparisons', 'criteria', 'candidates', 'images', 'image_parts', 'cells', 'opinions', 'trip_writes'];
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
    await post('/select', { candidate_id: candidate, start_day_id: day, end_day_id: day + 1 });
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
      { ids, reasons: { [first]: 'mine', [second]: 'Too far' } },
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
    [OWNER, 'restore', { ids }, undefined, null, null],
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
  assert.deepEqual(world.trips[TRIP].places.length, 1);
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
    { end_day_id: null },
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
        const select = () => world.post(OWNER, 'select', { candidate_id: candidateId, ...PLAN, book: true });
        world.fault = { at, when };
        assert.equal((await select()).error, 'failed', step);
        theirs(900, 'www.example.com');
        assert.notEqual((await read()).candidates[0].in_trip, 'done');
        await world.post(OWNER, 'save-candidate', { id: candidateId, ...change });
        assert.deepEqual(await select(), { already: false, kept: false }, step);
        assert.equal(trip.places.length, 3, step);
        const stops = trip.days.flatMap(({ assignments }) => assignments);
        assert.deepEqual([trip.accommodations.length, stops.length, trip.reservations.length], left, step);
        assert.equal((await read()).candidates[0].in_trip, 'done');
      }
    }
  }
});

test('another try on other dates moves what is still as Cairn sent it, and nothing else', async (t) => {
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
    const select = (start, end) =>
      world.post(OWNER, 'select', { candidate_id: candidateId, ...PLAN, start_day_id: start, end_day_id: end, book: true });
    world.fault = { at: fault[0], when: fault[1] };
    assert.equal((await select(102, 104)).error, 'failed', step);
    change?.(trip);
    if (again) {
      world.fault = { at: again[0], when: again[1] };
      assert.equal((await select(103, 104)).error, 'failed', step);
    }
    assert.deepEqual(await select(101, 103), { already: false, kept }, step);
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
  const own = { name: 'A', website: 'https://example.com/a', address: 'Sprucetown', lat: 43.1, lng: 141.4 };
  const clocks = { check_in: '15:00', check_in_end: '22:00', check_out: '10:00' };
  const at = (reservation_time, reservation_end_time = null) => ({ reservation_time, reservation_end_time });
  // Type and dates of the comparison, times of the candidate, what is chosen; then the times on the place and on the booking.
  for (const [type, dates, times, choice, placed, booked] of [
    ['hotel', [2, 4], clocks, { start_day_id: 102, end_day_id: 104, ...clocks, book: true }, [], null],
    ['restaurant', [2], at('19:00', '21:00'), { start_day_id: 102 }, ['19:00', '21:00'], null],
    ['restaurant', [2], at('19:00', '21:00'), { start_day_id: 103, book: true }, ['19:00', '21:00'], ['3T19:00', '3T21:00']],
    ['event', [1], at('2027-04-02T18:00', '2027-04-03T01:00'), { start_day_id: 103, book: true }, ['18:00', null], ['3T18:00', '4T01:00']],
    ['tour', [2, 3], {}, { start_day_id: 102, book: true }, [null, null], ['2', '3']],
    ['parking', [2, 4], at('08:00', '18:00'), { start_day_id: 101, book: true }, ['08:00', null], ['1T08:00', '3T18:00']],
    ['other', [null], {}, { book: true }, [null, null], [null, null]],
    ['other', [2], at(null, '18:00'), { book: true }, [null, '18:00'], ['2', '2T18:00']],
  ]) {
    const step = `${type} ${JSON.stringify(times)} ${JSON.stringify(choice)}`;
    const date = (day) => (day ? `2027-04-0${day}` : null);
    Object.assign(trip, { places: [], accommodations: [], reservations: [] });
    trip.days.forEach((day) => (day.assignments = []));
    const { candidateId, read } = await withCandidate(
      world,
      { ...STAY, type, date_from: date(dates[0]), date_to: date(dates[1]) },
      { ...own, ...times },
    );
    const send = () =>
      world.post(FRIEND, 'select', { candidate_id: candidateId, notes: 'N', category_id: 6, ...choice });
    assert.deepEqual(await send(), { already: false, kept: false }, step);
    assert.deepEqual(await send(), { already: true }, step);
    const [place] = trip.places;
    const [place_time, end_time] = placed;
    const expected = { ...own, notes: 'N', category_id: 6, place_time, end_time };
    assert.deepEqual(pick(place, expected), expected, step);
    const [stay] = trip.accommodations;
    assert.deepEqual(pick(stay, clocks), type === 'hotel' ? clocks : pick(undefined, clocks), step);
    const [booking] = trip.reservations;
    assert.equal(!!booking, !!booked, step);
    if (booked) {
      const [reservation_time, reservation_end_time] = booked.map((value) => value && `2027-04-0${value}`);
      const wanted = {
        ...{ title: 'A', type, status: 'pending', location: own.address, url: own.website, notes: 'N' },
        ...{ place_id: place.id, day_id: choice.start_day_id ?? null, reservation_time, reservation_end_time },
      };
      assert.deepEqual(pick(booking, wanted), wanted, step);
      trip.reservations.length = 0;
      assert.equal((await read()).candidates[0].in_trip, 'partial', step);
    }
  }
});

test('a booking takes its own right, and ends after it starts', async (t) => {
  const world = await setup(t);
  const trip = world.trips[TRIP];
  const { candidateId } = await withCandidate(world, { ...STAY, type: 'tour' });
  trip.can = { reservation_edit: false };
  const select = (more) => world.post(FRIEND, 'select', { candidate_id: candidateId, ...more });
  assert.deepEqual(
    [(await world.get(FRIEND, 'choices')).can_book, (await world.get(OWNER, 'choices')).can_book],
    [false, true],
  );
  for (const [more, error, places] of [
    [{ book: true }, 'no_booking', 0],
    [{ category_id: 99 }, 'invalid', 0],
    [{}, undefined, 1],
  ]) {
    assert.equal((await select(more)).error, error);
    assert.equal(trip.places.length, places);
  }
  assert.equal(trip.reservations.length, 0);
  // The dates of the comparison moved past the end of this one since it was saved.
  const { id, candidateId: late } = await withCandidate(world, { ...STAY, type: 'event', date_to: null }, { reservation_end_time: '2027-04-02T18:00' });
  await world.post(OWNER, 'save-comparison', { ...STAY, id, criteria: undefined, type: 'event', date_from: '2027-04-04', date_to: null });
  assert.equal((await world.post(OWNER, 'select', { candidate_id: late, start_day_id: 103, book: true })).error, 'booking_times');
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
  assert.deepEqual(await select(), { already: false, kept: false }, 'released although TREK refused the first try');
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
  }
  const app = world.host(OWNER).run(plugin);
  const dump = await app.exportUserData(OWNER);
  assert.deepEqual(
    {
      opinions: dump.opinions.map(({ candidate, score, comment }) => [candidate, score, comment]),
      comparisons: dump.comparisons.map(({ title }) => title),
      candidates: dump.candidates.map(({ name }) => name),
      archived: dump.archived.map((row) => row.archive_reason),
      pictures: dump.pictures.map(({ candidate, label, picture }) => [candidate, label, !!picture]),
    },
    {
      opinions: [['山见旅馆', 0, 'by 1'], ['河边塔', 0, 'by 1']],
      comparisons: ['山见旅馆'],
      candidates: ['山见旅馆'],
      archived: ['Too far'],
      pictures: [['山见旅馆', '山见旅馆', true]],
    },
  );
  await app.deleteUserData(OWNER);
  await app.deleteUserData(OWNER);
  for (const [table, column, left] of [
    ['opinions', 'user_id', [FRIEND, FRIEND]],
    ['comparisons', 'created_by', [null, FRIEND]],
    ['candidates', 'created_by', [null, FRIEND]],
    ['candidates', 'archived_by', [null, FRIEND]],
    ['images', 'created_by', [null, FRIEND]],
    ['trip_writes', 'done_by', [null, FRIEND]],
  ]) {
    const rows = world.db.prepare(`SELECT ${column} AS who FROM ${table} ORDER BY who`).all();
    assert.deepEqual(rows.map(({ who }) => who), left, `${table}.${column}`);
  }
});
