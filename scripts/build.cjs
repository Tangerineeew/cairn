'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { build } = require('esbuild');
const manifest = require('../trek-plugin.json');

const RULE = '='.repeat(80);
const root = path.resolve(__dirname, '..');

// NOTICE.txt, then the license of every package with code, styles or fonts in the bundles, and of the SDK, whose UI kit
// `trek-plugin pack` puts into index.html. In `client`, as at the top of a plugin the SDK packs a fixed list of files only.
async function notices(bundles) {
  const inputs = bundles.flatMap(({ metafile }) => Object.values(metafile.outputs)).flatMap((output) => Object.entries(output.inputs));
  const used = inputs.filter(([, { bytesInOutput }]) => bytesInOutput > 0).map(([file]) => file);
  const folders = used.map((file) => file.match(/^.*node_modules\/(@[^/]+\/)?[^/]+/)?.[0]).filter(Boolean);
  const parts = [await fs.readFile(path.join(root, 'NOTICE.txt'), 'utf8')];
  for (const folder of [...new Set(['node_modules/trek-plugin-sdk', ...folders])].sort()) {
    const { name, version, license } = require(path.join(root, folder, 'package.json'));
    const texts = (await fs.readdir(path.join(root, folder))).filter((file) => /^(licen[cs]e|copying|notice)/i.test(file)).sort();
    if (!texts.length) throw new Error(`${name} comes without the text of its license`);
    const text = await Promise.all(texts.map((file) => fs.readFile(path.join(root, folder, file), 'utf8')));
    parts.push([RULE, `${name} ${version} (${license})`, RULE, '', ...text.map((one) => one.trim()), ''].join('\n'));
  }
  return parts.join('\n');
}

async function main(dist = path.join(root, 'dist')) {
  const out = path.join(dist, manifest.id);
  await fs.rm(out, { recursive: true, force: true });
  await fs.mkdir(path.join(out, 'client'), { recursive: true });
  await fs.copyFile(path.join(root, 'trek-plugin.json'), path.join(out, 'trek-plugin.json'));
  for (const file of ['README.md', 'LICENSE']) await fs.copyFile(path.join(root, file), path.join(out, file));
  await fs.cp(path.join(root, 'docs'), path.join(out, 'docs'), { recursive: true });
  await fs.writeFile(
    path.join(out, 'package.json'),
    JSON.stringify({ name: manifest.id, version: manifest.version, type: 'commonjs' }),
  );
  await fs.mkdir(path.join(out, 'client/locales'));
  for (const file of await fs.readdir(path.join(root, 'client/locales'))) {
    const code = path.basename(file, '.json');
    const messages = JSON.parse(await fs.readFile(path.join(root, 'client/locales', file), 'utf8'));
    const script = `(window.cairnMessages??={})[${JSON.stringify(code)}]=${JSON.stringify(messages)};`;
    await fs.writeFile(path.join(out, `client/locales/${code}.js`), script);
  }
  await fs.copyFile(path.join(root, 'client/index.html'), path.join(out, 'client/index.html'));
  const server = await build({
    ...{ absWorkingDir: root, metafile: true },
    entryPoints: [path.join(root, 'server/index.js')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: ['node20'],
    external: ['trek-plugin-sdk'],
    outfile: path.join(out, 'server/index.js'),
  });
  const client = await build({
    ...{ absWorkingDir: root, metafile: true },
    entryPoints: [path.join(root, 'client/main.tsx')],
    bundle: true,
    minify: true,
    format: 'iife',
    target: ['es2022'],
    outfile: path.join(out, 'client/app.js'),
    define: { 'process.env.NODE_ENV': '"production"' },
    loader: { '.woff2': 'file', '.webp': 'dataurl' },
    assetNames: 'fonts/[name]-[hash]',
  });
  await fs.writeFile(path.join(out, 'client/THIRD-PARTY-NOTICES.txt'), await notices([server, client]));
}

main(process.argv[2]).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
