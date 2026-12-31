'use strict';

const { fail, valid } = require('./common.cjs');
const { roster } = require('./access.cjs');
const { one, update } = require('./store.cjs');

// Who a comparison is for, as `visible` in access.cjs goes by it: null for everyone, or a list of ids.
const listOf = (value) =>
  valid(value === null ? null : Array.isArray(value) && value.every(Number.isSafeInteger) ? [...new Set(value)] : undefined, 'travelers');
const without = (ids, gone) => ids.filter((id) => !gone.includes(id));

// Whoever makes one is always in it, or it would be gone from their sight at once.
async function startWith(ctx, trip, user, value) {
  const wanted = listOf(value);
  if (!wanted) return null;
  const people = await roster(ctx, trip);
  if (without(wanted, people.map(({ id }) => id)).length) fail(409, 'not_member', 'travelers');
  return JSON.stringify([...new Set([user.id, ...wanted])]);
}

// `travelers` as the form has it, and `travelers_from` as it was when that was opened. Only what differs between them is changed, so two
// people who change it at once undo nothing of each other; whoever asks for everyone gets that. `asked` and `count` are how many go by the
// form and by what comes of it.
async function changeOf(ctx, trip, id, input) {
  const [wanted, from] = [listOf(input.travelers), listOf(input.travelers_from ?? null)];
  const people = await roster(ctx, trip);
  const everyone = people.map((person) => person.id);
  const going = (list) => (list ? everyone.filter((one) => list.includes(one)).length : everyone.length);
  if (!wanted) return { op: update('comparisons', id, { travelers: null }), asked: going(null), count: going(null) };
  const before = from ?? everyone;
  const [added, dropped] = [without(wanted, before), without(before, wanted)];
  if (without(added, everyone).length) fail(409, 'not_member', 'travelers');
  // What it starts from where everyone is in it by now. If they were when the form was opened, that is the form's own list: whoever joined
  // the trip since was not seen there.
  const all = from ? (dropped.length ? JSON.stringify(everyone) : null) : JSON.stringify(wanted);
  const merged = `CASE WHEN COALESCE(travelers, ?) IS NOT NULL THEN (SELECT json_group_array(value) FROM
    (SELECT value FROM json_each(COALESCE(travelers, ?)) UNION SELECT value FROM json_each(?))
    WHERE value NOT IN (SELECT value FROM json_each(?))) END`;
  const args = [all, all, JSON.stringify(added), JSON.stringify(dropped), id];
  const { next } = (await one(ctx, `SELECT ${merged} AS next FROM comparisons WHERE id = ?`, ...args)) ?? fail(404, 'gone', 'comparison');
  const list = JSON.parse(next);
  if (list && !people.some((person) => !person.guest && list.includes(person.id))) fail(409, 'no_travelers', 'travelers');
  return { op: { sql: `UPDATE comparisons SET travelers = ${merged} WHERE id = ?`, args }, asked: going(wanted), count: going(list) };
}

module.exports = { startWith, changeOf };
