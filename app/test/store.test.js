'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.ROBINSON_WORKSPACES = fs.mkdtempSync(path.join(os.tmpdir(), 'rob-store-'));
const auth = require('../src/auth'), server = require('../src/server'), { workspace, close } = require('../src/db');
let base, sent = [], down = false;
server.llm = { model: 'fake', async complete({ user }) { if (down) throw new Error('model down');
  const bad = /CONTRADICTION/.test(user); return JSON.stringify({ verdict: bad ? 'contradicts' : 'none', against: bad ? ['#x1'] : [], confidence: 'high', reason: 'fake' }); } };
test.before(async () => { server.mailer.send = async (to, link) => sent.push(link);
  await auth.grant('a@x.com', 'ca'); await auth.grant('b@x.com', 'cb');
  await workspace('ca').put('meta', 'client', { name: 'Client A', accent: 'Terracotta', createdAt: '2026-01-01T00:00:00Z' }); workspace('cb');
  await new Promise(r => server.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + server.address().port; });
test.after(async () => { server.close(); await close(); });
async function cookie(email) { sent.length = 0; await fetch(base + '/auth/request', { method: 'POST', body: JSON.stringify({ email }) });
  return (await require('./helpers').redeem(sent[0], base)).cookie; }
const rec = (tag, extra) => Object.assign({ tag, type: 'claim', name: null, wording: 'A plain statement about audits.', status: 'pending', rev: 1, legacy: { key: 'narrative.how' }, sourceDate: '2026-12-17' }, extra);
const call = (c, method, p, b) => fetch(base + '/api/clients/ca/store/' + p, { method, headers: { cookie: c }, body: b ? JSON.stringify(b) : undefined }).then(async r => ({ s: r.status, j: await r.json() }));

test('store needs sign-in and stays inside the signed-in client', async () => {
  assert.equal((await fetch(base + '/api/clients/ca/store/records')).status, 401);
  const a = await cookie('a@x.com');
  assert.equal((await fetch(base + '/api/clients/cb/store/records', { headers: { cookie: a } })).status, 403);
  assert.equal((await fetch(base + '/api/clients/cb/store/records', { method: 'PUT', headers: { cookie: a }, body: JSON.stringify({ data: rec('#x9') }) })).status, 403); });
test('client list is the signed-in user\'s clients, with profile from meta', async () => {
  const a = await cookie('a@x.com'), r = await (await fetch(base + '/api/store/clients', { headers: { cookie: a } })).json();
  assert.deepEqual(r.map(x => x.id), ['ca']); assert.equal(r[0].data.name, 'Client A'); });
test('unknown collection and bad ids are refused', async () => {
  const a = await cookie('a@x.com');
  assert.equal((await call(a, 'GET', 'users')).s, 404); assert.equal((await call(a, 'PUT', 'log/..%2Fx', { data: {} })).s, 400);
  assert.equal((await call(a, 'PUT', 'records/x1', { data: 'str' })).s, 400); });
test('clean proposal is written; non-record writes are not gated', async () => {
  const a = await cookie('a@x.com');
  assert.equal((await call(a, 'PUT', 'records/x1', { data: rec('#x1') })).s, 200);
  assert.equal((await call(a, 'GET', 'records')).j[0].id, 'x1');
  assert.equal((await call(a, 'PUT', 'log/l9', { data: { action: 'note', at: '2026-12-17' } })).s, 200);
  assert.equal((await call(a, 'DELETE', 'log/l9')).s, 200); assert.ok(!(await call(a, 'GET', 'log')).j.some(l => l.data.action === 'note')); });
test('flagged proposal answers 409 until a reason is sent; the reason is logged', async () => {
  const a = await cookie('a@x.com'), bad = rec('#x2', { wording: 'CONTRADICTION: everything is automated.' });
  const r = await call(a, 'PUT', 'records/x2', { data: bad }); assert.equal(r.s, 409); assert.equal(r.j.blocked, true); assert.equal(r.j.checks[0].check.status, 'flagged'); assert.ok(r.j.checks[0].input, 'the dialog names the input, not the id');
  assert.equal(await workspace('ca').get('records', 'x2'), null);
  assert.equal((await call(a, 'PUT', 'records/x2', { data: bad, acknowledge: 'ok' })).s, 409); // too short to count
  const ok = await call(a, 'PUT', 'records/x2', { data: bad, acknowledge: 'Intentional variant' }); assert.equal(ok.s, 200); assert.ok(ok.j.checked[0].input, 'the notice names the input, not the id');
  const log = (await call(a, 'GET', 'log')).j.map(x => x.data).filter(l => l.tag === '#x2'); assert.equal(log[0].acknowledged, 'Intentional variant'); assert.equal(log[0].by, 'a@x.com'); });
test('model outage fails closed: unchecked, not clear', async () => {
  const a = await cookie('a@x.com'); down = true; const r = await call(a, 'PUT', 'records/x3', { data: rec('#x3', { wording: 'Another plain statement.' }) }); down = false;
  assert.equal(r.s, 409); assert.equal(r.j.checks[0].check.status, 'unchecked'); });
test('a pending change on an approved record is gated; approving is not', async () => {
  const a = await cookie('a@x.com'), ws = workspace('ca');
  await ws.put('records', 'x4', rec('#x4', { status: 'approved', wording: 'Approved wording about audits.', approvedBy: 'a@x.com', approvedAt: '2026-12-01T00:00:00Z' }));
  const chg = rec('#x4', { status: 'approved', wording: 'Approved wording about audits.', legacy: { key: 'narrative.how', pend: { state: 'change', pos: 0, item: { name: null, wording: 'CONTRADICTION: now it is different.' } } } });
  assert.equal((await call(a, 'PUT', 'records/x4', { data: chg })).s, 409);
  down = true; const ap = rec('#x5', { status: 'approved' }); assert.equal((await call(a, 'PUT', 'records/x5', { data: ap })).s, 200); down = false; }); // no model call on approval
test('retire is gated by the restated-fact check', async () => {
  const a = await cookie('a@x.com'), ws = workspace('ca');
  await ws.put('records', 'x6', rec('#x6', { status: 'approved', wording: 'CONTRADICTION about the old claim.' }));
  const r = await call(a, 'PUT', 'records/x6', { data: rec('#x6', { status: 'retired', wording: 'CONTRADICTION about the old claim.' }) });
  assert.equal(r.s, 409); assert.equal(r.j.checks[0].trigger, 'retire');
  assert.equal((await call(a, 'PUT', 'records/x6', { data: rec('#x6', { status: 'retired', wording: 'CONTRADICTION about the old claim.' }), acknowledge: 'Replaced by x7' })).s, 200);
  assert.equal((await ws.get('records', 'x6')).status, 'retired'); });

test('a clean write says what was checked, so a pass is not silent', async () => {
  const a = await cookie('a@x.com');
  const r = await call(a, 'PUT', 'records/chk1', { data: rec('#chk1', { wording: 'Our kitchens run on solar power and compost every scrap.', legacy: { key: 'look.palette' } }) });
  assert.equal(r.s, 200);
  assert.equal(r.j.checked.length, 1);
  assert.equal(r.j.checked[0].status, 'clear');
  assert.equal(r.j.checked[0].trigger, 'submit_for_approval');
  assert.equal(typeof r.j.checked[0].compared, 'number');
  assert.equal(r.j.checked[0].model, 'none');
  const plain = await call(a, 'PUT', 'cal/c1', { data: { n: 1 } });
  assert.equal(plain.j.checked, undefined, 'writes that are not proposals report nothing');
});

// The prototype writes 'entries' (its old shape) while a client has no records. Those saves must be checked like record writes.
const entry = (key, value) => ({ key, live: null, pending: { value, source: 'Typed in Robinson', by: 'Andrew', at: '2026-12-21T14:00:00Z' } });
test('a first save to entries becomes a checked record, and the entry itself is not stored', async () => {
  const a = await cookie('a@x.com'), before = (await call(a, 'GET', 'log')).j.length;
  const r = await call(a, 'PUT', 'entries/purpose.mission', { data: entry('purpose.mission', 'Hospitals lose revenue to denials they could have prevented.') });
  assert.equal(r.s, 200); assert.equal(r.j.checked[0].status, 'clear'); assert.equal(r.j.checked[0].trigger, 'submit_for_approval');
  const recs = (await call(a, 'GET', 'records')).j.map(x => x.data).filter(x => x.legacy.key === 'purpose.mission');
  assert.equal(recs.length, 1); assert.equal(recs[0].status, 'pending'); assert.match(recs[0].wording, /Hospitals lose revenue/);
  assert.equal((await call(a, 'GET', 'entries')).j.length, 0);
  assert.ok((await call(a, 'GET', 'log')).j.length > before); });
test('a flagged first save to entries is held, writes nothing, and goes through with a reason', async () => {
  const a = await cookie('a@x.com'), e = entry('purpose.vision', 'CONTRADICTION: a vision.'), n = (await call(a, 'GET', 'records')).j.length;
  const r = await call(a, 'PUT', 'entries/purpose.vision', { data: e }); assert.equal(r.s, 409); assert.equal(r.j.blocked, true);
  assert.equal((await call(a, 'GET', 'records')).j.length, n);
  assert.equal((await call(a, 'PUT', 'entries/purpose.vision', { data: e, acknowledge: 'Reviewed by hand' })).s, 200);
  assert.equal((await call(a, 'GET', 'records')).j.length, n + 1); });
test('a list entry saved through entries yields one gated record per item, and a model outage holds it', async () => {
  const a = await cookie('a@x.com'), v = [{ name: 'Precision', desc: 'A claim is right or it is wrong.' }, { name: 'Accountability', desc: 'A named person approves.' }];
  down = true; const held = await call(a, 'PUT', 'entries/purpose.values', { data: entry('purpose.values', v) }); down = false;
  assert.equal(held.s, 409); assert.ok(held.j.checks.every(c => c.check.status === 'unchecked'));
  assert.equal((await call(a, 'GET', 'records')).j.filter(x => x.data.legacy.key === 'purpose.values').length, 0);
  assert.equal((await call(a, 'PUT', 'entries/purpose.values', { data: entry('purpose.values', v) })).s, 200);
  assert.equal((await call(a, 'GET', 'records')).j.filter(x => x.data.legacy.key === 'purpose.values').length, 2); });

test('the model is shown a record\'s name as well as its wording', async () => {
  const a = await cookie('a@x.com'); let seen = '';
  const keep = server.llm.complete; server.llm.complete = async (x) => { seen = x.user; return keep.call(server.llm, x); };
  const r = await call(a, 'PUT', 'records/h1', { data: rec('#h1', { name: '#DenialPrevention', wording: 'Type: Campaign\nUsed on: LinkedIn', legacy: { key: 'voice.hashtags' } }) });
  server.llm.complete = keep; assert.equal(r.s, 200);
  assert.match(seen, /#DenialPrevention\. Type: Campaign/); });
test('renaming a pending record, with the same wording, is checked again', async () => {
  const a = await cookie('a@x.com'); let calls = 0;
  const keep = server.llm.complete; server.llm.complete = async (x) => { calls++; return keep.call(server.llm, x); };
  await call(a, 'PUT', 'records/h2', { data: rec('#h2', { name: 'Alpha', wording: 'Same words.', legacy: { key: 'voice.words' } }) });
  const n = calls; await call(a, 'PUT', 'records/h2', { data: rec('#h2', { name: 'Beta', wording: 'Same words.', legacy: { key: 'voice.words' } }) });
  server.llm.complete = keep; assert.equal(calls, n + 1); });

test('a flagged entry saved with a reason keeps that reason on the pending entry, and a clean save clears it', async () => {
  const a = await cookie('a@x.com'), mk = w => rec('#x7', { wording: w, legacy: { key: 'narrative.how', pendMeta: { by: 'a@x.com', at: '2026-12-29T10:00:00Z', source: 'Test' }, pendPos: 0 } });
  const flagged = await call(a, 'PUT', 'records/x7', { data: mk('CONTRADICTION: nothing is manual.'), acknowledge: 'Both are true for different products' }); assert.equal(flagged.s, 200);
  assert.equal((await workspace('ca').get('records', 'x7')).legacy.pendMeta.checkReason, 'Both are true for different products', 'the reason travels with the entry');
  for (const r of await workspace('ca').records()) if (r.tag !== '#x7' && /CONTRADICTION/.test(String(r.wording))) await workspace('ca').del('records', String(r.tag).replace(/^#/, '')); // the stand-in model flags any prompt that quotes one
  const clean = await call(a, 'PUT', 'records/x7', { data: Object.assign(mk('A calm statement about reviews.'), { legacy: Object.assign({}, (await workspace('ca').get('records', 'x7')).legacy) }) }); assert.equal(clean.s, 200, JSON.stringify(clean.j));
  assert.equal((await workspace('ca').get('records', 'x7')).legacy.pendMeta.checkReason, undefined, 'a clean check clears an older reason'); });
