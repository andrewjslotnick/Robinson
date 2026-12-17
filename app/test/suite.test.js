'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.ROBINSON_WORKSPACES = fs.mkdtempSync(path.join(os.tmpdir(), 'rob-test-'));
const { workspace } = require('../src/db');
const { seed } = require('../src/seed');
const integrity = require('../src/integrity');
const SL = require('../src/shortlist');
const llm = require('../src/llm');
const ev = require('./eval');
const S = require('../logic/schema.js');

test('seed loads all collections into one workspace', async () => {
  const ws = await seed('grain-house', path.join(__dirname, '../seed/grain_house_data'));
  assert.equal((await ws.all('records')).length, 181);
  assert.equal((await ws.all('entries')).length, 64);
  assert.equal((await ws.all('log')).length, 217);
});
test('workspaces are separate per client', async () => {
  const a = workspace('client-a'), b = workspace('client-b');
  await a.put('records', '#x1', { tag: '#x1' });
  assert.equal(await b.get('records', '#x1'), null);
  assert.equal((await b.all('records')).length, 0);
  await a.logModelCall({ trigger: 't', model: 'm', promptVersion: 'p', input: {}, output: 'o' });
  assert.equal((await b.modelCalls()).length, 0); assert.equal((await a.modelCalls()).length, 1);
  assert.throws(() => workspace('../evil')); assert.throws(() => workspace('_auth'));
});
test('v4 schema check on the main export still reports the known 18 violations', async () => {
  assert.equal(S.validate(await workspace('grain-house').records()).length, 18);
});
test('shortlist always holds an expected entry for every conflict case (as python reports)', () => {
  const cases = JSON.parse(fs.readFileSync(path.join(__dirname, '../seed/test_cases.json')));
  const idx = SL.build(JSON.parse(fs.readFileSync(path.join(__dirname, '../seed/harness_records.json'))));
  const miss = cases.filter(c => c.label === 'conflict' && !SL.shortlist(idx, c.text, c.key).some(h => c.against.includes(h.tag))).map(c => c.id);
  assert.deepEqual(miss, []);
});
test('code check with same-input fix: 11 of 40 caught, 0 of 20 clean flagged', async () => {
  const r = await ev.run({ mode: 'code' });
  assert.equal(r.summary.tot.codeCaught, 11); assert.equal(r.summary.tot.codeFalse, 0);
});
test('model check (replayed verdicts): 40 of 40 caught, 0 of 20 clean flagged, every call logged', async () => {
  const r = await ev.run({ mode: 'replay' });
  assert.equal(r.summary.tot.modelCaught, 40); assert.equal(r.summary.tot.modelFalse, 0);
  const calls = await r.ws.modelCalls(); assert.equal(calls.length, 60);
  assert.equal(calls[0].prompt_version, integrity.PROMPT_VERSION); assert.ok(calls[0].input && calls[0].output && calls[0].model);
});
test('model failure fails closed: status unchecked, never clear', async () => {
  const ws = workspace('fail'); const bad = { model: 'bad', complete: async () => { throw new Error('down'); } };
  const r = await integrity.check(ws, { id: 'z', input: 'narrative.how', text: 'A brand new sentence about nothing in particular here.', sourceDate: '2026-12-17' }, { llm: bad, records: [] });
  assert.equal(r.status, 'unchecked'); assert.equal((await ws.modelCalls())[0].error, 'down');
});
test('sourceDate is required', async () => {
  await assert.rejects(integrity.check(workspace('fail'), { input: 'a.b', text: 'x' }, {}), /sourceDate/);
});
test('model verdict parsing rejects unknown verdicts and non-JSON', () => {
  assert.throws(() => integrity.parseVerdict('nope'), /no JSON/);
  assert.throws(() => integrity.parseVerdict('{"verdict":"maybe"}'), /bad verdict/);
  assert.equal(integrity.parseVerdict('x {"verdict":"none"} y').verdict, 'none');
});
test('v4 logic modules load', () => { ['records', 'migrate', 'freshness', 'check'].forEach(m => require('../logic/' + m + '.js')); });
test('main-export case set (approved re-targeting): code check 10 of 38 caught, 0 of 20 clean flagged', async () => {
  const r = await ev.run({ mode: 'code', recordsFile: path.join(__dirname, '../seed/main/records_flat.json'), casesFile: path.join(__dirname, '../seed/test_cases_main.json') });
  assert.equal(r.summary.tot.conflicts, 38); assert.equal(r.summary.tot.codeCaught, 10); assert.equal(r.summary.tot.clean, 20); assert.equal(r.summary.tot.codeFalse, 0);
});
test.after(async () => { await require('../src/db').close(); });
