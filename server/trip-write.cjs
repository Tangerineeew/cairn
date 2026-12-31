'use strict';

const { fail } = require('./common.cjs');
const { visible } = require('./access.cjs');
const { one, update } = require('./store.cjs');
const { matching, metres, gapsOf } = require('./same-place.cjs');
const { websiteOf } = require('../shared/values.cjs');
const { placeHours } = require('../shared/hours.cjs');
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

// Whether a candidate is the one its comparison was decided for, or one of them. A place that was only added does not count.
const isChosen = (write, inTrip) => inTrip.get(write.candidate_id) === 'done' && !!write.chosen;

const STARTED = `SELECT trip_writes.*, CASE WHEN json_valid(token) THEN token END AS sent, candidates.archived_at, filed_at, travelers
  FROM trip_writes JOIN candidates ON candidates.id = candidate_id JOIN comparisons ON comparisons.id = comparison_id
  WHERE candidate_id = ?`;

// What Cairn sent to the trip in its tries so far: each stay and booking as it was sent, with its id once that is known; the ids of the
// stops on its days, and the day and place of each it `tried` to add without learning its id; and the place it `made`. It is kept under
// `token`, a column the lock had until 2026-12-31, whose old contents are not JSON.
function ledger(ctx, candidateId, write) {
  const told = { stays: [], bookings: [], stops: [], tried: [], ...JSON.parse(write?.sent ?? '{}') };
  // Before there was a choice, the place of a candidate was always one that Cairn had made.
  if (write && write.place_floor !== null) told.made ??= write.place_id;
  return {
    told,
    note(part, row = {}) {
      Object.assign(told, part);
      return save(ctx, candidateId, { ...row, token: JSON.stringify(told) });
    },
  };
}

// The place an earlier try made, if it is still there. It may have stopped before noting the id. That place is newer than the floor saved
// then, and goes by what was sent then: the candidate may have changed since.
const madeBefore = (places, write, { made }) =>
  places.find(({ id }) => id === made) ??
  (write && write.place_id === null && write.place_floor !== null
    ? places.find(({ id, name, website }) => id > write.place_floor && name === write.place_name && website === write.place_website)
    : undefined);

// What can be linked instead of adding a new place: those of the trip that may be the same one, and always the one linked last time.
// `made` is the name of the one that an earlier try made, which stands for the new one. `chosen` is linked to start with.
async function placesFor(ctx, trip, candidate) {
  const [places, write] = await Promise.all([ctx.trips.getPlaces(trip.id), one(ctx, STARTED, candidate.id)]);
  const made = madeBefore(places, write, ledger(ctx, candidate.id, write).told);
  const others = places.filter((place) => place !== made);
  const found = matching(candidate, others, candidate.type);
  const last = others.find(({ id }) => id === write?.place_id);
  if (last && !found.some(({ place }) => place === last)) found.unshift({ place: last, distance: metres(candidate, last) });
  return {
    places: found.map(({ place, distance }) => ({
      ...{ id: place.id, name: place.name, address: place.address || null, distance },
      mapped: !gapsOf(place).includes('lat'),
    })),
    made: made?.name ?? null,
    chosen: last?.id ?? (made || !found[0]?.same ? null : found[0].place.id),
  };
}

async function placeToUse(ctx, trip, candidate, write, wanted, sent, more) {
  const places = await ctx.trips.getPlaces(trip.id);
  const made = madeBefore(places, write, sent.told);
  const known = wanted === null ? made : places.find(({ id }) => id === wanted);
  if (!known && wanted !== null) fail(409, 'place_gone', 'The place is no longer in the trip.');
  const { name, address, lat, lng } = candidate;
  const website = websiteOf(candidate.website);
  const from = known
    ? { place_floor: null, place_name: null, place_website: null, place_id: known.id }
    : { place_floor: Math.max(0, ...places.map(({ id }) => id)), place_name: name, place_website: website, place_id: null };
  // From here on something is in the trip, so the rest follows, whatever becomes of the candidate.
  const noted = await sent.note({ made: made?.id }, { ...from, accommodation_id: null, reservation_id: null, done_at: null });
  if (!noted) fail(404, 'gone', 'candidate');
  if (known) return { place: known, made };
  const place = await ctx.places.create(trip.id, { name, address, lat, lng, website, ...more });
  await sent.note({ made: place.id }, { place_id: place.id });
  return { place, made: place };
}

