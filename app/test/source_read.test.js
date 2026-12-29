'use strict';
// Source reading: the one model call behind Run Robinson. Members only, capped, logged, and it changes no entry.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.ROBINSON_WORKSPACES = fs.mkdtempSync(path.join(os.tmpdir(), 'rob-sr-'));
process.env.ROBINSON_SOURCE_PER_HOUR = '4'; // the limit under test, read when the module loads
const auth = require('../src/auth'), server = require('../src/server'), { workspace, close } = require('../src/db');
let base, sent = [], seen = [], reply = '{"results":[]}';
server.llm = { model: 'fake', async complete(req) { seen.push(req); if (reply instanceof Error) throw reply; return reply; } };
test.before(async () => {
  server.mailer.send = async (to, link) => sent.push(link);
  await auth.grant('a@x.com', 'ca'); await auth.grant('b@x.com', 'cb');
  const ws = workspace('ca'); await ws.put('meta', 'client', { name: 'Client A' }); await ws.put('records', 'p1', { tag: '#p1', status: 'approved', legacy: { key: 'purpose.mission' } });
  workspace('cb'); await new Promise(r => server.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + server.address().port; await new Promise(r => setTimeout(r, 400)); });
test.after(async () => { server.close(); await close(); });
async function cookie(email) { sent.length = 0; await fetch(base + '/auth/request', { method: 'POST', body: JSON.stringify({ email }) }); return (await require('./helpers').redeem(sent[0], base)).cookie; }
const read = async (b, who = 'a@x.com', client = 'ca') => { const c = who && await cookie(who); const r = await fetch(base + '/api/clients/' + client + '/source-read', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, c ? { cookie: c } : {}), body: JSON.stringify(b) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {} return { s: r.status, j, t }; };

test('signed out and other clients are refused, and the model is not called', async () => {
  seen.length = 0;
  assert.equal((await read({ prompt: 'x' }, null)).s, 401);
  assert.equal((await read({ prompt: 'x' }, 'b@x.com', 'ca')).s, 403, 'a member of another client has no access');
  assert.equal(seen.length, 0); });

test('a prompt is required and capped', async () => {
  seen.length = 0;
  assert.equal((await read({})).s, 400); assert.equal((await read({ prompt: '   ' })).s, 400); assert.equal((await read({ prompt: 42 })).s, 400);
  const r = await read({ prompt: 'x'.repeat(300001) }); assert.equal(r.s, 413); assert.match(r.j.error, /too long/);
  assert.equal(seen.length, 0, 'nothing reaches the model'); });

test('the model text comes back as it is, the call is logged, and no entry changes', async () => {
  const before = JSON.stringify(await workspace('ca').records());
  reply = '{"results":[{"key":"audience.icp","status":"gap"}]}'; seen.length = 0;
  const r = await read({ prompt: 'Rules...\n=== SOURCE id=s1 ===\nHospitals lose money to denials.' });
  assert.equal(r.s, 200, r.t); assert.equal(r.j.text, reply);
  assert.equal(seen.length, 1); assert.match(seen[0].user, /Hospitals lose money/); assert.match(seen[0].system, /never invent/);
  const calls = await workspace('ca').modelCalls(), last = calls[calls.length - 1];
  assert.equal(last.trigger, 'source_read'); assert.equal(last.prompt_version, 'source_read_v1'); assert.equal(last.model, 'fake'); assert.equal(last.output, reply);
  assert.equal(JSON.stringify(await workspace('ca').records()), before, 'reading proposes nothing by itself'); });

test('a model failure is a 502 with the error logged, not a made-up answer', async () => {
  reply = new Error('model down'); const r = await read({ prompt: 'Rules...' }); assert.equal(r.s, 502); assert.match(r.j.error, /Try again/); assert.equal(r.j.text, undefined);
  const calls = await workspace('ca').modelCalls(), last = calls[calls.length - 1]; assert.equal(last.trigger, 'source_read'); assert.match(last.error, /model down/); reply = '{"results":[]}'; });

test('each client has an hourly limit, and another client is not affected', async () => {
  const used = (await workspace('ca').modelCalls()).filter(c => c.trigger === 'source_read').length; // earlier tests already used some of the 4
  let last; for (let i = used; i < 4; i++) { last = await read({ prompt: 'Rules ' + i }); assert.equal(last.s, 200, 'call ' + i); }
  const over = await read({ prompt: 'one too many' }); assert.equal(over.s, 429); assert.match(over.j.error, /limited to 4 model calls an hour/);
  assert.equal((await read({ prompt: 'other client' }, 'b@x.com', 'cb')).s, 200, 'client B has its own allowance'); });

test('source text is kept per client: members only, round trip, replace, delete, capped', async () => {
  const a = await cookie('a@x.com'), b = await cookie('b@x.com'), u = id => base + '/api/clients/ca/source-text/' + id;
  const put = (c, id, text) => fetch(u(id), { method: 'PUT', headers: { cookie: c, 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  assert.equal((await fetch(u('s1'))).status, 401); assert.equal((await put(b, 's1', 'x')).status, 403, 'another client cannot write'); assert.equal((await fetch(u('s1'), { headers: { cookie: b } })).status, 403, 'or read');
  assert.equal((await fetch(u('s1'), { headers: { cookie: a } })).status, 404, 'nothing stored yet');
  assert.equal((await put(a, 's1', 'Hospitals lose money to denials.\nSecond line.')).status, 200);
  const got = await fetch(u('s1'), { headers: { cookie: a } }); assert.equal(got.status, 200); assert.match(got.headers.get('content-type'), /text\/plain/); assert.equal(await got.text(), 'Hospitals lose money to denials.\nSecond line.', 'line breaks survive');
  await put(a, 's1', 'Replaced.'); assert.equal(await (await fetch(u('s1'), { headers: { cookie: a } })).text(), 'Replaced.');
  assert.equal((await put(a, 's2', '   ')).status, 400); assert.equal((await put(a, 's2', 'x'.repeat(200001))).status, 413); assert.equal((await put(a, 'bad id!', 'x')).status, 400);
  assert.equal((await fetch(u('s1'), { method: 'DELETE', headers: { cookie: a } })).status, 200); assert.equal((await fetch(u('s1'), { headers: { cookie: a } })).status, 404, 'removing the source removes its text');
  const src = await workspace('ca').docs('sources'); assert.equal(src.length, 0, 'the text never lands in the sources collection that every page load reads'); });
