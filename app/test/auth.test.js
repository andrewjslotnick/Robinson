'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.ROBINSON_WORKSPACES = fs.mkdtempSync(path.join(os.tmpdir(), 'rob-auth-'));
const auth = require('../src/auth'), server = require('../src/server'), { workspace, close } = require('../src/db');
let base, sent = [];
test.before(async () => { server.mailer.send = async (to, link) => sent.push({ to, link });
  await auth.grant('a@x.com', 'client-a'); await auth.grant('b@x.com', 'client-b');
  await workspace('client-a').put('records', '#x1', { tag: '#x1', wording: 'secret A' }); workspace('client-b');
  await new Promise(r => server.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + server.address().port; });
test.after(async () => { server.close(); await close(); });
const post = (p, b, h) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b || {}) });
async function signIn(email) { sent.length = 0; await post('/auth/request', { email });
  const link = sent[0].link.replace('http://127.0.0.1:3000', base);
  const r = await fetch(link, { redirect: 'manual' }); return { r, cookie: (r.headers.get('set-cookie') || '').split(';')[0] }; }

test('api requires sign-in', async () => assert.equal((await fetch(base + '/api/clients/client-a/records')).status, 401));
test('uninvited email gets same answer and no link', async () => {
  sent.length = 0; const r = await post('/auth/request', { email: 'nobody@x.com' });
  assert.equal(r.status, 200); assert.equal(sent.length, 0); });
test('magic link signs in once; reuse fails', async () => {
  const { r, cookie } = await signIn('A@x.com'); assert.equal(r.status, 302); assert.match(cookie, /^rob_session=/);
  assert.equal((await fetch(sent[0].link.replace('http://127.0.0.1:3000', base))).status, 401); });
test('client A user reads A, is refused B', async () => {
  const { cookie } = await signIn('a@x.com'), h = { cookie };
  const ok = await fetch(base + '/api/clients/client-a/records', { headers: h }); assert.equal(ok.status, 200); assert.equal((await ok.json())[0].wording, 'secret A');
  assert.equal((await fetch(base + '/api/clients/client-b/records', { headers: h })).status, 403);
  assert.equal((await fetch(base + '/api/clients/client-b/model-calls', { headers: h })).status, 403);
  assert.equal((await post('/api/clients/client-b/integrity-check', { text: 'x', sourceDate: '2026-12-17' }, h)).status, 403); });
test('expired link and expired session are rejected', async () => {
  const t = await auth.requestLink('a@x.com', 0); assert.equal(await auth.redeem(t, auth.LINK_TTL_MS + 1), null);
  const s = await auth.redeem(await auth.requestLink('a@x.com', 0), 1); assert.equal(await auth.userFor(s, 15 * 864e5), null); });
test('logout kills the session', async () => {
  const { cookie } = await signIn('a@x.com'); await post('/auth/logout', {}, { cookie });
  assert.equal((await fetch(base + '/api/clients/client-a/records', { headers: { cookie } })).status, 401); });
test('bootstrap: ROBINSON_INVITES seeds an empty grain-house workspace and grants the invite, once', async () => {
  process.env.ROBINSON_INVITES = 'owner@x.com:grain-house';
  sent.length = 0; assert.equal((await post('/auth/request', { email: 'owner@x.com' })).status, 200);
  assert.equal(sent.length, 1);
  const ws = workspace('grain-house'); assert.equal(await ws.count('records'), 181); assert.equal(await ws.count('log'), 217);
  await ws.put('records', '#mine1', { tag: '#mine1', status: 'pending', wording: 'kept' });
  await post('/auth/request', { email: 'owner@x.com' }); assert.equal(await ws.count('records'), 182); // not re-seeded
  delete process.env.ROBINSON_INVITES; });
