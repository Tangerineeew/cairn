'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { build } = require('esbuild');
const manifest = require('../trek-plugin.json');

async function main() {
  const root = path.resolve(__dirname, '..');
  const out = path.join(root, 'dist', manifest.id);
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
  await build({
    entryPoints: [path.join(root, 'server/index.js')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: ['node20'],
    external: ['trek-plugin-sdk'],
    outfile: path.join(out, 'server/index.js'),
  });
  await build({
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
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
