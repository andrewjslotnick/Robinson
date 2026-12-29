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
  'off.results': E('off.results', [{ name: 'Results disclaimer', description: 'Wording: Results vary with your data and systems.' }]),
  'look.references': E('look.references', [
    { name: 'Q3 launch email', description: 'Result: Approved\nAsset type: Email\nChannel: Newsletter\nLink: https://brindle.health/q3-email\nWhy: One idea, one link, 120 words' },
    { name: 'Spring email', description: 'Result: Approved\nAsset type: Email\nWhy: A clear first line' },
    { name: 'Denied-claims carousel', description: 'Result: Approved\nAsset type: Social post\nChannel: LinkedIn\nLink: https://brindle.health/carousel\nWhy: Six slides, one idea each' },
    { name: 'Long email that missed', description: 'Result: Missed\nAsset type: Email\nWhy: Too long, three asks' }])
};
let judge = async () => JSON.stringify({ hits: [] }); // what the stand-in model answers when a brief is checked against the Not to say rules
test.before(async () => {
  server.llm = { model: 'fake', async complete(req) { return judge(req); } };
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
  proposition: { text: 'Hospital leaders can see which denials are avoidable.', reasonToBelieve: tags['narrative.positioning:approved'] },
  keyMessages: [tags['narrative.positioning:approved']], proof: [tags['proof.numbers:approved']], cta: { action: 'Book a walkthrough', pointsTo: { kind: 'link', value: 'https://brindle.health/demo', final: true } },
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
  let pub = (await call('GET', '/briefs/' + id + '/export/spec?asset=social-post-1')).j, bc = (await call('GET', '/briefs/' + id + '/export/spec?asset=battlecard-1')).j;
  assert.equal(pub.may_start, false); assert.match(pub.reason_not_ready, /draft/i); assert.deepEqual(pub.internal_inputs, []); assert.equal(bc.internal_inputs.length, 1);
  assert.equal(bc.internal_inputs[0].label, 'INTERNAL ONLY'); assert.ok(bc.internal_inputs[0].not_approved_for.includes('social-post-1')); assert.equal(bc.returns.mark_output, 'internal only');
  const r = await call('GET', '/briefs/' + id + '/export/spec?asset=social-post-1'); assert.ok(!r.t.includes('INTERNAL-SECRET')); assert.match(r.h.get('content-disposition'), /social-post-1-spec\.json/);
  assert.ok(pub.constraints.preferred_terms.some(t => t.instead_of.includes('Revenue leakage'))); assert.ok(pub.strategy.key_messages[0].rev);
  assert.equal((await call('GET', '/briefs/' + id + '/export/spec')).s, 400); assert.equal((await call('GET', '/briefs/' + id + '/export/spec?asset=zzz')).s, 400);
  await call('POST', '/briefs/' + id + '/submit'); await call('POST', '/briefs/' + id + '/review', { decision: 'approve' });
  pub = (await call('GET', '/briefs/' + id + '/export/spec?asset=social-post-1')).j; assert.equal(pub.may_start, true); assert.equal(pub.version, 1);
});
test('the spec carries every approved voice and not-to-say entry with its id and rev, and the document line says what exists', async () => {
  const id = (await call('POST', '/briefs', brief())).j.id;
  const c = (await call('GET', '/briefs/' + id + '/export/spec?asset=social-post-1')).j.constraints;
  assert.equal(c.voice.length, 1); assert.equal(c.voice[0].section, 'Voice summary'); assert.match(c.voice[0].wording, /billing director/); assert.ok(c.voice[0].entry && c.voice[0].rev);
  assert.deepEqual(c.not_to_say.map(x => x.name).sort(), ['Guaranteeing payer outcomes', 'Naming a competitor in paid ads']);
  assert.ok(c.not_to_say.every(x => x.entry && x.rev && x.reason && x.kind === 'approved_fact')); assert.match(c.not_to_say.find(x => /competitor/.test(x.name)).reason, /Legal advised/);
  assert.deepEqual(c.preferred_terms.map(x => [x.use, x.instead_of]), [['Denied claims', ['Revenue leakage', 'claim friction']]]); assert.ok(c.preferred_terms[0].entry && c.preferred_terms[0].rev);
  assert.deepEqual(c.banned_words.map(x => x.word), ['Bulletproof']);
  assert.equal(c.must_not, undefined); assert.equal(c.must_not_note, undefined); assert.equal(c.do_not_say, undefined); assert.deepEqual(c.brief_do_not_say, { kind: 'author_instruction', text: 'Do not mention pricing.' }); assert.equal(c.rules_note, undefined);
  const d = (await call('GET', '/briefs/' + id + '/export/document')).t; assert.match(d, /5 approved voice and compliance entries for Client A and its results disclaimer apply to every asset/);
  // a client with nothing approved is told so, not told that rules apply
  const ws = workspace('cb'); await ws.put('meta', 'client', { name: 'Client B' });
  const b2 = await call('POST', '/briefs', { title: 'Brand awareness', type: 'brand_awareness', objective: 'Be known.', cta: { action: 'Read more', pointsTo: { kind: 'link', value: 'https://example.com' } }, assets: [{ id: 'posts', kind: 'social_post', title: 'Posts', visibility: 'public' }] }, 'b@x.com', 'cb');
  assert.equal(b2.s, 200, b2.t);
  const none = await call('GET', '/briefs/' + b2.j.id + '/export/spec?asset=social-post-1', null, 'b@x.com', 'cb'); assert.equal(none.s, 200, none.t);
  assert.match(none.j.constraints.rules_note, /No voice or compliance entries are approved/); assert.deepEqual(none.j.constraints.voice, []); assert.deepEqual(none.j.constraints.not_to_say, []);
  const nd = (await call('GET', '/briefs/' + b2.j.id + '/export/document', null, 'b@x.com', 'cb')).t; assert.match(nd, /No voice or compliance entries are approved for Client B yet, so no wording rules apply/); assert.ok(!/apply to every asset/.test(nd));
});
test('a battlecard or rep note is internal unless said otherwise, and a one-block entry is named for its input in the spec', async () => {
  const mk = (kind, vis) => Object.assign(brief(), { internalInputs: [], assets: [{ id: 'x1', kind, title: 'Piece', visibility: vis }] });
  const a = await call('POST', '/briefs', mk('battlecard')); assert.equal(a.j.assets[0].visibility, 'internal');
  assert.equal((await call('POST', '/briefs', mk('rep_training_note'))).j.assets[0].visibility, 'internal');
  assert.equal((await call('POST', '/briefs', mk('social_post'))).j.assets[0].visibility, 'public');
  assert.equal((await call('POST', '/briefs', mk('battlecard', 'public'))).j.assets[0].visibility, 'public', 'an explicit choice is kept');
  const m = await call('POST', '/briefs', Object.assign(brief(), { internalInputs: [], keyMessages: [tags['purpose.mission:approved']], proposition: { text: 'We exist to make revenue visible.', reasonToBelieve: tags['purpose.mission:approved'] } }));
  assert.equal((await call('GET', '/briefs/' + m.j.id + '/export/spec?asset=social-post-1')).j.strategy.key_messages[0].name, 'Mission');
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
  const spec = await call('GET', '/briefs/' + r.j.id + '/export/spec?asset=social-post-1'); assert.equal(spec.j.strategy.product.name, 'New Product');
});

