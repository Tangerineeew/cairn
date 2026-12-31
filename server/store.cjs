'use strict';

const { OPTIONS, STARS } = require('../shared/values.cjs');

// What was added since is in `initialize`.
const TABLES = {
  comparisons: `id TEXT PRIMARY KEY, trip_id INTEGER NOT NULL, title TEXT NOT NULL, type TEXT NOT NULL,
    date_from TEXT, date_to TEXT, guests INTEGER, rooms INTEGER, created_by INTEGER, created_at TEXT NOT NULL`,
  criteria: `id TEXT PRIMARY KEY, comparison_id TEXT NOT NULL, label TEXT NOT NULL, type TEXT NOT NULL, options TEXT NOT NULL,
    better TEXT, basis TEXT, position INTEGER NOT NULL`,
  // From `name` to `reservation_end_time` as TREK calls them on a place, a stay or a booking, so that they are written there as they are.
  candidates: `id TEXT PRIMARY KEY, comparison_id TEXT NOT NULL, name TEXT NOT NULL, website TEXT, address TEXT, lat REAL, lng REAL,
    notes TEXT, check_in TEXT, check_in_end TEXT, check_out TEXT, reservation_time TEXT, reservation_end_time TEXT, site TEXT, position INTEGER NOT NULL, created_by INTEGER, created_at TEXT NOT NULL,
    archived_at TEXT, archived_by INTEGER, archive_reason TEXT`,
  // The small copy of a picture, and the picture itself in as many parts as it takes to send it. It counts once all have arrived.
  images: `id TEXT PRIMARY KEY, candidate_id TEXT NOT NULL, position INTEGER NOT NULL, label TEXT, width INTEGER NOT NULL, height INTEGER NOT NULL,
    size INTEGER NOT NULL, parts INTEGER NOT NULL, ready INTEGER NOT NULL, created_by INTEGER, created_at TEXT NOT NULL, thumb TEXT NOT NULL`,
  image_parts:
    'image_id TEXT NOT NULL, candidate_id TEXT NOT NULL, part INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (image_id, part)',
  cells:
    'candidate_id TEXT NOT NULL, criterion_id TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (candidate_id, criterion_id)',
  opinions: `candidate_id TEXT NOT NULL, user_id INTEGER NOT NULL, score INTEGER NOT NULL, comment TEXT, updated_at TEXT NOT NULL,
    PRIMARY KEY (candidate_id, user_id)`,
  // What a candidate became in the trip, saved after each step so an interrupted write can go on from there.
  trip_writes: `candidate_id TEXT PRIMARY KEY, place_floor INTEGER, place_name TEXT, place_website TEXT, place_id INTEGER,
    accommodation_id INTEGER, reservation_id INTEGER, day_id INTEGER, done_at TEXT, done_by INTEGER, token TEXT, locked_until INTEGER`,
};
// Everything that hangs off a candidate, for deletes.
const CANDIDATE_TABLES = ['images', 'image_parts', 'cells', 'opinions', 'trip_writes', 'placings'];

