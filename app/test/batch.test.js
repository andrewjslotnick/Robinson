'use strict';
// Held list entries save nothing, and an emptied entry no longer hides what is saved after it.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.ROBINSON_WORKSPACES = fs.mkdtempSync(path.join(os.tmpdir(), 'rob-batch-'));
const store = require('../src/store'), RobRecords = require('../logic/records'), { workspace, close } = require('../src/db');
const llm = { model: 'fake', async complete({ user }) { const bad = /CONTRADICTION/.test(user);
  return JSON.stringify({ verdict: bad ? 'contradicts' : 'none', against: bad ? ['#z1'] : [], confidence: 'high', reason: 'fake' }); } };
test.after(() => close());
const rec = (tag, wording) => ({ tag, type: 'value', name: 'Name ' + tag, wording, status: 'pending', rev: 1, legacy: { key: 'purpose.values' }, sourceDate: '2026-12-21' });
const put = (ws, items, ack) => store.handle(ws, 'a@x.com', 'PUT', 'records', '_batch', { items, acknowledge: ack }, { llm });
const ids = async ws => (await ws.all('records')).map(r => r.tag).sort();

test('a batch with one held record saves none of them', async () => {
  const ws = workspace('b1');
  const r = await put(ws, [{ id: 'v1', data: rec('#v1', 'Every flag is explained.') }, { id: 'v2', data: rec('#v2', 'CONTRADICTION: nothing is explained.') }, { id: 'v3', data: rec('#v3', 'A claim is right or wrong.') }]);
  assert.equal(r.status, 409); assert.equal(r.body.checks.length, 1); assert.equal(r.body.checks[0].tag, '#v2');
  assert.deepEqual(await ids(ws), []); });
test('the same batch saves all of them once a reason is sent, and logs it', async () => {
  const ws = workspace('b2');
  const r = await put(ws, [{ id: 'v1', data: rec('#v1', 'One.') }, { id: 'v2', data: rec('#v2', 'CONTRADICTION: two.') }, { id: 'v3', data: rec('#v3', 'Three.') }], 'Reviewed, the wording is right.');
  assert.equal(r.status, 200); assert.deepEqual(await ids(ws), ['#v1', '#v2', '#v3']);
  assert.ok((await ws.all('log')).some(l => l.acknowledged === 'Reviewed, the wording is right.')); });
test('a clean batch saves every record', async () => {
  const ws = workspace('b3'), r = await put(ws, [{ id: 'v1', data: rec('#v1', 'One.') }, { id: 'v2', data: rec('#v2', 'Two.') }]);
  assert.equal(r.status, 200); assert.deepEqual(await ids(ws), ['#v1', '#v2']); });
test('a model that is down holds the whole batch', async () => {
  const ws = workspace('b4'), down = { model: 'fake', async complete() { throw new Error('down'); } };
  const r = await store.handle(ws, 'a@x.com', 'PUT', 'records', '_batch', { items: [{ id: 'v1', data: rec('#v1', 'One.') }, { id: 'v2', data: rec('#v2', 'Two.') }] }, { llm: down });
  assert.equal(r.status, 409); assert.deepEqual(await ids(ws), []); });
test('bad batches are refused', async () => {
  const ws = workspace('b5');
  for (const items of [undefined, [], [{ id: 'v1' }], [{ id: 'v1', data: rec('#v1', 'x') }, { id: 'v1', data: rec('#v1', 'y') }], [{ id: '../x', data: rec('#v1', 'x') }]])
    assert.equal((await put(ws, items)).status, 400); });

// The prototype's Edit button empties a pending entry (it rejects the items and leaves one empty holder), then the person proposes again.
const lcl = (text) => ({ key: 'narrative.how', live: null, pending: { value: text, by: 'a', at: '2026-12-21T10:00:00Z', source: null, evidence: [] } });
test('after Edit, the new proposal shows instead of "not started", and a second Edit does not add another holder', () => {
  let recs = RobRecords.reconcileEntry('narrative.how', lcl('First wording.'), [], {}, 'n').records;
  const apply = (res) => { res.changed.forEach(c => { const i = recs.findIndex(r => r.tag === c.tag); if (i < 0) recs.push(c); else recs[i] = c; }); };
  const empty = { key: 'narrative.how', live: null, pending: null };
  apply(RobRecords.reconcileEntry('narrative.how', empty, recs, {}, 'n'));
  assert.equal(recs.filter(r => r.legacy.holder).length, 1);
  apply(RobRecords.reconcileEntry('narrative.how', lcl('Second wording.'), recs, {}, 'n'));
  const e = RobRecords.entriesFrom(recs)['narrative.how'];
  assert.ok(e && e.pending && [].concat(e.pending.value).includes('Second wording.'));
  apply(RobRecords.reconcileEntry('narrative.how', empty, recs, {}, 'n'));
  apply(RobRecords.reconcileEntry('narrative.how', empty, recs, {}, 'n'));
  assert.equal(recs.filter(r => r.legacy.holder).length, 1, 'one holder, reused');
  apply(RobRecords.reconcileEntry('narrative.how', lcl('Third wording.'), recs, {}, 'n'));
  assert.deepEqual([].concat(RobRecords.entriesFrom(recs)['narrative.how'].pending.value), ['Third wording.']); });
test('the generated prototype carries the same patches as the server copy of the records logic', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/proto.html'), 'utf8'), logic = fs.readFileSync(path.join(__dirname, '../logic/records.js'), 'utf8');
  for (const p of require('../scripts/proto_patches')) { assert.ok(html.includes(p.to), 'proto.html: ' + p.name); if (!p.screen) assert.ok(logic.includes(p.to), 'logic/records.js: ' + p.name); } });
