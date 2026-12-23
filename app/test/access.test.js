'use strict';
// Advisor access: opening a sign-in link must not use it up (mail scanners open links), an admin can invite and remove people, nobody else can.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
process.env.ROBINSON_WORKSPACES = fs.mkdtempSync(path.join(require('os').tmpdir(), 'rob-acc-'));
const auth = require('../src/auth'), server = require('../src/server'), { workspace, close } = require('../src/db'), { redeem } = require('./helpers');
let base; const sent = [];
test.before(async () => {
  server.mailer.send = async (to, link, opts) => sent.push({ to, link, opts });
  await auth.grant('boss@x.com', 'acme'); await auth.grantRole('boss@x.com', 'admin'); await auth.grant('staff@x.com', 'acme'); await auth.grant('zed@x.com', 'zed');
  await workspace('acme').put('meta', 'client', { name: 'Acme', createdAt: '2026-01-01T00:00:00.000Z' });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + server.address().port; });
test.after(async () => { server.close(); await close(); });
const cookieFor = async email => { sent.length = 0; await fetch(base + '/auth/request', { method: 'POST', body: JSON.stringify({ email }) }); return (await redeem(sent[0].link, base)).cookie; };
const members = (c, m, id, body) => fetch(base + '/api/clients/acme/members' + (id ? '/' + encodeURIComponent(id) : ''), { method: m, headers: { cookie: c }, body: body && JSON.stringify(body) });

test('opening the emailed link does not use it up; the Continue button does, once', async () => {
  sent.length = 0; await fetch(base + '/auth/request', { method: 'POST', body: JSON.stringify({ email: 'staff@x.com', next: '/proto' }) });
  const link = sent[0].link.replace('http://127.0.0.1:3000', base);
  for (let i = 0; i < 3; i++) { const r = await fetch(link, { redirect: 'manual' }); assert.equal(r.status, 302); assert.match(r.headers.get('location'), /^\/signin\?token=/); assert.ok(!r.headers.get('set-cookie')); }
  const ok = await redeem(link, base); assert.equal(ok.status, 200); assert.match(ok.cookie, /^rob_session=/); assert.equal(ok.body.next, '/proto');
  assert.equal((await redeem(link, base)).status, 401, 'a second use fails');
});
test('only an administrator can see or change who has access', async () => {
  const staff = await cookieFor('staff@x.com');
  for (const [m, id, b] of [['GET'], ['POST', null, { email: 'x@y.com' }], ['DELETE', 'staff@x.com']]) assert.equal((await members(staff, m, id, b)).status, 403, m);
  assert.equal((await fetch(base + '/api/clients/acme/members')).status, 401);
  assert.equal((await (await fetch(base + '/api/me', { headers: { cookie: staff } })).json()).can.invite, false);
  assert.equal((await (await fetch(base + '/api/me', { headers: { cookie: await cookieFor('boss@x.com') } })).json()).can.invite, true);
});
test('an invite grants that client only, emails a 7 day link, and the invitee gets in', async () => {
  const boss = await cookieFor('boss@x.com'); sent.length = 0;
  assert.equal((await members(boss, 'POST', null, { email: 'not an email' })).status, 400);
  assert.equal(sent.length, 0);
  const r = await members(boss, 'POST', null, { email: ' Dana@Advisor.com ' }); assert.equal(r.status, 200);
  assert.equal(sent.length, 1); assert.equal(sent[0].to, 'dana@advisor.com'); assert.equal(sent[0].opts.invite.client, 'Acme'); assert.equal(sent[0].opts.invite.by, 'boss@x.com');
  const dana = await redeem(sent[0].link, base); assert.equal(dana.status, 200);
  const me = await (await fetch(base + '/api/me', { headers: { cookie: dana.cookie } })).json();
  assert.deepEqual(me.clients, ['acme']); assert.equal(me.can.invite, false);
  assert.equal((await fetch(base + '/api/clients/zed/records', { headers: { cookie: dana.cookie } })).status, 403);
  const t = await auth.requestLink('dana@advisor.com', 0, 7 * 864e5); assert.ok(await auth.redeem(t, 6 * 864e5), 'the invite window is 7 days, not 15 minutes');
  const list = await (await members(boss, 'GET')).json(); assert.ok(list.some(x => x.email === 'dana@advisor.com'));
  assert.ok((await workspace('acme').rows('meta')).some(x => /^invite-/.test(x.id) && x.email === 'dana@advisor.com'), 'the invite is recorded');
});
test('an admin can remove access but not their own, and the person is out at once', async () => {
  const boss = await cookieFor('boss@x.com'), dana = await cookieFor('dana@advisor.com');
  assert.equal((await fetch(base + '/api/clients/acme/records', { headers: { cookie: dana } })).status, 200);
  assert.equal((await members(boss, 'DELETE', 'boss@x.com')).status, 409);
  assert.equal((await (await members(boss, 'DELETE', 'dana@advisor.com')).json()).removed, true);
  assert.equal((await fetch(base + '/api/clients/acme/records', { headers: { cookie: dana } })).status, 403);
});
test('the sign-in and invite pages are served and take no markup from the address bar', async () => {
  for (const [u, re] of [['/signin', /id="card"/], ['/invite', /id="card"/], ['/access.css', /--page/]]) { const r = await fetch(base + u); assert.equal(r.status, 200, u); assert.match(await r.text(), re, u); }
  for (const u of ['/signin.html', '/invite.html']) { const s = fs.readFileSync(path.join(__dirname, '../public', u), 'utf8'); assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|document\.write|eval\(/.test(s.replace(/<svg[\s\S]*?<\/svg>/g, '')), u); }
});
