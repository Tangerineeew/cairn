'use strict';

const { execFileSync } = require('node:child_process');
const { id } = require('../trek-plugin.json');

for (const args of [
  ['validate', `dist/${id}`],
  ['pack', `dist/${id}`, '--out', `dist/${id}.zip`],
])
  execFileSync('trek-plugin', args, { stdio: 'inherit' });
