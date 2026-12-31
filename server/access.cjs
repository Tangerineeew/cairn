'use strict';

const { fail } = require('./common.cjs');
const { isFor } = require('./store.cjs');

// No row ever has this id, so an update aimed at it writes nothing: TREK checks the caller's edit right first and only then
// says the row is missing. It is the one way to ask, because plugins cannot read a member's rights.
const NO_ROW = 2147483647;

const refused = (error) => /^RESOURCE_FORBIDDEN/.test(error?.message ?? '');
// Anything else, such as a host that is too busy, is not an answer.
const nullIfRefused = (error) => (refused(error) ? null : Promise.reject(error));

// This plugin's own tables are not guarded by TREK, so every request starts here: only a current member gets past.
async function openTrip(ctx, raw) {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) fail(400, 'invalid', 'trip');
  const trip = await ctx.trips.getById(id).catch(nullIfRefused);
  return trip ?? fail(403, 'no_access', 'Not a member of this trip.');
}

// Of these rows, each with the `travelers` of its comparison, those this person may know of: only whoever a comparison is for, whatever
// else they may do in the trip. Whatever reads or changes one goes through here, and answers for the others as if they were not there. Once
// nobody it is for can open it any more, the trip's owner gets it back.
async function visible(ctx, trip, user, rows) {
  const hidden = rows.filter((row) => !isFor(row, user.id));
  if (!hidden.length) return rows;
  const readers = trip.user_id === user.id ? (await ctx.trips.members(trip.id)).filter((person) => !isGuest(person)) : null;
  return rows.filter((row) => !hidden.includes(row) || (readers && !readers.some(({ id }) => isFor(row, id))));
}

async function comparisonOf(ctx, trip, user, id) {
  const found = await ctx.db.query('SELECT * FROM comparisons WHERE id = ? AND trip_id = ?', String(id), trip.id);
  return (await visible(ctx, trip, user, found))[0] ?? fail(404, 'gone', 'comparison');
}

// A candidate is only ever reached through a comparison of the trip that was just checked.
async function candidateOf(ctx, trip, user, id) {
  const found = await ctx.db.query(
    `SELECT candidates.*, comparisons.type, date_from, date_to, travelers
      FROM candidates JOIN comparisons ON comparisons.id = candidates.comparison_id
    WHERE candidates.id = ? AND comparisons.trip_id = ?`,
    String(id),
    trip.id,
  );
  return (await visible(ctx, trip, user, found))[0] ?? fail(404, 'gone', 'candidate');
}

// `rows` are the areas of the plugin API to ask about, each with what TREK calls one of its rows.
async function mayWrite(ctx, trip, user, rows) {
  // TREK's edit levels never exclude the trip's owner or an admin.
  if (trip.user_id === user.id || user.isAdmin) return true;
  const answers = await Promise.all(
    Object.entries(rows).map(([area, row]) =>
      ctx[area].update(trip.id, NO_ROW, {}).then(
        () => false,
        (error) => (refused(error) ? error.message.includes(`no ${row}`) : Promise.reject(error)),
      ),
    ),
  );
  return answers.every(Boolean);
}
const canEdit = (ctx, trip, user) => mayWrite(ctx, trip, user, { places: 'place', accommodations: 'accommodation' });
// A right of its own in TREK.
const canBook = (ctx, trip, user) => mayWrite(ctx, trip, user, { reservations: 'reservation' });

// What the tab shows may lag a minute behind; TREK logs each question as a refused call, so opening a tab should not ask every time.
const SHOWN_MS = 60_000;
const shown = new Map();
async function showsEdit(ctx, trip, user) {
  const key = `${trip.id}:${user.id}`;
  const known = shown.get(key);
  if (known && Date.now() - known.at < SHOWN_MS) return known.edit;
  if (shown.size > 1000) shown.clear();
  const edit = await canEdit(ctx, trip, user);
  shown.set(key, { edit, at: Date.now() });
  return edit;
}

// Every change asks TREK afresh.
async function requireEdit(ctx, trip, user) {
  if (!(await canEdit(ctx, trip, user))) fail(403, 'read_only', 'This member may not edit the trip.');
}

// A guest of the trip has no account: they can come along, but never open anything or score. TREK 5.3.1 does not tell a plugin who is one,
// so they go by the username that `createGuest` in its trip-members.service.ts gives them, which nobody would choose. Once `trips.members`
// has `is_guest`, that takes the place of this. Those made before TREK gave them such names count as members.
const GUEST = /^guest-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const isGuest = ({ username }) => GUEST.test(username ?? '');

// The roster leaves the owner out, so they are added by hand. `place` is where each stands among all, which their colour goes by.
async function roster(ctx, trip) {
  const [members, owner] = await Promise.all([
    ctx.trips.members(trip.id),
    ctx.users.getById(trip.user_id).catch(nullIfRefused),
  ]);
  const people = new Map([owner ?? { id: trip.user_id }, ...members].map((person) => [person.id, person]));
  return [...people.values()].map(({ id, display_name: display, username }, place) => ({
    id,
    name: display || username || `#${id}`,
    place,
    guest: isGuest({ username }),
  }));
}

module.exports = { openTrip, visible, comparisonOf, candidateOf, showsEdit, requireEdit, canBook, roster, refused };