async function initialize(ctx) {
  for (const [name, columns] of Object.entries(TABLES))
    await ctx.db.migrate(`001_${name}`, `CREATE TABLE IF NOT EXISTS ${name} (${columns})`);
  await ctx.db.migrate('001_trip', 'CREATE INDEX IF NOT EXISTS comparisons_trip ON comparisons (trip_id)');
  await ctx.db.migrate('001_owner', 'CREATE INDEX IF NOT EXISTS candidates_owner ON candidates (comparison_id)');
  await ctx.db.migrate('001_pictures', 'CREATE INDEX IF NOT EXISTS images_owner ON images (candidate_id)');
  // The unit of a number, and the colour of each option, which stays with it when the options are sorted.
  await ctx.db.migrate('002_unit', 'ALTER TABLE criteria ADD COLUMN unit TEXT');
  await ctx.db.migrate('002_colors', "ALTER TABLE criteria ADD COLUMN colors TEXT NOT NULL DEFAULT '[]'");
  await ctx.db.migrate(
    '002_colored',
    `UPDATE criteria SET colors = (SELECT json_group_array(key % ${OPTIONS.colours}) FROM json_each(options))`,
  );
  // The stars a stay comes with were a number until 2026-12-29. Where one is no whole number of them, all of that criterion stays as it is.
  const stars = Array.from({ length: STARS + 1 }, (_, count) => `'${count}'`).join();
  await ctx.db.migrate(
    '003_stars',
    `UPDATE criteria SET type = 'stars', unit = NULL WHERE type = 'number' AND label IN ('星级', 'Stars')
      AND NOT EXISTS (SELECT 1 FROM cells WHERE criterion_id = criteria.id AND value NOT IN (${stars}))`,
  );
  await ctx.db.migrate(
    '003_unrated',
    "DELETE FROM cells WHERE value = '0' AND criterion_id IN (SELECT id FROM criteria WHERE type = 'stars')",
  );
  // How it stands beside the others, as `shared/lines.cjs` has it.
  await ctx.db.migrate('004_line', "ALTER TABLE criteria ADD COLUMN line TEXT NOT NULL DEFAULT 'auto'");
  // The seven days of `shared/hours.cjs`. They were a criterion until 2026-12-31, which goes where nobody wrote anything in it.
  await ctx.db.migrate('005_hours', 'ALTER TABLE candidates ADD COLUMN opening_hours TEXT');
  for (const name of ['phone', 'email']) await ctx.db.migrate(`005_${name}`, `ALTER TABLE candidates ADD COLUMN ${name} TEXT`);
  // When a comparison was archived, and by whom. Not named as for a candidate: 0.1.0 joins the two tables without saying whose column it
  // means, and has to work on if somebody goes back to it.
  for (const column of ['filed_at TEXT', 'filed_by INTEGER'])
    await ctx.db.migrate(`005_${column.split(' ')[0]}`, `ALTER TABLE comparisons ADD COLUMN ${column}`);
  const unfilled = (types) => `comparison_id IN (SELECT id FROM comparisons WHERE type IN (${types}))
      AND NOT EXISTS (SELECT 1 FROM cells WHERE criterion_id = criteria.id)`;
  await ctx.db.migrate(
    '005_untimed',
    `DELETE FROM criteria WHERE type = 'text' AND label IN ('营业时间', 'Opening hours') AND ${unfilled("'restaurant', 'parking'")}`,
  );
  // Whoever is left alone on a line by that is on none.
  await ctx.db.migrate(
    '005_alone',
    `UPDATE criteria SET line = 'auto' WHERE line NOT IN ('auto', 'whole')
      AND id IN (SELECT MIN(id) FROM criteria GROUP BY comparison_id, line HAVING COUNT(*) = 1)`,
  );
  for (const [language, before, after] of [
    ['zh', '["现金","信用卡","交通卡","扫码支付"]', '["移动支付/电子钱包","银行卡","现金","交通系预付卡"]'],
    ['en', '["Cash","Credit card","Transit card","QR payment"]', '["Mobile payment / e-wallet","Bank card","Cash","Prepaid transit card"]'],
  ])
    await ctx.db.migrate(
      `005_payment_${language}`,
      `UPDATE criteria SET options = '${after}'
        WHERE type = 'tags' AND label IN ('支付方法', 'Payment') AND options = '${before}' AND ${unfilled("'restaurant'")}`,
    );
  // Who a comparison is for: a list of ids, or nothing for everyone, whoever joins the trip later included.
  await ctx.db.migrate('006_travelers', 'ALTER TABLE comparisons ADD COLUMN travelers TEXT');
  // How each member has the candidates of a comparison in order, and where they put each of them by hand.
  await ctx.db.migrate(
    '007_sorts',
    `CREATE TABLE IF NOT EXISTS sorts (comparison_id TEXT NOT NULL, user_id INTEGER NOT NULL, sorted_by TEXT NOT NULL,
      down INTEGER NOT NULL, PRIMARY KEY (comparison_id, user_id))`,
  );
  await ctx.db.migrate(
    '007_placings',
    `CREATE TABLE IF NOT EXISTS placings (candidate_id TEXT NOT NULL, user_id INTEGER NOT NULL, position INTEGER NOT NULL,
      PRIMARY KEY (candidate_id, user_id))`,
  );
  // Whether it got into the trip by being chosen, as all did until 2026-12-31, or as one more place once its comparison was archived.
  await ctx.db.migrate('008_chosen', 'ALTER TABLE trip_writes ADD COLUMN chosen INTEGER NOT NULL DEFAULT 1');
  await ctx.db.tx(removeUnfinished());
}

const idsIn = ({ travelers }) => JSON.parse(travelers ?? 'null');
const isFor = (comparison, userId) => idsIn(comparison)?.includes(userId) ?? true;

const one = async (ctx, sql, ...args) => (await ctx.db.query(sql, ...args))[0] ?? null;
const insert = (table, row) => ({
  args: Object.values(row),
  sql: `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row)
    .map(() => '?')
    .join(', ')})`,
});
// Only as long as its owner is there: somebody else may delete that at any time. What was not written shows as no change.
const insertInto = (parent, id, table, row) => ({
  args: [...Object.values(row), id],
  sql: `INSERT INTO ${table} (${Object.keys(row).join(', ')}) SELECT ${Object.keys(row)
    .map(() => '?')
    .join(', ')} WHERE EXISTS (SELECT 1 FROM ${parent} WHERE id = ?)`,
});
const update = (table, id, row, key = 'id') => ({
  args: [...Object.values(row), id],
  sql: `UPDATE ${table} SET ${Object.keys(row)
    .map((name) => `${name} = ?`)
    .join(', ')} WHERE ${key} = ?`,
});

// `where` has one placeholder, for `id`.
function removeCandidates(where, id) {
  const ids = `SELECT id FROM candidates WHERE ${where}`;
  return [
    ...CANDIDATE_TABLES.map((table) => ({ sql: `DELETE FROM ${table} WHERE candidate_id IN (${ids})`, args: [id] })),
    { sql: `DELETE FROM candidates WHERE ${where}`, args: [id] },
  ];
}

