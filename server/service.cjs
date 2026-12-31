'use strict';

const { randomUUID } = require('node:crypto');
const { Problem, fail, valid, maybe, now } = require('./common.cjs');
const { openTrip, visible, comparisonOf, candidateOf, showsEdit, requireEdit, canBook, roster, refused } = require('./access.cjs');
const { one, idsIn, isFor, insert, insertInto, update, removeCandidates, removeComparisons } = require('./store.cjs');
const { platformOf, readLink } = require('./links.cjs');
const { searchPlaces } = require('./places.cjs');
const { thumbs, picture, addPicture, addPart, savePictures } = require('./pictures.cjs');
const { standing, isChosen, placesFor, daysFor, writeToTrip } = require('./trip-write.cjs');
const { startWith, changeOf } = require('./travelers.cjs');
const {
  TYPES,
  SELECTABLE,
  RANKED,
  LENGTHS,
  OPTIONS,
  SORTS,
  string,
  finite,
  whole,
  isDate,
  isHttp,
  checkPhone,
  checkEmail,
  checkValue,
  carried,
} = require('../shared/values.cjs');
const {
  BOOKING_TIMES,
  STAY_TIMES,
  bookingType,
  datesFit,
  isClock,
  keptLabel,
  momentOf,
  momentsFit,
  partsOf,
} = require('../shared/booking-types.cjs');
const { AUTO, isLine, settled } = require('../shared/lines.cjs');
const { checkWeek } = require('../shared/hours.cjs');

const MAX = { comparisons: 50, candidates: 40, criteria: 40 };

const currencyOf = (trip) => trip.currency || 'EUR';
const clock = (value) => (isClock(value) ? value : undefined);
const moment = (value) => {
  const { date, time } = partsOf(value);
  return (date || time) && (!date || isDate(date)) && (!time || isClock(time)) ? momentOf(date, time) : undefined;
};

const criterionRow = (row) => ({ ...row, options: JSON.parse(row.options), colors: JSON.parse(row.colors) });
const criteriaOf = async (ctx, comparisonId) =>
  (await ctx.db.query('SELECT * FROM criteria WHERE comparison_id = ? ORDER BY position', comparisonId)).map(
    criterionRow,
  );

function criterionFields(input) {
  const type = TYPES.includes(input?.type) ? input.type : fail(400, 'invalid', 'criterion type');
  const listed = SELECTABLE.includes(type) && Array.isArray(input.options) ? input.options : [];
  const options = [...new Set(listed.map((option) => valid(string(option, LENGTHS.option), 'option')))];
  if (options.length > OPTIONS.max) fail(400, 'invalid', 'options');
  const colors = options.map(
    (option, index) => whole(input.colors?.[listed.indexOf(option)], 0, OPTIONS.colours - 1) ?? index % OPTIONS.colours,
  );
  return {
    label: valid(string(input.label, LENGTHS.label), 'label'),
    type,
    options: JSON.stringify(options),
    colors: JSON.stringify(colors),
    better:
      ['low', 'high'].includes(input.better) && RANKED.includes(type)
        ? input.better
        : null,
    basis: type === 'money' ? (input.basis === 'person' ? 'person' : 'total') : null,
    unit: type === 'number' ? maybe(input.unit, (unit) => string(unit, LENGTHS.unit), 'unit') : null,
  };
}

const lineOf = ({ line = AUTO }) => (isLine(line) ? line : fail(400, 'invalid', 'line'));
const inLines = (criteria) => settled(criteria, ({ id }) => id);

