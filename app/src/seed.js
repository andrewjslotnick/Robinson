'use strict';
// Loads seed files into a workspace. Usage: node --experimental-sqlite src/seed.js [clientId] [seedDir]
const fs = require('fs'), path = require('path');
const { workspace, COLLECTIONS } = require('./db');
async function seed(clientId, dir) {
  const ws = workspace(clientId);
  for (const c of COLLECTIONS) {
    const f = path.join(dir, c + '.json'); if (!fs.existsSync(f)) continue;
    await ws.putMany(c, JSON.parse(fs.readFileSync(f, 'utf8')));
  }
  const cf = path.join(dir, 'clients.json'); // the client's own profile (name, accent, website) becomes the workspace's 'meta/client' document
  if (fs.existsSync(cf)) { const rows = JSON.parse(fs.readFileSync(cf, 'utf8')); if (rows[0]) await ws.putMany('meta', [{ id: 'client', data: rows[0].data }]); }
  return ws;
}
// Invites: ROBINSON_INVITES="email:client,email:client" or app/invites.local.json (gitignored) as [{"email","client"}].
async function invite() {
  const auth = require('./auth'), list = [];
  (process.env.ROBINSON_INVITES || '').split(',').filter(Boolean).forEach(x => { const [e, c] = x.split(':'); list.push({ email: e, client: c }); });
  const f = path.join(__dirname, '../invites.local.json'); if (fs.existsSync(f)) list.push(...JSON.parse(fs.readFileSync(f, 'utf8')));
  for (const i of list) await auth.grant(i.email, i.client); return list.length;
}
module.exports = { seed, invite };
if (require.main === module) {
  const id = process.argv[2] || 'grain-house', dir = process.argv[3] || path.join(__dirname, '../seed/grain_house_data');
  (async () => { const ws = await seed(id, dir), n = await invite(), counts = []; for (const c of COLLECTIONS) counts.push(c + ':' + (await ws.all(c)).length); console.log('invited', n, '| seeded', id, counts.join(' ')); await require('./db').close(); })();
}