// Writes into somebody's own place what it has nothing in. TREK cannot do that only if it is still so, so it is read again right before.
async function fillIn(ctx, trip, placeId, offered) {
  const place = (await ctx.trips.getPlaces(trip.id)).find(({ id }) => id === placeId);
  if (!place) fail(409, 'place_gone', 'The place is no longer in the trip.');
  const more = Object.fromEntries(gapsOf(place).flatMap((name) => (offered[name] ?? null) === null ? [] : [[name, offered[name]]]));
  if (Object.keys(more).length) await ctx.places.update(trip.id, placeId, more);
}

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

const mayBeOurs = (row, earlier) => earlier.some((entry) => entry.id === row.id || isAsSent(row, entry));
// Whether there is more than the one with this id that an earlier try may have left. At somebody's own place, what they have is no news.
const hasMore = (rows, id, made, earlier) =>
  rows.some((row) => row.id !== id && ((made && row.place_id === made.id) || mayBeOurs(row, earlier)));

// Leaves one stay or booking for these dates: the one that is there, the one an earlier try sent for other dates or another place, or a new
// one. `rows` are all of the trip, of which `isThere` tells those at this place.
async function put(ctx, trip, { area, list, rows, fields, isThere, isSameTime }, made, sent) {
  const earlier = sent.told[list];
  // Without its id, one at somebody's own place may as well be theirs, however much it reads like ours.
  const isOwn = (row) => earlier.some((entry) => (entry.id || row.place_id === made?.id) && isAsSent(row, entry));
  const known = rows.find((row) => isThere(row) && isSameTime(row, fields)) ?? rows.find(isOwn);
  const own = !known || isOwn(known);
  const isNew = own || mayBeOurs(known, earlier);
  const entry = { ...fields, ...(known && { id: known.id }) };
  if (own && !(known && isAsSent(known, fields))) {
    await sent.note({ [list]: [...earlier, entry] });
    if (known) await ctx[area].update(trip.id, known.id, fields);
    else entry.id = (await ctx[area].create(trip.id, fields)).id;
    await sent.note({ [list]: [...earlier, entry] });
  }
  return { id: known?.id ?? entry.id, entries: own ? [entry] : [], booking: isNew ? 'new' : 'there' };
}

const isSameStay = (one, other) => one.start_day_id === other.start_day_id && one.end_day_id === other.end_day_id;
const isSameDate = (one, other) => partsOf(one.reservation_time).date === partsOf(other.reservation_time).date;

async function addStay(ctx, trip, { place, made }, plan, sent) {
  const { start, end, notes, times } = plan;
  const { stays } = sent.told;
  const rows = await ctx.trips.getAccommodations(trip.id);
  const { id, entries, booking } = await put(ctx, trip, {
    ...{ area: 'accommodations', list: 'stays', rows },
    fields: { place_id: place.id, start_day_id: start, end_day_id: end, notes, ...times },
    isThere: (row) => row.place_id === place.id,
    isSameTime: isSameStay,
  }, made, sent);
  return { sent: { stays: entries }, ids: { accommodation_id: id }, kept: hasMore(rows, id, made, stays), booking };
}