// Everything the tab shows, in as few host calls as possible: TREK allows a plugin 20 a second, shared by everyone using it.
async function state({ ctx, trip, user, input }) {
  // The first picture of a candidate, which is its cover.
  const cover =
    '(SELECT id FROM images WHERE candidate_id = candidates.id AND ready = 1 ORDER BY position, created_at, id LIMIT 1) AS cover';
  const hanging = (of) => `SELECT ${of} JOIN comparisons ON comparisons.id = comparison_id WHERE trip_id = ? ORDER BY candidates.position`;
  const [{ results }, members, edit] = await Promise.all([
    ctx.db.tx(
      [
        'SELECT * FROM comparisons WHERE trip_id = ? ORDER BY created_at, id',
        hanging(`candidates.id, comparison_id, name, archived_at, ${cover} FROM candidates`),
        hanging('trip_writes.* FROM trip_writes JOIN candidates ON candidates.id = candidate_id'),
      ].map((sql) => ({ sql, args: [trip.id] })),
    ),
    roster(ctx, trip),
    showsEdit(ctx, trip, user),
  ]);
  const [all, candidates, writes] = results.map(({ rows }) => rows);
  const comparisons = await visible(ctx, trip, user, all);
  const inTrip = await standing(ctx, trip, writes);
  const chosen = new Map(writes.filter((write) => isChosen(write, inTrip)).map((write) => [write.candidate_id, write.done_at]));
  const placed = new Map(writes.map((write) => [write.candidate_id, write.place_id]));
  // One that is archived only opens when it is asked for.
  const open = comparisons.find(({ id }) => id === input.id) ?? comparisons.findLast(({ filed_at: at }) => !at);
  return {
    me: user.id,
    can_edit: edit,
    members,
    trip: {
      title: trip.title ?? '',
      start: trip.start_date ?? null,
      end: trip.end_date ?? null,
      currency: currencyOf(trip),
    },
    comparisons: comparisons.map((comparison) => {
      const { id, title, type, date_from, date_to, filed_at, filed_by } = comparison;
      const own = candidates.filter(({ comparison_id: of }) => of === id);
      const pictured = own.filter((one) => one.cover && !one.archived_at);
      return {
        ...{ id, title, type, date_from, date_to, filed_at, filed_by },
        travelers: idsIn(comparison),
        // What it is found by.
        candidates: own.map(({ name }) => name),
        // The one that was chosen stands for all of them, or else the first that has a picture.
        cover: (pictured.find((one) => chosen.has(one.id)) ?? pictured[0])?.cover ?? null,
      };
    }),
    comparison: open ? await details(ctx, open, { user, inTrip, chosen, placed }) : null,
  };
}

async function details(ctx, comparison, { user, inTrip, chosen, placed }) {
  const of = (table) =>
    `SELECT ${table}.* FROM ${table} JOIN candidates ON candidates.id = ${table}.candidate_id WHERE candidates.comparison_id = ?`;
  const [criteria, candidates, pictures, cells, opinions, placings, sorts] = (
    await ctx.db.tx(
      [
        'SELECT * FROM criteria WHERE comparison_id = ? ORDER BY position',
        'SELECT * FROM candidates WHERE comparison_id = ? ORDER BY position',
        `SELECT images.id, candidate_id, label, width, height FROM images JOIN candidates ON candidates.id = candidate_id
          WHERE comparison_id = ? AND ready = 1 ORDER BY images.position, images.created_at, images.id`,
        of('cells'),
        of('opinions'),
      ]
        .map((sql) => ({ sql, args: [comparison.id] }))
        // Of nobody but whoever asks.
        .concat(
          [
            `${of('placings')} AND user_id = ? ORDER BY placings.position`,
            'SELECT * FROM sorts WHERE comparison_id = ? AND user_id = ?',
          ].map(
            (sql) => ({ sql, args: [comparison.id, user.id] }),
          ),
        ),
    )
  ).results.map(({ rows }) => rows);
  const byCandidate = (rows, id) => rows.filter((row) => row.candidate_id === id);
  return {
    ...comparison,
    travelers: idsIn(comparison),
    sort: sorts[0] ? { by: sorts[0].sorted_by, down: !!sorts[0].down, ids: placings.map(({ candidate_id: id }) => id) } : null,
    criteria: criteria.map(criterionRow),
    candidates: candidates.map((candidate) => ({
      ...candidate,
      opening_hours: JSON.parse(candidate.opening_hours),
      in_trip: inTrip.get(candidate.id) ?? 'none',
      chosen: chosen.has(candidate.id),
      added_at: chosen.get(candidate.id) ?? null,
      place_id: inTrip.get(candidate.id) === 'done' ? placed.get(candidate.id) : null,
      // The first one is the cover.
      pictures: byCandidate(pictures, candidate.id).map(({ candidate_id: _, label, ...one }) => ({
        ...one,
        label: label && keptLabel(label),
      })),
      values: Object.fromEntries(
        byCandidate(cells, candidate.id).map((cell) => [cell.criterion_id, JSON.parse(cell.value)]),
      ),
      opinions: byCandidate(opinions, candidate.id).map(({ user_id, score, comment }) => ({
        user_id,
        score,
        comment,
      })),
    })),
  };
}

