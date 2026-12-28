'use strict';
// "Draft a brief" from Ask Robinson: the model proposes, the server keeps only what it can check, and the result is always a draft.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.ROBINSON_WORKSPACES = fs.mkdtempSync(path.join(os.tmpdir(), 'rob-bd-'));
const auth = require('../src/auth'), server = require('../src/server'), { workspace, close } = require('../src/db'), RobRecords = require('../logic/records');
let base, sent = [], seen = [], reply = null, tags = {};
server.llm = { model: 'fake', async complete(req) { seen.push(req); if (reply instanceof Error) throw reply; return typeof reply === 'function' ? reply(req) : reply; } };
const E = (key, value, pending) => ({ key, live: value == null ? null : { value, by: 'a@x.com', at: '2026-12-01T00:00:00Z', source: null, evidence: [], confirmations: [], interval: null }, pending: pending == null ? null : { value: pending, by: 'a@x.com', at: '2026-12-02T00:00:00Z', source: null, evidence: [] } });
const entries = {
  'narrative.positioning': E('narrative.positioning', [{ name: 'Denials are preventable', description: 'Hospitals can stop most denials before they happen.' }]),
  'purpose.mission': E('purpose.mission', 'Hospitals lose revenue to denials they could have prevented.'),
  'purpose.vision': E('purpose.vision', null, 'PENDING-SECRET-WORDING about a future nobody approved.'),
  'proof.numbers': E('proof.numbers', [{ name: 'Initial denial rate fell from 11.4% to 8.2% across the pilot sites', description: 'Measures first-pass denials. Period: 2026.' }]),
  'voice.words': E('voice.words', [{ name: 'Denied claims', description: 'Type: Preferred term\nWrite instead: Denied claims\nReplaces: Revenue leakage, claim friction' }]),
  'p.o2.messaging': E('p.o2.messaging', [{ name: 'New Product features', description: 'Includes: Denial scoring and appeal letters.' }]),
  'p.o3.messaging': E('p.o3.messaging', [{ name: 'Other Product features', description: 'Includes: Something else entirely.' }]),
  'narrative.cta': E('narrative.cta', [{ name: 'Book a walkthrough', description: 'Where: https://example.com/demo' }]),
  'off.results': E('off.results', [{ name: 'Results disclaimer', description: 'Wording: Results vary with your data and systems.' }])
};
test.before(async () => {
  server.mailer.send = async (to, link) => sent.push(link);
  await auth.grant('a@x.com', 'ca'); await auth.grant('b@x.com', 'cb'); await auth.grant('e@x.com', 'empty');
  const ws = workspace('ca'); await ws.put('meta', 'client', { name: 'Client A' }); await ws.put('offerings', 'o1', { name: 'Old Product', seq: 1, retired: true }); await ws.put('offerings', 'o2', { name: 'New Product', seq: 2 }); await ws.put('offerings', 'o3', { name: 'Other Product', seq: 3 });
  RobRecords.buildRecords(entries, {}).records.forEach(r => ws.put('records', String(r.tag).replace(/^#/, ''), r));
  workspace('cb'); workspace('empty'); await new Promise(r => server.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + server.address().port;
  await new Promise(r => setTimeout(r, 400));
  for (const r of await ws.records()) { const k = r.legacy && r.legacy.key; if (k) tags[k + ':' + r.status] = r.tag; } });
test.after(async () => { server.close(); await close(); });
async function cookie(email) { sent.length = 0; await fetch(base + '/auth/request', { method: 'POST', body: JSON.stringify({ email }) }); return (await require('./helpers').redeem(sent[0], base)).cookie; }
const call = async (method, p, b, who = 'a@x.com', client = 'ca') => { const c = await cookie(who);
  const r = await fetch(base + '/api/clients/' + client + p, { method, headers: { cookie: c, 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(b || {}) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {} return { s: r.status, j, t }; };
const draft = (b, who, client) => call('POST', '/briefs/draft', Object.assign({ request: 'Plan a launch of New Product to hospital finance leaders: email, a deck and a battlecard.', answer: 'Lead with the denial rate result. (Proof / Numbers)', history: [] }, b), who, client);
const good = () => ({ title: 'New Product launch to hospital finance leaders', type: 'product_launch', offering: 'New Product', objective: 'Get finance leaders to evaluate New Product.',
  proposition: { text: 'Finance leaders can see which denials are avoidable.', reasonToBelieve: tags['narrative.positioning:approved'] },
  keyMessages: [tags['narrative.positioning:approved']], proof: [tags['proof.numbers:approved']], cta: { action: 'Book a walkthrough', pointsTo: { kind: 'link', value: 'https://brindle.health/demo', final: true } }, doNot: '',
  audience: { who: [], event: '' }, anchor: null,
  assets: [{ kind: 'email', title: 'Launch email', visibility: 'public', done: 'Under 150 words' }, { kind: 'slide_deck', title: 'Customer deck', visibility: 'customer', done: 'Up to 12 slides' }, { kind: 'battlecard', title: 'Battlecard', visibility: 'internal', done: '1 page' }],
  assumptions: ['The audience is finance leaders, from the request.'], open: ['Say who the audience is in the harness.'] });

test('a draft keeps approved tags only, is always a draft, and says what it assumed, dropped and left open', async () => {
  const pending = tags['purpose.vision:pending']; assert.ok(pending, 'the test has a pending entry to try to cite');
  reply = JSON.stringify(Object.assign(good(), { keyMessages: [tags['narrative.positioning:approved'], '#nope1', pending], proof: [tags['proof.numbers:approved'], tags['proof.numbers:approved']] }));
  const r = await draft(); assert.equal(r.s, 200, r.t);
  const b = r.j.brief; assert.equal(b.status, 'draft'); assert.equal(b.version, 0); assert.equal(b.createdBy, 'a@x.com');
  assert.deepEqual(b.keyMessages, [tags['narrative.positioning:approved']], 'unknown and pending tags are removed'); assert.deepEqual(b.proof, [tags['proof.numbers:approved']], 'a repeated tag is kept once');
  assert.deepEqual(r.j.notes.dropped.map(d => d.tag).sort(), [pending, '#nope1'].sort());
  assert.deepEqual(b.internalInputs, [], 'Robinson writes no internal inputs'); assert.equal(b.assets.length, 3); assert.equal(b.assets[2].visibility, 'internal');
  assert.equal(b.draftNotes.assumptions[0], 'The audience is finance leaders, from the request.'); assert.ok(b.draftNotes.open.includes('Say who the audience is in the harness.'));
  assert.equal(b.history[0].action, 'drafted by Robinson from Ask Robinson'); assert.match(b.history[0].note, /Plan a launch/);
  const saved = (await call('GET', '/briefs/' + b.id)).j; assert.equal(saved.status, 'draft'); assert.ok(saved.draftNotes);
  assert.equal((await call('GET', '/briefs')).j.length >= 1, true);
});
test('the model sees approved entries and current offerings only, and the request is logged', async () => {
  seen.length = 0; reply = JSON.stringify(good()); assert.equal((await draft({ history: [{ role: 'u', text: 'Which proof do we have?' }, { role: 'a', text: 'The denial rate result.' }] })).s, 200);
  const u = seen[0].user; assert.ok(u.includes('Hospitals lose revenue')); assert.ok(u.includes('Initial denial rate fell')); assert.ok(u.includes(tags['purpose.mission:approved']));
  assert.ok(!u.includes('PENDING-SECRET-WORDING'), 'pending text never leaves the database'); assert.ok(u.includes('New Product')); assert.ok(!u.includes('Old Product'), 'a retired offering is not offered');
  assert.ok(u.includes('Which proof do we have?')); assert.ok(u.includes('Plan a launch of New Product')); assert.match(seen[0].system, /You approve nothing/); assert.match(seen[0].system, /Client A/);
  const calls = await workspace('ca').modelCalls(); assert.ok(calls.some(c => c.trigger === 'brief_draft' && c.prompt_version === 'brief_draft_v3' && /Plan a launch/.test(c.input)), 'the call is kept with its prompt version');
});
test('a call to action can point to an approved call to action, but not to an entry that is not approved or does not belong there', async () => {
  reply = JSON.stringify(Object.assign(good(), { cta: { action: 'Book it', pointsTo: { kind: 'entry', value: tags['narrative.cta:approved'] } } }));
  assert.deepEqual((await draft()).j.brief.cta.pointsTo, { kind: 'entry', value: tags['narrative.cta:approved'] });
  reply = JSON.stringify(Object.assign(good(), { cta: { action: 'Read the proof', pointsTo: { kind: 'entry', value: tags['proof.numbers:approved'] } } }));
  let r = await draft(); assert.equal(r.j.brief.cta.pointsTo, null, 'a number is not a place to send someone');
  assert.ok(r.j.notes.dropped.some(d => d.tag === tags['proof.numbers:approved'] && d.why === 'wrong_section' && d.part === 'Company-wide numbers'));
  reply = JSON.stringify(Object.assign(good(), { cta: { action: 'Read the proof', pointsTo: { kind: 'entry', value: '#nope2' } } }));
  r = await draft(); assert.equal(r.j.brief.cta.pointsTo, null); assert.ok(r.j.notes.dropped.some(d => d.tag === '#nope2' && d.why === 'not_approved'));
  reply = JSON.stringify(Object.assign(good(), { cta: { action: 'Read it', pointsTo: { kind: 'asset', value: 'x' } } })); assert.equal((await draft()).j.brief.cta.pointsTo, null, 'only an entry or a link');
});
test('an entry from the wrong part of the harness is removed from a field and the notes say why', async () => {
  const words = tags['voice.words:approved'], num = tags['proof.numbers:approved'], mission = tags['narrative.positioning:approved'];
  reply = JSON.stringify(Object.assign(good(), { keyMessages: [mission, words], proof: [num, mission], audience: { who: [words], event: '' } }));
  const r = await draft(), b = r.j.brief, wrong = r.j.notes.dropped.filter(d => d.why === 'wrong_section');
  assert.deepEqual(b.keyMessages, [mission]); assert.deepEqual(b.proof, [num]); assert.deepEqual(b.audience.who, []);
  assert.deepEqual(wrong.map(d => d.field + ':' + d.tag).sort(), ['audience:' + words, 'key messages:' + words, 'proof:' + mission].sort());
  assert.ok(wrong.every(d => d.part), 'each says which part of the harness it came from');
  assert.ok(!r.j.notes.dropped.some(d => d.why === 'not_approved'), 'they are approved, just not for that field');
});
test('the model is told which parts of the harness feed each field, and sees the plain name of where each entry comes from', async () => {
  seen.length = 0; reply = JSON.stringify(good()); await draft();
  const q = seen[seen.length - 1]; assert.match(q.system, /keyMessages: .*Positioning/); assert.match(q.system, /proof: Company-wide numbers, Customer references/); assert.match(q.system, /audience: Ideal customer/);
  assert.match(q.user, new RegExp(tags['proof.numbers:approved'].replace('#', '#') + ' \\| Company-wide numbers \\|'));
  assert.doesNotMatch(q.user, /\| proof\.numbers \|/, 'the raw key is not shown');
});
test('a word the client bans is reported, not rewritten, and an event or anchor from the conversation is marked as an assumption', async () => {
  reply = JSON.stringify(Object.assign(good(), { objective: 'Stop revenue leakage at hospitals.', audience: { who: [], event: 'Budgets are set in January.' }, anchor: { title: 'Webinar', kind: 'webinar' } }));
  const r = await draft(); assert.equal(r.s, 200); assert.equal(r.j.brief.objective, 'Stop revenue leakage at hospitals.', 'the text is left as written');
  assert.deepEqual(r.j.notes.rules, [{ word: 'Revenue leakage', where: 'objective' }]);
  assert.ok(r.j.notes.assumptions.some(a => /compelling event came from the conversation/.test(a))); assert.ok(r.j.notes.assumptions.some(a => /anchor asset came from the conversation, not the harness: Webinar/.test(a)));
});
test('a draft with gaps lists what is needed before review, and a draft that is whole can go to review and then loses its notes', async () => {
  reply = JSON.stringify(Object.assign(good(), { objective: '', cta: { action: '', pointsTo: null }, assets: [] }));
  const thin = await draft(); assert.equal(thin.s, 200); for (const w of ['a business objective', 'a call to action', 'at least one asset to make']) assert.ok(thin.j.notes.open.some(o => o.includes(w)), w);
  assert.equal((await call('POST', '/briefs/' + thin.j.brief.id + '/submit')).s, 409, 'it cannot go to review while it has gaps');
  reply = JSON.stringify(good()); const whole = await draft(); assert.equal(whole.j.notes.open.length, 1, 'only the model\'s own open question remains');
  const sub = await call('POST', '/briefs/' + whole.j.brief.id + '/submit'); assert.equal(sub.s, 200); assert.equal(sub.j.status, 'in_review'); assert.equal(sub.j.draftNotes, undefined, 'the notes go once a person has sent it');
  const edit = await call('PUT', '/briefs/' + thin.j.brief.id, Object.assign({}, thin.j.brief, { objective: 'Fix it.' })); assert.equal(edit.s, 200); assert.ok(edit.j.draftNotes, 'an edit keeps the notes while it is a draft');
});
test('nothing from the draft notes reaches the shared document or the spec for agents', async () => {
  reply = JSON.stringify(Object.assign(good(), { assumptions: ['ASSUMPTION-SECRET one'], open: ['OPEN-SECRET one'] })); const b = (await draft()).j.brief;
  const doc = await call('GET', '/briefs/' + b.id + '/export/document'); assert.equal(doc.s, 200); assert.ok(!doc.t.includes('ASSUMPTION-SECRET') && !doc.t.includes('OPEN-SECRET'));
  const spec = await call('GET', '/briefs/' + b.id + '/export/spec?asset=' + b.assets[0].id); assert.equal(spec.s, 200); assert.ok(!spec.t.includes('ASSUMPTION-SECRET')); assert.equal(spec.j.may_start, false, 'a draft is never ready for agents');
});
test('failures save nothing and say so', async () => {
  const before = (await call('GET', '/briefs')).j.length;
  reply = new Error('boom'); let r = await draft(); assert.equal(r.s, 502); assert.match(r.j.error, /No brief was saved/);
  reply = 'sorry, I cannot do that'; r = await draft(); assert.equal(r.s, 502); assert.match(r.j.error, /expected format/);
  reply = JSON.stringify(Object.assign(good(), { title: '', assets: [{ kind: 'email', title: '', done: 'x' }] })); r = await draft(); assert.equal(r.s, 200, 'a missing title is filled from the request, an untitled asset is dropped');
  assert.match(r.j.brief.title, /^Brief: Plan a launch/); assert.equal(r.j.brief.assets.length, 0);
  assert.equal((await call('GET', '/briefs')).j.length, before + 1, 'only the last call saved a brief');
});
test('it is refused without a request, without approved entries, and without access', async () => {
  reply = JSON.stringify(good());
  assert.equal((await draft({ request: '   ' })).s, 400); assert.equal((await draft({ request: 'x'.repeat(2001) })).s, 400);
  const e = await draft({}, 'e@x.com', 'empty'); assert.equal(e.s, 409); assert.match(e.j.error, /Nothing is approved/);
  assert.equal((await draft({}, 'b@x.com', 'ca')).s, 403);
  const r = await fetch(base + '/api/clients/ca/briefs/draft', { method: 'POST', body: JSON.stringify({ request: 'x' }) }); assert.equal(r.status, 401);
});
test('long answers and many assets are capped', async () => {
  reply = JSON.stringify(Object.assign(good(), { assets: Array.from({ length: 12 }, (_, i) => ({ kind: 'email', title: 'Email ' + i, visibility: 'public', done: 'x' })), assumptions: Array.from({ length: 20 }, (_, i) => 'a' + i) }));
  seen.length = 0; const r = await draft({ answer: 'y'.repeat(9000) }); assert.equal(r.s, 200); assert.equal(r.j.brief.assets.length, 8); assert.equal(r.j.notes.assumptions.length, 8);
  assert.ok(!seen[0].user.includes('y'.repeat(6001)), 'the answer is cut to 6000 characters');
});
test('offering entries are read by their part, and carry the offering name when it is known', () => {
  const BF = require('../public/brief_fields');
  assert.equal(BF.kind('p.abc123.problem'), 'offer.problem'); assert.equal(BF.kind('p.abc123.messaging'), 'messaging.offer'); assert.equal(BF.kind('narrative.cta'), 'narrative.cta');
  assert.ok(BF.fits('keyMessages', 'p.abc123.messaging')); assert.ok(!BF.fits('keyMessages', 'p.abc123.features')); assert.ok(BF.fits('keyMessages', 'purpose.mission', 'product_launch'), 'mission is offered for every type of brief'); assert.ok(!BF.fits('keyMessages', 'purpose.vision', 'product_launch')); assert.ok(BF.fits('keyMessages', 'purpose.vision', 'brand_awareness'), 'a brand awareness brief also draws on the story'); assert.ok(!BF.fits('proof', 'purpose.mission')); assert.ok(BF.fits('audience', 'audience.icp')); assert.ok(!BF.fits('audience', 'audience.roles')); assert.ok(!BF.fits('audience', 'p.abc123.builtfor')); assert.ok(!BF.fits('cta', 'p.abc123.description'));
  assert.equal(BF.label('p.abc123.problem', { 'p.abc123': 'Denial Shield' }), 'Denial Shield: The problem it solves'); assert.equal(BF.label('p.abc123.problem', {}), 'The problem it solves');
  assert.ok(!BF.fits('nope', 'narrative.cta'), 'an unknown field fits nothing');
});

test('the draft chooses a product and may cite company-wide entries and that product\'s own, not another product\'s', async () => {
  const mine = tags['p.o2.messaging:approved'], theirs = tags['p.o3.messaging:approved'], mission = tags['narrative.positioning:approved'];
  reply = JSON.stringify(Object.assign(good(), { offering: 'new product', keyMessages: [mission, mine, theirs] }));
  let r = await draft(), b = r.j.brief; assert.deepEqual(b.offering, { id: 'p.o2', name: 'New Product' }, 'the name is matched to a current offering');
  assert.deepEqual(b.keyMessages, [mission, mine]); const gone = r.j.notes.dropped.filter(d => d.tag === theirs); assert.equal(gone.length, 1); assert.equal(gone[0].why, 'wrong_section'); assert.match(gone[0].part, /Other Product/);
  reply = JSON.stringify(Object.assign(good(), { type: 'brand_awareness', offering: 'company', keyMessages: [mission, mine] })); r = await draft(); assert.deepEqual(r.j.brief.offering, { id: 'company', name: 'Company-wide' }); assert.deepEqual(r.j.brief.keyMessages, [mission], 'company-wide takes no product entries');
  reply = JSON.stringify(Object.assign(good(), { offering: 'company' })); r = await draft(); assert.equal(r.s, 200); assert.equal(r.j.brief.offering, null, 'a product launch is never company-wide'); assert.ok(r.j.notes.assumptions.some(x => /one product/.test(x))); assert.ok(r.j.notes.open.some(x => /product being launched/.test(x)));
  const story = tags['purpose.mission:approved']; reply = JSON.stringify(Object.assign(good(), { type: 'brand_awareness', offering: 'company', keyMessages: [story] })); r = await draft(); assert.deepEqual(r.j.brief.keyMessages, [story], 'a brand awareness brief may draw on the story');
  reply = JSON.stringify(Object.assign(good(), { type: 'product_launch', offering: 'New Product', keyMessages: [story] })); r = await draft(); assert.deepEqual(r.j.brief.keyMessages, [story], 'mission is offered for a launch too, so one rule serves every client');
  reply = JSON.stringify(Object.assign(good(), { offering: 'Old Product' })); r = await draft(); assert.equal(r.j.brief.offering, null, 'a retired product is not chosen'); assert.ok(r.j.notes.assumptions.some(x => /Old Product/.test(x)));
  assert.ok(r.j.notes.open.some(x => /the product being launched/.test(x)), 'and the gap is listed');
  reply = JSON.stringify(Object.assign(good(), { offering: null, keyMessages: [mission, mine] })); r = await draft(); assert.equal(r.j.brief.offering, null); assert.deepEqual(r.j.brief.keyMessages, [mission], 'with no product, only company-wide entries');
});
test('the model is told to choose a product', async () => {
  seen.length = 0; reply = JSON.stringify(good()); await draft(); const q = seen[seen.length - 1];
  assert.match(q.system, /one product/); assert.match(q.system, /"offering"/); assert.match(q.user, /New Product/); assert.doesNotMatch(q.user, /Old Product/);
});
