'use strict';
// Loads seed files into a workspace. Usage: node --experimental-sqlite src/seed.js [clientId] [seedDir]
const fs = require('fs'), path = require('path');
const { workspace, COLLECTIONS } = require('./db');
function seed(clientId, dir) {
  const ws = workspace(clientId);
  COLLECTIONS.forEach(c => {
    const f = path.join(dir, c + '.json'); if (!fs.existsSync(f)) return;
    JSON.parse(fs.readFileSync(f, 'utf8')).forEach(row => ws.put(c, row.id, row.data, row.version));
  });
  return ws;
}
module.exports = { seed };
if (require.main === module) {
  const id = process.argv[2] || 'grain-house', dir = process.argv[3] || path.join(__dirname, '../seed/grain_house_data');
  const ws = seed(id, dir); console.log('seeded', id, COLLECTIONS.map(c => c + ':' + ws.all(c).length).join(' '));
}