async function saveComparison({ ctx, trip, user, input }) {
  const type = valid(bookingType(input.type), 'type');
  const from = maybe(input.date_from, (date) => (isDate(date) ? date : undefined), 'date_from');
  const asked = (name, check) => (type.asks.includes(name) ? maybe(input[name], check, name) : null);
  const fields = {
    title: valid(string(input.title, LENGTHS.title), 'title'),
    type: type.id,
    date_from: from,
    date_to: asked('date_to', (date) => (isDate(date) && datesFit(type, from, date) ? date : undefined)),
    guests: asked('guests', (count) => whole(count, 1, 99)),
    rooms: asked('rooms', (count) => whole(count, 1, 99)),
  };
  if (input.id) {
    const { id } = await comparisonOf(ctx, trip, user, input.id);
    const travelers = 'travelers' in input ? await changeOf(ctx, trip, id, input) : null;
    // As many as go, unless another number was typed: somebody else may have changed who goes meanwhile.
    if (travelers && fields.guests === travelers.asked) fields.guests = travelers.count;
    const { results } = await ctx.db.tx([
      update('comparisons', id, fields),
      ...(travelers ? [travelers.op] : []),
      ...(await criteriaOps(ctx, id, input)),
    ]);
    if (!results[0].changes) fail(404, 'gone', 'comparison');
    return { id };
  }
  const { count } = await one(ctx, 'SELECT COUNT(*) AS count FROM comparisons WHERE trip_id = ?', trip.id);
  const criteria = Array.isArray(input.criteria) ? input.criteria : [];
  if (count >= MAX.comparisons) fail(400, 'too_many_comparisons', 'comparisons');
  if (criteria.length > MAX.criteria) fail(400, 'too_many', 'criteria');
  const travelers = await startWith(ctx, trip, user, input.travelers ?? null);
  const id = randomUUID();
  await ctx.db.tx([
    insert('comparisons', { id, trip_id: trip.id, ...fields, travelers, created_by: user.id, created_at: now() }),
    ...inLines(criteria.map((criterion) => ({ id: randomUUID(), ...criterionFields(criterion), line: lineOf(criterion) }))).map(
      (criterion, position) => insert('criteria', { comparison_id: id, ...criterion, position }),
    ),
  ]);
  return { id };
}

async function deleteComparison({ ctx, trip, user, input }) {
  const { id } = await comparisonOf(ctx, trip, user, input.id);
  await ctx.db.tx(removeComparisons('id = ?', id));
  return { id };
}

// The answer says how it stands now. Whoever archived it first stays on record.
async function fileComparison({ ctx, trip, user, input }, where, filing) {
  const { id } = await comparisonOf(ctx, trip, user, input.id);
  const { sql, args } = update('comparisons', id, filing);
  const { results } = await ctx.db.tx([
    { sql: `${sql} AND filed_at IS ${where}`, args },
    { sql: 'SELECT id, filed_at, filed_by FROM comparisons WHERE id = ?', args: [id] },
  ]);
  return results[1].rows[0] ?? fail(404, 'gone', 'comparison');
}
const archiveComparison = (request) => fileComparison(request, 'NULL', { filed_at: now(), filed_by: request.user.id });
const restoreComparison = (request) => fileComparison(request, 'NOT NULL', { filed_at: null, filed_by: null });

// How one member looks at a comparison, which nobody else sees. `ids` is their own order, and without one the last they made stays.
async function saveSort({ ctx, trip, user, input }) {
  const { id } = await comparisonOf(ctx, trip, user, input.comparison_id);
  const by = SORTS.includes(input.by) ? input.by : fail(400, 'invalid', 'sort');
  const ids = input.ids ?? [];
  if (!Array.isArray(ids) || ids.length > MAX.candidates || new Set(ids).size < ids.length) fail(400, 'invalid', 'ids');
  const { sql, args } = insertInto('comparisons', id, 'sorts', {
    comparison_id: id,
    user_id: user.id,
    sorted_by: by,
    down: input.down === true ? 1 : 0,
  });
  await ctx.db.tx([
    { sql: `${sql} ON CONFLICT (comparison_id, user_id) DO UPDATE SET sorted_by = excluded.sorted_by, down = excluded.down`, args },
    ...(ids.length
      ? [
          {
            sql: 'DELETE FROM placings WHERE user_id = ? AND candidate_id IN (SELECT id FROM candidates WHERE comparison_id = ?)',
            args: [user.id, id],
          },
          {
            sql: `INSERT INTO placings (candidate_id, user_id, position) SELECT candidates.id, ?, key FROM json_each(?)
              JOIN candidates ON candidates.id = value WHERE comparison_id = ?`,
            args: [user.id, JSON.stringify(ids), id],
          },
        ]
      : []),
  ]);
  return { id };
}