function removeComparisons(where, id) {
  const owned = `comparison_id IN (SELECT id FROM comparisons WHERE ${where})`;
  return [
    ...removeCandidates(owned, id),
    ...['criteria', 'sorts'].map((table) => ({ sql: `DELETE FROM ${table} WHERE ${owned}`, args: [id] })),
    { sql: `DELETE FROM comparisons WHERE ${where}`, args: [id] },
  ];
}

const UNFINISHED_MS = 3_600_000;
// Pictures whose upload was broken off.
function removeUnfinished() {
  const args = [new Date(Date.now() - UNFINISHED_MS).toISOString()];
  const old = 'FROM images WHERE ready = 0 AND created_at < ?';
  return [
    { sql: `DELETE FROM image_parts WHERE image_id IN (SELECT id ${old})`, args },
    { sql: `DELETE ${old}`, args },
  ];
}

async function deleteTripData({ tripId }, ctx) {
  if (Number.isSafeInteger(tripId) && tripId > 0) await ctx.db.tx(removeComparisons('trip_id = ?', tripId));
}

async function deleteUserData({ userId }, ctx) {
  await ctx.db.tx([
    ...['opinions', 'sorts', 'placings'].map((table) => ({ sql: `DELETE FROM ${table} WHERE user_id = ?`, args: [userId] })),
    { sql: 'UPDATE comparisons SET created_by = NULL WHERE created_by = ?', args: [userId] },
    { sql: 'UPDATE comparisons SET filed_by = NULL WHERE filed_by = ?', args: [userId] },
    { sql: 'UPDATE candidates SET created_by = NULL WHERE created_by = ?', args: [userId] },
    { sql: 'UPDATE candidates SET archived_by = NULL WHERE archived_by = ?', args: [userId] },
    { sql: 'UPDATE images SET created_by = NULL WHERE created_by = ?', args: [userId] },
    { sql: 'UPDATE trip_writes SET done_by = NULL WHERE done_by = ?', args: [userId] },
    {
      sql: `UPDATE comparisons SET travelers = (SELECT json_group_array(value) FROM json_each(travelers) WHERE value <> ?)
        WHERE EXISTS (SELECT 1 FROM json_each(travelers) WHERE value = ?)`,
      args: [userId, userId],
    },
  ]);
}

// What of theirs is in a comparison that is not for them any more goes along without the `words`, which others may have changed since.
async function exportUserData({ userId }, ctx) {
  const own = async (sql, ...words) =>
    (await ctx.db.query(sql, userId)).map(({ travelers, ...row }) =>
      isFor({ travelers }, userId) ? row : { ...row, ...Object.fromEntries(words.map((name) => [name, null])) },
    );
  const of = 'JOIN comparisons ON comparisons.id = candidates.comparison_id';
  return {
    opinions: await own(
      `SELECT candidates.name AS candidate, opinions.score, opinions.comment, opinions.updated_at, travelers
    FROM opinions JOIN candidates ON candidates.id = opinions.candidate_id ${of} WHERE opinions.user_id = ?`,
      'candidate',
    ),
    comparisons: await own('SELECT title, created_at, travelers FROM comparisons WHERE created_by = ?', 'title'),
    candidates: await own(
      `SELECT name, website, notes, candidates.created_at, travelers FROM candidates ${of} WHERE candidates.created_by = ?`,
      ...['name', 'website', 'notes'],
    ),
    // The small copies: all pictures in full could be more than one answer can carry.
    pictures: await own(
      `SELECT candidates.name AS candidate, images.label, images.created_at, images.thumb AS picture, travelers
    FROM images JOIN candidates ON candidates.id = images.candidate_id ${of} WHERE images.created_by = ? AND ready = 1`,
      ...['candidate', 'label'],
    ),
    // Their own order, from the first to the last where they made it by hand.
    sorts: (
      await own(
        `SELECT title, sorted_by, down, travelers, (SELECT json_group_array(name) FROM (SELECT name FROM placings
          JOIN candidates ON id = candidate_id WHERE comparison_id = comparisons.id AND placings.user_id = sorts.user_id
          ORDER BY placings.position)) AS by_hand
        FROM sorts JOIN comparisons ON comparisons.id = comparison_id WHERE user_id = ?`,
        ...['title', 'by_hand'],
      )
    ).map((row) => ({ ...row, by_hand: JSON.parse(row.by_hand) })),
    archived_comparisons: await own('SELECT title, filed_at, travelers FROM comparisons WHERE filed_by = ?', 'title'),
    archived: await own(
      `SELECT name, archived_at, archive_reason, travelers FROM candidates ${of} WHERE archived_by = ?`,
      ...['name', 'archive_reason'],
    ),
  };
}

module.exports = {
  initialize,
  idsIn,
  isFor,
  one,
  insert,
  insertInto,
  update,
  removeCandidates,
  removeComparisons,
  removeUnfinished,
  deleteTripData,
  deleteUserData,
  exportUserData,
};
