'use strict';
// Briefs and exports: what may be cited, the gates between states, what each export holds and leaves out.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
process.env.ROBINSON_WORKSPACES = fs.mkdtempSync(path.join(os.tmpdir(), 'rob-briefs-'));
const auth = require('../src/auth'), server = require('../src/server'), { workspace, close } = require('../src/db'), RobRecords = require('../logic/records');
let base, sent = [], tags = {};
const E = (key, value, pending) => ({ key, live: value == null ? null : { value, by: 'a@x.com', at: '2026-12-01T00:00:00Z', source: null, evidence: [], confirmations: [], interval: null }, pending: pending == null ? null : { value: pending, by: 'a@x.com', at: '2026-12-02T00:00:00Z', source: null, evidence: [], confirmations: [], interval: null } });
const entries = {
  'narrative.positioning': E('narrative.positioning', [{ name: 'Denials are preventable', description: 'Hospitals can stop most denials before they happen.' }]),
  'purpose.mission': E('purpose.mission', 'Hospitals lose revenue to denials they could have prevented.'),
  'purpose.vision': E('purpose.vision', null, 'PENDING-SECRET-WORDING about a future nobody approved.'),
  'proof.numbers': E('proof.numbers', [{ name: 'Initial denial rate fell from 11.4% to 8.2% across the pilot sites', description: 'Measures first-pass denials. Period: 2026.' }]),
  'voice.words': E('voice.words', [{ name: 'Denied claims', description: 'Type: Preferred term\nWrite instead: Denied claims\nReplaces: Revenue leakage, claim friction' }, { name: 'Bulletproof', description: 'Type: Banned word\nWrite instead: Reliable' }]),
  'voice.summary': E('voice.summary', 'Plain and exact. Talk like a billing director, not a software vendor.'),
  'off.never': E('off.never', [{ name: 'Naming a competitor in paid ads', description: 'Reason: Legal advised against comparative paid claims.' }, { name: 'Guaranteeing payer outcomes', description: 'Reason: No outcome can be guaranteed.' }]),
  'off.results': E('off.results', [{ name: 'Results disclaimer', description: 'Wording: Results vary with your data and systems.' }])
};
test.before(async () => {
  server.mailer.send = async (to, link) => sent.push(link);
  await auth.grant('a@x.com', 'ca'); await auth.grant('b@x.com', 'cb');
  const ws = workspace('ca'); await ws.put('meta', 'client', { name: 'Client A' }); await ws.put('offerings', 'o1', { name: 'Old Product', seq: 1, retired: true }); await ws.put('offerings', 'o2', { name: 'New Product', seq: 2 });
  RobRecords.buildRecords(entries, {}).records.forEach(r => ws.put('records', String(r.tag).replace(/^#/, ''), r));
  workspace('cb'); await new Promise(r => server.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + server.address().port;
  await new Promise(r => setTimeout(r, 400));
  const recs = await ws.records(); for (const r of recs) { const k = r.legacy && r.legacy.key; if (k) tags[k + ':' + r.status] = r.tag; } });
test.after(async () => { server.close(); await close(); });
async function cookie(email) { sent.length = 0; await fetch(base + '/auth/request', { method: 'POST', body: JSON.stringify({ email }) });
  return (await require('./helpers').redeem(sent[0], base)).cookie; }
const call = async (method, p, b, who = 'a@x.com', client = 'ca') => { const c = await cookie(who);
  const r = await fetch(base + '/api/clients/' + client + p, { method, headers: { cookie: c, 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(b || {}) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {} return { s: r.status, j, t, h: r.headers }; };
const brief = () => ({ title: 'Denial Shield launch', type: 'product_launch', offering: { id: 'p.o2' }, objective: 'Get hospital leaders to evaluate Denial Shield.',
  keyMessages: [tags['narrative.positioning:approved']], proof: [tags['proof.numbers:approved']], cta: { action: 'Book a walkthrough', pointsTo: { kind: 'link', value: 'https://example.com/demo' } },
  doNot: 'Do not mention pricing.', audience: { who: [], event: 'Budgets are set in January.' }, anchor: { title: 'Product demo video', kind: 'video' },
  assets: [{ id: 'posts', kind: 'social_post', title: 'LinkedIn posts', visibility: 'public' }, { id: 'battlecard', kind: 'battlecard', title: 'Battlecard', visibility: 'internal' }],
  linked: [{ title: 'Pilot report', note: 'Source for the proof figures.' }], internalInputs: [{ text: 'INTERNAL-SECRET where we win and where they win.', approvedFor: ['battlecard'] }] });

test('the context pack holds approved entries only, is stamped, and is kept for the owner client only', async () => {
  const r = await call('GET', '/export/context-pack'); assert.equal(r.s, 200); assert.match(r.h.get('content-disposition'), /client-a-context-pack\.json/);
  const p = r.j; assert.equal(p.robinson_context_pack, 1); assert.equal(p.client.name, 'Client A'); assert.ok(p.as_of); assert.ok(p.generated_at); assert.match(p.check_current, /Robinson is the source of truth/);
  assert.ok(p.entries.length >= 4); assert.ok(!r.t.includes('PENDING-SECRET-WORDING'));
  assert.ok(p.entries.some(e => /denial rate fell/.test(e.name))); assert.ok(p.entries.every(e => e.tag && e.rev && e.approved_at));
  assert.ok(p.constraints.never_use.includes('Revenue leakage')); assert.equal(p.constraints.results_disclaimer, 'Results vary with your data and systems.'); assert.deepEqual(p.constraints.retired_offering_names, ['Old Product']);
  assert.equal((await call('GET', '/export/context-pack', null, 'b@x.com')).s, 403);
  const log = (await call('GET', '/log')).j; assert.ok(!log.some(l => /export/.test(l.action || '')), 'exports are kept in meta, not the activity log');
});
test('the generic store cannot write briefs or pieces around their gates', async () => {
  for (const col of ['briefs', 'pieces']) assert.equal((await call('PUT', '/store/' + col + '/x', { data: { status: 'approved' } })).s, 404);
});
test('a brief cites approved entries only', async () => {
  const pending = (await workspace('ca').records()).find(r => r.status === 'pending'); assert.ok(pending);
  assert.equal((await call('POST', '/briefs', Object.assign(brief(), { keyMessages: [pending.tag] }))).s, 400);
  assert.equal((await call('POST', '/briefs', Object.assign(brief(), { keyMessages: ['#nope1'] }))).s, 400);
  assert.equal((await call('POST', '/briefs', Object.assign(brief(), { internalInputs: [{ text: 'x', approvedFor: ['no-such-asset'] }] }))).s, 400);
  assert.equal((await call('POST', '/briefs', brief(), 'b@x.com')).s, 403);
});
test('draft to review to approved, with gates, out of date detection and edits returning to draft', async () => {
  let b = (await call('POST', '/briefs', brief())).j; assert.equal(b.status, 'draft'); assert.equal(b.version, 0); const id = b.id;
  assert.equal((await call('POST', '/briefs/' + id + '/review', { decision: 'approve' })).s, 409, 'not in review yet');
  const thin = (await call('POST', '/briefs', { title: 'Thin' })).j; const t = await call('POST', '/briefs/' + thin.id + '/submit'); assert.equal(t.s, 409); assert.ok(t.j.missing.includes('a business objective'));
  assert.equal((await call('POST', '/briefs/' + id + '/submit')).j.status, 'in_review');
  assert.equal((await call('POST', '/briefs/' + id + '/review', { decision: 'changes' })).s, 400, 'a note is required');
  b = (await call('POST', '/briefs/' + id + '/review', { decision: 'changes', note: 'Tighten the objective.' })).j; assert.equal(b.status, 'draft'); assert.equal(b.review.note, 'Tighten the objective.');
  await call('POST', '/briefs/' + id + '/submit'); b = (await call('POST', '/briefs/' + id + '/review', { decision: 'approve' })).j;
  assert.equal(b.status, 'approved'); assert.equal(b.version, 1); assert.equal(b.approvedBy, 'a@x.com'); assert.ok(b.builtOn[tags['narrative.positioning:approved']]);
  b = (await call('PUT', '/briefs/' + id, Object.assign(brief(), { objective: 'A different objective.' }))).j; assert.equal(b.status, 'draft'); assert.equal(b.approvedAt, undefined); assert.equal(b.version, 1);
  await call('POST', '/briefs/' + id + '/submit'); b = (await call('POST', '/briefs/' + id + '/review', { decision: 'approve' })).j; assert.equal(b.version, 2);
  // the cited entry is retired: the brief reads as out of date, and nothing was stored
  const ws = workspace('ca'), rec = (await ws.records()).find(r => r.tag === tags['proof.numbers:approved']); rec.status = 'retired'; await ws.put('records', String(rec.tag).replace(/^#/, ''), rec);
  b = (await call('GET', '/briefs/' + id)).j; assert.equal(b.status, 'out_of_date'); assert.equal(b.storedStatus, 'approved'); assert.deepEqual(b.changed.map(c => c.tag), [rec.tag]);
  assert.equal((await call('PUT', '/briefs/' + id, brief())).s, 400, 'a retired entry can no longer be cited');
  rec.status = 'approved'; await ws.put('records', String(rec.tag).replace(/^#/, ''), rec); assert.equal((await call('GET', '/briefs/' + id)).j.status, 'approved');
  assert.equal((await call('GET', '/briefs', null, 'b@x.com', 'ca')).s, 403);
  assert.ok((await call('GET', '/briefs')).j.length >= 2);
});
test('the shared document leaves internal material out and escapes everything', async () => {
  const b = (await call('POST', '/briefs', Object.assign(brief(), { title: 'Launch <script>alert(1)</script>' }))).j;
  const d = await call('GET', '/briefs/' + b.id + '/export/document'); assert.equal(d.s, 200); assert.match(d.h.get('content-type'), /text\/html/);
  assert.ok(!d.t.includes('INTERNAL-SECRET')); assert.ok(!d.t.includes('Battlecard')); assert.ok(d.t.includes('LinkedIn posts')); assert.ok(!d.t.includes('<script>alert')); assert.ok(d.t.includes('&lt;script&gt;'));
  assert.match(d.t, />Draft</); assert.match(d.t, /Agent context/); assert.match(d.t, /Exported by/); assert.ok(d.t.includes('a@x.com')); assert.ok(!/print\(\)/.test(d.t));
  assert.match((await call('GET', '/briefs/' + b.id + '/export/document?print=1')).t, /print\(\)/);
});
test('the spec for agents is per asset: internal inputs only where approved, and may_start only once approved', async () => {
  const id = (await call('POST', '/briefs', brief())).j.id;
  let pub = (await call('GET', '/briefs/' + id + '/export/spec?asset=posts')).j, bc = (await call('GET', '/briefs/' + id + '/export/spec?asset=battlecard')).j;
  assert.equal(pub.may_start, false); assert.match(pub.reason_not_ready, /draft/i); assert.deepEqual(pub.internal_inputs, []); assert.equal(bc.internal_inputs.length, 1);
  assert.equal(bc.internal_inputs[0].label, 'INTERNAL ONLY'); assert.ok(bc.internal_inputs[0].not_approved_for.includes('posts')); assert.equal(bc.returns.mark_output, 'internal only');
  const r = await call('GET', '/briefs/' + id + '/export/spec?asset=posts'); assert.ok(!r.t.includes('INTERNAL-SECRET')); assert.match(r.h.get('content-disposition'), /posts-spec\.json/);
  assert.ok(pub.constraints.must_not.includes('Revenue leakage')); assert.ok(pub.strategy.key_messages[0].rev);
  assert.equal((await call('GET', '/briefs/' + id + '/export/spec')).s, 400); assert.equal((await call('GET', '/briefs/' + id + '/export/spec?asset=zzz')).s, 400);
  await call('POST', '/briefs/' + id + '/submit'); await call('POST', '/briefs/' + id + '/review', { decision: 'approve' });
  pub = (await call('GET', '/briefs/' + id + '/export/spec?asset=posts')).j; assert.equal(pub.may_start, true); assert.equal(pub.version, 1);
});
test('the spec carries every approved voice and not-to-say entry with its id and rev, and the document line says what exists', async () => {
  const id = (await call('POST', '/briefs', brief())).j.id;
  const c = (await call('GET', '/briefs/' + id + '/export/spec?asset=posts')).j.constraints;
  assert.equal(c.voice.length, 1); assert.equal(c.voice[0].section, 'Voice summary'); assert.match(c.voice[0].wording, /billing director/); assert.ok(c.voice[0].entry && c.voice[0].rev);
  assert.deepEqual(c.not_to_say.map(x => x.name).sort(), ['Guaranteeing payer outcomes', 'Naming a competitor in paid ads']);
  assert.ok(c.not_to_say.every(x => x.entry && x.rev && x.reason && x.kind === 'approved_fact')); assert.match(c.not_to_say.find(x => /competitor/.test(x.name)).reason, /Legal advised/);
  assert.deepEqual(c.preferred_terms.map(x => [x.use, x.instead_of]), [['Denied claims', ['Revenue leakage', 'claim friction']]]); assert.ok(c.preferred_terms[0].entry && c.preferred_terms[0].rev);
  assert.deepEqual(c.banned_words.map(x => x.word), ['Bulletproof']);
  assert.ok(c.must_not.includes('Bulletproof') && c.must_not.includes('Naming a competitor in paid ads') && c.must_not.includes('Revenue leakage')); assert.equal(c.rules_note, undefined);
  const d = (await call('GET', '/briefs/' + id + '/export/document')).t; assert.match(d, /5 approved voice and compliance entries for Client A and its results disclaimer apply to every asset/);
  // a client with nothing approved is told so, not told that rules apply
  const ws = workspace('cb'); await ws.put('meta', 'client', { name: 'Client B' });
  const b2 = await call('POST', '/briefs', { title: 'Brand awareness', type: 'brand_awareness', objective: 'Be known.', cta: { action: 'Read more', pointsTo: { kind: 'link', value: 'https://example.com' } }, assets: [{ id: 'posts', kind: 'social_post', title: 'Posts', visibility: 'public' }] }, 'b@x.com', 'cb');
  assert.equal(b2.s, 200, b2.t);
  const none = await call('GET', '/briefs/' + b2.j.id + '/export/spec?asset=posts', null, 'b@x.com', 'cb'); assert.equal(none.s, 200, none.t);
  assert.match(none.j.constraints.rules_note, /No voice or compliance entries are approved/); assert.deepEqual(none.j.constraints.voice, []); assert.deepEqual(none.j.constraints.not_to_say, []);
  const nd = (await call('GET', '/briefs/' + b2.j.id + '/export/document', null, 'b@x.com', 'cb')).t; assert.match(nd, /No voice or compliance entries are approved for Client B yet, so no wording rules apply/); assert.ok(!/apply to every asset/.test(nd));
});
test('a battlecard or rep note is internal unless said otherwise, and a one-block entry is named for its input in the spec', async () => {
  const mk = (kind, vis) => Object.assign(brief(), { internalInputs: [], assets: [{ id: 'x1', kind, title: 'Piece', visibility: vis }] });
  const a = await call('POST', '/briefs', mk('battlecard')); assert.equal(a.j.assets[0].visibility, 'internal');
  assert.equal((await call('POST', '/briefs', mk('rep_training_note'))).j.assets[0].visibility, 'internal');
  assert.equal((await call('POST', '/briefs', mk('social_post'))).j.assets[0].visibility, 'public');
  assert.equal((await call('POST', '/briefs', mk('battlecard', 'public'))).j.assets[0].visibility, 'public', 'an explicit choice is kept');
  const m = await call('POST', '/briefs', Object.assign(brief(), { internalInputs: [], keyMessages: [tags['purpose.mission:approved']] }));
  assert.equal((await call('GET', '/briefs/' + m.j.id + '/export/spec?asset=posts')).j.strategy.key_messages[0].name, 'Mission');
});
test('the Briefs page and its files are served, and the sidebar link is in the prototype', async () => {
  for (const [u, re] of [['/briefs', /id="app"/], ['/briefs.js', /Briefs screen/], ['/briefs.css', /--page/]]) { const r = await fetch(base + u); assert.equal(r.status, 200, u); assert.match(await r.text(), re, u); }
  const proto = await (await fetch(base + '/proto')).text(); assert.ok(proto.includes("location.href='/briefs?c='")); assert.ok(proto.includes('Context pack for AI tools'));
  assert.ok((await (await fetch(base + '/proto-db.js')).text()).includes("n === 'downloads'"));
});

test('a brief is about one current product, a launch needs one, and a brief cannot go to review without one', async () => {
  let r = await call('POST', '/briefs', brief()); assert.equal(r.s, 200); assert.deepEqual(r.j.offering, { id: 'p.o2', name: 'New Product' }, 'the name comes from the client, not the request');
  r = await call('POST', '/briefs', Object.assign(brief(), { offering: { id: 'p.o2', name: 'Whatever I typed' } })); assert.equal(r.j.offering.name, 'New Product');
  assert.equal((await call('POST', '/briefs', Object.assign(brief(), { offering: { id: 'company' } }))).s, 400, 'a product launch is about one product');
  const co = await call('POST', '/briefs', Object.assign(brief(), { type: 'brand_awareness', offering: { id: 'company' } })); assert.equal(co.s, 200); assert.deepEqual(co.j.offering, { id: 'company', name: 'Company-wide' });
  assert.equal((await call('POST', '/briefs', Object.assign(brief(), { offering: { id: 'p.o1' } }))).s, 400, 'a retired product cannot be chosen');
  assert.equal((await call('POST', '/briefs', Object.assign(brief(), { offering: { id: 'p.zzz' } }))).s, 400, 'nor one that does not exist');
  const none = await call('POST', '/briefs', Object.assign(brief(), { offering: null })); assert.equal(none.s, 200); assert.equal(none.j.offering, null);
  let sub = await call('POST', '/briefs/' + none.j.id + '/submit'); assert.equal(sub.s, 409); assert.ok(sub.j.missing.includes('the product being launched'));
  const none2 = await call('POST', '/briefs', Object.assign(brief(), { type: 'demand_generation', offering: null })); sub = await call('POST', '/briefs/' + none2.j.id + '/submit'); assert.ok(sub.j.missing.includes('a product, or company-wide'));
  const doc = await fetch(base + '/api/clients/ca/briefs/' + co.j.id + '/export/document', { headers: { cookie: await cookie('a@x.com') } }); assert.match(await doc.text(), /Product<\/p>[\s\S]*Company-wide/);
  const spec = await call('GET', '/briefs/' + r.j.id + '/export/spec?asset=posts'); assert.equal(spec.j.strategy.product.name, 'New Product');
});