const marks = (list) => list.map(() => '?').join();

// `criteria` is the list as it stands in the form: a new one without an id, one that changed with all its fields, and any other as its id
// alone, with its `line` where only that changed. What was taken out is in `removed`; what somebody else added meanwhile goes behind, and
// what they deleted stays deleted.
// `renamed` has the options that got another name, as pairs, and candidates follow them. What no longer fits is only cleared for the
// candidates in `clears`, those the form has named; for any other the change is refused.
async function criteriaOps(ctx, comparisonId, { criteria = [], removed = [] }) {
  if (!Array.isArray(criteria) || !Array.isArray(removed)) fail(400, 'invalid', 'criteria');
  if (!criteria.length && !removed.length) return [];
  const stored = await criteriaOf(ctx, comparisonId);
  const kept = new Map(stored.filter(({ id }) => !removed.includes(id)).map((criterion) => [criterion.id, criterion]));
  const listed = criteria.filter(({ id }) => !id || kept.has(id));
  const named = new Set(listed.map(({ id }) => id));
  const behind = [...kept.values()].filter(({ id }) => !named.has(id));
  if (listed.length + behind.length > MAX.criteria) fail(400, 'too_many', 'criteria');
  const gone = stored.filter(({ id }) => removed.includes(id));
  const changed = inLines(
    [...listed, ...behind.map(({ id }) => ({ id }))].map(({ id: known, line = kept.get(known)?.line, ...input }) => ({
      id: known || randomUUID(),
      known: !!known,
      line: lineOf({ line }),
      input: !known || Object.keys(input).length ? input : null,
    })),
  );
  // Whether what candidates have there may no longer fit.
  const refits = ({ id, known, input }) => known && input && (SELECTABLE.includes(input.type) || input.type !== kept.get(id).type);
  const cells = changed.some(refits)
    ? await ctx.db.query('SELECT cells.* FROM cells JOIN criteria ON criteria.id = criterion_id WHERE comparison_id = ?', comparisonId)
    : [];
  // What each change of a criterion clears, as pairs with the candidate.
  const lost = [];
  const ops = changed.flatMap(({ id, known, input, line }, position) => {
    const fields = { ...(input && criterionFields(input)), line, position };
    if (!known) return [insertInto('comparisons', comparisonId, 'criteria', { id, comparison_id: comparisonId, ...fields })];
    if (!refits({ id, known, input })) return [update('criteria', id, fields)];
    const own = cells.filter((cell) => cell.criterion_id === id);
    return [...refit(id, criterionRow(fields), own, input, lost), update('criteria', id, fields)];
  });
  // Few statements, however many criteria: TREK takes 100 at once.
  return [
    ...(gone.length
      ? ['cells WHERE criterion_id', 'criteria WHERE id'].map((where) => ({
          sql: `DELETE FROM ${where} IN (${marks(gone)})`,
          args: gone.map(({ id }) => id),
        }))
      : []),
    ...(lost.length
      ? [{
          sql: `DELETE FROM cells WHERE (criterion_id, candidate_id) IN
            (SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?))`,
          args: [JSON.stringify(lost)],
        }]
      : []),
    ...ops,
  ];
}

