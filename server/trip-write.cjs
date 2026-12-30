'use strict';

const { randomUUID } = require('node:crypto');
const { fail } = require('./common.cjs');
const { update } = require('./store.cjs');
const { websiteOf } = require('../shared/values.cjs');
const { STAY_TIMES, bookingTimes, bookingType, partsOf } = require('../shared/booking-types.cjs');

// Longer than the host lets one request run, so a lock left by a crash frees itself and a live one is never taken over.
const LOCK_MS = 120_000;

function save(ctx, candidateId, row) {
  const { sql, args } = update('trip_writes', candidateId, row, 'candidate_id');
  return ctx.db.exec(sql, ...args);
}

// When TREK was too busy for one of the steps, it may be too busy for this as well, and a lock left behind would block the next try.
async function unlock(ctx, candidateId, token) {
  for (const pause of [500, 1000, 2000, 0]) {
    try {
      return await ctx.db.exec(
        'UPDATE trip_writes SET token = NULL, locked_until = NULL WHERE candidate_id = ? AND token = ?',
        candidateId,
        token,
      );
    } catch (error) {
      ctx.log.warn(`Could not unlock: ${error.message}`);
    }
    await new Promise((resolve) => setTimeout(resolve, pause));
  }
}

// Where each written candidate stands now: rows removed in the trip since then count as gone.
async function standing(ctx, trip, writes) {
  if (!writes.length) return new Map();
  const listed = (name, read) => (writes.some((write) => write[name]) ? ctx.trips[read](trip.id) : []);
  const [places, stays, bookings] = await Promise.all([
    ctx.trips.getPlaces(trip.id),
    listed('accommodation_id', 'getAccommodations'),
    listed('reservation_id', 'getReservations'),
  ]);
  const there = (rows, wanted) => wanted === null || rows.some(({ id }) => id === wanted);
  return new Map(
    writes.map((write) => {
      const place = places.some(({ id }) => id === write.place_id);
      const whole =
        Boolean(write.done_at) && there(stays, write.accommodation_id) && there(bookings, write.reservation_id);
      return [write.candidate_id, !place ? 'none' : whole ? 'done' : 'partial'];
    }),
  );
}

async function findOrCreatePlace(ctx, trip, candidate, write, more) {
  const places = await ctx.trips.getPlaces(trip.id);
  const known = places.find(({ id }) => id === write.place_id);
  if (known) return known;
  // An earlier try may have created the place and stopped before noting its id. It is newer than the floor saved then, and goes by
  // what was sent then: the candidate may have changed since.
  const interrupted =
    write.place_id === null &&
    write.place_floor !== null &&
    places.find(
      ({ id, name, website }) =>
        id > write.place_floor && name === write.place_name && website === write.place_website,
    );
  if (interrupted) return interrupted;
  const { name, address, lat, lng } = candidate;
  const website = websiteOf(candidate.website);
  await save(ctx, candidate.id, {
    place_floor: Math.max(0, ...places.map(({ id }) => id)),
    place_name: name,
    place_website: website,
    place_id: null,
    accommodation_id: null,
    reservation_id: null,
    done_at: null,
  });
  return ctx.places.create(trip.id, { name, address, lat, lng, website, ...more });
}

async function addStay(ctx, trip, place, plan) {
  const { start_day_id, end_day_id, notes } = plan;
  const same = (await ctx.trips.getAccommodations(trip.id)).find(
    (stay) => stay.place_id === place.id && stay.start_day_id === start_day_id && stay.end_day_id === end_day_id,
  );
  return (
    same ??
    ctx.accommodations.create(trip.id, {
      place_id: place.id,
      start_day_id,
      end_day_id,
      notes,
      ...Object.fromEntries(STAY_TIMES.map((name) => [name, plan[name]])),
    })
  );
}

async function addToDay(ctx, trip, place, dayId, days) {
  const assigned = days.find(({ id }) => id === dayId).assignments.find((item) => item.place_id === place.id);
  return assigned ?? ctx.itinerary.assign(trip.id, dayId, place.id);
}

// The place is the candidate's own, so a booking that names it is the one an earlier try made.
async function addBooking(ctx, trip, place, candidate, booking) {
  const same = (await ctx.trips.getReservations(trip.id)).find((one) => one.place_id === place.id);
  return (
    same ??
    ctx.reservations.create(trip.id, {
      title: candidate.name,
      type: candidate.type,
      status: 'pending',
      location: candidate.address,
      url: websiteOf(candidate.website),
      place_id: place.id,
      ...booking,
    })
  );
}

// Adds a candidate to the trip. One request at a time per candidate; each step first looks for what an earlier try left behind.
async function writeToTrip(ctx, trip, user, candidate, plan) {
  const { stay } = bookingType(candidate.type);
  const { start_day_id: start, end_day_id: end, notes } = plan;
  const days = await ctx.trips.getDays(trip.id);
  const position = (id) => days.findIndex((day) => day.id === id);
  if (stay && !(position(start) >= 0 && position(end) > position(start)))
    fail(400, 'stay_days', 'Check-in and check-out days.');
  if (!stay && start !== null && position(start) < 0) fail(400, 'invalid', 'day');
  const times = bookingTimes(candidate, candidate, days[position(start)]?.date);
  const [from, to] = [times.reservation_time, times.reservation_end_time].map(partsOf);

  const token = randomUUID();
  const now = Date.now();
  const [
    ,
    { changes },
    {
      rows: [write],
    },
  ] = (
    await ctx.db.tx([
      {
        sql: 'INSERT INTO trip_writes (candidate_id) VALUES (?) ON CONFLICT (candidate_id) DO NOTHING',
        args: [candidate.id],
      },
      {
        sql: 'UPDATE trip_writes SET token = ?, locked_until = ? WHERE candidate_id = ? AND (locked_until IS NULL OR locked_until < ?)',
        args: [token, now + LOCK_MS, candidate.id, now],
      },
      {
        sql: `SELECT trip_writes.*, candidates.archived_at FROM trip_writes JOIN candidates ON candidates.id = candidate_id
          WHERE candidate_id = ?`,
        args: [candidate.id],
      },
    ])
  ).results;
  if (!changes) fail(409, 'writing', 'Another request is adding this candidate.');
  try {
    // Asked under the lock, so an archive that came in after the dialog opened still counts.
    if (write.archived_at) fail(409, 'archived', 'Restore the candidate first.');
    if ((await standing(ctx, trip, [write])).get(candidate.id) === 'done') return { already: true };
    const place = await findOrCreatePlace(ctx, trip, candidate, write, {
      notes,
      category_id: plan.category_id,
      ...(stay ? {} : { place_time: from.time, end_time: to.date === from.date ? to.time : null }),
    });
    await save(ctx, candidate.id, { place_id: place.id });
    const added = { accommodation_id: null, reservation_id: null };
    if (stay) added.accommodation_id = (await addStay(ctx, trip, place, plan)).id;
    else {
      const assignment = start === null ? null : await addToDay(ctx, trip, place, start, days);
      if (plan.book) {
        const booking = { ...times, notes, day_id: start, assignment_id: assignment?.id ?? null };
        added.reservation_id = (await addBooking(ctx, trip, place, candidate, booking)).id;
      }
    }
    await save(ctx, candidate.id, {
      ...added,
      day_id: start,
      done_at: new Date().toISOString(),
      done_by: user.id,
    });
    return { already: false };
  } finally {
    await unlock(ctx, candidate.id, token);
  }
}

module.exports = { standing, writeToTrip };
