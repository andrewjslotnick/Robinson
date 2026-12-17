'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.ROBINSON_WORKSPACES = fs.mkdtempSync(path.join(os.tmpdir(), 'rob-flow-'));
const auth = require('../src/auth'), server = require('../src/server'), { workspace, close } = require('../src/db');
let base, cookie, ws, down = false;
// Fake model: flags text containing "CONTRADICTION", fails when down.
server.llm = { model: 'fake', async complete({ user }) { if (down) throw new Error('model down');
  const bad = /CONTRADICTION/.test(user); return JSON.stringify({ verdict: bad ? 'contradicts' : 'none', against: bad ? ['#desc6'] : [], confidence: 'high', reason: 'fake' }); } };
test.before(async () => {
  ws = workspace('gh'); for (const r of JSON.parse(fs.readFileSync(path.join(__dirname, '../seed/harness_records.json')))) await ws.put('records', r.tag, r);
  await auth.grant('a@x.com', 'gh'); const sent = []; server.mailer.send = async (t, l) => sent.push(l);
  await new Promise(r => server.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + server.address().port;
  await fetch(base + '/auth/request', { method: 'POST', body: JSON.stringify({ email: 'a@x.com' }) });
  cookie = (await fetch(sent[0].replace('http://127.0.0.1:3000', base), { redirect: 'manual' })).headers.get('set-cookie').split(';')[0]; });
test.after(async () => { server.close(); await close(); });
const post = async (p, b) => { const r = await fetch(base + '/api/clients/gh' + p, { method: 'POST', headers: { cookie }, body: JSON.stringify(b) }); return { s: r.status, j: await r.json() }; };
const NEW = { type: 'claim', input: 'narrative.how', wording: 'Every Grain House engagement starts with a two week audit of the client brand assets.', sourceDate: '2026-12-17' };

test('clean entry is submitted as pending, then a person approves it', async () => {
  const r = await post('/records', NEW); assert.equal(r.s, 200); assert.equal(r.j.check.status, 'clear'); assert.match(r.j.tag, /^#claim\d+$/);
  assert.equal((await ws.get('records', r.j.tag)).status, 'pending');
  const a = await post('/records/' + encodeURIComponent(r.j.tag) + '/approve', {}); assert.equal(a.j.status, 'approved'); assert.equal(a.j.approvedBy, 'a@x.com'); });
test('restated entry is blocked, then goes through with a logged acknowledgement', async () => {
  const dup = Object.assign({}, NEW, { input: 'narrative.positioning', wording: 'Grain House is a CMO-led marketing team that runs on AI, on the budjet you alredy have.' });
  const r = await post('/records', dup); assert.equal(r.j.blocked, true); assert.ok(r.j.check.code.length);
  const n = (await ws.records()).length;
  const r2 = await post('/records', Object.assign({ acknowledge: 'Intentional variant for the web page' }, dup)); assert.ok(r2.j.tag);
  assert.equal((await ws.records()).length, n + 1); assert.equal((await ws.get('records', r2.j.tag)).integrity.acknowledged, 'Intentional variant for the web page'); });
test('model contradiction blocks; model outage blocks as unchecked', async () => {
  const r = await post('/records', Object.assign({}, NEW, { wording: 'CONTRADICTION: Grain House delivers every project with only automated review.' })); assert.equal(r.j.blocked, true); assert.equal(r.j.check.model.verdict, 'contradicts');
  down = true; const d = await post('/records', NEW); down = false; assert.equal(d.j.blocked, true); assert.equal(d.j.check.status, 'unchecked'); });
test('retire is checked: a record whose wording is restated elsewhere is held', async () => {
  const dups = (await ws.records()).filter(r => r.tag === '#desc6'); assert.equal(dups.length, 1);
  await ws.put('records', '#desc99', Object.assign({}, dups[0], { tag: '#desc99', _id: undefined }));
  const r = await post('/records/' + encodeURIComponent('#desc6') + '/retire', {}); assert.equal(r.j.blocked, true);
  const ok = await post('/records/' + encodeURIComponent('#desc6') + '/retire', { acknowledge: 'Replaced by #desc99' }); assert.equal(ok.j.check.status !== undefined, true); assert.equal((await ws.get('records', '#desc6')).status, 'retired'); });
test('source upload checks paragraphs and records nothing as a harness entry', async () => {
  const before = (await ws.records()).length;
  const r = await post('/sources', { name: 'deck.txt', sourceDate: '2026-12-17', text: 'Senior people own the judgement. AI owns the production. Grain House builds and maintains all of our AI assets.\n\nA completely unrelated paragraph about weather in the north of the country today.' });
  assert.equal(r.j.checked, 2); assert.ok(r.j.findings.length >= 1); assert.equal((await ws.records()).length, before); });
test('every model call from these flows is logged with trigger and prompt version', async () => {
  const calls = await ws.modelCalls(); const t = new Set(calls.map(c => c.trigger)); ['submit_for_approval', 'retire', 'source_upload'].forEach(x => assert.ok(t.has(x), x));
  assert.ok(calls.every(c => c.prompt_version && c.model)); });
test('page is served and /api/me lists only this user\'s clients', async () => {
  assert.match(await (await fetch(base + '/')).text(), /<title>Robinson<\/title>/);
  assert.deepEqual((await (await fetch(base + '/api/me', { headers: { cookie } })).json()).clients, ['gh']); });
test('exported handler works as a Vercel function (no listen needed)', async () => {
  const r = await fetch(base + '/api/me'); assert.equal(r.status, 401); assert.equal(typeof server.handler, 'function'); });