async function addVisit(ctx, trip, { place, made }, { days, day, booking }, sent) {
  const { stops: ours, tried, bookings: earlier } = sent.told;
  const stops = days.flatMap(({ id, assignments }) => assignments.map((stop) => ({ ...stop, day_id: id })));
  const here = stops.filter((stop) => stop.place_id === place.id);
  const known = here.find((stop) => stop.day_id === day);
  const isUnsure = (one) => tried.some(([on, at]) => on === one.day_id && at === one.place_id);
  let stop = known ?? null;
  if (!known && day !== null) {
    await sent.note({ tried: [...tried, [day, place.id]] });
    stop = await ctx.itinerary.assign(trip.id, day, place.id);
    await sent.note({ stops: [...ours, stop.id], tried });
  }
  const bookings = await ctx.trips.getReservations(trip.id);
  const booked =
    booking &&
    (await put(ctx, trip, {
      ...{ area: 'reservations', list: 'bookings', rows: bookings },
      fields: { ...booking, place_id: place.id, day_id: day, assignment_id: stop?.id ?? null },
      // In TREK a booking may be on a stop without naming its place.
      isThere: (row) => row.place_id === place.id || here.some(({ id }) => id === row.assignment_id),
      isSameTime: isSameDate,
    }, made, sent));
  let kept = hasMore(bookings, booked?.id, made, earlier);
  // Last, so that the booking has left the stop. One that another booking is on stays as well.
  for (const old of stops.filter((one) => one.id !== stop?.id)) {
    const isOurs = ours.includes(old.id);
    if (isOurs && isBareStop(old) && !bookings.some((row) => row.assignment_id === old.id && row.id !== booked?.id))
      await ctx.itinerary.unassign(trip.id, old.id);
    else if (isOurs || old.place_id === made?.id || isUnsure(old)) kept = true;
  }
  return {
    sent: {
      stops: sent.told.stops.filter((id) => id === stop?.id),
      tried: known && isUnsure(known) ? [[known.day_id, known.place_id]] : [],
      bookings: booked?.entries ?? [],
    },
    ids: { reservation_id: booked?.id ?? null },
    kept,
    booking: booked?.booking ?? null,
  };
}

// The days of the trip that a candidate goes on, by its own date or else those of its comparison, and whether a booking would lack one. Of
// several days nobody said which one it is, so only a booking, which lasts from the first to the last, is put on the first.
function daysFor(candidate, days, book) {
  const { date_from: from, date_to: to, type } = candidate;
  const on = (date) => days.find((day) => day.date && day.date === date)?.id ?? null;
  if (bookingType(type).stay) {
    const [start, end] = [on(from), on(to)];
    return book ? { start, end, undated: !isStay(days, start, end) } : { start: null, end: null };
  }
  const own = partsOf(candidate.reservation_time).date;
  const first = own ?? from ?? to;
  const known = book || own || !from || !to || from === to;
  return { start: known ? on(first) : null, end: null, undated: !first };
}
const placeOf = (days, id) => days.findIndex((day) => day.id === id);
const isStay = (days, start, end) => placeOf(days, start) >= 0 && placeOf(days, end) > placeOf(days, start);

