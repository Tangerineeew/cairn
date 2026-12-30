'use strict';

const { randomUUID } = require('node:crypto');
const { fail, valid, maybe, now } = require('./common.cjs');
const { candidateOf } = require('./access.cjs');
const { one, insertInto, removeUnfinished } = require('./store.cjs');
const { PICTURE, string, whole } = require('../shared/values.cjs');
const { keptLabel } = require('../shared/booking-types.cjs');

const HEAD = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
const TAIL = /^[A-Za-z0-9+/]+=*$/;
const OF_TRIP = `candidate_id IN
  (SELECT candidates.id FROM candidates JOIN comparisons ON comparisons.id = comparison_id WHERE trip_id = ?)`;

const text = (value, pattern, max) =>
  typeof value === 'string' && value.length <= max && pattern.test(value) ? value : undefined;
const labelOf = (value) => maybe(value, (label) => string(keptLabel(String(label)), PICTURE.label), 'label');
const idsOf = (list, field) =>
  valid(Array.isArray(list) && list.length <= PICTURE.candidate ? [...new Set(list.map(String))] : undefined, field);

// The small copies, a dozen at a time, so that the first cards of a long comparison do not wait for the last.
async function thumbs({ ctx, trip, input }) {
  const ids = idsOf(String(input.ids ?? '').split(','), 'ids');
  const rows = await ctx.db.query(
    `SELECT id, thumb FROM images WHERE id IN (${ids.map(() => '?').join(', ')}) AND ${OF_TRIP}`,
    ...ids,
    trip.id,
  );
  return Object.fromEntries(rows.map(({ id, thumb }) => [id, thumb]));
}

async function picture({ ctx, trip, input }) {
  const parts = await ctx.db.query(
    `SELECT data FROM image_parts WHERE image_id = ? AND ${OF_TRIP} ORDER BY part`,
    String(input.id),
    trip.id,
  );
  return parts.length ? { data: parts.map(({ data }) => data).join('') } : fail(404, 'gone', 'picture');
}

// Makes room for a picture whose parts follow.
async function addPicture({ ctx, trip, user, input }) {
  const { id: candidateId } = await candidateOf(ctx, trip, input.candidate_id);
  const thumb = valid(text(input.thumb, HEAD, PICTURE.smallChars), 'thumb');
  const chars = valid(whole(input.chars, 1, PICTURE.chars), 'chars');
  const { results } = await ctx.db.tx([
    ...removeUnfinished(),
    { sql: 'SELECT COUNT(*) AS count, MAX(position) AS last FROM images WHERE candidate_id = ?', args: [candidateId] },
    { sql: `SELECT SUM(size) AS used FROM images WHERE ${OF_TRIP}`, args: [trip.id] },
    { sql: 'SELECT SUM(size) AS used FROM images', args: [] },
  ]);
  const [{ count, last }, ofTrip, all] = results.slice(-3).map(({ rows }) => rows[0]);
  const size = thumb.length + chars;
  if (count >= PICTURE.candidate) fail(400, 'too_many_pictures', 'pictures');
  if (ofTrip.used + size > PICTURE.trip) fail(507, 'trip_full', 'The pictures of this trip take up its share.');
  if (all.used + size > PICTURE.all) fail(507, 'full', 'No room for more pictures.');
  const id = randomUUID();
  const { results: [{ changes }] } = await ctx.db.tx([
    insertInto('candidates', candidateId, 'images', {
      id,
      candidate_id: candidateId,
      position: (last ?? -1) + 1,
      label: labelOf(input.label),
      width: valid(whole(input.width, 1, PICTURE.side), 'width'),
      height: valid(whole(input.height, 1, PICTURE.side), 'height'),
      size,
      parts: Math.ceil(chars / PICTURE.part),
      ready: 0,
      created_by: user.id,
      created_at: now(),
      thumb,
    }),
  ]);
  return changes ? { id } : fail(404, 'gone', 'candidate');
}

// Only whoever started an upload may go on with it, and only until it is complete. The same part may come twice. Each has the length that
// was announced for it, as that is what the picture was given room for.
async function addPart({ ctx, trip, user, input }) {
  const part = valid(whole(input.part, 0, PICTURE.chars / PICTURE.part - 1), 'part');
  const data = valid(text(input.data, part ? TAIL : HEAD, PICTURE.part), 'data');
  const mine = `id = ? AND created_by = ? AND ${OF_TRIP}`;
  const args = [String(input.id), user.id, trip.id];
  const { results: [{ changes }] } = await ctx.db.tx([
    {
      sql: `INSERT INTO image_parts (image_id, candidate_id, part, data)
      SELECT id, candidate_id, ?, ? FROM images WHERE ${mine} AND ready = 0 AND ? = MIN(?, size - LENGTH(thumb) - ? * ?)
      ON CONFLICT (image_id, part) DO UPDATE SET data = excluded.data`,
      args: [part, data, ...args, data.length, PICTURE.part, part, PICTURE.part],
    },
    {
      sql: `UPDATE images SET ready = 1
      WHERE ${mine} AND parts = (SELECT COUNT(*) FROM image_parts WHERE image_id = images.id)`,
      args,
    },
  ]);
  const { ready } = (await one(ctx, `SELECT ready FROM images WHERE ${mine}`, ...args)) ?? fail(404, 'gone', 'picture');
  if (!ready && !changes) fail(400, 'invalid', 'data');
  return { ready: !!ready };
}

// `order` starts with the cover; a picture that somebody else added meanwhile goes behind it. `labels` holds only what changed.
async function savePictures({ ctx, trip, input }) {
  const { id: candidateId } = await candidateOf(ctx, trip, input.candidate_id);
  const [order, removed] = [idsOf(input.order ?? [], 'order'), idsOf(input.removed ?? [], 'removed')];
  const labels = Object.entries(input.labels ?? {});
  if (labels.length > PICTURE.candidate) fail(400, 'invalid', 'labels');
  const set = (name, value, id) => ({
    sql: `UPDATE images SET ${name} = ? WHERE id = ? AND candidate_id = ?`,
    args: [value, id, candidateId],
  });
  await ctx.db.tx([
    ...removed.flatMap((id) => [
      { sql: 'DELETE FROM image_parts WHERE image_id = ? AND candidate_id = ?', args: [id, candidateId] },
      { sql: 'DELETE FROM images WHERE id = ? AND candidate_id = ?', args: [id, candidateId] },
    ]),
    { sql: 'UPDATE images SET position = position + ? WHERE candidate_id = ?', args: [order.length, candidateId] },
    ...order.map((id, position) => set('position', position, id)),
    ...labels.map(([id, label]) => set('label', labelOf(label), id)),
  ]);
  return { id: candidateId };
}

module.exports = { thumbs, picture, addPicture, addPart, savePictures };
