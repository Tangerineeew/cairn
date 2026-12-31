'use strict';

const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const dns = require('node:dns/promises');
const https = require('node:https');
const { Readable } = require('node:stream');
const { EventEmitter } = require('node:events');
const { createMockHost } = require('trek-plugin-sdk');
const plugin = require('../server/index.js');
const manifest = require('../trek-plugin.json');
const { PICTURE } = require('../shared/values.cjs');

const OWNER = 1;
const FRIEND = 2;
const STRANGER = 3;
// Two more for a trip with more people: another member, and a guest as TREK makes them, who has no account.
const THIRD = 4;
const GUEST = 5;
const TRIP = 10;
const OTHER_TRIP = 20;

// Some of the categories TREK comes with, as its admin has left them.
const CATEGORIES = [
  { id: 1, name: 'Hotel', icon: '🏨' },
  { id: 2, name: '吃饭', icon: '🍽️' },
  { id: 6, name: 'Activity', icon: 'Zap' },
  { id: 11, name: '停车', icon: '🅿️' },
];

// The SDK's own mock host, with a real SQLite database behind `ctx.db` in place of its recorder. `route(userId, …)` answers like
// TREK's proxy would for that person; `fault` makes one host call fail, before or after it did its work, and `meanwhile` has somebody else
// do something right before the statement it names.
async function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => {
    db.close();
    assert.equal(world.meanwhile, null, 'what was to happen meanwhile never did');
  });
  const days = (trip) =>
    [1, 2, 3, 4].map((day) => ({
      id: trip * 10 + day,
      trip_id: trip,
      day_number: day,
      date: `2027-04-0${day}`,
      title: null,
      assignments: [],
    }));
  const trips = {
    [TRIP]: {
      members: [OWNER, FRIEND],
      data: {
        id: TRIP,
        user_id: OWNER,
        title: 'Spring',
        currency: 'JPY',
        start_date: '2027-04-01',
        end_date: '2027-04-04',
      },
      days: days(TRIP),
      places: [],
      accommodations: [],
      reservations: [],
    },
    [OTHER_TRIP]: {
      members: [STRANGER, FRIEND],
      data: { id: OTHER_TRIP, user_id: STRANGER, title: 'Elsewhere', currency: 'EUR' },
      days: days(OTHER_TRIP),
      places: [],
      accommodations: [],
    },
  };
  const users = {
    [OWNER]: { id: OWNER, display_name: '安' },
    [FRIEND]: { id: FRIEND, username: '宁' },
    [STRANGER]: { id: STRANGER, username: 'stranger' },
    [THIRD]: { id: THIRD, username: '禾' },
    [GUEST]: { id: GUEST, username: 'guest-7ecb7f8d-c176-4057-9b95-2239eef91bb7', display_name: '小满' },
  };
  // A fresh copy of the server, as after a restart, so nothing it keeps in memory passes from one test to the next.
  for (const file of Object.keys(require.cache))
    if (file.startsWith(path.resolve(__dirname, '../server'))) delete require.cache[file];
  const fresh = require('../server/index.js');
  // `config` is what the admins have set, who are in `admins`; `logs` and `errors` are what the plugin wrote for them.
  const world = {
    ...{ config: {}, admins: new Set(), logs: [], errors: [], db, trips, users },
    ...{ fault: null, busy: 0, meanwhile: null, broadcasts: 0, migrated: new Set() },
  };
  // The highest id each table has had: TREK gives none of them twice.
  const highest = {};

  function hostFor(userId) {
    const host = createMockHost({
      grants: manifest.permissions,
      actingUserId: userId,
      config: world.config,
      trips,
      users,
      categories: CATEGORIES,
      ratesResult: { JPY: 163, USD: 0.0064, EUR: 0.0058, CNY: 0.046 },
    });
    for (const ctx of [host.ctx, host.userlessCtx])
      ctx.log = { ...ctx.log, warn: (text) => world.logs.push(text), error: (text) => world.errors.push(text) };
    const own = {
      query: async (sql, ...args) => db.prepare(sql).all(...args),
      exec: async (sql, ...args) => ({ changes: Number(db.prepare(sql).run(...args).changes) }),
      // Each once, as in TREK.
      migrate: async (id, sql) => {
        const applied = !world.migrated.has(id);
        if (applied) db.exec(sql);
        world.migrated.add(id);
        return { applied };
      },
      tx: async (ops) => {
        db.exec('BEGIN');
        try {
          const results = ops.map(({ sql, args = [] }) =>
            /^\s*SELECT/i.test(sql)
              ? { rows: db.prepare(sql).all(...args) }
              : { changes: db.prepare(sql).run(...args).changes },
          );
          db.exec('COMMIT');
          return { results };
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
    };
    for (const ctx of [host.ctx, host.userlessCtx]) {
      for (const name of Object.keys(own)) {
        const checked = ctx.db[name].bind(ctx.db);
        ctx.db[name] = async (...args) => {
          if (world.busy > 0) {
            world.busy -= 1;
            throw new Error('HOST_ERROR: rate limit exceeded — slow down ctx.* calls');
          }
          await checked(...args);
          const { before, act } = world.meanwhile ?? {};
          if (before?.test(JSON.stringify(args))) {
            world.meanwhile = null;
            await act();
          }
          return own[name](...args);
        };
      }
    }
    for (const [area, name] of [
      ['places', 'create'],
      ['places', 'update'],
      ['accommodations', 'create'],
      ['accommodations', 'update'],
      ['itinerary', 'assign'],
      ['itinerary', 'unassign'],
      ['reservations', 'create'],
      ['reservations', 'update'],
      ['rates', 'get'],
      ['users', 'getById'],
    ]) {
      const real = host.ctx[area][name].bind(host.ctx[area]);
      host.ctx[area][name] = async (...args) => {
        const fault = world.fault?.at === `${area}.${name}` ? world.fault : null;
        if (fault) world.fault = null;
        if (fault?.busy) world.busy = fault.busy;
        if (fault?.when === 'before') throw new Error(fault.says ?? 'HOST_ERROR: connection lost');
        // The mock counts the rows instead.
        const { days, [area]: list = days.flatMap(({ assignments }) => assignments) } = trips[args[0]] ?? { days: [] };
        const next = ['create', 'assign'].includes(name) && Math.max(highest[area] ?? 0, ...list.map(({ id }) => id)) + 1;
        const result = await real(...args);
        if (next) result.id = highest[area] = next;
        if (name === 'assign') trips[args[0]].days.find(({ id }) => id === args[1]).assignments.push(result);
        if (name === 'unassign')
          for (const day of trips[args[0]].days) day.assignments = day.assignments.filter(({ id }) => id !== args[1]);
        if (fault?.when === 'after') throw new Error('HOST_ERROR: connection lost');
        return result;
      };
    }
    // What is read is a copy, as in TREK.
    for (const [name, read] of Object.entries(host.ctx.trips))
      if (typeof read === 'function') host.ctx.trips[name] = async (...args) => structuredClone(await read.apply(host.ctx.trips, args));
    // Without the owner, as in TREK.
    const everyone = host.ctx.trips.members.bind(host.ctx.trips);
    host.ctx.trips.members = async (trip) => (await everyone(trip)).filter(({ id }) => id !== trips[trip].data.user_id);
    const broadcast = host.ctx.ws.broadcastToTrip.bind(host.ctx.ws);
    host.ctx.ws.broadcastToTrip = async (...args) => {
      world.broadcasts += 1;
      return broadcast(...args);
    };
    return host;
  }

  world.host = hostFor;
  world.route = async (userId, method, path, { query = {}, body = {} } = {}) => {
    const reply = await hostFor(userId)
      .run(fresh)
      .route(
        { method, path },
        { query, body, user: { id: userId, username: users[userId].username ?? '', isAdmin: world.admins.has(userId) } },
      );
    // Comparisons are listed in the order they were made in, by the clock, so no two are made in the same millisecond.
    if (path === '/save-comparison' && !body.id) await new Promise((resolve) => setTimeout(resolve, 2));
    return JSON.parse(reply.body);
  };
  world.get = (userId, action, query = {}) =>
    world.route(userId, 'GET', `/${action}`, { query: { trip: String(TRIP), ...query } });
  world.post = (userId, action, body = {}) =>
    world.route(userId, 'POST', `/${action}`, { body: { trip: String(TRIP), ...body } });
  // Sends a picture as the form does; `chars` is how long it is, `upTo` how many of its parts arrive.
  world.picture = async (userId, candidateId, { text = 'a picture', label, chars, upTo = Infinity, trip = TRIP } = {}) => {
    const thumb = `data:image/png;base64,${Buffer.from(text).toString('base64')}`;
    const data = thumb.padEnd(chars ?? 0, 'A');
    const post = (path, body) => world.route(userId, 'POST', path, { body: { trip: String(trip), ...body } });
    const about = { candidate_id: candidateId, label, width: 4, height: 3, chars: data.length, thumb };
    const { id, error } = await post('/add-picture', about);
    if (error) return { error };
    for (let part = 0; part < Math.min(upTo, data.length / PICTURE.part); part += 1)
      await post('/add-part', { id, part, data: data.slice(part * PICTURE.part, (part + 1) * PICTURE.part) });
    return { id, thumb, data };
  };
  await fresh.onLoad(hostFor(OWNER).userlessCtx);
  return world;
}

// Replaces the network under the plugin's fetch: `pages` maps an address, or only its host, to what it answers, `addresses` a host to its
// DNS answer. One that `hangs` never answers, and ends with its signal, in the words of Node.
function network(t, pages, addresses = {}) {
  const asked = [];
  const answerTo = (url) => pages[url.href] ?? pages[url.hostname];
  // What went along with each request, apart from the list so that one still reads as a list of addresses.
  Object.defineProperty(asked, 'headers', { value: [] });
  t.mock.method(dns, 'lookup', async (host) =>
    (addresses[host] ?? ['93.184.216.34']).map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
  );
  t.mock.method(https, 'request', (url, options, respond) => {
    asked.push(url.href);
    asked.headers.push(options.headers);
    const sent = new EventEmitter();
    const answer = () => {
      const { status = 200, headers = {}, body = '', error, hangs } = answerTo(url) ?? { status: 404 };
      const { signal } = options;
      if (hangs)
        return signal.addEventListener('abort', () =>
          sent.emit('error', Object.assign(new Error('The operation was aborted', { cause: signal.reason }), { name: 'AbortError', code: 'ABORT_ERR' })),
        );
      if (error) return queueMicrotask(() => sent.emit('error', error));
      const response = Readable.from(body.length ? [Buffer.from(body)] : []);
      queueMicrotask(() =>
        respond(
          Object.assign(response, {
            statusCode: status,
            headers: { 'content-type': 'text/html; charset=utf-8', ...headers },
          }),
        ),
      );
    };
    // As Node does for a socket: with all addresses, or with the one of a family.
    sent.end = () =>
      options.lookup(url.hostname, { all: true }, (error, found) =>
        options.lookup(url.hostname, { family: found?.[0].family }, (failed, address) =>
          error || failed || address !== found[0].address ? sent.emit('error', error ?? failed ?? new Error('two answers')) : answer(),
        ),
      );
    return sent;
  });
  return asked;
}

const PRICE = {
  amount: 54400,
  currency: 'JPY',
  from: '2027-04-02',
  to: '2027-04-04',
  guests: 2,
  rooms: 1,
  tax: 'included',
  source: 'Jalan',
};
const STAY = {
  title: 'Two nights',
  type: 'hotel',
  date_from: '2027-04-02',
  date_to: '2027-04-04',
  guests: 2,
  rooms: 1,
  criteria: [
    { label: 'Total', type: 'money', better: 'low', basis: 'total' },
    { label: 'Meals', type: 'choice', options: ['None', 'Breakfast'] },
    { label: 'Rating', type: 'rating', better: 'high' },
  ],
};

async function withCandidate(world, comparison = STAY, candidate = {}) {
  const { id } = await world.post(OWNER, 'save-comparison', comparison);
  const { id: candidateId } = await world.post(OWNER, 'save-candidate', {
    comparison_id: id,
    name: '山见旅馆',
    website: 'https://www.jalan.net/yad000000/',
    address: '云杉县石桥市',
    ...candidate,
  });
  return { id, candidateId, read: async (userId = OWNER) => (await world.get(userId, 'state', { id })).comparison };
}

module.exports = {
  setup,
  network,
  withCandidate,
  plugin,
  manifest,
  OWNER,
  FRIEND,
  STRANGER,
  THIRD,
  GUEST,
  TRIP,
  OTHER_TRIP,
  STAY,
  PRICE,
};
