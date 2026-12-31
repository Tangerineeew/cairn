'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { messages, hardCoded, formsOf, problemsOf } = require('./messages.cjs');

const folder = path.join(__dirname, '../client/locales');
const [{ text: code }] = buildSync({
  entryPoints: [path.join(__dirname, '../client/i18n.ts')],
  ...{ bundle: true, write: false, format: 'cjs', platform: 'node' },
}).outputFiles;
const built = { exports: {} };
new Function('module', 'exports', 'require', code)(built, built.exports, require);
const { LOCALES, tagOf } = built.exports;
const { all, loose } = messages();
const there = fs.readdirSync(folder).map((name) => name.replace(/\.json$/, ''));

test('every message has words of its own that can be translated', () => {
  assert.deepEqual(loose, [], 'put together at run time');
  // Earlier Chinese words for a criterion are still stored, and say the same.
  const unclear = all.filter(({ zh, use }) => zh.size > 1 && use !== 'criterion').map(({ key, zh, at }) => [key, ...zh, ...at].join(' | '));
  assert.deepEqual(unclear, [], 'one English for two meanings: tell them apart with tFor');
  for (const message of all) for (const zh of message.zh)
    assert.deepEqual(problemsOf({ ...message, zh: [zh] }, message.en, 'en'), [], message.key);
});

test('nothing is shown past the translations', () => {
  // What a link begins with, drawings, the name of a map, and what maps are told by in shared texts.
  const fine = [/ https:\/\/$/, /criterion-icons\.ts:/, / 高德地图$/, /shared-place\.ts:/];
  assert.deepEqual(hardCoded().filter((found) => !fine.some((one) => one.test(found))), []);
});

test('a wrong translation is noticed', () => {
  const day = { zh: ['{n} 天'], en: '{n, plural, one {# day} other {# days}}' };
  for (const [message, text, tag, wrong] of [
    [day, '{n, plural, one {# Tag} other {# Tage}}', 'de', 0],
    [day, '{n, plural, one {# dzień} few {# dni} many {# dni} other {# dnia}}', 'pl', 0],
    [day, '{n, plural, one {# dzień} other {# dni}}', 'pl', 1],
    [day, 'วัน: {n}', 'th', 0],
    [day, 'Tage', 'de', 1],
    [day, '{n} {m}', 'de', 1],
    [day, '{n', 'de', 2],
    [day, ' {n}', 'de', 1],
    [{ zh: ['与{quoted}'], en: 'with {names}' }, 'mit {names}', 'de', 0],
    [{ zh: ['与{quoted}'], en: 'with {names}' }, 'mit', 'de', 1],
  ])
    assert.equal(problemsOf(message, text, tag).length, wrong, `${tag} ${text}`);
  assert.deepEqual(formsOf('ar'), ['few', 'many', 'one', 'other', 'two', 'zero']);
});

for (const locale of there)
  test(`${locale} is complete`, () => {
    const table = JSON.parse(fs.readFileSync(path.join(folder, `${locale}.json`), 'utf8'));
    assert.deepEqual(all.filter(({ key }) => !(key in table)).map(({ key }) => key), [], 'missing');
    assert.deepEqual(Object.keys(table).filter((key) => !all.some((one) => one.key === key)), [], 'not used');
    const wrong = all.flatMap((one) => problemsOf(one, table[one.key], tagOf(locale)).map((problem) => `${one.key}: ${problem}`));
    assert.deepEqual(wrong, []);
  });

test('every language of TREK is there', () => {
  // Chinese and English stand in the code itself.
  assert.deepEqual([...there, 'en', 'zh'].sort(), [...LOCALES].sort());
  // In Arabic and Hebrew every field shows an English name from its beginning, not only those with TREK's own class.
  const css = fs.readFileSync(path.join(folder, '../style.css'), 'utf8');
  for (const rule of ['unicode-bidi: plaintext', 'text-align: right'])
    assert.match(css, new RegExp(`\\[dir="rtl"\\] :is\\(\\.trek-input, input\\)[^{}]*\\{ ${rule}; \\}`));
});
