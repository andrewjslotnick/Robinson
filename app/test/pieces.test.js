'use strict';
// Work pieces: create, edit, review, approve, export, and the gates between them.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.ROBINSON_WORKSPACES = fs.mkdtempSync(path.join(os.tmpdir(), 'rob-pieces-'));
const auth = require('../src/auth'), server = require('../src/server'), { workspace, close } = require('../src/db'), RobRecords = require('../logic/records');
let base, sent = [], seen = [], reply = null;
server.llm = { model: 'fake', async complete(req) { seen.push(req); if (reply instanceof Error) throw reply; return typeof reply === 'function' ? reply(req) : reply; } };
const E = (key, value, pending) => ({ key, live: value == null ? null : { value, by: 'a@x.com', at: '2026-12-01T00:00:00Z', source: null, evidence: [], confirmations: [], interval: null }, pending: pending == null ? null : { value: pending, by: 'a@x.com', at: '2026-12-02T00:00:00Z', source: null, evidence: [] } });
const entries = {
  'purpose.mission': E('purpose.mission', 'Hospitals lose revenue to denials they could have prevented.'),
  'purpose.vision': E('purpose.vision', null, 'PENDING-SECRET-WORDING about a future nobody approved.'),
  'proof.numbers': E('proof.numbers', [{ name: 'Initial denial rate fell from 11.4% to 8.2% across the pilot sites', description: 'Measures first-pass denials. Period: 2026.' }]),
  'voice.words': E('voice.words', [{ name: 'Denied claims', description: 'Type: Preferred term\nWrite instead: Denied claims\nReplaces: Revenue leakage, claim friction' }]),
  'voice.mechanics': E('voice.mechanics', [{ name: 'Numbers', description: 'Rule: Use numerals for every percentage and for numbers above nine' }, { name: 'Headlines', description: 'Rule: State it plainly' }]),
  'voice.tone': E('voice.tone', [{ name: 'LinkedIn posts', description: 'Formal to casual: Even\nSerious to funny: Serious' }], [{ name: 'LinkedIn posts', description: 'Formal to casual: PENDING-CHANGE-WORDING' }]),
  'voice.hashtags': E('voice.hashtags', [{ name: '#BrindleHealth', description: 'Type: Brand' }, { name: '#NoThanks', description: 'Type: Banned' }]),
  'off.never': E('off.never', [{ name: 'AI speak', description: 'Avoid "unlock", "leverage" and "seamless" in copy.' }]),
  'off.results': E('off.results', [{ name: 'Results disclaimer', description: 'Wording: Results vary with your data and systems.' }])
};
const catalog = [
  { name: 'Brand Purpose', inputs: [{ key: 'purpose.mission', name: 'Mission', kind: 'text' }, { key: 'purpose.vision', name: 'Vision', kind: 'text' }] },
  { name: 'Proof', inputs: [{ key: 'proof.numbers', name: 'Numbers', kind: 'list', fields: ['Measures'] }] },
  { name: 'Voice', inputs: ['words:Words', 'mechanics:Mechanics', 'tone:Tone', 'hashtags:Hashtags'].map(x => ({ key: 'voice.' + x.split(':')[0], name: x.split(':')[1], kind: 'list' })) },
  { name: 'Offerings', inputs: [{ key: 'off.never', name: 'Not to say', kind: 'list' }, { key: 'off.results', name: 'Results disclaimer', kind: 'list' }] }];
