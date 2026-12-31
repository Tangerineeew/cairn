'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const manifest = require('../trek-plugin.json');

const root = path.join(__dirname, '..');
const NOTICES = 'client/THIRD-PARTY-NOTICES.txt';

// Builds and packs with the scripts of `npm run pack`, into a folder of its own.
function pack(t) {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'cairn-pack-'));
  t.after(() => fs.rmSync(dist, { recursive: true, force: true }));
  const env = { ...process.env, PATH: `${path.join(root, 'node_modules/.bin')}${path.delimiter}${process.env.PATH}` };
  for (const script of ['build', 'pack']) execFileSync(process.execPath, [`scripts/${script}.cjs`, dist], { cwd: root, env });
  const [zip, notices] = [`${manifest.id}.zip`, path.join(manifest.id, NOTICES)].map((file) => fs.readFileSync(path.join(dist, file)));
  return { zip, notices: notices.toString() };
}

test('a package carries the licenses of its contents', (t) => {
  const [one, two] = [pack(t), pack(t)];
  assert.ok(one.zip.equals(two.zip), 'two packages of the same source differ');
  assert.ok(one.zip.includes(NOTICES), 'the notices are in the package');
  const text = one.notices;
  assert.ok(text.startsWith(fs.readFileSync(path.join(root, 'NOTICE.txt'), 'utf8')), 'what no package tells comes first');
  const named = [...text.matchAll(/^=+\n(\S+) \d+\.\d+\.\d+\S* \((.+)\)\n=+$/gm)].map(([, name, license]) => `${name} ${license}`);
  // One of each way in: a script, a script of a script, a font, and the kit the SDK puts in.
  const packed = ['react-dom MIT', 'micromark MIT', '@fontsource/poppins OFL-1.1', 'trek-plugin-sdk MIT'];
  assert.deepEqual(packed.filter((name) => !named.includes(name)), []);
  assert.deepEqual(named.filter((name) => /^(esbuild|jsdom|typescript) /.test(name)), [], 'these only build or test');
  for (const words of ['SIL OPEN FONT LICENSE', 'Copyright (c) Meta Platforms']) assert.ok(text.includes(words), words);
  assert.ok(!text.includes(root), 'no path of this machine');
});
