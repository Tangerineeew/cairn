'use strict';

const { execFileSync } = require('node:child_process');
const { id } = require('../trek-plugin.json');
const dist = process.argv[2] ?? 'dist';

for (const args of [
  ['validate', `${dist}/${id}`],
  ['pack', `${dist}/${id}`, '--out', `${dist}/${id}.zip`],
])
  execFileSync('trek-plugin', args, { stdio: 'inherit' });