function refit(id, criterion, cells, { renamed = [], clears = [] }, lost) {
  if (!Array.isArray(renamed) || !renamed.every(Array.isArray) || !Array.isArray(clears)) fail(400, 'invalid', 'options');
  const names = new Map(renamed);
  const now = cells.map((cell) => ({ ...cell, ...carried(criterion, JSON.parse(cell.value), names), was: cell.value }));
  if (now.some(({ whole: fits, candidate_id: of }) => !fits && !clears.includes(of))) fail(400, 'option_used', 'options');
  lost.push(...now.filter(({ value }) => value === undefined).map((cell) => [id, cell.candidate_id]));
  // By what it was: candidates often have the same.
  const changed = [
    ...new Map(now.filter(({ value }) => value !== undefined).map(({ was, value }) => [was, JSON.stringify(value)])),
  ].filter(([was, value]) => was !== value);
  if (!changed.length) return [];
  // All in one statement, so two options can trade their names.
  return [{
    sql: `UPDATE cells SET value = CASE value ${changed.map(() => 'WHEN ? THEN ?').join(' ')} END
      WHERE criterion_id = ? AND value IN (${marks(changed)})`,
    args: [...changed.flat(), id, ...changed.map(([was]) => was)],
  }];
}

// The options somebody typed while filling in a candidate, which its criterion does not have yet.
function newOptions({ type, options }, raw) {
  if (!SELECTABLE.includes(type) || raw === null) return [];
  const added = [...new Set([raw].flat())].filter((option) => !options.includes(option));
  if (options.length + added.length > OPTIONS.max) fail(400, 'too_many', 'options');
  return added.map((option) => (string(option, LENGTHS.option) === option ? option : fail(400, 'invalid', 'option')));
}
// By what the criterion has by then, as somebody else may be adding theirs.
const addOptions = ({ id, type }, candidateId, added) => {
  const fresh = 'FROM json_each(?) WHERE value NOT IN (SELECT value FROM json_each(options))';
  const joined = (column, value) =>
    `${column} = (SELECT json_group_array(value) FROM (SELECT value FROM json_each(${column}) UNION ALL SELECT ${value} ${fresh}))`;
  return {
    sql: `UPDATE criteria SET ${joined('options', 'value')},
      ${joined('colors', `(json_array_length(options) + ROW_NUMBER() OVER (ORDER BY key) - 1) % ${OPTIONS.colours}`)}
      WHERE id = ? AND type = ? AND EXISTS (SELECT 1 FROM candidates WHERE id = ?)`,
    args: [JSON.stringify(added), JSON.stringify(added), id, type, candidateId],
  };
};

// Only the fields that were sent change, so two people editing different parts do not undo each other. `unsaved` has the criteria whose
// values were not written, as somebody deleted them or changed their type.
async function saveCandidate({ ctx, trip, user, input }) {
  const existing = input.id ? await candidateOf(ctx, trip, user, input.id) : null;
  const comparison = existing ? null : await comparisonOf(ctx, trip, user, input.comparison_id);
  const comparisonId = existing?.comparison_id ?? comparison.id;
  const id = existing?.id ?? randomUUID();
  const fields = {};
  const take = (name, check) => {
    if (name in input) fields[name] = maybe(input[name], check, name);
  };
  if (!existing || 'name' in input) fields.name = valid(string(input.name, LENGTHS.name), 'name');
  take('website', (link) => (string(link, LENGTHS.url) && isHttp(link) ? link.trim() : undefined));
  if ('website' in fields) fields.site = fields.website && platformOf(fields.website).site.slice(0, LENGTHS.source);
  take('address', (address) => string(address, LENGTHS.address));
  take('phone', checkPhone);
  take('email', checkEmail);
  take('notes', (notes) => string(notes, LENGTHS.notes));
  for (const name of STAY_TIMES) take(name, clock);
  for (const name of BOOKING_TIMES) take(name, moment);
  take('opening_hours', checkWeek);
  if (fields.opening_hours) fields.opening_hours = JSON.stringify(fields.opening_hours);
  const timed = BOOKING_TIMES.some((name) => name in input);
  if (timed && !momentsFit({ ...existing, ...fields }, existing ?? comparison)) fail(400, 'invalid', 'reservation_end_time');
  take('lat', (lat) => finite(lat, -90, 90));
  take('lng', (lng) => finite(lng, -180, 180));
  if (((fields.lat ?? null) === null) !== ((fields.lng ?? null) === null)) fail(400, 'invalid', 'coordinates');
  // The id as well, so that there is always something to write and it shows whether the candidate is still there.
  let own = update('candidates', id, { id, ...fields });
  if (!existing) {
    const { count, last } = await one(
      ctx,
      'SELECT COUNT(*) AS count, MAX(position) AS last FROM candidates WHERE comparison_id = ?',
      comparisonId,
    );
    if (count >= MAX.candidates) fail(400, 'too_many', 'candidates');
    own = insertInto('comparisons', comparisonId, 'candidates', {
      id,
      comparison_id: comparisonId,
      ...fields,
      position: (last ?? -1) + 1,
      created_by: user.id,
      created_at: now(),
    });
  }
  const values = input.values ?? {};
  const cells = await cellOps(ctx, comparisonId, id, values);
  const { results: [written, ...others] } = await ctx.db.tx([own, ...cells.map(({ op }) => op)]);
  if (!written.changes) fail(404, 'gone', 'candidate');
  const saved = cells.filter((_, index) => others[index].changes).map(({ criterion }) => criterion);
  return { id, unsaved: Object.keys(values).filter((criterion) => values[criterion] !== null && !saved.includes(criterion)) };
}

