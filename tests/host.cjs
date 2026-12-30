'use strict';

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
// TREK's proxy would for that person; `fault` makes one host call fail, before or after it did its work.
async function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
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
  };
  // A fresh copy of the server, as after a restart, so nothing it keeps in memory passes from one test to the next.
  for (const file of Object.keys(require.cache))
    if (file.startsWith(path.resolve(__dirname, '../server'))) delete require.cache[file];
  const fresh = require('../server/index.js');
  // `config` is what the admin has set, `logs` what the plugin wrote for them.
  const world = { config: {}, logs: [], db, trips, users, fault: null, busy: 0, broadcasts: 0, assigned: 0, migrated: new Set() };

  function hostFor(userId) {
    const host = createMockHost({
      grants: manifest.permissions,
      actingUserId: userId,
      config: world.config,
      trips,
      users,
      categories: CATEGORIES,
      ratesResult: { USD: 0.0064, EUR: 0.0058, CNY: 0.046 },
    });
    for (const ctx of [host.ctx, host.userlessCtx]) ctx.log = { ...ctx.log, warn: (text) => world.logs.push(text) };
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
          return own[name](...args);
        };
      }
    }
    for (const [area, name] of [
      ['places', 'create'],
      ['places', 'update'],
      ['accommodations', 'create'],
      ['itinerary', 'assign'],
      ['reservations', 'create'],
    ]) {
      const real = host.ctx[area][name].bind(host.ctx[area]);
      host.ctx[area][name] = async (...args) => {
        const fault = world.fault?.at === `${area}.${name}` ? world.fault : null;
        if (fault) world.fault = null;
        if (fault?.busy) world.busy = fault.busy;
        if (fault?.when === 'before') throw new Error('HOST_ERROR: connection lost');
        const result = await real(...args);
        if (area === 'itinerary') {
          world.assigned += 1;
          trips[args[0]].days
            .find(({ id }) => id === args[1])
            .assignments.push({ id: world.assigned, place_id: args[2] });
        }
        if (fault?.when === 'after') throw new Error('HOST_ERROR: connection lost');
        return result;
      };
    }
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
        { query, body, user: { id: userId, username: users[userId].username ?? '', isAdmin: false } },
      );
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

// Replaces the network under the plugin's fetch: `pages` maps an address, or only its host, to what it answers, `addresses` a host to its DNS answer.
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
    sent.end = () => {
      const { status = 200, headers = {}, body = '', error } = answerTo(url) ?? { status: 404 };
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
  TRIP,
  OTHER_TRIP,
  STAY,
  PRICE,
};
