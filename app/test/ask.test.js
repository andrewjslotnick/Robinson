'use strict';
// Ask Robinson, harness-only: what the model is shown, what is verified about its answer, and how a failure behaves.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.ROBINSON_WORKSPACES = fs.mkdtempSync(path.join(os.tmpdir(), 'rob-ask-'));
const auth = require('../src/auth'), server = require('../src/server'), { workspace, close } = require('../src/db'), RobRecords = require('../logic/records');
const { runRules } = require('../src/answer_rules'), { citedLabels } = require('../src/ask');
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
const ask = async (q, extra, who = 'a@x.com', client = 'ca') => { const c = await cookie(who);
  const r = await fetch(base + '/api/clients/' + client + '/ask', { method: 'POST', headers: { cookie: c }, body: JSON.stringify(Object.assign({ question: q, catalog, history: [] }, extra)) }); return { s: r.status, j: await r.json() }; };
const model = o => JSON.stringify(Object.assign({ answered: true, answer: 'Hospitals lose revenue to denials. (Brand Purpose / Mission)', sources: ['purpose.mission'], proposal: null, judged: [] }, o));

test('the model is shown approved text, and only the name and status of what is not approved', async () => {
  seen = []; reply = model(); const r = await ask('What do we stand for?');
  assert.equal(r.s, 200); const u = seen[0].user;
  assert.match(u, /Hospitals lose revenue to denials they could have prevented/); assert.match(u, /key=purpose\.mission/);
  assert.ok(!u.includes('PENDING-SECRET-WORDING'), 'pending wording must never be sent');
  assert.match(u, /Brand Purpose \/ Vision \[key=purpose\.vision, open for review\]/);
  assert.match(seen[0].system, /Client A/); assert.match(seen[0].system, /harness-only mode/); });
test('an approved input with a change in review is named, and its proposed text stays out', async () => {
  seen = []; reply = model(); const r = await ask('Is any change waiting?'); const u = seen[0].user;
  assert.equal(r.s, 200); assert.ok(!u.includes('PENDING-CHANGE-WORDING'), 'proposed text must never be sent');
  assert.match(u, /CHANGES WAITING FOR REVIEW[^\n]*\n\n- Voice \/ Tone \[key=voice\.tone\]/); assert.match(u, /Serious to funny: Serious/);
  assert.equal(r.j.meta.harness.waiting, 1); assert.match(seen[0].system, /CHANGES WAITING FOR REVIEW/); });
test('cited entries are checked against what is really approved', async () => {
  reply = model({ answer: 'We stand for it (Brand Purpose / Mission) and for more (Brand Purpose / Vision) and (Made Up / Section).', sources: ['purpose.mission', 'purpose.vision', 'nope.key'] });
  const m = (await ask('x')).j.meta;
  assert.deepEqual(m.sources.map(s => s.key), ['purpose.mission']);
  assert.ok(m.unverified.some(u => /Vision.*not approved/.test(u)) && m.unverified.some(u => /Made Up.*not in this harness/.test(u)) && m.unverified.some(u => /nope\.key/.test(u)));
  assert.equal(m.basis, 'harness'); });
test('an answer that infers is marked, and one the harness cannot answer is marked', async () => {
  reply = model({ answer: 'Probably yes (inferred from Brand Purpose / Mission).' }); assert.equal((await ask('x')).j.meta.basis, 'harness_and_inference');
  reply = model({ answered: false, answer: 'The harness does not say. Competitors should hold it.', sources: [] }); const m = (await ask('x')).j.meta;
  assert.equal(m.basis, 'not_in_harness'); assert.equal(m.answered, false); });