// Each with the criterion it is for. One that is gone has none.
async function cellOps(ctx, comparisonId, candidateId, values) {
  if (!Object.keys(values).length) return [];
  const criteria = new Map((await criteriaOf(ctx, comparisonId)).map((criterion) => [criterion.id, criterion]));
  const stored = new Map(
    (await ctx.db.query('SELECT * FROM cells WHERE candidate_id = ?', candidateId)).map((cell) => [
      cell.criterion_id,
      JSON.parse(cell.value),
    ]),
  );
  return Object.entries(values).flatMap(([id, raw]) => {
    const criterion = criteria.get(id);
    if (!criterion) return [];
    if (raw === null)
      return { criterion: id, op: { sql: 'DELETE FROM cells WHERE candidate_id = ? AND criterion_id = ?', args: [candidateId, id] } };
    const added = newOptions(criterion, raw);
    let value = valid(checkValue({ ...criterion, options: [...criterion.options, ...added] }, raw), criterion.type);
    // A price is as old as its last change, not as the last time the form around it was saved.
    if (criterion.type === 'money') {
      const { at, ...before } = stored.get(id) ?? {};
      value = { ...value, at: at && JSON.stringify(before) === JSON.stringify(value) ? at : now() };
    }
    const cell = {
      sql: `INSERT INTO cells (candidate_id, criterion_id, value)
      SELECT candidates.id, criteria.id, ? FROM candidates JOIN criteria USING (comparison_id)
      WHERE candidates.id = ? AND criteria.id = ? AND type = ?
      ON CONFLICT (candidate_id, criterion_id) DO UPDATE SET value = excluded.value`,
      args: [JSON.stringify(value), candidateId, id, criterion.type],
    };
    return [...(added.length ? [addOptions(criterion, candidateId, added)] : []), cell].map((op) => ({ criterion: id, op }));
  });
}

async function deleteCandidate({ ctx, trip, user, input }) {
  const { id } = await candidateOf(ctx, trip, user, input.id);
  const { results } = await ctx.db.tx(removeCandidates('archived_at IS NOT NULL AND id = ?', id));
  if (!results.at(-1).changes) fail(409, 'not_archived', 'Archive the candidate first.');
  return { id };
}

// Archiving and restoring take a list, so a whole selection costs one request. What was deleted meanwhile is skipped, and the
// answer says how each of the others stands now.
async function filing({ ctx, trip, user, input }, change) {
  const ids = Array.isArray(input.ids) ? [...new Set(input.ids.map(String))] : [];
  if (!ids.length || ids.length > MAX.candidates) fail(400, 'invalid', 'ids');
  const known = `SELECT candidates.id, travelers FROM candidates
    JOIN comparisons ON comparisons.id = comparison_id WHERE trip_id = ? AND candidates.id IN (${marks(ids)})`;
  const found = await visible(ctx, trip, user, await ctx.db.query(known, trip.id, ...ids));
  if (!found.length) fail(404, 'gone', 'candidate');
  const standing = `SELECT id, archived_at, archived_by, archive_reason FROM candidates WHERE id IN (${marks(found)})`;
  const { results } = await ctx.db.tx([...found.map(change), { sql: standing, args: found.map(({ id }) => id) }]);
  return results.at(-1).rows;
}

const archiveReason = (reason) => maybe(reason, (text) => string(text, LENGTHS.reason), 'archive_reason');

