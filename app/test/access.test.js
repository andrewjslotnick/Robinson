'use strict';
// Passwords and access: a link only sets a password, wrong passwords lock the email, and an admin invites and removes people.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
process.env.ROBINSON_WORKSPACES = fs.mkdtempSync(path.join(require('os').tmpdir(), 'rob-acc-'));
const auth = require('../src/auth'), server = require('../src/server'), { workspace, close, db } = require('../src/db'), { redeem } = require('./helpers');
let base; const sent = [];
test.before(async () => {
  server.mailer.send = async (to, link, opts) => sent.push({ to, link, opts });
  await auth.grant('boss@x.com', 'acme'); await auth.grantRole('boss@x.com', 'admin'); await auth.grant('staff@x.com', 'acme'); await auth.grant('zed@x.com', 'zed'); await auth.grant('late@x.com', 'acme');
  await workspace('acme').put('meta', 'client', { name: 'Acme', createdAt: '2026-01-01T00:00:00.000Z' });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + server.address().port; });
test.after(async () => { server.close(); await close(); });
const post = (u, b, h) => fetch(base + u, { method: 'POST', headers: h, body: JSON.stringify(b) });
const cookieFor = async email => { sent.length = 0; await post('/auth/request', { email }); return (await redeem(sent[0].link, base)).cookie; };
const members = (c, m, id, body) => fetch(base + '/api/clients/acme/members' + (id ? '/' + encodeURIComponent(id) : ''), { method: m, headers: { cookie: c }, body: body && JSON.stringify(body) });

