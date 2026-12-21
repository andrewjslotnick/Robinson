'use strict';
// Roles and client creation: only a holder of the admin role can create a client; members can update their own; nobody can take over another's.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
process.env.ROBINSON_WORKSPACES = fs.mkdtempSync(path.join(require('os').tmpdir(), 'rob-cli-'));
const auth = require('../src/auth'), server = require('../src/server'), { workspace, close } = require('../src/db');
let base, sent = [];
test.before(async () => { server.mailer.send = async (to, link) => sent.push(link);
  await auth.grant('boss@x.com', 'acme'); await auth.grantRole('boss@x.com', 'admin');
  await auth.grant('staff@x.com', 'acme');           // a member, no role
  await auth.grant('other@x.com', 'zed');            // a member of a different client
  await auth.grantRole('solo@x.com', 'admin');       // admin with no client yet
  await workspace('acme').put('meta', 'client', { name: 'Acme', createdAt: '2026-01-01T00:00:00.000Z' });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + server.address().port; });
test.after(async () => { server.close(); await close(); });
async function cookie(email) { sent.length = 0; await fetch(base + '/auth/request', { method: 'POST', body: JSON.stringify({ email }) });
  return (await fetch(sent[0].replace('http://127.0.0.1:3000', base), { redirect: 'manual' })).headers.get('set-cookie').split(';')[0]; }
const put = (c, id, data) => fetch(base + '/api/store/clients/' + id, { method: 'PUT', headers: { cookie: c }, body: JSON.stringify({ data }) }).then(async r => ({ s: r.status, j: await r.json() }));
const me = async c => (await fetch(base + '/api/me', { headers: { cookie: c } })).json();
const listed = async c => (await (await fetch(base + '/api/store/clients', { headers: { cookie: c } })).json()).map(x => x.id);

test('a member without the role cannot create a client, and nothing is created', async () => {
  const c = await cookie('staff@x.com');
  const r = await put(c, 'newco', { name: 'New Co', createdAt: '2026-12-21T00:00:00Z' });
  assert.equal(r.s, 403); assert.match(r.j.error, /administrator/);
  assert.ok(!(await workspace('newco').get('meta', 'client')), 'no profile written');
  assert.equal(await auth.hasMembers('newco'), false);
  assert.deepEqual((await me(c)).can, { createClient: false });
});

test('an admin creates a client, becomes its owner, and nobody else sees it', async () => {
  const c = await cookie('boss@x.com');
  assert.deepEqual((await me(c)).roles, ['admin']); assert.deepEqual((await me(c)).can, { createClient: true });
  const r = await put(c, 'brindle-health', { name: ' Brindle Health ', createdAt: '2026-12-21T00:00:00Z', junk: 'x', accent: 'Teal' });
  assert.equal(r.s, 200); assert.equal(r.j.created, true);
  const meta = await workspace('brindle-health').get('meta', 'client');
  assert.deepEqual(meta, { name: 'Brindle Health', createdAt: '2026-12-21T00:00:00Z', accent: 'Teal' }, 'trimmed, unknown fields dropped');
  assert.ok((await listed(c)).includes('brindle-health'));
  assert.ok(!(await listed(await cookie('staff@x.com'))).includes('brindle-health'));
  const blocked = await fetch(base + '/api/clients/brindle-health/store/records', { headers: { cookie: await cookie('staff@x.com') } });
  assert.equal(blocked.status, 403);
  const made = await workspace('brindle-health').get('meta', 'created'); assert.equal(made.by, 'boss@x.com');
  assert.equal((await workspace('brindle-health').all('log')).length, 0); // the prototype's Activity feed shows only its own kinds
});

test('an admin with no client yet can sign in and create one', async () => {
  const c = await cookie('solo@x.com');
  assert.deepEqual((await me(c)).clients, []);
  assert.equal((await put(c, 'solo-co', { name: 'Solo Co' })).s, 200);
  assert.deepEqual((await me(c)).clients, ['solo-co']);
});

test('an admin cannot take over or rename a client they are not a member of', async () => {
  const c = await cookie('solo@x.com');
  const r = await put(c, 'zed', { name: 'Hijacked' });                // exists via membership only
  assert.equal(r.s, 403); assert.match(r.j.error, /no access/);
  const r2 = await put(c, 'acme', { name: 'Hijacked' });             // exists via its profile
  assert.equal(r2.s, 403);
  assert.equal((await workspace('acme').get('meta', 'client')).name, 'Acme');
});

test('members update their own client, but cannot change its creation date', async () => {
  const c = await cookie('staff@x.com');
  const r = await put(c, 'acme', { name: 'Acme Inc', createdAt: '1999-01-01T00:00:00Z', website: 'https://acme.test', v2Closed: true, accent: 'Sage' });
  assert.equal(r.s, 200);
  assert.deepEqual(await workspace('acme').get('meta', 'client'), { name: 'Acme Inc', createdAt: '2026-01-01T00:00:00.000Z', website: 'https://acme.test', v2Closed: true, accent: 'Sage' });
});

test('bad ids and bad names are refused, signed-out requests are refused, and clients cannot be deleted', async () => {
  const c = await cookie('boss@x.com');
  for (const id of ['..', 'a%2Fb', '-x', 'x'.repeat(65), 'a b']) assert.notEqual((await put(c, id, { name: 'X' })).s, 200, id);
  for (const data of [{}, { name: '' }, { name: '   ' }, { name: 'x'.repeat(121) }, { name: 5 }, [], null]) assert.equal((await put(c, 'okid', data)).s, 400, JSON.stringify(data));
  assert.equal((await fetch(base + '/api/store/clients/okid', { method: 'PUT', body: '{"data":{"name":"X"}}' })).status, 401);
  assert.equal((await fetch(base + '/api/store/clients/acme', { method: 'DELETE', headers: { cookie: c } })).status, 405);
});

test('revoking the role takes the ability away; the role table is the only source', async () => {
  await auth.grantRole('temp@x.com', 'admin'); const c = await cookie('temp@x.com');
  assert.equal((await put(c, 'temp-co', { name: 'Temp Co' })).s, 200);
  await auth.revokeRole('temp@x.com', 'admin');
  assert.equal((await put(c, 'temp-co-2', { name: 'Temp Co 2' })).s, 403);
  assert.equal(await auth.can('temp@x.com', 'client.create'), false);
  await assert.rejects(() => auth.grantRole('temp@x.com', 'nonsense'), /unknown role/);
});

test('ROBINSON_ADMINS grants the admin role at first use', async () => {
  process.env.ROBINSON_ADMINS = ' Env.Admin@x.com , '; process.env.ROBINSON_INVITES = '';
  delete require.cache[require.resolve('../src/bootstrap')];
  await require('../src/bootstrap').ensure();
  assert.equal(await auth.can('env.admin@x.com', 'client.create'), true);
  assert.equal(await auth.can('staff@x.com', 'client.create'), false);
  delete process.env.ROBINSON_ADMINS;
});
