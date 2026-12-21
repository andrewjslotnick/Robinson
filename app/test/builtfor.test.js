'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.ROBINSON_WORKSPACES = fs.mkdtempSync(path.join(os.tmpdir(), 'rob-bf-'));
const { workspace, close } = require('../src/db'), integrity = require('../src/integrity');
test.after(() => close());
const icp = { tag: '#icp1', type: 'icp', name: 'Hospital revenue cycle leaders', wording: 'Company type and industry: Hospitals', status: 'approved', rev: 1, legacy: { key: 'audience.icp' }, scope: { kind: 'company', ids: [] } };
const llm = verdict => ({ model: 'fake', async complete() { return JSON.stringify({ verdict, against: verdict === 'none' ? [] : ['#icp1'], confidence: 'high', reason: 'fake' }); } });
async function run(input, text, verdict) {
  const ws = workspace('bf-' + Math.random().toString(36).slice(2, 7)); await ws.put('records', 'icp1', icp);
  return integrity.check(ws, { id: '#prod1:x', input, text, sourceDate: '2026-12-21', self: '#prod1' }, { trigger: 'submit_for_approval', llm: llm(verdict) });
}
test('an offering\'s built-for may restate an approved ideal customer', async () => {
  const r = await run('p.abc.builtfor', 'Hospital revenue cycle leaders', 'same_fact');
  assert.equal(r.status, 'clear'); assert.match(r.waived, /#icp1/); });
test('built-for still flags a name that is not an approved ideal customer', async () => {
  const r = await run('p.abc.builtfor', 'Hospital CFOs', 'none');
  assert.equal(r.status, 'flagged'); assert.ok(r.reasons.some(x => /not an approved ideal customer: Hospital CFOs/.test(x))); });
test('built-for still flags a contradiction even when it names an ideal customer', async () => {
  const r = await run('p.abc.builtfor', 'Hospital revenue cycle leaders', 'contradicts');
  assert.equal(r.status, 'flagged'); assert.equal(r.waived, undefined); });
test('the allowance is only for built-for: the same restatement elsewhere is still flagged', async () => {
  const r = await run('narrative.how', 'Hospital revenue cycle leaders', 'same_fact');
  assert.equal(r.status, 'flagged'); });
test('built-for with two names needs both to be approved ideal customers', async () => {
  const r = await run('offer.builtfor', 'Hospital revenue cycle leaders\nHealth plans', 'same_fact');
  assert.equal(r.status, 'flagged'); assert.ok(r.reasons.some(x => /Health plans/.test(x))); });
const roles = { tag: '#icp2', type: 'roles', name: 'Hospital revenue cycle leaders', wording: 'VP Revenue Cycle', status: 'approved', rev: 1, legacy: { key: 'audience.roles' }, scope: icp.scope };
const llmFor = against => ({ model: 'fake', async complete() { return JSON.stringify({ verdict: 'same_fact', against, confidence: 'medium', reason: 'fake' }); } });
async function runRoles(text, against, withIcp = true) {
  const ws = workspace('bfr-' + Math.random().toString(36).slice(2, 7));
  if (withIcp) await ws.put('records', 'icp1', icp);
  await ws.put('records', 'icp2', roles);
  return integrity.check(ws, { id: '#prod1:x', input: 'p.abc.builtfor', text, sourceDate: '2026-12-21', self: '#prod1' }, { trigger: 'submit_for_approval', llm: llmFor(against) });
}
test('built-for may restate the ideal customer when the model also names its roles record', async () => {
  const r = await runRoles('Hospital revenue cycle leaders', ['#icp1', '#icp2']);
  assert.equal(r.status, 'clear'); assert.match(r.waived, /#icp2/); });
test('roles alone do not make a name valid: it must still match an approved ideal customer', async () => {
  const r = await runRoles('Hospital revenue cycle leaders', ['#icp2'], false);
  assert.equal(r.status, 'flagged'); assert.ok(r.reasons.some(x => /not an approved ideal customer/.test(x))); });
