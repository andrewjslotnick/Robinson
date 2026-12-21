'use strict';
// Builds public/proto.html from the prototype file (ui_reference/robinson_v4_index.html) by adding one script tag. Run after the prototype changes.
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '../../ui_reference/robinson_v4_index.html'), out = path.join(__dirname, '../public/proto.html');
let html = fs.readFileSync(src, 'utf8');
if (!html.includes('<script>')) throw new Error('no inline script found');
html = html.replace('<script>', '<script src="/proto-db.js"></script>\n<script>');
for (const p of require('./proto_patches')) {
  const n = html.split(p.from).length - 1;
  if (n !== 1) throw new Error('patch "' + p.name + '" matched ' + n + ' times in the prototype; the prototype changed, so update scripts/proto_patches.js');
  html = html.replace(p.from, () => p.to);
}
fs.writeFileSync(out, html); console.log('wrote', out, html.length, 'bytes');