test('code rules fail an answer that breaks them, and say which rule', async () => {
  reply = model({ answer: 'Stop revenue leakage and unlock 41% more, twelve percent faster, with #Nope and #NoThanks. Old Product helps. (Voice / Words)' });
  const rows = Object.fromEntries((await ask('x')).j.meta.rules.rows.map(r => [r.id, r]));
  assert.equal(rows.words.status, 'fail'); assert.match(rows.words.detail, /revenue leakage.*write "Denied claims"/i);
  assert.equal(rows.never.status, 'fail'); assert.match(rows.never.detail, /unlock/);
  assert.equal(rows.figures.status, 'fail'); assert.match(rows.figures.detail, /41%/);
  assert.equal(rows.numerals.status, 'fail'); assert.match(rows.numerals.detail, /twelve percent/);
  assert.equal(rows.hashtags.status, 'fail'); assert.match(rows.hashtags.detail, /#Nope is not an approved hashtag/); assert.match(rows.hashtags.detail, /#NoThanks is a barred hashtag/);
  assert.equal(rows.names.status, 'fail'); assert.match(rows.names.detail, /Old Product/); });
test('a banned term quoted alone is a mention, not a use; a quoted line that holds it is still a use', async () => {
  const run = async answer => { reply = model({ answer }); return Object.fromEntries((await ask('x')).j.meta.rules.rows.map(r => [r.id, r])); };
  let rows = await run('Avoid "unlock" and "leverage" in copy. Do not write \u201cRevenue leakage\u201d for buyers. (Voice / Words)');
  assert.equal(rows.never.status, 'note'); assert.match(rows.never.detail, /Mentioned in quotation marks, not used: "unlock"/);
  assert.equal(rows.words.status, 'note'); assert.match(rows.words.detail, /Revenue leakage/);
  rows = await run('Here is a headline: "Unlock your brand today". Never say "unlock". (Voice / Words)');
  assert.equal(rows.never.status, 'fail'); assert.equal(rows.never.detail, '"Unlock"');
  rows = await run('We unlock more, and the old phrase "revenue leakage" is retired. Stop revenue leakage. (Voice / Words)');
  assert.equal(rows.never.status, 'fail'); assert.equal(rows.words.status, 'fail'); assert.doesNotMatch(rows.words.detail, /^"revenue leakage" is/); });
test('a clean answer passes every code rule, and a cited result carries the approved disclaimer', async () => {
  reply = model({ answer: 'The initial denial rate fell from 11.4% to 8.2% at the pilot sites (Proof / Numbers).', sources: ['proof.numbers'] });
  const rows = (await ask('x')).j.meta.rules.rows;
  assert.ok(rows.filter(r => r.status === 'fail').length === 0, JSON.stringify(rows)); assert.equal(rows.find(r => r.id === 'figures').status, 'pass');
  const d = rows.find(r => r.id === 'disclaimer'); assert.equal(d.status, 'note'); assert.match(d.detail, /Results vary with your data and systems/); });
test('judged rules are labelled as judged and only the rules the server offered are accepted', async () => {
  seen = []; reply = model({ judged: [{ id: 'r1', status: 'met', note: 'plain' }, { id: 'r99', status: 'met', note: 'invented' }, { id: 'r2', status: 'maybe', note: 'bad status' }] });
  const j = (await ask('x')).j.meta.rules.judged;
  assert.match(seen[0].user, /RULES TO JUDGE/); assert.match(seen[0].user, /r1: /); assert.equal(j.length, 1); assert.equal(j[0].id, 'r1'); assert.match(j[0].rule, /^(Tone|Mechanics)/); });
test('a reply that is not the expected JSON is shown but nothing about it is verified', async () => {
  reply = 'Here is a plain sentence with no JSON.'; const r = await ask('x');
  assert.equal(r.s, 200); assert.equal(r.j.meta.unparsed, true); assert.deepEqual(r.j.meta.sources, []); assert.equal(r.j.meta.basis, 'unverified'); });
test('a model failure answers 502, invents nothing, and is in the model-call log', async () => {
  reply = new Error('model down'); const r = await ask('x'); assert.equal(r.s, 502); assert.ok(!r.j.answer);
  const calls = await workspace('ca').modelCalls(), last = calls[calls.length - 1];
  assert.equal(last.trigger, 'ask'); assert.match(last.error, /model down/); assert.equal(last.prompt_version, 'ask_v2'); });
test('every call is logged with its full input and output', async () => {
  reply = model(); await ask('Log me'); const calls = await workspace('ca').modelCalls(), last = calls[calls.length - 1];
  assert.equal(last.trigger, 'ask'); assert.match(last.input, /PERSON: Log me/); assert.match(last.output, /"answered":true/); });
test('only the last eight messages go up, and only well-formed ones', async () => {
  seen = []; reply = model(); const history = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'a' : 'u', text: 'msg-' + i })).concat([{ role: 'x', text: 'bad-role' }, { role: 'u' }]);
  await ask('now', { history }); const u = seen[0].user; assert.ok(!u.includes('msg-3') && u.includes('msg-11') && !u.includes('bad-role')); });
test('bad requests are refused: outside mode, no question, bad catalog, over-long question', async () => {
  assert.equal((await ask('x', { mode: 'harness_and_outside' })).s, 400); assert.equal((await ask('')).s, 400);
  assert.equal((await ask('x', { catalog: [{ name: 'A', inputs: [{ key: '../x', name: 'B' }] }] })).s, 400); assert.equal((await ask('x'.repeat(2001))).s, 400); });
test('outside mode shows the model a prompt that separates outside thinking, and keeps pending text out', async () => {
  seen = []; reply = model({ outside: [{ kind: 'practice', text: 'Lead with the customer problem before the product.' }] });
  const r = await ask('Give me campaign ideas.', { mode: 'outside' }); assert.equal(r.s, 200);
  assert.match(seen[0].system, /outside thinking/i); assert.match(seen[0].system, /Client A/); assert.ok(!seen[0].user.includes('PENDING-SECRET-WORDING'));
  assert.equal(r.j.meta.mode, 'outside'); assert.equal(r.j.meta.promptVersion, 'ask_o1'); assert.equal(r.j.meta.basis, 'harness_and_outside');
  assert.deepEqual(r.j.meta.outside, [{ kind: 'practice', text: 'Lead with the customer problem before the product.' }]);
  const calls = await workspace('ca').modelCalls(), last = calls[calls.length - 1]; assert.equal(last.prompt_version, 'ask_o1'); });