// Adds a candidate to the trip. In an archived comparison nothing is chosen any more: `choose` is off, and it becomes a place without a
// day, a time or a booking. TREK has no stay without a booking, so with the place only, an accommodation gets neither.
// One request at a time per candidate; each step first looks for what an earlier try left behind, and moves it to the dates and the place
// of this one. `kept` says that the trip has more that may be from an earlier try, and `left` that the place one made is there without
// being used: neither is for Cairn to touch. `booking` is whether the stay or booking is `new` or was `there`.
async function writeToTrip(ctx, trip, user, candidate, plan) {
  const { stay, hours } = bookingType(candidate.type);
  const { choose, book, notes } = plan;
  // Those of the place, unless the booking has some of its own.
  const bookingNotes = plan.booking_notes ?? notes;
  const days = await ctx.trips.getDays(trip.id);

  const now = Date.now();
  const until = now + LOCK_MS;
  const [, { changes }, { rows: [write] }] = (
    await ctx.db.tx([
      {
        sql: `INSERT INTO trip_writes (candidate_id, chosen) SELECT id, 0 FROM candidates WHERE id = ?
          ON CONFLICT (candidate_id) DO NOTHING`,
        args: [candidate.id],
      },
      {
        sql: 'UPDATE trip_writes SET locked_until = ? WHERE candidate_id = ? AND (locked_until IS NULL OR locked_until < ?)',
        args: [until, candidate.id, now],
      },
      {
        sql: STARTED,
        args: [candidate.id],
      },
    ])
  ).results;
  if (!write) fail(404, 'gone', 'candidate');
  if (!changes) fail(409, 'writing', 'Another request is adding this candidate.');
  try {
    // Asked under the lock, so what came in after the dialog opened still counts: other travelers, or an archive.
    if (!(await visible(ctx, trip, user, [write])).length) fail(404, 'gone', 'candidate');
    if (write.archived_at) fail(409, 'archived', 'Restore the candidate first.');
    if ((write.filed_at && choose) || (!choose && (book || plan.start_day_id || plan.end_day_id)))
      fail(409, 'filed', 'An archived comparison only gives places.');
    const inTrip = await standing(ctx, trip, [write]);
    if (choose ? isChosen(write, inTrip) : inTrip.get(candidate.id) !== 'none') return { already: true };
    const own = choose ? daysFor(candidate, days, book) : { start: null, end: null };
    const [start, end] = [plan.start_day_id ?? own.start, plan.end_day_id ?? own.end];
    const lasts = stay && book;
    if (lasts && !isStay(days, start, end)) fail(400, 'stay_days', 'Check-in and check-out days.');
    if (start !== null && placeOf(days, start) < 0) fail(400, 'invalid', 'day');
    const date = days[placeOf(days, start)]?.date;
    if (book && !stay && !momentsFit(candidate, candidate, date)) fail(400, 'booking_times', 'The booking ends before it starts.');
    const times = bookingTimes(candidate, candidate, date);
    const [from, to] = [times.reservation_time, times.reservation_end_time].map(partsOf);
    const sofar = ledger(ctx, candidate.id, write);
    const more = {
      phone: candidate.phone,
      email: candidate.email,
      notes,
      category_id: plan.category_id,
      ...(hours && candidate.opening_hours && { opening_hours: placeHours(JSON.parse(candidate.opening_hours)) }),
    };
    const website = websiteOf(candidate.website);
    const at = await placeToUse(ctx, trip, candidate, write, plan.place_id, sofar, {
      ...more,
      ...(stay || !choose ? {} : { place_time: from.time, end_time: to.date === from.date ? to.time : null }),
    });
    const booking = {
      title: candidate.name,
      type: candidate.type,
      status: 'pending',
      location: candidate.address,
      url: website,
      ...times,
      notes: bookingNotes,
    };
    const { stays } = sofar.told;
    const clock = Object.fromEntries(STAY_TIMES.map((name) => [name, candidate[name]]));
    const { sent, ids, kept, booking: booked } = lasts
      ? await addStay(ctx, trip, at, { start, end, notes: bookingNotes, times: clock }, sofar)
      : await addVisit(ctx, trip, at, { days, day: start, booking: book ? booking : null }, sofar);
    const { place, made } = at;
    // The stay of an earlier try, with the booking it has in TREK.
    const slept = stay && !lasts && hasMore(await ctx.trips.getAccommodations(trip.id), undefined, made, stays);
    const { address, lat, lng } = candidate;
    if (place !== made) await fillIn(ctx, trip, place.id, { address, lat, lng, website, ...more });
    await save(ctx, candidate.id, {
      ...{ accommodation_id: null, reservation_id: null, ...ids },
      token: JSON.stringify({ ...sent, made: made?.id }),
      day_id: start,
      done_at: new Date().toISOString(),
      done_by: user.id,
      ...(choose && { chosen: 1 }),
    });
    return { already: false, kept: kept || slept, left: !!made && place !== made, booking: booked };
  } finally {
    await unlock(ctx, candidate.id, until);
  }
}

module.exports = { standing, isChosen, placesFor, daysFor, writeToTrip };
