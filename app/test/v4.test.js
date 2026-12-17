'use strict';
// v4 interface (Stage 1): static assets are served with the right types, the log endpoint is per-client, and the page scripts parse.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
process.env.ROBINSON_WORKSPACES = fs.mkdtempSync(path.join(os.tmpdir(), 'rob-v4-'));
const auth = require('../src/auth'), server = require('../src/server'), { workspace, close } = require('../src/db');
let base, sent = [];
test.before(async () => { server.mailer.send = async (to, link) => sent.push(link);
  await auth.grant('a@x.com', 'client-a'); await auth.grant('b@x.com', 'client-b');
  await workspace('client-a').put('log', 'l1', { action: 'approved', at: '2026-12-17T00:00:00Z', by: 'a', tag: '#x1' }); workspace('client-b');
  await new Promise(r => server.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + server.address().port; });
test.after(async () => { server.close(); await close(); });
async function cookie(email) { sent.length = 0; await fetch(base + '/auth/request', { method: 'POST', body: JSON.stringify({ email }) });
  return (await fetch(sent[0].replace('http://127.0.0.1:3000', base), { redirect: 'manual' })).headers.get('set-cookie').split(';')[0]; }

test('v4 page and assets are served with their own content types', async () => {
  for (const [p, t] of [['/v4', 'text/html'], ['/v4.css', 'text/css'], ['/catalog.js', 'text/javascript'], ['/v4.js', 'text/javascript'], ['/', 'text/html']]) {
    const r = await fetch(base + p); assert.equal(r.status, 200, p); assert.match(r.headers.get('content-type'), new RegExp('^' + t), p); } });
test('static serving stays inside public/', async () => {
  for (const p of ['/..%2fpackage.json', '/../package.json', '/%2e%2e/src/db.js']) { const r = await fetch(base + p); assert.notEqual(r.status, 200, p); } });
test('log endpoint needs sign-in and is limited to the signed-in client', async () => {
  assert.equal((await fetch(base + '/api/clients/client-a/log')).status, 401);
  const a = await cookie('a@x.com'), ok = await fetch(base + '/api/clients/client-a/log', { headers: { cookie: a } });
  assert.equal(ok.status, 200); assert.equal((await ok.json())[0].action, 'approved');
  assert.equal((await fetch(base + '/api/clients/client-b/log', { headers: { cookie: a } })).status, 403); });
test('catalog.js and v4.js parse; catalog loads its 10 categories and 54 inputs', () => {
  const pub = p => fs.readFileSync(path.join(__dirname, '../public', p), 'utf8');
  new vm.Script(pub('v4.js'));
  const doc = { createElement: () => ({ setAttribute() {}, appendChild() {}, addEventListener() {}, style: {} }), createTextNode: s => ({ nodeType: 3, s }) };
  const ctx = vm.createContext({ document: doc }); vm.runInContext(pub('catalog.js') + ';this.out=[CAT.length,CAT.reduce((n,c)=>n+c.inputs.length,0),Object.keys(BYKEY).length]', ctx);
  assert.deepEqual(ctx.out, [10, 54, 54]); });

test('lifecycle works on seeded rows stored under the bare tag (comp1, not #comp1)', async () => {
  const flows = require('../src/flows'), ws = workspace('client-a'), llm = { model: 'fake', async complete() { return JSON.stringify({ verdict: 'none', against: [], confidence: 'high', reason: '' }); } };
  await ws.put('records', 'zz1', { tag: '#zz1', type: 'claim', wording: 'Seeded pending.', status: 'pending', legacy: { key: 'narrative.how' }, sourceDate: '2026-12-01' });
  assert.equal((await flows.approve(ws, 'a@x.com', '#zz1')).status, 'approved');
  assert.equal((await ws.get('records', 'zz1')).status, 'approved'); assert.equal(await ws.get('records', '#zz1'), null);
  const r = await flows.retire(ws, 'a@x.com', '#zz1', { acknowledge: 'test reason' }, { llm }); assert.ok(r.tag || r.check);
  assert.equal((await ws.get('records', 'zz1')).status, 'retired'); });

test('offerings endpoint returns rows with their ids, per client', async () => {
  await workspace('client-a').put('offerings', 'pxyz', { name: 'Core', seq: 1, retired: false });
  const a = await cookie('a@x.com'), r = await fetch(base + '/api/clients/client-a/offerings', { headers: { cookie: a } });
  assert.equal(r.status, 200); const j = await r.json(); assert.equal(j[0].id, 'pxyz'); assert.equal(j[0].name, 'Core');
  assert.equal((await fetch(base + '/api/clients/client-b/offerings', { headers: { cookie: a } })).status, 403); });