// Whoever archived a candidate first stays on record.
async function archive(request) {
  const { user, input } = request;
  const at = now();
  return filing(request, ({ id }) => ({
    sql: 'UPDATE candidates SET archived_at = ?, archived_by = ?, archive_reason = ? WHERE id = ? AND archived_at IS NULL',
    args: [at, user.id, archiveReason(input.reasons?.[id]), id],
  }));
}

const restore = (request) =>
  filing(request, ({ id }) => update('candidates', id, { archived_at: null, archived_by: null, archive_reason: null }));

async function explainArchive({ ctx, trip, user, input }) {
  const { id } = await candidateOf(ctx, trip, user, input.id);
  const { changes } = await ctx.db.exec(
    'UPDATE candidates SET archive_reason = ? WHERE id = ? AND archived_at IS NOT NULL',
    archiveReason(input.reason),
    id,
  );
  if (!changes) fail(409, 'not_archived', 'Archive the candidate first.');
  return { id };
}

// The score and the reason are saved apart, so changing one never sends back an old copy of the other.
async function saveOpinion({ ctx, trip, user, input }) {
  const candidate = await candidateOf(ctx, trip, user, input.candidate_id);
  const { id } = candidate;
  if (!isFor(candidate, user.id)) fail(403, 'not_traveler', 'This comparison is not for them.');
  if ('comment' in input) {
    const comment = maybe(input.comment, (text) => string(text, LENGTHS.reason), 'comment');
    const { changes } = await ctx.db.exec(
      'UPDATE opinions SET comment = ?, updated_at = ? WHERE candidate_id = ? AND user_id = ?',
      comment,
      now(),
      id,
      user.id,
    );
    if (!changes) fail(404, 'gone', 'score');
  } else if (input.score === null)
    await ctx.db.exec('DELETE FROM opinions WHERE candidate_id = ? AND user_id = ?', id, user.id);
  else {
    const { changes } = await ctx.db.exec(
      `INSERT INTO opinions (candidate_id, user_id, score, updated_at) SELECT id, ?, ?, ? FROM candidates WHERE id = ?
      ON CONFLICT (candidate_id, user_id) DO UPDATE SET score = excluded.score, updated_at = excluded.updated_at`,
      user.id,
      valid(whole(input.score, 0, 10), 'score'),
      now(),
      id,
    );
    if (!changes) fail(404, 'gone', 'candidate');
  }
  return { id };
}

const read = ({ ctx, input }) =>
  readLink(valid(string(input.url, LENGTHS.url) && isHttp(input.url) ? input.url.trim() : undefined, 'url'), ctx.log);

// Around the other candidates, or else around what the trip already has.
async function search({ ctx, trip, user, input }) {
  const query = valid(string(input.query, LENGTHS.query), 'query');
  const comparison = await comparisonOf(ctx, trip, user, input.comparison_id);
  const candidates = await ctx.db.query(
    'SELECT lat, lng FROM candidates WHERE comparison_id = ? AND archived_at IS NULL AND lat IS NOT NULL',
    comparison.id,
  );
  return searchPlaces(query, input.lang, candidates.length ? candidates : await ctx.trips.getPlaces(trip.id), ctx);
}

// What there is to choose from when a candidate is added to the trip.
async function choices({ ctx, trip, user, input }) {
  const candidate = await candidateOf(ctx, trip, user, input.candidate_id);
  const [days, book, at] = await Promise.all([
    ctx.trips.getDays(trip.id),
    canBook(ctx, trip, user),
    placesFor(ctx, trip, candidate),
  ]);
  return {
    ...at,
    days: days.map(({ id, date, title, day_number: number }, index) => ({
      id,
      date: date ?? null,
      title: title ?? null,
      number: number ?? index + 1,
    })),
    booked: daysFor(candidate, days, true),
    can_book: book,
  };
}

// The categories belong to whoever runs this TREK, who may have renamed or deleted the ones it came with.
function usualCategory({ category: [icon, english], name }, categories) {
  const names = [english, ...name].map((word) => word.toLowerCase());
  return (categories.find((one) => names.includes(one.name.toLowerCase())) ?? categories.find((one) => one.icon === icon))?.id ?? null;
}