test('opening the emailed link signs no one in and does not use it up; saving a password does, once', async () => {
  sent.length = 0; await post('/auth/request', { email: 'staff@x.com' });
  const link = sent[0].link.replace('http://127.0.0.1:3000', base), token = new URL(link).searchParams.get('token');
  for (let i = 0; i < 3; i++) { const r = await fetch(link, { redirect: 'manual' }); assert.equal(r.status, 302); assert.match(r.headers.get('location'), /^\/signin\?token=/); assert.ok(!r.headers.get('set-cookie')); }
  const short = await post('/auth/password', { token, password: 'short' }); assert.equal(short.status, 400, 'a too-short password is refused');
  assert.equal((await post('/auth/password', { token, password: 'x'.repeat(201) })).status, 400);
  const ok = await post('/auth/password', { token, password: 'a-good-password' }); assert.equal(ok.status, 200, 'the refused tries did not use the link up');
  assert.ok(!ok.headers.get('set-cookie'), 'saving a password does not sign in');
  assert.equal((await post('/auth/password', { token, password: 'another-password' })).status, 401, 'a second use fails');
  assert.equal((await fetch(base + '/api/me')).status, 401);
});
test('the password is stored as a salted hash, never as text', async () => {
  const r = (await (await db()).execute({ sql: 'SELECT hash FROM credentials WHERE email=?', args: ['staff@x.com'] })).rows[0];
  assert.match(r.hash, /^scrypt1\$[\w-]{20,}\$[\w-]{60,}$/); assert.ok(!r.hash.includes('a-good-password'));
  await auth.setPassword('salt@x.com', 'same-password'); await auth.setPassword('salt2@x.com', 'same-password');
  const h = async e => (await (await db()).execute({ sql: 'SELECT hash FROM credentials WHERE email=?', args: [e] })).rows[0].hash; assert.notEqual(await h('salt@x.com'), await h('salt2@x.com'));
});
test('only the right email and password sign in, and a wrong email looks the same as a wrong password', async () => {
  const wrongPw = await post('/auth/login', { email: 'staff@x.com', password: 'nope-nope-nope' }), wrongEmail = await post('/auth/login', { email: 'nobody@x.com', password: 'a-good-password' });
  assert.equal(wrongPw.status, 401); assert.equal(wrongEmail.status, 401); assert.deepEqual(await wrongPw.json(), await wrongEmail.json());
  assert.equal((await post('/auth/login', { email: 'late@x.com', password: 'anything-at-all' })).status, 401, 'invited but no password yet');
  assert.equal((await post('/auth/login', { email: 'staff@x.com' })).status, 401); assert.equal((await post('/auth/login', { email: 'staff@x.com', password: ['a-good-password'] })).status, 401);
  const ok = await post('/auth/login', { email: ' Staff@X.com ', password: 'a-good-password', next: '//evil.example' }); assert.equal(ok.status, 200);
  assert.equal((await ok.json()).next, '/proto', 'only a path on this site is returned to');
  assert.match(ok.headers.get('set-cookie'), /HttpOnly/);
});
test('Remember this device decides how long the session lasts', async () => {
  const lifetime = async remember => { const r = await post('/auth/login', { email: 'staff@x.com', password: 'a-good-password', remember }); const c = r.headers.get('set-cookie'); const t = c.split(';')[0].split('=')[1];
    return { maxAge: /Max-Age=(\d+)/.exec(c), ok: !!(await auth.userFor(t, Date.now() + 13 * 864e5)), twelveH: !!(await auth.userFor(t, Date.now() + 11 * 36e5)), after: !!(await auth.userFor(t, Date.now() + 13 * 36e5)) }; };
  const on = await lifetime(true); assert.equal(on.maxAge[1], '1209600'); assert.ok(on.ok);
  const off = await lifetime(false); assert.equal(off.maxAge, null, 'a browser-session cookie'); assert.ok(off.twelveH); assert.equal(off.after, false, 'gone after 12 hours');
});
test('five wrong passwords lock the email for 15 minutes, even for the right password; a reset opens it', async () => {
  await auth.setPassword('lock@x.com', 'the-real-password'); await auth.grant('lock@x.com', 'acme');
  for (let i = 0; i < 4; i++) assert.equal((await post('/auth/login', { email: 'lock@x.com', password: 'wrong-wrong-' + i })).status, 401);
  const fifth = await post('/auth/login', { email: 'lock@x.com', password: 'wrong-wrong-4' }); assert.equal(fifth.status, 429); assert.match((await fifth.json()).error, /Try again in 15 minutes/);
  assert.equal((await post('/auth/login', { email: 'lock@x.com', password: 'the-real-password' })).status, 429, 'locked even with the right password');
  assert.equal((await auth.login('lock@x.com', 'the-real-password', false, Date.now() + 16 * 60e3)).ok, true, 'open again after 15 minutes');
  for (let i = 0; i < 5; i++) await post('/auth/login', { email: 'ghost@x.com', password: 'wrong-wrong-' + i });
  assert.equal((await post('/auth/login', { email: 'ghost@x.com', password: 'wrong-wrong-9' })).status, 429, 'unknown emails lock the same way');
  sent.length = 0; await post('/auth/request', { email: 'lock@x.com' }); await redeem(sent[0].link, base);
  assert.equal((await post('/auth/login', { email: 'lock@x.com', password: 'test-password-1' })).status, 200, 'a new password clears the lock');
});
test('resetting a password signs out every other session', async () => {
  const c = await cookieFor('staff@x.com'); assert.equal((await fetch(base + '/api/me', { headers: { cookie: c } })).status, 200);
  sent.length = 0; await post('/auth/request', { email: 'staff@x.com' }); const r = await redeem(sent[0].link, base);
  assert.equal((await fetch(base + '/api/me', { headers: { cookie: c } })).status, 401, 'the old session is gone'); assert.equal((await fetch(base + '/api/me', { headers: { cookie: r.cookie } })).status, 200);
});
test('a link is sent only to an invited email, and no more than one a minute', async () => {
  sent.length = 0; await post('/auth/request', { email: 'nobody@x.com' }); assert.equal(sent.length, 0);
  process.env.ROBINSON_LINK_THROTTLE_MS = '60000';
  try { sent.length = 0; await post('/auth/request', { email: 'zed@x.com' }); await post('/auth/request', { email: 'zed@x.com' }); assert.equal(sent.length, 1, 'the second one inside a minute is not sent'); }
  finally { process.env.ROBINSON_LINK_THROTTLE_MS = '0'; }
});
test('only an administrator can see or change who has access', async () => {
  const staff = await cookieFor('staff@x.com');
  for (const [m, id, b] of [['GET'], ['POST', null, { email: 'x@y.com' }], ['DELETE', 'staff@x.com']]) assert.equal((await members(staff, m, id, b)).status, 403, m);
  assert.equal((await fetch(base + '/api/clients/acme/members')).status, 401);
  assert.equal((await (await fetch(base + '/api/me', { headers: { cookie: staff } })).json()).can.invite, false);
  assert.equal((await (await fetch(base + '/api/me', { headers: { cookie: await cookieFor('boss@x.com') } })).json()).can.invite, true);
});
test('an invite grants that client only; the invitee sets a password from a 7 day link and gets in', async () => {
  const boss = await cookieFor('boss@x.com'); sent.length = 0;
  assert.equal((await members(boss, 'POST', null, { email: 'not an email' })).status, 400); assert.equal(sent.length, 0);
  assert.equal((await members(boss, 'POST', null, { email: ' Dana@Advisor.com ' })).status, 200);
  assert.equal(sent.length, 1); assert.equal(sent[0].to, 'dana@advisor.com'); assert.equal(sent[0].opts.invite.client, 'Acme'); assert.equal(sent[0].opts.invite.by, 'boss@x.com'); assert.equal(sent[0].opts.invite.existing, false);
  assert.match(sent[0].link, /\/auth\/callback\?token=/);
  assert.equal((await post('/auth/login', { email: 'dana@advisor.com', password: 'anything-at-all' })).status, 401, 'no way in before a password is set');
  const dana = await redeem(sent[0].link, base); assert.equal(dana.status, 200);
  const me = await (await fetch(base + '/api/me', { headers: { cookie: dana.cookie } })).json(); assert.deepEqual(me.clients, ['acme']); assert.equal(me.can.invite, false);
  assert.equal((await fetch(base + '/api/clients/zed/records', { headers: { cookie: dana.cookie } })).status, 403);
  const t = await auth.requestLink('dana@advisor.com', 0, 7 * 864e5, 0); assert.ok(await auth.consumeLink(t, 6 * 864e5), 'the invite window is 7 days, not 15 minutes');
  assert.ok((await (await members(boss, 'GET')).json()).some(x => x.email === 'dana@advisor.com'));
  assert.ok((await workspace('acme').rows('meta')).some(x => /^invite-/.test(x.id) && x.email === 'dana@advisor.com'), 'the invite is recorded');
});
test('inviting someone who already has a password sends a sign-in notice, not a link to set one', async () => {
  const boss = await cookieFor('boss@x.com'); await auth.grant('zed@x.com', 'zed'); await auth.setPassword('zed@x.com', 'zeds-own-password'); sent.length = 0;
  assert.equal((await members(boss, 'POST', null, { email: 'zed@x.com' })).status, 200);
  assert.equal(sent[0].opts.invite.existing, true); assert.match(sent[0].link, /\/signin$/);
  assert.equal((await post('/auth/login', { email: 'zed@x.com', password: 'zeds-own-password' })).status, 200, 'their password still works');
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
