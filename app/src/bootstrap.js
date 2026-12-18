'use strict';
// First-use setup, driven by one setting: ROBINSON_INVITES="email:client,email:client".
// Grants each invite, and loads the bundled Grain House seed data into 'grain-house' when that workspace is empty.
// Never overwrites a workspace that already has records. Runs once per process.
const path = require('path');
const { workspace } = require('./db');
const auth = require('./auth');
const { seed } = require('./seed');
let done = null;
function ensure() {
  if (!process.env.ROBINSON_INVITES) return Promise.resolve();
  return done || (done = (async () => {
    const invites = process.env.ROBINSON_INVITES.split(',').map(x => x.trim()).filter(Boolean).map(x => { const i = x.lastIndexOf(':'); return { email: x.slice(0, i), client: x.slice(i + 1) }; });
    for (const c of new Set(invites.map(i => i.client))) {
      if (c === 'grain-house' && (await workspace(c).count('records')) === 0) await seed(c, path.join(__dirname, '../seed/grain_house_data'));
    }
    const cf = path.join(__dirname, '../seed/grain_house_data/clients.json'); // workspaces seeded before 'meta' existed get their profile once
    if (invites.some(i => i.client === 'grain-house') && require('fs').existsSync(cf) && !(await workspace('grain-house').get('meta', 'client'))) {
      const rows = JSON.parse(require('fs').readFileSync(cf, 'utf8')); if (rows[0]) await workspace('grain-house').put('meta', 'client', rows[0].data);
    }
    for (const i of invites) await auth.grant(i.email, i.client);
  })().catch(e => { done = null; throw e; }));
}
module.exports = { ensure };