async function select({ ctx, trip, user, input }) {
  const candidate = await candidateOf(ctx, trip, user, input.candidate_id);
  const row = (name) => maybe(input[name], (id) => whole(id, 1, Number.MAX_SAFE_INTEGER), name);
  const plan = {
    // One of the trip, or none for a new one.
    place_id: row('place_id'),
    start_day_id: row('start_day_id'),
    end_day_id: row('end_day_id'),
    category_id: usualCategory(bookingType(candidate.type), await ctx.categories.list()),
    ...Object.fromEntries(
      ['notes', 'booking_notes'].map((name) => [name, maybe(input[name], (notes) => string(notes, LENGTHS.tripNotes), name)]),
    ),
    choose: input.choose === true,
    book: input.book === true,
  };
  // Asked before anything is written, so a refusal leaves no half of it in the trip.
  if (plan.book && !(await canBook(ctx, trip, user))) fail(403, 'no_booking', 'This member may not edit bookings.');
  return writeToTrip(ctx, trip, user, candidate, plan);
}

const rates = async ({ ctx, trip }) => ({
  base: currencyOf(trip),
  rates: await ctx.rates.get(currencyOf(trip)),
});

// `edit` needs the trip's own edit right, `changes` tells everyone who has the tab open, unless it says otherwise for this result.
const ACTIONS = {
  state: { method: 'GET', run: state },
  thumbs: { method: 'GET', run: thumbs },
  picture: { method: 'GET', run: picture },
  rates: { method: 'GET', run: rates },
  choices: { method: 'GET', edit: true, run: choices },
  read: { edit: true, run: read },
  search: { edit: true, run: search },
  'save-comparison': { edit: true, changes: true, run: saveComparison },
  'archive-comparison': { edit: true, changes: true, run: archiveComparison },
  'restore-comparison': { edit: true, changes: true, run: restoreComparison },
  'delete-comparison': { edit: true, changes: true, run: deleteComparison },
  'save-candidate': { edit: true, changes: true, run: saveCandidate },
  'delete-candidate': { edit: true, changes: true, run: deleteCandidate },
  'add-picture': { edit: true, run: addPicture },
  // Goes on with what `add-picture` allowed.
  'add-part': { changes: ({ ready }) => ready, run: addPart },
  'save-pictures': { edit: true, changes: true, run: savePictures },
  archive: { edit: true, changes: true, run: archive },
  restore: { edit: true, changes: true, run: restore },
  'archive-reason': { edit: true, changes: true, run: explainArchive },
  opinion: { changes: true, run: saveOpinion },
  // Nobody else has anything to load again.
  sort: { run: saveSort },
  select: { edit: true, changes: true, run: select },
};

// TREK's frame bridge drops the body of an error response, so an expected refusal travels as a normal one.
const reply = (value) => ({
  status: 200,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(value),
});

async function handle(action, req, ctx) {
  try {
    const input = (action.method === 'GET' ? req.query : req.body) ?? {};
    const { user } = req;
    const trip = await openTrip(ctx, input.trip);
    if (action.edit) await requireEdit(ctx, trip, user);
    const result = await action.run({ ctx, trip, user, input });
    if (typeof action.changes === 'function' ? action.changes(result) : action.changes)
      await ctx.ws
        .broadcastToTrip(trip.id, 'changed', {})
        .catch((error) => ctx.log.warn(`No broadcast: ${error.message}`));
    return reply(result);
  } catch (error) {
    if (error instanceof Problem) return reply({ error: error.code, status: error.status, message: error.message });
    if (refused(error)) return reply({ error: 'read_only', status: 403, message: error.message });
    if (/disk is full|quota/i.test(error?.message ?? ''))
      return reply({ error: 'full', status: 507, message: 'The database of this plugin is full.' });
    const busy = /rate limit|too many/i.test(error?.message ?? '');
    if (busy) ctx.log.warn(`Busy: ${error.message}`);
    else ctx.log.error(`Request failed: ${error?.stack ?? error}`);
    return reply({
      error: busy ? 'busy' : 'failed',
      status: busy ? 429 : 500,
      message: busy ? 'Host is busy.' : 'Unexpected failure.',
    });
  }
}

const routes = Object.entries(ACTIONS).map(([name, action]) => ({
  method: action.method ?? 'POST',
  path: `/${name}`,
  auth: true,
  handler: (req, ctx) => handle(action, req, ctx),
}));

module.exports = { routes };