// ---- Fix 1 of the Dec 24 test: author text is checked against the client's approved rules
const tagOf = (user, name) => (new RegExp('(#\\w+) \\| ' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).exec(user)[1];
test('a banned word in what a person wrote is shown on save, blocks review, and goes on with a reason that travels with the brief', async () => {
  const hit = Object.assign(brief(), { title: 'Bulletproof denial control', objective: 'Win with bulletproofing claims. Not unbulletproof.', doNot: 'Never say bulletproof.' });
  const made = await call('POST', '/briefs', hit); assert.equal(made.s, 200, made.t); const id = made.j.id;
  assert.equal(made.j.warnings.length, 2, 'the title and the objective, not the do-not field and not a longer word');
  assert.deepEqual(made.j.warnings.map(w => w.phrase).sort(), ['Bulletproof', 'bulletproofing'].sort());
  assert.ok(made.j.warnings.every(w => w.kind === 'banned_word' && /^#/.test(w.entry) && w.rev && w.message.includes('bans the word "Bulletproof"')));
  const stop = await call('POST', '/briefs/' + id + '/submit'); assert.equal(stop.s, 409); assert.equal(stop.j.unresolved.length, 2); assert.equal((await call('GET', '/briefs/' + id)).j.status, 'draft');
  const short = await call('POST', '/briefs/' + id + '/submit', { overrides: stop.j.unresolved.map(u => ({ key: u.key, reason: 'no' })) }); assert.equal(short.s, 400);
  const part = await call('POST', '/briefs/' + id + '/submit', { overrides: [{ key: stop.j.unresolved[0].key, reason: 'The product name contains it.' }] }); assert.equal(part.s, 409); assert.equal(part.j.unresolved.length, 1, 'one reason does not cover two hits');
  const ok = await call('POST', '/briefs/' + id + '/submit', { overrides: stop.j.unresolved.map(u => ({ key: u.key, reason: 'Quoted from the pilot agreement.' })) }); assert.equal(ok.s, 200, ok.t); assert.equal(ok.j.status, 'in_review');
  assert.equal(ok.j.exceptions.length, 2); assert.equal(ok.j.exceptions[0].by, 'a@x.com'); assert.ok(ok.j.exceptions[0].at);
  const again = (await call('GET', '/briefs/' + id)).j; assert.ok(again.warnings.every(w => w.overridden && w.reason === 'Quoted from the pilot agreement.'));
  const approved = await call('POST', '/briefs/' + id + '/review', { decision: 'approve' }); assert.equal(approved.s, 200, approved.t);
  const spec = (await call('GET', '/briefs/' + id + '/export/spec?asset=social-post-1')).j; assert.equal(spec.constraints.overrides.length, 2);
  assert.deepEqual(Object.keys(spec.constraints.overrides[0]).sort(), ['at', 'by', 'entry', 'field', 'kind', 'phrase', 'reason', 'rev', 'rule']);
  const doc = (await call('GET', '/briefs/' + id + '/export/document')).t; assert.match(doc, /Exceptions to brand rules/); assert.match(doc, /Quoted from the pilot agreement/);
  // removing the word removes its exception; an exception for one asset does not travel in another asset's spec
  const fixed = await call('PUT', '/briefs/' + id, Object.assign({}, again, { title: 'Denial control', status: undefined })); assert.equal(fixed.s, 200, fixed.t);
  assert.equal(fixed.j.exceptions.length, 1); assert.equal(fixed.j.exceptions[0].phrase, 'bulletproofing'); assert.equal(fixed.j.warnings.length, 1);
});
test('Not to say rules are judged by the model, a hit is kept only if the rule and the exact words are real, and the reading is reused until the text changes', async () => {
  let calls = 0, say;
  judge = async req => { calls++; return JSON.stringify(say(req.user)); };
  const text = Object.assign(brief(), { title: 'Denial Shield paid ads', objective: 'Win switchers from Bastionware. We guarantee you will win every appeal.' });
  say = u => ({ hits: [
    { rule: tagOf(u, 'Guaranteeing payer outcomes'), field: 'brief.objective', phrase: 'we guarantee you will win every appeal', why: 'It promises a result.' },
    { rule: tagOf(u, 'Naming a competitor in paid ads'), field: 'brief.objective', phrase: 'words that are not in the text', why: 'made up' },
    { rule: '#nope9', field: 'brief.objective', phrase: 'Bastionware', why: 'no such rule' },
    { rule: tagOf(u, 'Naming a competitor in paid ads'), field: 'brief.nowhere', phrase: 'Bastionware', why: 'no such field' }] });
  const id = (await call('POST', '/briefs', text)).j.id; assert.equal(calls, 0, 'saving never calls the model');
  const stop = await call('POST', '/briefs/' + id + '/submit'); assert.equal(stop.s, 409, stop.t); assert.equal(calls, 1);
  assert.equal(stop.j.unresolved.length, 1); assert.equal(stop.j.unresolved[0].kind, 'not_to_say'); assert.equal(stop.j.unresolved[0].phrase, 'we guarantee you will win every appeal');
  assert.match(stop.j.unresolved[0].message, /Guaranteeing payer outcomes/);
  const ok = await call('POST', '/briefs/' + id + '/submit', { overrides: [{ key: stop.j.unresolved[0].key, reason: 'Legal reviewed this line.' }] }); assert.equal(ok.s, 200, ok.t); assert.equal(calls, 1, 'asking again with a reason reuses the reading');
  assert.equal((await call('POST', '/briefs/' + id + '/review', { decision: 'approve' })).s, 200); assert.equal(calls, 1, 'approving reuses it too');
  assert.equal(ok.j.ruleCheck, undefined, 'the cached reading is not sent to the screen');
  // a changed text is read again, and an exception does not carry over to words that are no longer there
  const cur = (await call('GET', '/briefs/' + id)).j; say = () => ({ hits: [] });
  const edited = await call('PUT', '/briefs/' + id, Object.assign({}, cur, { objective: 'Win switchers by showing the appeal rate.' })); assert.equal(edited.s, 200); assert.equal(edited.j.exceptions, undefined);
  assert.equal((await call('POST', '/briefs/' + id + '/submit')).s, 200); assert.equal(calls, 2);
  assert.ok((await workspace('ca').modelCalls()).some(c => c.trigger === 'brief_rules'), 'the check is logged like any model call');
});
test('when the Not to say rules cannot be checked the brief is not sent or approved, and the words scan still runs without a model', async () => {
  const id = (await call('POST', '/briefs', brief())).j.id;
  judge = async () => { throw new Error('model down'); }; let r = await call('POST', '/briefs/' + id + '/submit'); assert.equal(r.s, 502); assert.equal((await call('GET', '/briefs/' + id)).j.status, 'draft');
  judge = async () => 'not json at all'; r = await call('POST', '/briefs/' + id + '/submit'); assert.equal(r.s, 502);
  judge = async () => JSON.stringify({ hits: [] }); r = await call('POST', '/briefs/' + id + '/submit'); assert.equal(r.s, 200);
  judge = async () => { throw new Error('model down'); }; r = await call('POST', '/briefs/' + id + '/review', { decision: 'approve' }); assert.equal(r.s, 200, 'the same text was already read, so no new call is needed');
  const cb = await call('POST', '/briefs', { title: 'Be known', type: 'brand_awareness', offering: { id: 'company' }, objective: 'Be known.', keyMessages: [], cta: { action: 'Read more', pointsTo: null }, assets: [{ kind: 'email', title: 'Note', visibility: 'public' }] }, 'b@x.com', 'cb');
  assert.equal(cb.s, 200, cb.t); assert.equal((await call('POST', '/briefs/' + cb.j.id + '/submit', {}, 'b@x.com', 'cb')).s, 409, 'it still needs a key message, but no model call was needed to say so');
  judge = async () => JSON.stringify({ hits: [] });
});
test('asset ids say what the asset is and never what its title says; older title ids are renamed and every reference follows', async () => {
  const t = Object.assign(brief(), { cta: { action: 'Open the post', pointsTo: { kind: 'asset', value: 'posts' } }, assets: [
    { id: 'a1', kind: 'social_post', title: 'Guarantee a clean exam!' }, { id: 'a2', kind: 'social_post', title: 'Second' }, { id: 'posts', kind: 'email', title: 'Revolutionary email' }, { id: 'battlecard', kind: 'battlecard', title: 'Card' }],
    internalInputs: [{ text: 'Only for the card', approvedFor: ['battlecard'] }] });
  const r = await call('POST', '/briefs', t); assert.equal(r.s, 200, r.t);
  assert.deepEqual(r.j.assets.map(a => a.id), ['social-post-1', 'social-post-2', 'email-1', 'battlecard-1']);
  assert.deepEqual(r.j.cta.pointsTo, { kind: 'asset', value: 'email-1' }); assert.deepEqual(r.j.internalInputs[0].approvedFor, ['battlecard-1']);
  const again = await call('PUT', '/briefs/' + r.j.id, r.j); assert.deepEqual(again.j.assets.map(a => a.id), ['social-post-1', 'social-post-2', 'email-1', 'battlecard-1'], 'a neutral id is kept, so references do not move on every save');
  const dup = await call('POST', '/briefs', Object.assign(brief(), { assets: [{ id: 'email-1', kind: 'email', title: 'A' }, { id: 'email-1', kind: 'email', title: 'B' }], internalInputs: [] })); assert.deepEqual(dup.j.assets.map(a => a.id), ['email-1', 'email-2']);
});

// ---- Fix 2 of the Dec 24 test: figures and product names that nothing approved supports
test('figures and product names the author typed are flagged when no approved entry backs them, and go on with a reason like any other hit', async () => {
  await auth.grant('c@x.com', 'cm'); const ws = workspace('cm'); await ws.put('meta', 'client', { name: 'Brindle Co' });
  await ws.put('offerings', 'o1', { name: 'Brindle Shield', seq: 1 }); await ws.put('offerings', 'o2', { name: 'Brindle Old', seq: 2, retired: true });
  RobRecords.buildRecords({ 'narrative.positioning': E('narrative.positioning', [{ name: 'Fewer denials', description: 'Cuts denial rates by 30% for hospital billing teams.' }]),
    'proof.numbers': E('proof.numbers', [{ name: 'Initial denial rate fell from 11.4% to 8.2% across the pilot sites', description: 'Measures first-pass denials. Period: 2026.' }]) }, {}).records.forEach(r => ws.put('records', String(r.tag).replace(/^#/, ''), r));
  await new Promise(r => setTimeout(r, 400)); const recs = await ws.records(), tag = k => recs.find(r => r.legacy && r.legacy.key === k && r.status === 'approved').tag;
  const mk = over => Object.assign({ title: 'Brindle Shield launch email', type: 'brand_awareness', offering: { id: 'company' }, objective: 'Be known.', keyMessages: [], proof: [], cta: { action: 'Book a demo', pointsTo: null },
    audience: { who: [], event: 'Fiscal 2027 budgets, January 2027.' }, assets: [{ kind: 'email', title: 'Launch email' }] }, over), cc = (b, p = '/briefs', m = 'POST') => call(m, p, b, 'c@x.com', 'cm');
  // figures: a percent and an amount nothing carries are flagged; the one the proof carries is not; years, counts of words and format limits are not read
  let r = await cc(mk({ objective: 'Cut denials by 40% and recover $2M, as the pilot did (8.2%) in 2026.', title: 'Win in 60 days', proof: [tag('proof.numbers')] })); assert.equal(r.s, 200, r.t);
  const kinds = r.j.warnings.map(w => w.kind + ':' + w.phrase).sort(); assert.deepEqual(kinds, ['unsupported_figure:$2M', 'unsupported_figure:40%', 'unsupported_figure:60 days'].sort());
  assert.match(r.j.warnings.find(w => w.phrase === '40%').message, /No approved entry carries that figure/);
  // a key message and the chosen proof that state different percentages
  r = await cc(mk({ keyMessages: [tag('narrative.positioning')], proof: [tag('proof.numbers')] })); const mm = r.j.warnings.filter(w => w.kind === 'figure_mismatch');
  assert.equal(mm.length, 1); assert.equal(mm[0].phrase, '30% vs 11.4%'); assert.match(mm[0].message, /If they measure different things/);
  assert.equal((await cc(mk({ keyMessages: [tag('narrative.positioning')] }))).j.warnings.length, 0, 'with no proof chosen there is nothing to disagree with');
  // product names: an unknown one is flagged; the company, a current offering, a retired one and a title-cased title are not
  r = await cc(mk({ title: 'Launch Brindle Edge now', objective: 'Brindle Co and Brindle Shield help. Brindle Old is retired. Brindle Launch Email is a title.', assets: [{ kind: 'email', title: 'Brindle Edge Launch Email' }] }));
  assert.deepEqual(r.j.warnings.map(w => w.kind + ':' + w.field + ':' + w.phrase).sort(), ['unknown_product:asset.email-1.title:Brindle Edge', 'unknown_product:brief.title:Brindle Edge']);
  assert.match(r.j.warnings[0].message, /is not an offering for Brindle Co/);
  // they stop review like any hit, go on with reasons, and the reasons travel
  const id = (await cc(mk({ objective: 'Cut denials by 40%.', proposition: { text: 'Brindle makes denials visible.', reasonToBelieve: tag('narrative.positioning') }, keyMessages: [tag('narrative.positioning')], proof: [tag('proof.numbers')], cta: { action: 'Book a demo', pointsTo: null } }))).j.id;
  const stop = await cc({}, '/briefs/' + id + '/submit'); assert.equal(stop.s, 409, stop.t); assert.deepEqual(stop.j.unresolved.map(u => u.kind).sort(), ['figure_mismatch', 'unsupported_figure']);
  const ok = await cc({ overrides: stop.j.unresolved.map(u => ({ key: u.key, reason: 'The 40% is from the signed pilot report.' })) }, '/briefs/' + id + '/submit'); assert.equal(ok.s, 200, ok.t);
  assert.equal((await cc({ decision: 'approve' }, '/briefs/' + id + '/review')).s, 200);
  const spec = (await cc(null, '/briefs/' + id + '/export/spec?asset=email-1', 'GET')).j; assert.equal(spec.constraints.overrides.length, 2); assert.ok(spec.constraints.overrides.every(o => o.reason.includes('signed pilot report')));
  const doc = (await cc(null, '/briefs/' + id + '/export/document', 'GET')).t; assert.match(doc, /No approved entry carries this figure\. Reason: The 40% is from the signed pilot report/); assert.ok(!doc.includes('Rule :'));
  // an edit that removes the figure drops its exception; the mismatch exception stays while the same two entries are cited
  const cur = (await cc(null, '/briefs/' + id, 'GET')).j; const fixed = await cc(Object.assign({}, cur, { objective: 'Cut denials with a plan.' }), '/briefs/' + id, 'PUT');
  assert.equal(fixed.s, 200); assert.deepEqual(fixed.j.exceptions.map(o => o.kind), ['figure_mismatch']);
});

test('a brief carries what an agent needs: the product, the look, event details, asset fields and who approved; it needs an audience when the client has one, and warns when a message speaks to another segment', async () => {
  await auth.grant('d@x.com', 'cn'); const ws = workspace('cn'); await ws.put('meta', 'client', { name: 'Nettle Co' }); await ws.put('offerings', 'o1', { name: 'Nettle Review', seq: 1 });
  RobRecords.buildRecords({
    'narrative.positioning': E('narrative.positioning', [{ name: 'Fewer surprises', description: 'Billing teams see denials before they happen.\nSpeaks to: Payer contracting leads' }]),
    'audience.icp': E('audience.icp', [{ name: 'Physician group', description: 'Independent groups of 20 to 200 clinicians.' }]),
    'look.colors': E('look.colors', [{ name: 'Forest', description: 'Hex: #1F4D3A. Primary brand color.' }]),
    'proof.numbers': E('proof.numbers', [{ name: 'Customers: 160', description: 'Hospitals live as of 2026.' }]),
    'p.o1.description': E('p.o1.description', [{ name: 'What it is', description: 'A review queue that catches denials before submission.' }])
  }, {}).records.forEach(r => ws.put('records', String(r.tag).replace(/^#/, ''), r));
  await new Promise(r => setTimeout(r, 400)); const recs = await ws.records(), tag = k => recs.find(r => r.legacy && r.legacy.key === k && r.status === 'approved').tag;
  const cd = (b, p = '/briefs', m = 'POST') => call(m, p, b, 'd@x.com', 'cn');
  const mk = over => Object.assign({ title: 'Nettle Review launch', type: 'product_launch', offering: { id: 'p.o1' }, objective: 'Get groups to try the review queue.', proposition: { text: 'Groups can try the review queue.', reasonToBelieve: tag('narrative.positioning') }, keyMessages: [tag('narrative.positioning')], proof: [tag('proof.numbers')],
    cta: { action: 'Book a demo', pointsTo: null }, audience: { who: [], event: 'Spring conference.', eventInfo: { name: 'RevCon', dates: 'Apr 6 to 8', venue: 'Austin', booth: '214' } },
    assets: [{ kind: 'email', title: 'Launch email', fields: { subject: 'Fewer surprises', preview: 'Never kept', sender: 'Ana, Head of Product', format: 'HTML', bogus: 'dropped' } }, { kind: 'paid_ad', title: 'LinkedIn ads', fields: { channel: 'LinkedIn', variants: '3', image: 'A hospital hallway' } }] }, over);
  // Fix 5: a client with an approved ideal customer must choose one before review
  let r = await cd(mk()); assert.equal(r.s, 200, r.t); const id = r.j.id;
  const stop = await cd({}, '/briefs/' + id + '/submit'); assert.equal(stop.s, 409, stop.t); assert.ok(stop.j.missing.includes('who it is for'), JSON.stringify(stop.j.missing));
  // a message written for payer contracting leads, in a brief for physician groups, warns
  r = await cd(mk({ audience: { who: [tag('audience.icp')], event: 'Spring conference.', eventInfo: { name: 'RevCon' } } })); const warn = r.j.warnings.filter(w => w.kind === 'audience_mismatch');
  assert.equal(warn.length, 1); assert.match(warn[0].message, /speaks to "Payer contracting leads"/);
  // Fix 6: asset fields are kept per type and unknown ones dropped; email defaults to customer-facing; paid ads are a type
  const a = r.j.assets; assert.equal(a[0].visibility, 'customer'); assert.deepEqual(a[0].fields, { sender: 'Ana, Head of Product', format: 'HTML' }, 'copy fields (subject, preview) and unknown ones are not kept'); assert.equal(a[1].kind, 'paid_ad'); assert.deepEqual(a[1].fields, { channel: 'LinkedIn', variants: '3' });
  assert.deepEqual(r.j.audience.eventInfo, { name: 'RevCon' });
  // competitive response is a type and needs the rivals it responds to
  assert.equal((await cd(mk({ type: 'competitive_response', competitors: [] }))).s, 200);
  const cr = await cd(mk({ type: 'competitive_response', competitors: [], audience: { who: [tag('audience.icp')] } })); const crStop = await cd({}, '/briefs/' + cr.j.id + '/submit'); assert.ok(crStop.j.missing.includes('the rivals this responds to'));
  // Fixes 3 and 4: the spec carries the approved look and the product's own entries; the document shows them
  const ok = await cd(mk({ proposition: { text: 'Groups can try the review queue.', reasonToBelieve: tag('proof.numbers') }, audience: { who: [tag('audience.icp')], event: 'Spring conference.', eventInfo: { name: 'RevCon', dates: 'Apr 6 to 8', venue: 'Austin', booth: '214' } }, keyMessages: [], proof: [tag('proof.numbers')] }));
  const sub = await cd({}, '/briefs/' + ok.j.id + '/submit'); assert.equal(sub.s, 409); assert.ok(sub.j.missing.includes('at least one key message') || sub.j.unresolved);
  const good = await cd(mk({ audience: { who: [tag('audience.icp')], event: 'Spring conference.', eventInfo: { name: 'RevCon', dates: 'Apr 6 to 8', venue: 'Austin', booth: '214' } } }));
  const sent1 = await cd({ overrides: (await cd({}, '/briefs/' + good.j.id + '/submit')).j.unresolved.map(u => ({ key: u.key, reason: 'Checked with sales; it also applies here.' })) }, '/briefs/' + good.j.id + '/submit'); assert.equal(sent1.s, 200, sent1.t);
  assert.equal((await cd({ decision: 'approve' }, '/briefs/' + good.j.id + '/review')).s, 200);
  const spec = (await cd(null, '/briefs/' + good.j.id + '/export/spec?asset=email-1', 'GET')).j;
  assert.equal(spec.look.colors[0].hex, '#1F4D3A'); assert.equal(spec.look_note, undefined);
  assert.equal(spec.strategy.product.name, 'Nettle Review'); assert.match(spec.strategy.product.details[0].wording, /review queue/); assert.deepEqual(spec.strategy.product.details.map(d => d.part), ['Offer description']);
  assert.match(spec.strategy.proof[0].wording, /Customers: 160/); assert.equal(spec.audience.compelling_event.details.venue, 'Austin');
  assert.deepEqual(spec.asset.deliverable, { sender: 'Ana, Head of Product', format: 'HTML' }); assert.equal(spec.asset.fields, undefined); assert.ok(!JSON.stringify(spec).includes('Never kept') && !JSON.stringify(spec).includes('A hospital hallway'), 'no copy field reaches the spec');
  // a brief saved before the fields were limited still exports only the current fields
  const stored = await ws.get('briefs', good.j.id); stored.assets[0].fields = Object.assign({}, stored.assets[0].fields, { subject: 'Old subject line', preview: 'Old preview' }); await ws.put('briefs', good.j.id, stored);
  const again = (await cd(null, '/briefs/' + good.j.id + '/export/spec?asset=email-1', 'GET')).j; assert.deepEqual(again.asset.deliverable, { sender: 'Ana, Head of Product', format: 'HTML' }); assert.ok(!JSON.stringify(again).includes('Old subject line')); assert.equal(spec.approval.by, 'd@x.com'); assert.equal(spec.approval.self_approved, true);
  const doc = (await cd(null, '/briefs/' + good.j.id + '/export/document', 'GET')).t; assert.match(doc, /Forest/); assert.match(doc, /Approved by the author/); assert.match(doc, /RevCon/); assert.ok(!doc.includes('Who it is for</p><p class="c">None'));
  // a client with no look entries is told so, rather than left to guess
  const other = await call('POST', '/briefs', { title: 'Story', type: 'brand_awareness', offering: { id: 'company' }, objective: 'Be known.', keyMessages: [tags['narrative.positioning:approved']], proof: [], cta: { action: 'Book a demo', pointsTo: null }, audience: { who: [] }, assets: [{ kind: 'email', title: 'Email' }] }, 'a@x.com', 'ca');
  assert.equal(other.s, 200, other.t); const spec2 = (await call('GET', '/briefs/' + other.j.id + '/export/spec?asset=email-1', null, 'a@x.com', 'ca')).j; assert.match(spec2.look_note, /No look entries are approved/);
});

test('an exported spec carries a version check anyone can call: ids and revisions only, stale when anything changes, limited and logged', async () => {
  const cl = require('../src/checklink'), { db } = require('../src/db');
  const mk = await call('POST', '/briefs', brief()); assert.equal(mk.s, 200, mk.t); const id = mk.j.id, path = '/briefs/' + id;
  const asset = mk.j.assets[0].id, specUrl = path + '/export/spec?asset=' + asset;
  // previewing a spec issues nothing; exporting it does
  const prev = (await call('GET', specUrl)).j; assert.equal(prev.check_current.url, null); assert.match(prev.check_current.note, /added when the spec is exported/);
  const exp = (await call('GET', specUrl + '&download=1')).j, cc = exp.check_current; assert.match(cc.url, /\/check\/[A-Za-z0-9_-]{22}$/); assert.match(cc.url, /^https?:\/\//); assert.match(cc.instruction, /stale is true/); assert.ok(cc.expires);
  // no sign-in, no cookie: this is the only data route that answers without one
  const link = base + new URL(cc.url).pathname, get = async (u = link) => { const r = await fetch(u); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };
  let r = await get(); assert.equal(r.s, 200); assert.equal(r.j.brief, id); assert.equal(r.j.stale, false); assert.equal(r.j.may_start, false); assert.equal(r.j.status, 'draft');
  assert.deepEqual(Object.keys(r.j).sort(), ['brief', 'checked_at', 'entries', 'may_start', 'stale', 'status', 'version']);
  assert.ok(r.j.entries.length >= 2 && r.j.entries.every(e => /^#/.test(e.entry) && /^[0-9a-f]{8}$/.test(e.rev)));
  const text = JSON.stringify(r.j); for (const secret of ['Denial Shield', 'Hospitals can stop', 'Client A', 'INTERNAL-SECRET']) assert.ok(!text.includes(secret), 'the check never carries content: ' + secret);
  assert.equal(r.h.get('access-control-allow-origin'), null); assert.equal(r.h.get('cache-control'), 'no-store');
  // the token is stored only as a hash
  const rows = (await (await db()).execute({ sql: 'SELECT * FROM check_links WHERE brief_id=?', args: [id] })).rows; assert.equal(rows.length, 1); assert.ok(!JSON.stringify(rows[0]).includes(cc.url.split('/check/')[1]));
  // the brief moves on: the same link answers stale instead of an error, saying what changed
  const cur = (await call('GET', path)).j; assert.equal((await call('PUT', path, Object.assign({}, cur, { objective: 'A different objective.' }))).s, 200);
  r = await get(); assert.equal(r.s, 200); assert.equal(r.j.stale, false, 'an objective edit on a draft does not change the version or the cited entries');
  const ws = workspace('ca'), recs = await ws.records(), pos = recs.find(x => x.tag === tags['narrative.positioning:approved']); await ws.put('records', String(pos.tag).replace(/^#/, ''), Object.assign({}, pos, { wording: 'Wording: Changed after export.' }));
  r = await get(); assert.equal(r.j.stale, true); assert.match(r.j.reason, /cited entries changed/); assert.deepEqual(r.j.changed_entries, [pos.tag]);
  // unknown and malformed tokens look the same; an expired one says so
  assert.equal((await get(base + '/check/' + 'A'.repeat(22))).s, 404); assert.equal((await get(base + '/check/not-a-token')).s, 404);
  await (await db()).execute({ sql: 'UPDATE check_links SET expires=? WHERE brief_id=?', args: [Date.now() - 1000, id] }); r = await get(); assert.equal(r.s, 410); assert.equal(r.j.stale, true); assert.match(r.j.reason, /expired/);
  // every call is logged, with no token and no caller address
  const log = (await (await db()).execute({ sql: 'SELECT * FROM check_log WHERE brief_id=? OR result=?', args: [id, 'unknown'] })).rows; assert.ok(log.some(x => x.result === 'ok') && log.some(x => x.result === 'stale') && log.some(x => x.result === 'expired') && log.some(x => x.result === 'unknown'));
  assert.deepEqual(Object.keys(log[0]).sort(), ['at', 'brief_id', 'client_id', 'id', 'result']);
  // issuing prunes: at most 50 live links for one brief
  for (let i = 0; i < cl.MAX_LIVE + 3; i++) await cl.issue('ca', id, { version: 0, status: 'draft', entries: [] });
  assert.equal(Number((await (await db()).execute({ sql: 'SELECT COUNT(*) AS n FROM check_links WHERE brief_id=?', args: [id] })).rows[0].n), cl.MAX_LIVE);
  // the rate limit answers 429 and stops database reads
  const lim = [], t0 = Date.now(); for (let i = 0; i < 40; i++) lim.push((await fetch(base + '/check/' + 'B'.repeat(22), { headers: { 'x-forwarded-for': '203.0.113.9' } })).status);
  assert.ok(lim.includes(429), 'more than 30 calls a minute from one address are refused'); assert.ok(lim[0] === 404);
});

test('every spec carries the same rule order for conflicts, whatever the client or the state of the brief', async () => {
  const draft = await call('POST', '/briefs', brief()); assert.equal(draft.s, 200, draft.t);
  const a = (await call('GET', '/briefs/' + draft.j.id + '/export/spec?asset=' + draft.j.assets[0].id)).j;
  assert.deepEqual(a.precedence, ['guardrails', 'voice', 'approved_facts', 'author_instructions']); assert.match(a.on_conflict, /earlier in precedence wins/); assert.match(a.on_conflict, /open_questions/);
  assert.match(a.on_conflict, /constraints\.not_to_say/); assert.match(a.on_conflict, /meet the rest and report the gap/); assert.match(a.on_conflict, /does not change the order/); assert.deepEqual(Object.keys(a.use_values), ['verbatim', 'may_adapt']); assert.match(a.use_values.verbatim, /exactly as written/); assert.match(a.use_values.may_adapt, /every figure/);
  // a second client, a different brief: the same words, so an agent reads one rule everywhere
  await auth.grant('e@x.com', 'cp'); const w2 = workspace('cp'); await w2.put('meta', 'client', { name: 'Plain Co' }); await new Promise(r => setTimeout(r, 200));
  const other = await call('POST', '/briefs', { title: 'Story', type: 'brand_awareness', offering: { id: 'company' }, objective: 'Be known.', keyMessages: [], proof: [], cta: { action: 'Book a demo', pointsTo: null }, audience: { who: [] }, assets: [{ kind: 'email', title: 'Email' }] }, 'e@x.com', 'cp');
  assert.equal(other.s, 200, other.t); const b = (await call('GET', '/briefs/' + other.j.id + '/export/spec?asset=email-1', null, 'e@x.com', 'cp')).j;
  assert.deepEqual(b.precedence, a.precedence); assert.equal(b.on_conflict, a.on_conflict);
});

test('every approved entry in a spec says whether an agent may reword it; a person can change it, and the change is logged', async () => {
  const draft = await call('POST', '/briefs', brief()); assert.equal(draft.s, 200, draft.t);
  const get = async () => (await call('GET', '/briefs/' + draft.j.id + '/export/spec?asset=' + draft.j.assets[0].id)).j;
  const s0 = await get(); const facts = s0.strategy ? [].concat(s0.strategy.key_messages || [], s0.strategy.proof || []) : [];
  assert.ok(facts.length, 'the spec cites entries'); for (const f of facts) assert.ok(['verbatim', 'may_adapt'].includes(f.use), 'every cited entry has a use: ' + JSON.stringify(f));
  const BF = require('../public/brief_fields'); assert.equal(BF.defaultUse('proof.numbers', 'x'), 'verbatim'); assert.equal(BF.defaultUse('narrative.cta', 'x'), 'verbatim'); assert.equal(BF.defaultUse('off.never', 'x'), 'verbatim'); assert.equal(BF.defaultUse('purpose.mission', 'Mission'), 'may_adapt'); assert.equal(BF.defaultUse('narrative.descriptions', 'Brand tagline'), 'verbatim'); assert.equal(BF.defaultUse('narrative.descriptions', 'Descriptor line: REAL FRESH MARKETING'), 'verbatim'); assert.equal(BF.defaultUse('narrative.descriptions', 'Short description'), 'may_adapt');
  const t = facts[0].entry, flip = facts[0].use === 'verbatim' ? 'may_adapt' : 'verbatim';
  assert.equal((await call('PUT', '/briefs/entry-use/' + encodeURIComponent(t.replace(/^#/, '')), { use: 'sometimes' })).s, 400); assert.equal((await call('PUT', '/briefs/entry-use/nosuchtag', { use: flip })).s, 404);
  const set = await call('PUT', '/briefs/entry-use/' + encodeURIComponent(t.replace(/^#/, '')), { use: flip }); assert.equal(set.s, 200, set.t);
  const s1 = await get(); const f1 = [].concat(s1.strategy.key_messages || [], s1.strategy.proof || []).find(f => f.entry === t); assert.equal(f1.use, flip, 'the spec reflects the change');
  assert.equal((await call('GET', '/briefs/entry-use')).j[t], flip);
  const log = (await workspace('ca').docs('meta')).filter(d => d.data && d.data.kind === 'entry-use'); assert.ok(log.some(d => d.data.tag === t && d.data.use === flip && d.data.by), 'the change is logged with who and when');
});

test('a brief needs one thing to say and a reason to believe picked from its own approved entries; the spec leads with it and numbers the supporting messages', async () => {
  const body = brief(), id = (await call('POST', '/briefs', body)).j.id;
  // blocked for review without one
  const bare = await call('POST', '/briefs', Object.assign(brief(), { title: 'No proposition', proposition: { text: '', reasonToBelieve: null } })); assert.equal(bare.s, 200, bare.t);
  let stop = await call('POST', '/briefs/' + bare.j.id + '/submit'); assert.equal(stop.s, 409); assert.ok(stop.j.missing.includes('the one thing to say'), JSON.stringify(stop.j.missing));
  const noRtb = await call('POST', '/briefs', Object.assign(brief(), { title: 'No reason', proposition: { text: 'Denials are avoidable.', reasonToBelieve: null } })); stop = await call('POST', '/briefs/' + noRtb.j.id + '/submit'); assert.ok(stop.j.missing.includes('a reason to believe for the one thing to say'));
  // the reason is an approved entry that is one of the brief's own key messages or proof; never typed
  assert.equal((await call('POST', '/briefs', Object.assign(brief(), { proposition: { text: 'x.', reasonToBelieve: '#nope1' } }))).s, 400);
  assert.equal((await call('POST', '/briefs', Object.assign(brief(), { proposition: { text: 'x.', reasonToBelieve: tags['purpose.mission:approved'] } }))).s, 400, 'an approved entry that is not in this brief');
  assert.equal((await call('POST', '/briefs', Object.assign(brief(), { proposition: { text: 'x.', reasonToBelieve: tags['proof.numbers:approved'] } }))).s, 200, 'proof is allowed');
  // the sentence is checked like any author field: a banned word in it is a hit
  const ws = workspace('ca'); const gh = await call('POST', '/briefs', Object.assign(brief(), { title: 'Check me', proposition: { text: 'We cut denials by 73%.', reasonToBelieve: tags['narrative.positioning:approved'] } }));
  assert.ok((gh.j.warnings || []).some(w => w.field === 'brief.proposition' && /73/.test(w.phrase || w.message || '')), 'an unsupported figure in the proposition is flagged: ' + JSON.stringify(gh.j.warnings));
  // the spec
  const spec = (await call('GET', '/briefs/' + id + '/export/spec?asset=' + (await call('GET', '/briefs/' + id)).j.assets[0].id)).j;
  assert.equal(spec.strategy.proposition.text, body.proposition.text); assert.equal(spec.strategy.proposition.reason_to_believe.entry, body.proposition.reasonToBelieve); assert.equal(spec.strategy.proposition.reason_to_believe.rev, spec.strategy.key_messages[0].rev, 'the reason carries the revision the spec cites');
  assert.match(spec.strategy.proposition.instruction, /write your own copy/); assert.deepEqual(spec.strategy.key_messages.map(k => k.order), [1]);
  const doc = (await (await fetch(base + '/api/clients/ca/briefs/' + id + '/export/document', { headers: { cookie: await cookie('a@x.com') } })).text()); assert.ok(doc.includes('The one thing to say') && doc.includes('Hospital leaders can see which denials are avoidable.'));
});

test('a placeholder link cannot be approved on a public or customer-facing asset: the link says whether it is final, a placeholder cannot be marked final, and the spec and document say so', async () => {
  const link = (value, final) => ({ action: 'Book a walkthrough', pointsTo: { kind: 'link', value, final } });
  const mk = over => Object.assign(brief(), over);
  // not final: it can go to review, it cannot be approved
  const a = await call('POST', '/briefs', mk({ title: 'Placeholder link', cta: link('https://brindle.health/demo', false) })); assert.equal(a.s, 200, a.t); assert.ok(!a.j.cta.pointsTo.final);
  assert.equal((await call('POST', '/briefs/' + a.j.id + '/submit')).s, 200);
  const stop = await call('POST', '/briefs/' + a.j.id + '/review', { decision: 'approve' }); assert.equal(stop.s, 409); assert.ok(stop.j.missing.some(m => /final link/.test(m)), JSON.stringify(stop.j));
  const spec0 = (await call('GET', '/briefs/' + a.j.id + '/export/spec?asset=' + a.j.assets[0].id)).j; assert.deepEqual(spec0.strategy.cta.points_to, { kind: 'link', value: 'https://brindle.health/demo', final: false });
  const doc0 = await (await fetch(base + '/api/clients/ca/briefs/' + a.j.id + '/export/document', { headers: { cookie: await cookie('a@x.com') } })).text(); assert.ok(doc0.includes('placeholder, not final'));
  // marked final: it can be approved, and the spec says so
  const edit = await call('PUT', '/briefs/' + a.j.id, Object.assign({}, a.j, { status: undefined, cta: link('https://brindle.health/demo', true) })); assert.equal(edit.s, 200, edit.t); assert.equal(edit.j.cta.pointsTo.final, true);
  assert.equal((await call('POST', '/briefs/' + a.j.id + '/submit')).s, 200); const ok = await call('POST', '/briefs/' + a.j.id + '/review', { decision: 'approve' }); assert.equal(ok.s, 200, ok.t);
  assert.equal((await call('GET', '/briefs/' + a.j.id + '/export/spec?asset=' + a.j.assets[0].id)).j.strategy.cta.points_to.final, true);
  // a placeholder cannot be marked final
  for (const bad of ['https://example.com/demo', 'http://localhost:3000/x', 'https://brindle.health/TBD', 'https://brindle.health/<your-link>']) assert.equal((await call('POST', '/briefs', mk({ cta: link(bad, true) }))).s, 400, bad);
  // a changed link needs to be confirmed again in the form (the form clears the flag); the API keeps what it is given
  // internal-only assets do not need a final link
  const internal = await call('POST', '/briefs', mk({ title: 'Internal only', assets: [{ id: 'battlecard', kind: 'battlecard', title: 'Battlecard', visibility: 'internal' }], cta: link('https://brindle.health/demo', false) })); assert.equal(internal.s, 200, internal.t);
  assert.equal((await call('POST', '/briefs/' + internal.j.id + '/submit')).s, 200); assert.equal((await call('POST', '/briefs/' + internal.j.id + '/review', { decision: 'approve' })).s, 200);
});

test('reference pieces: a brief cites approved ones, the spec gives each asset the pieces of its own type, and says why when there are none', async () => {
  const BF = require('../public/brief_fields'), recs = (await workspace('ca').records()).filter(r => r.status === 'approved' && r.legacy && r.legacy.key === 'look.references');
  const by = n => recs.find(r => r.name === n).tag; const q3 = by('Q3 launch email'), spring = by('Spring email'), car = by('Denied-claims carousel'), miss = by('Long email that missed');
  assert.equal(recs.length, 4, 'four reference pieces are approved');
  // read as data
  const approved = (await call('GET', '/records')).j.filter(r => r.status === 'approved').map(r => ({ tag: r.tag, input: r.legacy && r.legacy.key, name: r.name, wording: String(r.wording || '').replace(/^Wording: /, '') }));
  const ro = BF.refOf(approved.find(e => e.tag === q3)); assert.deepEqual(ro, { kind: 'approved', assetKind: 'email', assetType: 'Email', channel: 'Newsletter', link: 'https://brindle.health/q3-email', why: 'One idea, one link, 120 words' });
  assert.equal(BF.refOf(approved.find(e => e.tag === miss)).kind, 'miss');
  // suggestions: up to 3 approved per asset kind and at most one miss
  const sug = BF.suggestRefs(approved, ['email', 'social_post', 'email'], []); assert.deepEqual(new Set(sug), new Set([q3, spring, car, miss])); assert.equal(sug.length, 4);
  assert.deepEqual(BF.suggestRefs(approved, ['battlecard'], []), [], 'no battlecard reference exists');
  assert.ok(!BF.suggestRefs(approved, ['email'], [q3, miss]).includes(miss), 'no second miss, no repeats');
  // a brief may cite only approved reference pieces
  assert.equal((await call('POST', '/briefs', Object.assign(brief(), { references: [tags['narrative.positioning:approved']] }))).s, 400, 'positioning is not a reference piece');
  assert.equal((await call('POST', '/briefs', Object.assign(brief(), { references: ['#nope1'] }))).s, 400);
  const body = Object.assign(brief(), { title: 'With references', internalInputs: [], references: [q3, miss, car], assets: [{ id: 'email-1', kind: 'email', title: 'Launch email', visibility: 'customer' }, { id: 'social-post-1', kind: 'social_post', title: 'Posts', visibility: 'public' }, { id: 'battlecard-1', kind: 'battlecard', title: 'Battlecard', visibility: 'internal' }] });
  const made = await call('POST', '/briefs', body); assert.equal(made.s, 200, made.t); assert.deepEqual(made.j.references, [q3, miss, car]);
  const spec = async a => (await call('GET', '/briefs/' + made.j.id + '/export/spec?asset=' + a)).j;
  const em = await spec('email-1'); assert.deepEqual(em.references.map(r => [r.kind, r.entry]), [['approved', q3], ['miss', miss]]);
  assert.deepEqual(em.references[0], { kind: 'approved', entry: q3, rev: em.references[0].rev, name: 'Q3 launch email', asset_type: 'Email', channel: 'Newsletter', link: 'https://brindle.health/q3-email', why: 'One idea, one link, 120 words' });
  assert.match(em.reference_use, /Do not copy their wording/); assert.equal(em.reference_note, undefined);
  const so = await spec('social-post-1'); assert.deepEqual(so.references.map(r => r.entry), [car]);
  const bc = await spec('battlecard-1'); assert.equal(bc.references, undefined); assert.equal(bc.reference_note, 'No approved battlecard examples for Client A yet.');
  // pieces exist for the type but the author chose none for it: the note says so
  const some = await call('POST', '/briefs', Object.assign(brief(), { title: 'No email reference', internalInputs: [], references: [car], assets: [{ id: 'email-1', kind: 'email', title: 'Email', visibility: 'customer' }] }));
  assert.equal((await call('GET', '/briefs/' + some.j.id + '/export/spec?asset=email-1')).j.reference_note, 'No reference piece was chosen for this email in the brief.');
  // the document lists them, and a change to one makes the brief out of date like any cited entry
  const doc = await (await fetch(base + '/api/clients/ca/briefs/' + made.j.id + '/export/document', { headers: { cookie: await cookie('a@x.com') } })).text(); assert.ok(doc.includes('Reference pieces') && doc.includes('Q3 launch email'));
  assert.ok(JSON.stringify((await call('GET', '/briefs/' + made.j.id)).j.cited).includes(q3), 'the reference is among the cited entries');
});

test('the prototype page offers the same asset types for a reference piece as the brief uses, and source reading leaves reference pieces to a person', () => {
  const BF = require('../public/brief_fields'), html = fs.readFileSync(path.join(__dirname, '../public/proto.html'), 'utf8');
  assert.ok(html.includes(JSON.stringify(BF.REF_TYPES.map(t => t[1]))), 'proto.html lists the brief asset types; run node scripts/sync_proto.js');
  assert.ok(html.includes("L('look.references'") && html.includes('noRead:true') && html.includes('if(i.noRead)return;'));
  assert.equal(BF.guide().includes('Reference pieces'), false, 'the draft prompt does not ask the model to pick reference pieces');
});

test('the readiness list is one function: what the server refuses Send for review for is what the form shows, and an untitled asset is named', async () => {
  const BF = require('../public/brief_fields');
  const blank = Object.assign(brief(), { title: 'Gaps', objective: '', keyMessages: [], proof: [], proposition: { text: '', reasonToBelieve: null }, cta: { action: '', pointsTo: null }, audience: { who: [] }, internalInputs: [] });
  const made = await call('POST', '/briefs', blank); assert.equal(made.s, 200, made.t);
  const refused = await call('POST', '/briefs/' + made.j.id + '/submit', {}); assert.equal(refused.s, 409);
  assert.ok(refused.j.missing.length >= 4, 'a blank brief lacks several things');
  assert.deepEqual(refused.j.missing, BF.gaps(made.j, false, false), 'the server list and the form list are the same call (client A has no approved ideal customer)');
  assert.ok(BF.gaps(made.j, true, false).includes('who it is for') && !refused.j.missing.includes('who it is for'), 'who it is for is asked only when the client has an approved ideal customer');
  // the form's version also catches an untitled asset, which the server turns away at save
  const f = JSON.parse(JSON.stringify(made.j)); f.assets.push({ id: 'a1', kind: 'email', title: '  ', done: 'x', visibility: 'customer' });
  assert.ok(BF.gaps(f, false, false).includes('a title for every asset'));
  assert.ok(!BF.gaps(made.j, false, false).includes('a title for every asset'));
  const bad = await call('POST', '/briefs', Object.assign(brief(), { title: 'Untitled row', internalInputs: [], assets: [{ kind: 'email', title: '', visibility: 'customer' }] }));
  assert.equal(bad.s, 400); assert.match(bad.j.error, /title/i);
  // a launch aimed at the whole company is still a gap
  assert.ok(BF.gaps({ type: 'product_launch', offering: { id: 'company' }, objective: 'x', keyMessages: ['#a'], proposition: { text: 'y', reasonToBelieve: '#a' }, cta: { action: 'z' }, audience: { who: [] }, assets: [{ title: 't', done: 'd' }] }, false, false).includes('the product being launched'));
});

test('returned pieces: open questions reach the author, a brand answer becomes a proposed entry that a person approves, and a repeat is marked, not raised again', async () => {
  const ws = workspace('ca'), clear = async () => JSON.stringify({ verdict: 'none', against: [], confidence: 'high', reason: 'fake' }), was = judge; judge = clear;
  try {
    const made = await call('POST', '/briefs', Object.assign(brief(), { title: 'Returns test' })); assert.equal(made.s, 200, made.t); const bid = made.j.id, R = '/briefs/' + bid + '/returns', POSTS = made.j.assets[0].id, CARD = made.j.assets[1].id;
    // the spec tells an agent how to hand its piece back
    const spec = (await call('GET', '/briefs/' + bid + '/export/spec?asset=' + POSTS + '')).j; assert.match(spec.returns.submit_as, /open_questions/); assert.match(spec.returns.submit_as, /"about"/);
    // a piece needs an asset of this brief and some text
    assert.equal((await call('POST', R, { asset: 'nope', text: 'x' })).s, 400); assert.equal((await call('POST', R, { asset: POSTS, text: '  ' })).s, 400); assert.equal((await call('POST', R, 'not json')).s, 400);
    const sent1 = await call('POST', R, { for_asset: POSTS, title: 'Draft posts', text: 'Denied claims fall when billing sees them first.', entries_used: [tags['narrative.positioning:approved'], '#ghost9'],
      constraints_checked: [{ rule: 'No banned words', result: 'passed' }, { constraint: 'No competitor names', passed: false, note: 'Named one in post 2' }, 'Results disclaimer attached'],
      open_questions: ['What is Brindle Shield?', { question: 'Which sender name goes on it?', about: 'piece' }, 'what is brindle shield', '   '] });
    assert.equal(sent1.s, 200, sent1.t); const r1 = sent1.j;
    assert.equal(r1.asset, POSTS); assert.equal(r1.questions.length, 2, 'blank and repeated questions are dropped'); assert.deepEqual(r1.questions.map(q => [q.id, q.status, q.hint]), [['q1', 'open', ''], ['q2', 'open', 'piece']]);
    assert.deepEqual(r1.entriesUsed.map(e => [e.entry, e.inBrief]), [[tags['narrative.positioning:approved'], true], ['#ghost9', false]], 'an entry the brief does not cite is marked');
    assert.deepEqual(r1.constraintsChecked, [{ check: 'No banned words', result: 'passed' }, { check: 'No competitor names', result: 'failed', note: 'Named one in post 2' }, { check: 'Results disclaimer attached' }], 'what the agent checked is kept with the piece');
    const lst = (await call('GET', R)).j; assert.equal(lst.open, 2); assert.equal(lst.returns.length, 1); assert.ok(lst.targets.some(t => t.key === 'audience.questions') && lst.targets.some(t => t.key === 'p.o2.questions' && /New Product/.test(t.label)));
    assert.equal(((await call('GET', '/briefs/' + (await call('POST', '/briefs', Object.assign(brief(), { title: 'Other brief' }))).j.id + '/returns')).j.returns).length, 0, 'returns belong to their own brief');
    // about this piece: the answer stays on the brief, and is final
    const pa = await call('POST', R + '/' + r1.id + '/questions/q2', { scope: 'piece', answer: 'Use the support desk name.' }); assert.equal(pa.s, 200); const q2 = pa.j.questions[1]; assert.deepEqual([q2.status, q2.scope, q2.answer, q2.by], ['answered', 'piece', 'Use the support desk name.', 'a@x.com']);
    assert.equal((await call('POST', R + '/' + r1.id + '/questions/q2', { scope: 'piece', answer: 'Another answer.' })).s, 409, 'each question is answered once');
    // about the brand: needs words and a place, then waits for approval
    assert.equal((await call('POST', R + '/' + r1.id + '/questions/q1', { scope: 'brand', answer: 'ok' })).s, 400); assert.equal((await call('POST', R + '/' + r1.id + '/questions/q1', { scope: 'brand', answer: 'Brindle Shield is the denial prevention product.', target: 'proof.numbers' })).s, 400, 'only the listed places take an answer');
    const before = (await ws.records()).length;
    const ba = await call('POST', R + '/' + r1.id + '/questions/q1', { scope: 'brand', answer: 'Brindle Shield is the denial prevention product.', target: 'p.o2.questions' }); assert.equal(ba.s, 200, ba.t);
    const q1 = ba.j.questions[0]; assert.deepEqual([q1.status, q1.scope, q1.target, q1.targetLabel], ['answered', 'brand', 'p.o2.questions', 'New Product: Questions']); assert.ok(q1.entry, 'the proposed entry is named'); assert.equal(q1.entryStatus, 'pending');
    const rec = (await ws.records()).find(r => r.tag === q1.entry); assert.equal(rec.status, 'pending', 'nothing is approved by answering'); assert.equal(rec.name, 'What is Brindle Shield?'); assert.match(rec.wording, /denial prevention product/); assert.equal((await ws.records()).length, before + 1);
    // the same question from another agent is marked, with the entry that answers it, instead of being raised again
    const again = (await call('POST', R, { asset: CARD, text: 'Battlecard draft.', open_questions: ['What is Brindle Shield?', 'Who signs the email?'] })).j;
    assert.deepEqual(again.questions.map(q => [q.status, q.entry || null, q.via || null]), [['answered_before', q1.entry, 'earlier answer'], ['open', null, null]]);
    assert.equal((await call('GET', R)).j.open, 1, 'both of the first piece\'s questions are answered; of the second, the repeat is settled and one is open');
    // approving the entry is the normal harness path; once approved, a repeat points at an approved entry
    await ws.put('records', String(rec.tag).replace(/^#/, ''), Object.assign({}, rec, { status: 'approved', approvedAt: new Date().toISOString() }));
    assert.equal((await call('GET', R)).j.returns.find(x => x.id === r1.id).questions[0].entryStatus, 'approved');
    // a flagged answer is held until a reason is given, and nothing is written meanwhile
    judge = async () => JSON.stringify({ verdict: 'contradicts', against: [tags['narrative.positioning:approved']], confidence: 'high', reason: 'fake', quote_new: 'x', quote_stored: 'y' });
    const n0 = (await ws.records()).length, held = await call('POST', R + '/' + again.id + '/questions/q2', { scope: 'brand', answer: 'The sales director signs it.', target: 'audience.questions' });
    assert.equal(held.s, 409); assert.equal(held.j.blocked, true); assert.equal((await ws.records()).length, n0, 'nothing is written while held');
    assert.equal(((await call('GET', R)).j.returns.find(x => x.id === again.id).questions[1]).status, 'open', 'the question stays open');
    const ack = await call('POST', R + '/' + again.id + '/questions/q2', { scope: 'brand', answer: 'The sales director signs it.', target: 'audience.questions', acknowledge: 'Checked with sales; it is a different claim.' }); assert.equal(ack.s, 200, ack.t); assert.equal((await ws.records()).length, n0 + 1);
    // not a real question
    judge = clear; const more = (await call('POST', R, { asset: POSTS, text: 'More posts.', open_questions: ['Anything else?'] })).j;
    const dis = await call('POST', R + '/' + more.id + '/questions/q1', { scope: 'dismiss', reason: 'Not a question.' }); assert.equal(dis.j.questions[0].status, 'dismissed');
    assert.equal((await call('POST', R + '/' + more.id + '/questions/q1', { scope: 'nonsense' })).s, 409, 'a settled question cannot be reopened');
    assert.equal((await call('POST', R + '/' + more.id + '/questions/q9', { scope: 'piece', answer: 'x y z' })).s, 404);
    // a piece with answers stays; one without can be removed
    assert.equal((await call('DELETE', R + '/' + r1.id)).s, 409); const fresh = (await call('POST', R, { asset: POSTS, text: 'Pasted by mistake.' })).j; assert.equal((await call('DELETE', R + '/' + fresh.id)).s, 200);
    // another client's member cannot reach it
    assert.equal((await call('GET', R, null, 'b@x.com')).s, 403);
    // the entry log records who answered what
    const log = (await call('GET', '/log')).j; assert.ok(log.some(l => l.action === 'return-question-answered' && l.entry === q1.entry && l.by === 'a@x.com'));
  } finally { judge = was; }
});

test('a brand answer is added as one new pending record and touches nothing approved, even where approvals differ item to item', async () => {
  const { plan } = require('../src/returns'), RR = require('../logic/records'), now = '2026-12-28T10:00:00Z';
  await require('../src/seed').seed('ghseed', path.join(__dirname, '../seed/grain_house_data')); const all = await workspace('ghseed').all('records'), snapshot = JSON.stringify(all);
  const key = 'narrative.descriptions', item = { name: 'What is Product Marketing?', description: 'It turns approved facts into campaigns.' };
  // Grain House's descriptions list has a pending list that leaves one approved item out, and each approved item carries its own approval details.
  // Appending through the whole-list merge used to turn the new item into an edit of the Copyright notice and rewrite the others' approvals.
  const live = all.filter(r => r.legacy && r.legacy.key === key && r.status === 'approved'); assert.ok(live.length >= 5 && live.some(r => r.legacy.pend) && live.some(r => !r.legacy.pend), 'the seed has the awkward shape this guards');
  const one = plan(all, key, item, 'a@x.com', now); assert.ok(one.record && !one.error, one.error);
  assert.deepEqual([one.record.status, one.record.name, one.record.wording, one.record.legacy.key, one.record.legacy.liveIdx == null, typeof one.record.legacy.pendPos], ['pending', item.name, item.description, key, true, 'number']);
  assert.ok(!all.some(r => r.tag === one.record.tag), 'a new tag'); assert.equal(JSON.stringify(all), snapshot, 'planning writes nothing');
  // a person approving it later works on that record alone
  const ap = RR.approveRecord(all.concat([one.record]), one.record.tag, 'a@x.com', now, '2027-06-28'); assert.ok(ap.changed && ap.changed.length === 1 && ap.changed[0].status === 'approved' && ap.changed[0].legacy.liveIdx === live.length);
  // the same question as an item already there adds nothing
  assert.match(plan(all, key, { name: live[0].name, description: 'x' }, 'a@x.com', now).error, /already/);
  // a second answer in the same list gets its own tag and its own place after the first
  const two = plan(all.concat([one.record]), key, { name: 'Who is it for?', description: 'Small teams.' }, 'a@x.com', now); assert.ok(two.record, two.error);
  assert.notEqual(two.record.tag, one.record.tag); assert.ok(two.record.legacy.pendPos > one.record.legacy.pendPos);
  // a staged change on an approved item does not stop an answer, and is not touched
  const staged = JSON.parse(JSON.stringify(all)); const t = staged.find(r => r.legacy && r.legacy.key === key && r.status === 'approved'); t.legacy.pend = { state: 'change', pos: 0, item: { name: t.name, wording: 'Something else.' } };
  const withStaged = plan(staged, key, item, 'a@x.com', now); assert.ok(withStaged.record, withStaged.error);
  // lists that hold no items yet work too
  const empty = plan([], 'audience.questions', item, 'a@x.com', now); assert.ok(empty.record, empty.error); assert.equal(empty.record.legacy.key, 'audience.questions');
});

test('the spec lists each rule once, keeps quoted wording on its Not to say item, and names the author do-not field apart from the harness one', async () => {
  const id = (await call('POST', '/briefs', Object.assign(brief(), { doNot: 'No jokes about audits.' }))).j.id;
  const c = (await call('GET', '/briefs/' + id + '/export/spec?asset=social-post-1')).j.constraints;
  assert.equal(c.must_not, undefined); assert.equal(c.must_not_note, undefined); assert.equal(c.do_not_say, undefined);
  assert.deepEqual(c.brief_do_not_say, { kind: 'author_instruction', text: 'No jokes about audits.' });
  assert.ok(Array.isArray(c.not_to_say) && c.not_to_say.every(x => x.kind === 'approved_fact'), 'the harness list stays under not_to_say');
  const all = [].concat(c.banned_words.map(x => x.word), c.preferred_terms.map(x => x.use)).map(x => x.toLowerCase()); assert.equal(new Set(all).size, all.length, 'no word is listed twice across banned and preferred');
  assert.equal(c.banned_words.length, new Set(c.banned_words.map(x => x.word.toLowerCase())).size);
  assert.ok(c.voice.every(v => v.name), 'a voice entry always has a name');
  const none = (await call('POST', '/briefs', Object.assign(brief(), { doNot: '' }))).j.id; assert.equal(Object.prototype.hasOwnProperty.call((await call('GET', '/briefs/' + none + '/export/spec?asset=social-post-1')).j.constraints, 'brief_do_not_say'), false, 'no author do-not field when the brief has none');
  const text = (await call('GET', '/briefs/' + id + '/export/spec?asset=social-post-1')).t; assert.ok(!/instead_of":\[\]/.test(text), 'an empty instead_of is left out');
  // a quoted phrase in a Not to say reason travels with its entry, case-insensitively once
  const ex = require('../src/exports'); const g = await ex.brandGuidance(workspace('ca')); assert.ok(g.notToSay.every(x => !x.avoid_phrases || new Set(x.avoid_phrases.map(p => p.toLowerCase())).size === x.avoid_phrases.length));
});

// ---- Fix 3 leftovers: proof as separate parts, a customer reference that says whether it may be named, and the whole ideal customer
test('the spec splits a figure into measure, period, source, link and date checked, lists what it does not state, and carries the rest of each ideal customer', async () => {
  await auth.grant('f@x.com', 'cf'); const ws = workspace('cf'); await ws.put('meta', 'client', { name: 'Fig Co' });
  RobRecords.buildRecords({
    'proof.numbers': E('proof.numbers', [
      { name: '160 customers', description: 'Measures customer count. Period: as of Q3 2026. Named source: Internal CRM export (primary source only). Link: none in the sources. Date checked: not given in the sources. Rule: every number is printed with its source.' },
      { name: '36% faster reviews', description: 'Type: Figure' }]),
    'proof.refs': E('proof.refs', [
      { name: 'Corvane Health', description: 'May be named in sales decks and on the website. Written permission is on file.' },
      { name: 'A regional health system', description: 'Anonymous quote. Do not name the customer.' },
      { name: 'Northwind', description: 'Quote used in one case study.' }]),
    'audience.icp': E('audience.icp', [{ name: 'Health system billing teams', description: 'Company type and industry: Hospitals\nSize: 500+ beds' }, { name: 'Ambulatory groups', description: 'Company type and industry: Clinics' }]),
    'audience.roles': E('audience.roles', [{ name: 'Health system billing teams', description: 'VP or Head of Revenue Cycle; Director of Denials.' }]),
    'audience.cares': E('audience.cares', [{ name: 'Health system billing teams', description: '1. Fewer avoidable denials.\n2. Proof for auditors.' }]),
    'audience.process': E('audience.process', [{ name: 'Health system billing teams', description: 'A pilot at one site, then a committee.' }]) }, {}).records.forEach(r => ws.put('records', String(r.tag).replace(/^#/, ''), r));
  await new Promise(r => setTimeout(r, 400)); const recs = await ws.records(), by = (k, name) => recs.find(r => r.legacy && r.legacy.key === k && r.status === 'approved' && r.name === name).tag;
  const cc = (b, p = '/briefs', m = 'POST') => call(m, p, b, 'f@x.com', 'cf');
  const made = await cc({ title: 'Fig launch', type: 'brand_awareness', offering: { id: 'company' }, objective: 'Be known.', keyMessages: [], proof: [by('proof.numbers', '160 customers'), by('proof.numbers', '36% faster reviews'), by('proof.refs', 'Corvane Health'), by('proof.refs', 'A regional health system'), by('proof.refs', 'Northwind')],
    cta: { action: 'Book a demo', pointsTo: null }, audience: { who: [by('audience.icp', 'Health system billing teams'), by('audience.icp', 'Ambulatory groups')], event: 'Budgets, January.' }, assets: [{ kind: 'email', title: 'Launch email', done: 'One email' }] });
  assert.equal(made.s, 200, made.t); const sp = (await cc(null, '/briefs/' + made.j.id + '/export/spec?asset=' + made.j.assets[0].id, 'GET')).j, [full, thin, ok, anon, plain] = sp.strategy.proof;
  // a figure with every part: each in its own field, the figure itself in the wording, and "none in the sources" is not passed on as a link
  assert.deepEqual(full.parts, { figure: '160 customers', measure: 'customer count', period: 'as of Q3 2026', source: 'Internal CRM export (primary source only)', rule: 'every number is printed with its source' });
  assert.match(full.wording, /160 customers/); assert.equal(full.not_stated, undefined);
  // a figure that states nothing else says what is missing, so an agent does not fill it in
  assert.deepEqual(thin.parts, { figure: '36% faster reviews' }); assert.deepEqual(thin.not_stated, ['measure', 'period', 'source']);
  // a customer reference says whether the customer may be named, only when its wording says so
  assert.equal(ok.may_name, true); assert.equal(anon.may_name, false); assert.equal(plain.may_name, undefined); assert.equal(ok.parts, undefined, 'a reference has no figure parts');
  // an ideal customer carries its buying roles, priorities and decision process, matched by name; one with none carries none
  const [billing, amb] = sp.audience.who; assert.deepEqual(billing.details.map(d => d.part).sort(), ['Buying roles', 'Decision process', 'Priorities'].sort());
  assert.match(billing.details.find(d => d.part === 'Buying roles').wording, /VP or Head of Revenue Cycle/); assert.ok(billing.details.every(d => d.entry && d.rev && d.kind === 'approved_fact'));
  assert.equal(amb.details, undefined); });

// ---- Fix 11, competitive objective: the rivals travel with the brief, and a Not to say rule against naming them still stops it
test('a competitive response brief carries its comparison set to the spec, and a rule against naming a competitor still blocks naming one', async () => {
  await auth.grant('q@x.com', 'cq'); const ws = workspace('cq'); await ws.put('meta', 'client', { name: 'Quill Co' });
  RobRecords.buildRecords({
    'competitors.set': E('competitors.set', [{ name: 'Bastionware', description: 'Strengths: Large installed base.\nWeaknesses: Slow audit exports.' }]),
    'narrative.positioning': E('narrative.positioning', [{ name: 'Faster audits', description: 'Exam evidence in days.' }]),
    'audience.icp': E('audience.icp', [{ name: 'Compliance teams', description: 'Company type and industry: Banks' }]),
    'off.never': E('off.never', [{ name: 'Naming a competitor in paid ads', description: 'Reason: Legal advised against comparative paid claims.' }]) }, {}).records.forEach(r => ws.put('records', String(r.tag).replace(/^#/, ''), r));
  await new Promise(r => setTimeout(r, 400)); const recs = await ws.records(), tag = k => recs.find(r => r.legacy && r.legacy.key === k && r.status === 'approved').tag, cc = (b, p = '/briefs', m = 'POST') => call(m, p, b, 'q@x.com', 'cq');
  const body = { title: 'Switch from Bastionware', type: 'competitive_response', offering: { id: 'company' }, objective: 'Win switchers from Bastionware in paid ads.', proposition: { text: 'Exam evidence in days, not weeks.', reasonToBelieve: tag('narrative.positioning') }, competitors: [tag('competitors.set')], keyMessages: [tag('narrative.positioning')], proof: [],
    cta: { action: 'Book a demo', pointsTo: null }, audience: { who: [tag('audience.icp')], event: 'Renewal season.' }, assets: [{ id: 'ad1', kind: 'paid_ad', title: 'Paid ads', done: 'Three variants', fields: { channel: 'LinkedIn', variants: '3' } }] };
  const made = await cc(body); assert.equal(made.s, 200, made.t); assert.equal(made.j.type, 'competitive_response');
  // the spec names the rivals and their approved strengths and weaknesses, so an agent responds to them
  const sp = (await cc(null, '/briefs/' + made.j.id + '/export/spec?asset=' + made.j.assets[0].id, 'GET')).j; assert.equal(sp.strategy.competitors.length, 1); assert.equal(sp.strategy.competitors[0].name, 'Bastionware'); assert.match(sp.strategy.competitors[0].wording, /Slow audit exports/);
  // the people document names them under "Responding to"
  const doc = (await cc(null, '/briefs/' + made.j.id + '/export/document', 'GET')).t; assert.match(doc, /Responding to/); assert.match(doc, /Bastionware/);
  // the rule against naming a competitor in paid ads is still read, and a hit blocks sending the brief for review
  judge = async req => JSON.stringify({ hits: [{ rule: tagOf(req.user, 'Naming a competitor in paid ads'), field: 'brief.objective', phrase: 'Bastionware', why: 'It names a competitor in a paid ad brief.' }] });
  const stop = await cc({}, '/briefs/' + made.j.id + '/submit'); assert.equal(stop.s, 409, stop.t); assert.ok(stop.j.unresolved && stop.j.unresolved.some(u => u.kind === 'not_to_say' && u.phrase === 'Bastionware'), stop.t);
  judge = async () => JSON.stringify({ hits: []}); });
