'use strict';

const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { BOOKING_TYPES, BUILT_IN, PICTURES } = require('../shared/booking-types.cjs');

const root = path.resolve(__dirname, '..');
const files = fs.readdirSync(path.join(root, 'client')).filter((name) => /\.tsx?$/.test(name));
const sources = files.map((name) => {
  const text = fs.readFileSync(path.join(root, 'client', name), 'utf8');
  const kind = name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(`client/${name}`, text, ts.ScriptTarget.Latest, true, kind);
});
const where = (node) => {
  const source = node.getSourceFile();
  return `${source.fileName}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
};
const each = (run) => sources.forEach((source) => source.forEachChild(function walk(node) {
  run(node);
  node.forEachChild(walk);
}));
const isSaid = (node) => ts.isCallExpression(node) && ['t', 'tFor'].includes(node.expression.getText());

// Everything the interface says, as `{ key, zh, en, use, at }`: what `t` and `tFor` are called with, and the words of the shared tables.
function messages() {
  const all = new Map();
  const loose = [];
  const add = (use, [zh, en], at) => {
    const key = use ? `${en} [${use}]` : en;
    if (!all.has(key)) all.set(key, { key, use, en, zh: new Set(), at: [] });
    all.get(key).zh.add(zh);
    all.get(key).at.push(at);
  };
  each((node) => {
    if (!isSaid(node)) return;
    const named = node.expression.getText() === 'tFor';
    const words = node.arguments.slice(0, named ? 3 : 2);
    if (words.every(ts.isStringLiteralLike)) {
      const [en, zh, use] = words.map(({ text }) => text).reverse();
      add(use, [zh, en], where(node));
    } else if (words[0].getText() !== 'use') loose.push(where(node));
  });
  const table = (use, words) => words.filter(Boolean).forEach((one) => add(use, one, 'shared/booking-types.cjs'));
  const hours = BOOKING_TYPES.flatMap((type) => type.hours ?? []);
  table('type', BOOKING_TYPES.map(({ name }) => name));
  table('example', BOOKING_TYPES.map(({ example }) => example));
  table('top score', BOOKING_TYPES.map(({ top }) => top));
  table('booked for', hours.flatMap(({ booked, date, time }) => [booked, date, time]));
  table('criterion', BUILT_IN.map(({ label }) => label));
  table('option', BUILT_IN.flatMap(({ options }) => options ?? []));
  table('picture', PICTURES);
  return { all: [...all.values()], loose };
}

// Words that are shown without being translated: text between tags, what assistive technology reads out, and any Chinese in a string.
const SHOWN = ['aria-label', 'aria-valuetext', 'title', 'placeholder', 'alt', 'label', 'text', 'does', 'message', 'confirmLabel'];
function hardCoded() {
  const found = [];
  each((node) => {
    const inside = (parent) => parent && (isSaid(parent) || inside(parent.parent));
    const attribute =
      ts.isStringLiteral(node) &&
      node.parent.initializer === node &&
      (ts.isJsxAttribute(node.parent) || ts.isPropertyAssignment(node.parent)) &&
      SHOWN.includes(node.parent.name.text ?? node.parent.name.getText());
    const text = ts.isJsxText(node) || attribute ? node.text.trim() : '';
    const literal = ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node);
    const chinese = literal && /\p{sc=Han}/u.test(node.text);
    if ((/\p{L}/u.test(text) || chinese) && !inside(node)) found.push(`${where(node)} ${(text || node.text).slice(0, 60)}`);
  });
  return found;
}

// The plural forms whole numbers take in a language; `other` is there for all the rest.
const formsOf = (tag) => {
  const rules = new Intl.PluralRules(tag);
  return [...new Set([...Array.from({ length: 201 }, (_, n) => rules.select(n)), 'other'])].sort();
};
const PLURAL = /\{(\w+), plural,((?: \w+ \{(?:[^{}]|\{\w+\})*\})+)\}/g;
const names = (text) => new Set([...text.matchAll(/\{(\w+)(?=[,}])/g)].map(([, name]) => name));
// What is wrong with one translation of a message.
function problemsOf({ zh: [zh], en }, text, tag) {
  if (typeof text !== 'string' || !text.trim() || text !== text.trim()) return ['empty, or with space around it'];
  const problems = [];
  const [own, allowed] = [names(text), new Set([...names(en), ...names(zh)])];
  for (const name of own) if (!allowed.has(name)) problems.push(`no such value: {${name}}`);
  // Chinese and English may each have a form of one value; then either will do.
  const shared = [...names(en)].filter((name) => names(zh).has(name));
  for (const name of shared) if (!own.has(name)) problems.push(`left out: {${name}}`);
  if (!shared.length && names(en).size && !own.size) problems.push('left out: every value');
  const forms = formsOf(tag).join();
  for (const [, name, all] of text.matchAll(PLURAL)) {
    const given = [...all.matchAll(/ (\w+) \{(?:[^{}]|\{\w+\})*\}/g)].map(([, form]) => form).sort().join();
    if (given !== forms) problems.push(`{${name}} has ${given} and needs ${forms}`);
  }
  if (/[{}]/.test(text.replace(PLURAL, '').replace(/\{\w+\}/g, ''))) problems.push('a brace that belongs to nothing');
  return problems;
}

// A language nobody speaks, two fifths longer than English and with marks on its letters: what it does not reach is not translated, and what
// it does not fit into is too narrow.
const MARKED = Object.fromEntries([...'aceinosuyzACEINOSUYZ'].map((letter, at) => [letter, [...'àçéîñöšüýžÀÇÉÎÑÖŠÜÝŽ'][at]]));
function pseudo(tag = 'en') {
  const long = (text) => {
    const words = text.replace(/\{\w+\}|[a-zA-Z]/g, (one) => MARKED[one] ?? one);
    const more = Math.round(text.replace(/\{\w+\}/g, '').length * 0.4);
    // In words of ten, as a line breaks between words.
    return `${words}${'~'.repeat(more).replace(/~{10}(?=~)/g, '$& ')}`;
  };
  return Object.fromEntries(messages().all.map(({ key, en }) => {
    const parts = en.split(PLURAL);
    const plural = (name, all) => {
      const given = Object.fromEntries([...all.matchAll(/ (\w+) \{((?:[^{}]|\{\w+\})*)\}/g)].map(([, form, words]) => [form, words]));
      return `{${name}, plural,${formsOf(tag).map((form) => ` ${form} {${long(given[form] ?? given.other)}}`).join('')}}`;
    };
    return [key, parts.map((part, at) => [long, () => plural(part, parts[at + 1]), () => ''][at % 3](part)).join('')];
  }));
}

module.exports = { messages, hardCoded, formsOf, problemsOf, pseudo };