test('outside items are cleaned: at most six, a kind, no empty text, clipped; harness mode ignores them', async () => {
  const many = Array.from({ length: 9 }, (_, i) => ({ kind: i === 0 ? 'practice' : 'weird', text: 'Idea ' + i + ' ' + 'x'.repeat(i === 1 ? 900 : 5) })).concat([{ kind: 'general', text: '  ' }, { kind: 'general' }, null]);
  reply = model({ outside: many }); const o = (await ask('x', { mode: 'outside' })).j.meta.outside;
  assert.equal(o.length, 6); assert.equal(o[0].kind, 'practice'); assert.equal(o[1].kind, 'general'); assert.equal(o[1].text.length, 600);
  const h = (await ask('x')).j.meta; assert.deepEqual(h.outside, []); assert.equal(h.basis, 'harness'); assert.equal(h.mode, 'harness'); });
test('the rule check covers outside thinking too: an unapproved figure and a banned word in it fail', async () => {
  reply = model({ outside: [{ kind: 'general', text: 'Most B2B emails get a 21% open rate, so stop revenue leakage and unlock more.' }] });
  const rows = Object.fromEntries((await ask('x', { mode: 'outside' })).j.meta.rules.rows.map(r => [r.id, r]));
  assert.equal(rows.figures.status, 'fail'); assert.match(rows.figures.detail, /21%/);
  assert.equal(rows.words.status, 'fail'); assert.match(rows.words.detail, /revenue leakage/i); assert.equal(rows.never.status, 'fail');
  reply = model({ outside: [{ kind: 'general', text: 'Most B2B emails get a 21% open rate.' }] });
  assert.equal(Object.fromEntries((await ask('x')).j.meta.rules.rows.map(r => [r.id, r])).figures.status, 'pass', 'harness mode ignores outside text'); });
test('outside mode with nothing cited is outside only, and a silent harness still says so', async () => {
  reply = model({ sources: [], answer: 'The harness has no approved price.', outside: [{ kind: 'general', text: 'Pricing pages usually name who each plan is for.' }] });
  let m = (await ask('x', { mode: 'outside' })).j.meta; assert.equal(m.basis, 'outside_only'); assert.equal(m.outside.length, 1);
  reply = model({ answered: false, sources: [], answer: 'The harness does not say. Competitors should hold it.', outside: [{ kind: 'practice', text: 'Name three alternatives a buyer compares.' }] });
  m = (await ask('x', { mode: 'outside' })).j.meta; assert.equal(m.basis, 'not_in_harness'); assert.equal(m.answered, false); assert.equal(m.outside.length, 1); });
test('a rule the model says does not apply is dropped, not shown as a failure; a real failure stays', async () => {
  const one = (status, note) => { reply = model({ judged: [{ id: 'r1', status, note }] }); return ask('x', { mode: 'outside' }).then(r => r.j.meta.rules.judged); };
  assert.deepEqual(await one('not_met', 'Not a deck, so it does not apply.'), []);
  assert.deepEqual(await one('unsure', 'Not applicable here.'), []);
  assert.deepEqual((await one('not_met', 'Opens with a hedge.')).map(x => x.status), ['not_met']);
  assert.deepEqual((await one('met', 'The rule does not apply to length but the tone is plain.')).map(x => x.status), ['met']); });
test('outside mode tells the model to decline questions that are not about the client\'s brand work', async () => {
  seen = []; reply = model({ answered: false, sources: [], answer: 'That is outside what Robinson is for.', outside: [] });
  const r = await ask('What is the capital of France?', { mode: 'outside' });
  assert.match(seen[0].system, /outside what Robinson is for/); assert.match(seen[0].system, /Do not answer it from general knowledge/); assert.equal(r.j.meta.outside.length, 0); assert.equal(r.j.meta.answered, false); });
test('a proposal from the model is passed on for the person to send to review; nothing is saved', async () => {
  reply = model({ proposal: { key: 'purpose.mission', value: 'A new mission.', reason: 'You asked.' } }); const before = (await workspace('ca').all('records')).length;
  const r = await ask('change the mission'); assert.equal(r.j.proposal.key, 'purpose.mission'); assert.equal((await workspace('ca').all('records')).length, before); });
test('it needs a sign-in and stays inside the signed-in client', async () => {
  assert.equal((await fetch(base + '/api/clients/ca/ask', { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await ask('x', {}, 'b@x.com', 'ca')).s, 403); });
test('the rule checks on their own: a figure counts only if an approved entry holds it', () => {
  const items = { 'proof.numbers': [{ name: '8.2% and 4 minutes', description: '' }] }, run = a => runRules({ answer: a, items, offerings: [], approvedText: '8.2% and 4 minutes' }).rows.find(r => r.id === 'figures');
  assert.equal(run('It fell to 8.2% in 4 minutes.').status, 'pass'); assert.equal(run('It fell to 9.2%.').status, 'fail'); assert.equal(run('No figures here.').status, 'pass'); });
test('inline citations are read from the answer', () => {
  assert.deepEqual(citedLabels('A (Voice / Words). B (inferred from Voice / Tone, Proof / Numbers). C (see above).'), ['Voice / Words', 'Voice / Tone', 'Proof / Numbers']); });
