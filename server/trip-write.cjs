'use strict';

const { fail } = require('./common.cjs');
const { update } = require('./store.cjs');
const { websiteOf } = require('../shared/values.cjs');
const { STAY_TIMES, bookingTimes, bookingType, momentsFit, partsOf } = require('../shared/booking-types.cjs');

// Longer than the host lets one request run, so a lock left by a crash frees itself and a live one is never taken over.
const LOCK_MS = 120_000;

// The answer is whether there was something to save it to: somebody may have deleted the candidate meanwhile.
async function save(ctx, candidateId, row) {
  const { sql, args } = update('trip_writes', candidateId, row, 'candidate_id');
  return !!(await ctx.db.exec(sql, ...args)).changes;
}

// When TREK was too busy for one of the steps, it may be too busy for this as well, and a lock left behind would block the next try.
async function unlock(ctx, candidateId, until) {
  for (const pause of [500, 1000, 2000, 0]) {
    try {
      return await ctx.db.exec(
        'UPDATE trip_writes SET locked_until = NULL WHERE candidate_id = ? AND locked_until = ?',
        candidateId,
        until,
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
  // From here on something is in the trip, so the rest follows, whatever becomes of the candidate.
  const noted = await save(ctx, candidate.id, {
    place_floor: Math.max(0, ...places.map(({ id }) => id)),
    place_name: name,
    place_website: website,
    place_id: null,
    accommodation_id: null,
    reservation_id: null,
    done_at: null,
  });
  if (!noted) fail(404, 'gone', 'candidate');
  return ctx.places.create(trip.id, { name, address, lat, lng, website, ...more });
}

// What Cairn sent to the trip in its tries so far: each stay and booking as it was sent, and the ids of the stops on its days. It is
// kept under `token`, a column the lock had until 2026-12-31, whose old contents are not JSON.
const sentBefore = ({ sent }) => ({ stays: [], bookings: [], stops: [], ...JSON.parse(sent ?? '{}') });

// Whether a row of the trip still reads exactly as it was sent. Only such a row may move: any other was changed since, or is not ours.
// A booking sent without a day gets one from TREK, by its date.
const isAsSent = (row, sent) =>
  !row.confirmation &&
  !row.confirmation_number &&
  Object.entries(sent).every(([name, value]) => (row[name] ?? null) === value || (name === 'day_id' && value === null));

// The same for a stop on a day, which has none of these until somebody fills them in.
const STOP_FIELDS = [
  ...['notes', 'assignment_time', 'assignment_end_time', 'end_day', 'stay_minutes', 'leg_transport_mode'],
  ...['incoming_leg_transport_mode', 'route_excluded', 'accommodation_id', 'tour_place_id', 'tour_stage_key'],
];
const isBareStop = (stop) => !stop.participants?.length && !STOP_FIELDS.some((name) => stop[name]);

// Leaves one stay or booking for these dates: the one that is there, the one an earlier try sent for other dates, or a new one.
async function put(ctx, trip, area, rows, fields, sent, isSameTime) {
  const isOwn = (row) => sent.some((earlier) => isAsSent(row, earlier));
  const known = rows.find((row) => isSameTime(row, fields)) ?? rows.find(isOwn);
  if (!known) return (await ctx[area].create(trip.id, fields)).id;
  if (isOwn(known) && !isAsSent(known, fields)) await ctx[area].update(trip.id, known.id, fields);
  return known.id;
}

const isSameStay = (one, other) => one.start_day_id === other.start_day_id && one.end_day_id === other.end_day_id;
const isSameDate = (one, other) => partsOf(one.reservation_time).date === partsOf(other.reservation_time).date;

async function addStay(ctx, trip, candidate, place, plan, sent) {
  const { start_day_id, end_day_id, notes } = plan;
  const times = Object.fromEntries(STAY_TIMES.map((name) => [name, plan[name]]));
  const stay = { place_id: place.id, start_day_id, end_day_id, notes, ...times };
  await save(ctx, candidate.id, { place_id: place.id, token: JSON.stringify({ stays: [...sent.stays, stay] }) });
  const there = (await ctx.trips.getAccommodations(trip.id)).filter((row) => row.place_id === place.id);
  const id = await put(ctx, trip, 'accommodations', there, stay, sent.stays, isSameStay);
  return { sent: { stays: [stay] }, ids: { accommodation_id: id }, kept: there.some((row) => row.id !== id) };
}

async function addVisit(ctx, trip, candidate, place, { days, day, booking }, sent) {
  await save(ctx, candidate.id, { place_id: place.id });
  const stops = days
    .flatMap(({ id, assignments }) => assignments.map((stop) => ({ ...stop, day_id: id })))
    .filter((stop) => stop.place_id === place.id);
  const known = stops.find((stop) => stop.day_id === day);
  const stop = day === null ? null : (known ?? (await ctx.itinerary.assign(trip.id, day, place.id)));
  const booked = booking && { ...booking, place_id: place.id, day_id: day, assignment_id: stop?.id ?? null };
  const added = stop && !known ? [stop.id] : [];
  await save(ctx, candidate.id, {
    token: JSON.stringify({ stops: [...sent.stops, ...added], bookings: [...sent.bookings, ...(booked ? [booked] : [])] }),
  });
  const bookings = await ctx.trips.getReservations(trip.id);
  const there = bookings.filter((row) => row.place_id === place.id);
  const id = booked && (await put(ctx, trip, 'reservations', there, booked, sent.bookings, isSameDate));
  let kept = there.some((row) => row.id !== id);
  // Last, so that the booking has left the stop. One that another booking is on stays as well.
  for (const old of stops.filter((one) => one.id !== stop?.id)) {
    const isOurs = sent.stops.includes(old.id) && isBareStop(old);
    if (isOurs && !bookings.some((row) => row.assignment_id === old.id && row.id !== id)) await ctx.itinerary.unassign(trip.id, old.id);
    else kept = true;
  }
  return {
    sent: { stops: [...sent.stops, ...added].filter((one) => one === stop?.id), bookings: booked ? [booked] : [] },
    ids: { reservation_id: id },
    kept,
  };
}

// Adds a candidate to the trip. One request at a time per candidate; each step first looks for what an earlier try left behind, and moves
// it to the dates of this one. `kept` says that the trip has more at this place, on other dates, which is not for Cairn to touch.
async function writeToTrip(ctx, trip, user, candidate, plan) {
  const { stay } = bookingType(candidate.type);
  const { start_day_id: start, end_day_id: end, notes } = plan;
  const days = await ctx.trips.getDays(trip.id);
  const position = (id) => days.findIndex((day) => day.id === id);
  if (stay && !(position(start) >= 0 && position(end) > position(start)))
    fail(400, 'stay_days', 'Check-in and check-out days.');
  if (!stay && start !== null && position(start) < 0) fail(400, 'invalid', 'day');
  const date = days[position(start)]?.date;
  if (!stay && !momentsFit(candidate, candidate, date)) fail(400, 'booking_times', 'The booking ends before it starts.');
  const times = bookingTimes(candidate, candidate, date);
  const [from, to] = [times.reservation_time, times.reservation_end_time].map(partsOf);

  const now = Date.now();
  const until = now + LOCK_MS;
  const [, { changes }, { rows: [write] }] = (
    await ctx.db.tx([
      {
        sql: 'INSERT INTO trip_writes (candidate_id) SELECT id FROM candidates WHERE id = ? ON CONFLICT (candidate_id) DO NOTHING',
        args: [candidate.id],
      },
      {
        sql: 'UPDATE trip_writes SET locked_until = ? WHERE candidate_id = ? AND (locked_until IS NULL OR locked_until < ?)',
        args: [until, candidate.id, now],
      },
      {
        sql: `SELECT trip_writes.*, CASE WHEN json_valid(token) THEN token END AS sent, candidates.archived_at
          FROM trip_writes JOIN candidates ON candidates.id = candidate_id WHERE candidate_id = ?`,
        args: [candidate.id],
      },
    ])
  ).results;
  if (!write) fail(404, 'gone', 'candidate');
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
    const booking = {
      title: candidate.name,
      type: candidate.type,
      status: 'pending',
      location: candidate.address,
      url: websiteOf(candidate.website),
      ...times,
      notes,
    };
    const { sent, ids, kept } = stay
      ? await addStay(ctx, trip, candidate, place, plan, sentBefore(write))
      : await addVisit(ctx, trip, candidate, place, { days, day: start, booking: plan.book ? booking : null }, sentBefore(write));
    await save(ctx, candidate.id, {
      ...{ accommodation_id: null, reservation_id: null, ...ids },
      token: JSON.stringify(sent),
      day_id: start,
      done_at: new Date().toISOString(),
      done_by: user.id,
    });
    return { already: false, kept };
  } finally {
    await unlock(ctx, candidate.id, until);
  }
}

module.exports = { standing, writeToTrip };