test.before(async () => {
  server.mailer.send = async (to, link) => sent.push(link);
  await auth.grant('a@x.com', 'ca'); await auth.grant('b@x.com', 'cb');
  const ws = workspace('ca'); await ws.put('meta', 'client', { name: 'Client A' });
  await ws.put('offerings', 'o1', { name: 'Old Product', seq: 1, retired: true }); await ws.put('offerings', 'o2', { name: 'New Product', seq: 2 });
  RobRecords.buildRecords(entries, {}).records.forEach(r => ws.put('records', String(r.tag).replace(/^#/, ''), r));
  workspace('cb'); await new Promise(r => server.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + server.address().port;
  await new Promise(r => setTimeout(r, 400)); });
test.after(async () => { server.close(); await close(); });
async function cookie(email) { sent.length = 0; await fetch(base + '/auth/request', { method: 'POST', body: JSON.stringify({ email }) });
  return (await fetch(sent[0].replace('http://127.0.0.1:3000', base), { redirect: 'manual' })).headers.get('set-cookie').split(';')[0]; }

const call = async (method, p, b, who = 'a@x.com', client = 'ca') => { const c = await cookie(who);
  const r = await fetch(base + '/api/clients/' + client + '/pieces' + p, { method, headers: { cookie: c, 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(Object.assign({ catalog }, b)) });
  return { s: r.status, j: await r.json() }; };
const make = async (text, extra) => (await call('POST', '', Object.assign({ title: 'Teaser post', text, type: 'soc', campaign: 'Launch', origin: { by: 'ask_robinson', mode: 'outside', promptVersion: 'ask_o1', question: 'Draft a post' }, cites: ['Brand Purpose / Mission'] }, extra))).j;
const CLEAN = 'Hospitals lose revenue to denials they could have prevented. Denied claims are the place to start.';
const DIRTY = 'Unlock revenue leakage fixes with 41% fewer denials. #NoThanks';

test('creating a piece checks it by code and stores where it came from; nothing is approved', async () => {
  const p = await make(CLEAN); assert.equal(p.status, 'draft'); assert.equal(p.origin.by, 'ask_robinson'); assert.equal(p.origin.promptVersion, 'ask_o1');
  assert.deepEqual(p.cites, ['Brand Purpose / Mission']); assert.equal(p.check.summary.failed, 0); assert.equal(p.check.textHash.length, 64); assert.equal(p.review, null);
  const g = await call('GET', '/' + p.id); assert.equal(g.s, 200); assert.equal(g.j.text, CLEAN); });
test('a failing text is stored with its failed rules shown', async () => {
  const p = await make(DIRTY); const fails = p.check.rows.filter(r => r.status === 'fail').map(r => r.id);
  assert.ok(fails.includes('words') && fails.includes('never') && fails.includes('figures') && fails.includes('hashtags'), fails.join()); });
test('a failed rule blocks review until a reason of 3+ characters is typed, and the reason is stored and logged', async () => {
  const p = await make(DIRTY);
  let r = await call('POST', '/' + p.id + '/submit', {}); assert.equal(r.s, 409); assert.ok(r.j.check.summary.failed >= 3); assert.equal((await call('GET', '/' + p.id)).j.status, 'draft');
  r = await call('POST', '/' + p.id + '/submit', { acknowledge: 'ok' }); assert.equal(r.s, 409);
  r = await call('POST', '/' + p.id + '/submit', { acknowledge: 'Quoting a competitor on purpose' }); assert.equal(r.s, 200); assert.equal(r.j.status, 'in_review'); assert.equal(r.j.acknowledged.reason, 'Quoting a competitor on purpose'); assert.ok(r.j.acknowledged.rules.length >= 3);
  const logs = await workspace('ca').all('log'); assert.ok(logs.some(l => l.action === 'piece-submitted' && l.id === p.id && l.acknowledged === 'Quoting a competitor on purpose')); });
test('a clean piece goes to review without a reason, then is approved by a person and exported', async () => {
  const p = await make(CLEAN); let r = await call('POST', '/' + p.id + '/submit', {}); assert.equal(r.s, 200); assert.equal(r.j.status, 'in_review'); assert.equal(r.j.acknowledged, null);
  assert.equal((await call('GET', '/' + p.id + '/export', {})).s, 409, 'not approved yet');
  r = await call('POST', '/' + p.id + '/review', { decision: 'approve', note: 'Good' }, 'a@x.com'); assert.equal(r.s, 200); assert.equal(r.j.status, 'approved'); assert.equal(r.j.approvedBy, 'a@x.com'); assert.equal(r.j.approvedHash, r.j.check.textHash);
  const x = await call('GET', '/' + p.id + '/export'); assert.equal(x.s, 200); assert.equal(x.j.text, CLEAN); assert.equal(x.j.approvedBy, 'a@x.com'); assert.deepEqual(x.j.cites, ['Brand Purpose / Mission']);
  const logs = (await workspace('ca').all('log')).filter(l => l.id === p.id).map(l => l.action); assert.deepEqual(['piece-created', 'piece-submitted', 'piece-approved', 'piece-exported'], logs); });
test('requesting changes needs a note and sends the piece back; editing then resubmitting works', async () => {
  const p = await make(CLEAN); await call('POST', '/' + p.id + '/submit', {});
  assert.equal((await call('POST', '/' + p.id + '/review', { decision: 'changes' })).s, 400);
  let r = await call('POST', '/' + p.id + '/review', { decision: 'changes', note: 'Shorter, lead with the rate' }); assert.equal(r.j.status, 'changes_requested'); assert.equal(r.j.review.note, 'Shorter, lead with the rate');
  r = await call('PUT', '/' + p.id, { text: 'Denied claims are preventable.' }); assert.equal(r.j.status, 'draft'); assert.equal(r.j.review, null);
  r = await call('POST', '/' + p.id + '/submit', {}); assert.equal(r.j.status, 'in_review'); });
test('editing an approved piece clears the approval and blocks export', async () => {
  const p = await make(CLEAN); await call('POST', '/' + p.id + '/submit', {}); await call('POST', '/' + p.id + '/review', { decision: 'approve' });
  const r = await call('PUT', '/' + p.id, { text: CLEAN + ' One more line.' }); assert.equal(r.j.status, 'draft'); assert.equal(r.j.approvedBy, undefined); assert.equal(r.j.approvedHash, undefined);
  assert.equal((await call('GET', '/' + p.id + '/export')).s, 409); });
test('only a piece in review can be approved; a draft cannot', async () => {
  const p = await make(CLEAN); assert.equal((await call('POST', '/' + p.id + '/review', { decision: 'approve' })).s, 409); assert.equal((await call('POST', '/' + p.id + '/submit', {})).s, 200); assert.equal((await call('POST', '/' + p.id + '/submit', {})).s, 409, 'already in review'); });
test('a rule that starts failing after submission blocks approval unless a reason was recorded', async () => {
  const p = await make(CLEAN); assert.equal((await call('POST', '/' + p.id + '/submit', {})).s, 200);
  const ws = workspace('ca'), rec = (await ws.rows('records')).find(r => r.legacy && r.legacy.key === 'off.never'), live = await ws.get('records', rec.id);
  assert.match(live.wording, /"seamless"/, 'fixture: the never-say line is present');
  await ws.put('records', rec.id, Object.assign({}, live, { wording: live.wording.replace('"seamless"', '"Denied claims"') }));
  try {
    const r = await call('POST', '/' + p.id + '/review', { decision: 'approve' });
    assert.equal(r.s, 409); assert.match(r.j.error, /rule now fails/); assert.ok(r.j.failed.length >= 1);
    assert.equal((await call('GET', '/' + p.id)).j.status, 'in_review', 'still in review, not approved');
  } finally { await ws.put('records', rec.id, live); } });
test('input is validated: text, title, catalog, unknown piece', async () => {
  assert.equal((await call('POST', '', { title: 'x', text: '' })).s, 400); assert.equal((await call('POST', '', { title: '', text: 'x' })).s, 400);
  assert.equal((await call('POST', '', { title: 'x', text: 'x', catalog: [] })).s, 400); assert.equal((await call('GET', '/nope')).s, 404);
  assert.equal((await call('POST', '/nope/submit', {})).s, 404); assert.equal((await call('DELETE', '/x')).s, 405); });
test('pieces are per client: another client cannot see or touch them, and a non-member is refused', async () => {
  const p = await make(CLEAN); assert.equal((await call('GET', '/' + p.id, undefined, 'b@x.com', 'cb')).s, 404);
  assert.ok(!(await call('GET', '', undefined, 'b@x.com', 'cb')).j.some(x => x.id === p.id));
  assert.equal((await call('GET', '/' + p.id, undefined, 'b@x.com', 'ca')).s, 403); });
test('ask-sourced and person-sourced pieces are told apart', async () => {
  const q = await make(CLEAN, { origin: { by: 'person' }, cites: [] }); assert.equal(q.origin.by, 'person'); assert.deepEqual(q.cites, []); });
