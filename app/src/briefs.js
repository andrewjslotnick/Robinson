'use strict';
// Briefs: the record that binds production to strategy. One record, two readers: a shared document for people and a spec for agents.
// States: draft, in_review, approved. "Out of date" is not stored: it is worked out on every read, when an approved brief cites an entry that
// has since been retired, reworded or lost its approval. Any edit returns a brief to draft and clears its approval. Only entries that are
// approved today can be cited. Internal inputs never appear in the shared document, and appear in the spec only for the assets they name.
// Not built yet: the Superseded state, more than one approver, per-user roles.
const crypto = require('crypto');
const { approvedMap, brandRules, brandGuidance, guidanceCount, slug } = require('./exports');
const rulesMod = require('./brief_rules');
const BF = require('../public/brief_fields');
const checklink = require('./checklink'), returns = require('./returns');
// Whether an agent may reword an approved entry. Stored apart from the entry (meta, one row per entry) so rebuilding records never loses it.
const USES = ['verbatim', 'may_adapt'], useId = tag => 'use-' + String(tag).replace(/^#/, '');
async function usesOf(ws) { const m = new Map(); for (const d of await ws.docs('meta')) if (String(d.id).startsWith('use-') && d.data && USES.includes(d.data.use)) m.set(d.data.tag, d.data.use); return m; }
async function setUse(ws, who, tag, d) {
  const use = d && d.use; if (!USES.includes(use)) return bad('use must be verbatim or may_adapt.');
  if (!(await approvedMap(ws)).has(tag)) return bad('No approved entry has that tag.', 404);
  const at = new Date().toISOString(); await ws.put('meta', useId(tag), { tag, use, by: who, at });
  await ws.put('meta', 'uselog-' + Date.now().toString(36) + '-' + crypto.randomBytes(2).toString('hex'), { kind: 'entry-use', tag, use, by: who, at }); return { status: 200, body: { tag, use } };
}
const nz = s => (s == null ? '' : String(s)).trim();
const bad = (error, status = 400, extra) => ({ status, body: Object.assign({ error }, extra) });
const TYPES = { brand_awareness: 'Brand awareness', demand_generation: 'Demand generation', product_launch: 'Product launch', competitive_response: 'Competitive response' };
const VIS = { public: 'Public', customer: 'Customer-facing', internal: 'Internal only' };
const INTERNAL_KINDS = ['battlecard', 'rep_training_note']; // asset types that are for the company's own people unless said otherwise
// An entry that holds one block of text has no name of its own, so a cited fact is named for the input that holds it.
const INPUT_NAMES = { 'purpose.mission': 'Mission', 'purpose.vision': 'Vision', 'narrative.positioning': 'Positioning', 'narrative.problem': 'The problem', 'narrative.how': 'How it works', 'narrative.terms': 'Category terms', 'narrative.cta': 'Call to action' };
const KINDS = { social_post: ['Social posts', 'Posts under 200 words, each ends with the call to action'], slide_deck: ['Slide deck', 'Up to 12 slides'], battlecard: ['Battlecard', '1 page, front and back'],
  rep_training_note: ['Rep training note', '1 page, for the sales team only'], one_pager: ['One pager', '1 page'], video: ['Video', 'Up to 3 minutes, ends with the call to action'],
  landing_page: ['Landing page', '1 page with one call to action'], email: ['Email', 'Under 150 words, one call to action'], paid_ad: ['Paid ads', 'Within the channel limits, each ends with the call to action'], other: ['Other', ''] };
const POINTS = ['entry', 'asset', 'link'];
// A link an author has not replaced yet. Marking one of these final is refused, so a placeholder cannot be approved by ticking a box.
const PLACEHOLDER = /(^|[/.@])(example\.(com|org|net)|localhost|127\.0\.0\.1)([/:?#]|$)|\.(invalid|test)([/:?#]|$)|\b(tbd|todo|placeholder|yourlink|your-link|xxx+)\b|[<>{}\[\]]/i;
const isPlaceholder = v => PLACEHOLDER.test(String(v || ''));
// Public or customer-facing assets are the ones a person outside the company clicks through from, so the link must be the real one before approval.
const needsFinalLink = b => !!(b.cta && b.cta.pointsTo && b.cta.pointsTo.kind === 'link' && !b.cta.pointsTo.final && (b.assets || []).some(a => a.visibility !== 'internal'));
// One order for conflicts, the same for every client and every brief. A brief that is clean when approved should leave few conflicts; this covers what an
// override lets through and what a later change to the harness creates.
const USE_VALUES = { verbatim: 'Use the wording exactly as written. Do not shorten, reorder or paraphrase it. If it does not fit the asset, leave it out and report that in open_questions.',
  may_adapt: 'You may shorten the wording or change its person, tense or order to fit the asset. Keep the meaning and keep every figure, name and date exactly as written.' };
const REFERENCE_USE = 'Use these to match structure, length and treatment. Do not copy their wording. A piece marked miss shows what to avoid. They are examples, not rules: the rules and approved facts above win.';
const PROPOSITION_NOTE = 'This is the one argument every asset in this brief makes. It states the idea, not a headline: write your own copy. Back it with reason_to_believe. The key_messages are supporting points, in order.';
const ICP_PARTS = ['audience.roles', 'audience.cares', 'audience.decisions', 'audience.process'];
const UNSTATED = /^(none|not given|not stated|not provided|n\/a|unknown)\b/i;
// Split a figure's wording into the parts the harness asks for. "Measures X. Period: Y. Named source: Z. Link: L. Date checked: D." The text before the first label is what it measures.
function proofParts(figure, wording) {
  const w = String(wording || '').replace(/^Wording: /, '').trim(), re = /(?:^|\s)(Period|Named source|Link|Date checked|Rule|Type):\s*/g, marks = [];
  let m; while ((m = re.exec(w))) marks.push({ label: m[1], at: m.index, from: re.lastIndex });
  const clean = s => String(s || '').trim().replace(/\.$/, '').trim(), val = s => { const c = clean(s); return c && !UNSTATED.test(c) ? c : null; };
  const lead = clean(w.slice(0, marks.length ? marks[0].at : w.length)).replace(/^Measures\s+/i, ''), got = {};
  marks.forEach((k, i) => { got[k.label] = val(w.slice(k.from, i + 1 < marks.length ? marks[i + 1].at : w.length)); });
  const parts = { figure: nz(figure) || undefined, measure: val(lead) || undefined, period: got['Period'] || undefined, source: got['Named source'] || undefined, link: got['Link'] || undefined, date_checked: got['Date checked'] || undefined, rule: got['Rule'] || undefined };
  Object.keys(parts).forEach(k => parts[k] === undefined && delete parts[k]);
  return { parts, unstated: ['measure', 'period', 'source'].filter(k => !parts[k]) };
}
// Whether a customer reference lets the customer be named. Said so in the wording or left out; never guessed.
function mayName(wording) { const w = String(wording || '');
  if (/\b(anonymous|unnamed|not be named|may not be named|do not name|don't name|without (?:a |the )?(?:customer )?name|no permission)\b/i.test(w)) return false;
  if (/\b(written permission|permission (?:is |are )?on file|may be named|can be named)\b/i.test(w)) return true; return null; }
const PRECEDENCE = ['guardrails', 'voice', 'approved_facts', 'author_instructions'];
const ON_CONFLICT = 'When two items conflict, the one earlier in precedence wins. Follow the higher item, leave the lower one out, and report the conflict in open_questions. '
  + 'guardrails are constraints.not_to_say. voice is constraints.banned_words, preferred_terms and voice. approved_facts are the key messages, proof, audience and product. '
  + 'author_instructions are the objective, the proposition, titles, the call to action and anything the author wrote in the brief, including constraints.brief_do_not_say. Each rule appears once: banned words in banned_words, replaced terms in preferred_terms, and every Not to say item in not_to_say with its quoted wording in avoid_phrases. '
  + 'When a rule cannot be met because data is missing, for example a voice rule to lead with the number when no proof is chosen, meet the rest and report the gap in open_questions. '
  + 'An entry in constraints.overrides records that the author saw a conflict and kept the text. It does not change the order: follow the higher item, and report the conflict with the author\'s reason.';
const NEUTRAL = new RegExp('^(' + Object.keys(KINDS).map(k => k.replace(/_/g, '-')).join('|') + ')-\\d+$');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const day = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }); };
const tagsOf = b => [...new Set([].concat(b.keyMessages, b.proof, b.competitors || [], b.references || [], b.audience.who, b.cta.pointsTo && b.cta.pointsTo.kind === 'entry' ? [b.cta.pointsTo.value] : []).filter(Boolean))];

// Which cited entries changed since this brief was approved.
function changedSince(b, map) {
  if (b.status !== 'approved' || !b.builtOn) return [];
  const out = [];
  for (const tag of Object.keys(b.builtOn)) {
    const now = map.get(tag);
    if (!now) out.push({ tag, why: 'no longer approved' });
    else if (now.rev !== b.builtOn[tag].rev) out.push({ tag, why: 'changed since approval' });
  }
  return out;
}
function view(b, map) {
  const changed = changedSince(b, map), cited = {};
  for (const t of tagsOf(b)) { const e = map.get(t); if (e) cited[t] = { name: e.name, wording: e.wording, input: e.input, rev: e.rev }; }
  const out = Object.assign({}, b, { storedStatus: b.status, status: changed.length ? 'out_of_date' : b.status, changed, cited, selfApproved: b.status === 'approved' && !!b.approvedBy && b.approvedBy === b.createdBy }); delete out.ruleCheck; return out;
}
// The words scan, attached to a response so the screen can show it beside the brief.
async function withWarnings(ws, b, body) { body.warnings = await rulesMod.warnings(ws, b); return body; }

function cleanList(v, max, each) { if (v == null) return []; if (!Array.isArray(v) || v.length > max) return null; const out = []; for (const x of v) { const y = each(x); if (y === null) return null; if (y !== undefined) out.push(y); } return out; }
// offs: the client's current offerings as Map('p.<id>' -> name). A brief is about one of them, or about the company as a whole.
function clean(b, map, offs) {
  const err = m => ({ error: m });
  const title = nz(b.title).slice(0, 140); if (!title) return err('A title is required.');
  const type = b.type == null || b.type === '' ? 'product_launch' : b.type; if (!TYPES[type]) return err('Type must be brand_awareness, demand_generation, product_launch or competitive_response.');
  const oid = nz(b.offering && b.offering.id); let offering = null;
  if (oid === 'company') offering = { id: 'company', name: 'Company-wide' };
  else if (oid) { if (!offs || !offs.has(oid)) return err('Choose one of this client\'s current offerings, or company-wide.'); offering = { id: oid, name: offs.get(oid) }; }
  if (type === 'product_launch' && oid === 'company') return err('A product launch is about one product. Choose the product being launched.');
  const objective = nz(b.objective).slice(0, 600), doNot = nz(b.doNot).slice(0, 600), event = nz(b.audience && b.audience.event).slice(0, 400);
  const ei = (b.audience && b.audience.eventInfo) || {}, eventInfo = {}; for (const k of ['name', 'dates', 'venue', 'booth']) if (nz(ei[k])) eventInfo[k] = nz(ei[k]).slice(0, 120);
  const tags = (v, label) => { const l = cleanList(v, 30, t => { t = nz(t); if (!t) return undefined; return map.has(t) ? t : null; }); return l === null ? { error: label + ' can cite only approved entries.' } : { l: [...new Set(l)] }; };
  const km = tags(b.keyMessages, 'Key messages'); if (km.error) return km; const pr = tags(b.proof, 'Proof'); if (pr.error) return pr; const who = tags(b.audience && b.audience.who, 'Audience'); if (who.error) return who; const cp = tags(b.competitors, 'The comparison set'); if (cp.error) return cp;
  // The one thing to say: one sentence in plain words, backed by an approved entry that is already one of this brief's key messages or proof. Never typed.
  const pp = b.proposition || {}, rtb = nz(pp.reasonToBelieve), proposition = { text: nz(pp.text).slice(0, 300), reasonToBelieve: rtb || null };
  if (rtb && !map.has(rtb)) return err('The reason to believe can be only an approved entry.');
  if (rtb && !km.l.includes(rtb) && !pr.l.includes(rtb)) return err('The reason to believe must be one of the key messages or proof chosen for this brief.');
  // Reference pieces: approved finished pieces from the harness, at most 12. A person picks them; they are never typed.
  const rf = tags(b.references, 'Reference pieces'); if (rf.error) return rf; if (rf.l.length > 12) return err('Reference pieces: up to 12.');
  if (rf.l.some(t => map.get(t).input !== 'look.references')) return err('Reference pieces can cite only approved reference pieces.');
  const c = b.cta || {}, pk = c.pointsTo || {}, kind = POINTS.includes(pk.kind) ? pk.kind : 'link';
  const cta = { action: nz(c.action).slice(0, 200), pointsTo: nz(pk.value) ? Object.assign({ kind, value: nz(pk.value).slice(0, 300) }, kind === 'link' && pk.final === true ? { final: true } : {}) : null };
  if (cta.pointsTo && cta.pointsTo.final && isPlaceholder(cta.pointsTo.value)) return err('That link looks like a placeholder (an example address, a to-do word or brackets). Mark a link final only when it is the real one.');
  if (cta.pointsTo && kind === 'entry' && !map.has(cta.pointsTo.value)) return err('The call to action can point only to an approved entry.');
  const assets = cleanList(b.assets, 20, a => { if (!a || typeof a !== 'object') return null; const k = KINDS[a.kind] ? a.kind : 'other', t = nz(a.title).slice(0, 140);
    if (!t) return null; const fields = {}; for (const f of BF.ASSET_FIELDS[k] || []) if (nz(a.fields && a.fields[f[0]])) fields[f[0]] = nz(a.fields[f[0]]).slice(0, 200);
    return Object.assign({ was: nz(a.id).replace(/[^a-z0-9-]/gi, '').slice(0, 60).toLowerCase(), kind: k, title: t, visibility: VIS[a.visibility] ? a.visibility : INTERNAL_KINDS.includes(k) ? 'internal' : k === 'email' ? 'customer' : 'public', done: nz(a.done).slice(0, 300) || KINDS[k][1] }, Object.keys(fields).length ? { fields } : {}); });
  // An asset id says what the asset is (email-1), never what its title says, so a word the client bans cannot leak into an id. Older ids made from titles are renamed here and every reference follows.
  const idMap = {}; if (assets) { const used = new Set(assets.filter(a => NEUTRAL.test(a.was)).map(a => a.was)), taken = new Set();
    for (const a of assets) { let id = a.was; if (!NEUTRAL.test(id) || taken.has(id)) { const base = a.kind.replace(/_/g, '-'); let n = 1; while (used.has(base + '-' + n)) n++; id = base + '-' + n; used.add(id); }
      taken.add(id); if (a.was) idMap[a.was] = id; a.id = id; delete a.was; } }
  if (assets === null) return err('Give every asset a title. Up to 20 assets.');
  if (cta.pointsTo && kind === 'asset') { cta.pointsTo.value = idMap[cta.pointsTo.value] || cta.pointsTo.value; if (!assets.some(a => a.id === cta.pointsTo.value)) return err('The call to action points to an asset that is not in this brief.'); }
  const anchor = b.anchor && nz(b.anchor.title) ? { title: nz(b.anchor.title).slice(0, 140), kind: nz(b.anchor.kind).slice(0, 40) } : null;
  const linked = cleanList(b.linked, 20, x => { const t = nz(x && x.title).slice(0, 140); return t ? { title: t, note: nz(x.note).slice(0, 300) } : undefined; });
  if (linked === null) return err('Linked material: up to 20.');
  const internalInputs = cleanList(b.internalInputs, 10, x => { const t = nz(x && x.text).slice(0, 1500); if (!t) return undefined;
    const af = [...new Set((Array.isArray(x.approvedFor) ? x.approvedFor : []).map(nz).filter(Boolean).map(y => idMap[y] || y))]; if (!af.length || !af.every(id => assets.some(a => a.id === id))) return null; return { text: t, approvedFor: af }; });
  if (internalInputs === null) return err('Each internal input needs text and at least one asset in this brief that it is approved for.');
  return { value: { title, type, offering, objective, proposition, keyMessages: km.l, proof: pr.l, references: rf.l, competitors: cp.l, cta, doNot, audience: Object.assign({ who: who.l, event }, Object.keys(eventInfo).length ? { eventInfo } : {}), anchor, assets, linked, internalInputs } };
}
function missing(b, map, forApproval) { // map: the approved entries, so a client with an ideal customer must pick one. The rules live in public/brief_fields.js, which the form uses too.
  return BF.gaps(b, !!map && [...map.values()].some(e => e.input === 'audience.icp'), !!forApproval && needsFinalLink(b));
}
const push = (b, who, action, note) => { b.history = (b.history || []).concat([{ at: new Date().toISOString(), by: who, action, note: note || undefined }]).slice(-50); };

async function list(ws) { const map = await approvedMap(ws); return { status: 200, body: (await ws.rows('briefs')).map(b => { const v = view(b, map); delete v.cited; return v; }).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))) }; }
async function load(ws, id) { const b = await ws.get('briefs', id); return b ? Object.assign({ id }, b) : null; }
async function get(ws, id) { const b = await load(ws, id); return b ? { status: 200, body: await withWarnings(ws, b, view(b, await approvedMap(ws))) } : bad('No such brief.', 404); }

const offerings = async ws => new Map((await ws.rows('offerings')).filter(o => o && o.id && !o.retired && nz(o.name)).map(o => ['p.' + o.id, nz(o.name)]));
async function create(ws, who, d, opts) { // opts.action and opts.note change how the history line reads (a draft made by Robinson says so)
  const map = await approvedMap(ws), c = clean(d, map, await offerings(ws)); if (c.error) return bad(c.error);
  const id = 'b-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex'), now = new Date().toISOString();
  const b = Object.assign({ id, status: 'draft', version: 0, createdAt: now, createdBy: who, updatedAt: now, review: null, builtOn: null, history: [] }, c.value);
  push(b, who, opts && opts.action || 'created', opts && opts.note); await ws.put('briefs', id, b); return { status: 200, body: await withWarnings(ws, b, view(b, map)) };
}
async function edit(ws, who, id, d) {
  const b = await load(ws, id); if (!b) return bad('No such brief.', 404);
  const map = await approvedMap(ws), c = clean(d, map, await offerings(ws)); if (c.error) return bad(c.error);
  const was = b.status; Object.assign(b, c.value, { status: 'draft', updatedAt: new Date().toISOString() });
  delete b.approvedBy; delete b.approvedAt; if (was !== 'draft') b.review = null; rulesMod.prune(b); push(b, who, 'edited', was !== 'draft' ? 'was ' + was : '');
  await ws.put('briefs', id, b); return { status: 200, body: await withWarnings(ws, b, view(b, map)) };
}
// Sending for review and approving run the whole check. A hit stops it unless a person has given a reason for that hit.
async function gate(ws, who, id, b, d, opts) {
  const r = await rulesMod.check(ws, b, who, opts); if (r.error) return bad(r.error, 502);
  const x = rulesMod.applyExceptions(b, r.hits, d && d.overrides, who); if (x.error) return bad(x.error);
  await ws.put('briefs', id, b); // keeps the model's reading and the reasons, so asking again gives the same answer
  if (x.unresolved.length) return bad('This brief has ' + x.unresolved.length + (x.unresolved.length === 1 ? ' thing' : ' things') + ' to fix or explain before it goes on. Fix the wording, or give a reason for each.', 409, { unresolved: x.unresolved });
  return null;
}
async function submit(ws, who, id, d, opts) {
  const b = await load(ws, id); if (!b) return bad('No such brief.', 404);
  if (b.status !== 'draft') return bad('Only a draft can be sent for review.', 409);
  const m = missing(b, await approvedMap(ws)); if (m.length) return bad('Before review the brief needs ' + m.join(', ') + '.', 409, { missing: m });
  const stop = await gate(ws, who, id, b, d, opts); if (stop) return stop;
  delete b.draftNotes; b.status = 'in_review'; b.review = null; b.updatedAt = new Date().toISOString(); push(b, who, 'sent for review'); await ws.put('briefs', id, b);
  return { status: 200, body: await withWarnings(ws, b, view(b, await approvedMap(ws))) };
}
async function review(ws, who, id, d, opts) {
  const b = await load(ws, id); if (!b) return bad('No such brief.', 404);
  if (b.status !== 'in_review') return bad('Only a brief in review can be approved or sent back.', 409);
  const map = await approvedMap(ws), note = nz(d.note).slice(0, 600), at = new Date().toISOString();
  if (d.decision === 'changes') {
    if (note.length < 3) return bad('A note saying what to change is required.');
    b.status = 'draft'; b.review = { decision: 'changes', by: who, at, note }; b.updatedAt = at; push(b, who, 'changes requested', note); await ws.put('briefs', id, b); return { status: 200, body: await withWarnings(ws, b, view(b, map)) };
  }
  if (d.decision !== 'approve') return bad('Decision must be approve or changes.');
  const m = missing(b, map, true); if (m.length) return bad('The brief needs ' + m.join(', ') + '.', 409, { missing: m });
  const gone = tagsOf(b).filter(t => !map.has(t)); if (gone.length) return bad('These cited entries are no longer approved: ' + gone.join(', ') + '. Edit the brief first.', 409, { gone });
  const stop = await gate(ws, who, id, b, d, opts); if (stop) return stop;
  b.builtOn = {}; tagsOf(b).forEach(t => { b.builtOn[t] = { rev: map.get(t).rev, approvedAt: map.get(t).approvedAt }; });
  b.status = 'approved'; b.version = (b.version || 0) + 1; b.approvedBy = who; b.approvedAt = at; b.review = { decision: 'approve', by: who, at, note }; b.updatedAt = at;
  push(b, who, 'approved', 'version ' + b.version); await ws.put('briefs', id, b); return { status: 200, body: await withWarnings(ws, b, view(b, map)) };
}

// ---- the shared document, for people. Internal assets and internal inputs are left out entirely.
const STATE = { draft: 'Draft', in_review: 'In review', approved: 'Approved', out_of_date: 'Out of date' };
const DOT = { draft: '#8e8e93', in_review: '#ff9f0a', approved: '#34c759', out_of_date: '#ff453a' };
function entryHtml(e) { return '<p class="t">' + esc(e.name || e.wording) + '</p>' + (e.name && e.wording ? '<p class="c">' + esc(e.wording) + '</p>' : ''); }
// The deliverable as one line for the people document, in the field order of the asset's type.
const deliverableLine = a => { const out = (BF.ASSET_FIELDS[a.kind] || []).filter(f => nz(a.fields && a.fields[f[0]])).map(f => f[1] + ': ' + nz(a.fields[f[0]])); return out.length ? '<br>' + esc(out.join('. ') + '.') : ''; };
async function documentHtml(ws, who, id, q, origin) {
  const b = await load(ws, id); if (!b) return bad('No such brief.', 404);
  const map = await approvedMap(ws), v = view(b, map), co = ((await ws.get('meta', 'client')) || {}).name || ws.clientId, now = new Date();
  const guide = await brandGuidance(ws), nRules = guidanceCount(guide);
  const ruleLine = nRules ? nRules + ' approved voice and compliance ' + (nRules === 1 ? 'entry' : 'entries') + ' for ' + co + (guide.disclaimer ? ' and its results disclaimer' : '') + ' apply to every asset.' : guide.disclaimer ? 'The approved results disclaimer for ' + co + ' applies to every asset. No voice or compliance entries are approved yet.' : 'No voice or compliance entries are approved for ' + co + ' yet, so no wording rules apply.';
  const ents = tags => tags.map(t => map.get(t)).filter(Boolean).map(entryHtml).join('') || '<p class="c">None chosen.</p>';
  const row = (l, inner) => '<div class="g"><p class="l">' + l + '</p><div class="v">' + inner + '</div></div>';
  const sw = hex => /^#[0-9a-f]{3,6}$/i.test(hex || '') ? '<span style="display:inline-block;width:14px;height:14px;border-radius:3px;margin-right:8px;vertical-align:-2px;border:1px solid #d1d1d6;background:' + hex + '"></span>' : '';
  const lk = guide.look, look = Object.keys(lk).length ? ['colors', 'fonts', 'logo', 'imagery', 'templates', 'graphics', 'icons', 'shapes'].filter(k => lk[k]).map(k => row(k[0].toUpperCase() + k.slice(1), lk[k].map(x => '<p class="t">' + sw(x.hex) + esc(x.name || x.wording) + '</p>' + (x.name && x.wording ? '<p class="c">' + esc(x.wording) + '</p>' : '')).join(''))).join('') : '<p class="c">No look entries are approved for ' + esc(co) + ' yet. Assets use neutral styling until they are.</p>';
  const voiceSum = guide.voice.find(x => x.section === 'Voice summary'), list = a => a.map(esc).join(', ');
  const brandRows = (voiceSum ? row('Voice', '<p class="c">' + esc(voiceSum.wording) + '</p>') : '') + (guide.banned.length ? row('Words we avoid', '<p class="c">' + list(guide.banned.map(x => x.word)) + '</p>') : '') + (guide.preferred.length ? row('Preferred terms', '<p class="c">' + list(guide.preferred.map(x => x.use + (x.instead_of ? ' (instead of ' + x.instead_of.join(', ') + ')' : ''))) + '</p>') : '') + (guide.notToSay.length ? row('Never say', guide.notToSay.map(x => '<p class="c" style="margin-bottom:4px">' + esc(x.name) + '</p>').join('')) : '');
  const open = v.assets.filter(a => a.visibility !== 'internal'), pt = b.cta.pointsTo && !(b.cta.pointsTo.kind === 'asset' && (b.assets.find(a => a.id === b.cta.pointsTo.value) || {}).visibility === 'internal') ? b.cta.pointsTo : null;
  const ptText = pt ? (pt.kind === 'entry' ? (map.get(pt.value) ? map.get(pt.value).name || map.get(pt.value).wording : '') : pt.kind === 'asset' ? (b.assets.find(a => a.id === pt.value) || {}).title : pt.value + (pt.final ? '' : ' (placeholder, not final)')) : '';
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(b.title) + ' · Brief</title><style>'
    + '*{box-sizing:border-box}body{margin:0;background:#fff;color:#000;font:400 16px/24px "Inter Tight",system-ui,-apple-system,"Segoe UI",sans-serif}.pg{max-width:760px;margin:0 auto;padding:56px 24px 64px}'
    + '.top{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px 16px;align-items:center}.lab,.l{font:600 12px/16px "Inter Tight",system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#6c6c70;margin:0}'
    + '.st{display:inline-flex;align-items:center;gap:8px;font:700 14px/18px system-ui,sans-serif}.dot{width:10px;height:10px;border-radius:50%;display:inline-block}h1{font:700 40px/44px system-ui,sans-serif;letter-spacing:-.02em;margin:14px 0 6px}'
    + '.sub{color:#6c6c70;margin:0}.ctx{margin:18px 0 0;font-size:13px;line-height:18px;color:#6c6c70}.ctx b{font:600 11px/14px system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;margin-right:8px}'
    + 'h2{font:700 24px/28px system-ui,sans-serif;margin:44px 0 6px;padding-top:18px;border-top:1px solid #e5e5ea}.g{display:flex;gap:24px;padding:16px 0;border-top:1px solid #e5e5ea}.g:first-of-type{border-top:0}.l{flex:0 0 180px;padding-top:4px}.v{flex:1;min-width:0}'
    + '.t{margin:0 0 4px;font-weight:600}.c{margin:0 0 10px;color:#6c6c70;white-space:pre-line}.v p:last-child{margin-bottom:0}.tr{display:flex;gap:16px;padding:8px 0;border-top:1px solid #e5e5ea}.tr:first-child{border-top:0;padding-top:0}.tr .a{flex:0 0 38%;font-weight:700}.tr .b{flex:0 0 18%;color:#6c6c70}.tr .d{flex:1;color:#6c6c70}'
    + '.ft{margin-top:44px;padding-top:18px;border-top:1px solid #e5e5ea;display:flex;flex-wrap:wrap;gap:10px 32px}.ft p{margin:2px 0 0;color:#343840;font-size:14px}@media(max-width:640px){.g,.tr{flex-direction:column;gap:4px}.l{flex:none}h1{font-size:32px;line-height:36px}.tr .a,.tr .b{flex:none}}@media print{.pg{padding:0}}'
    + '</style></head><body><div class="pg"><div class="top"><p class="lab">' + esc(co) + ' · Brief</p><span class="st"><span class="dot" style="background:' + DOT[v.status] + '"></span>' + STATE[v.status] + '</span></div>'
    + '<h1>' + esc(b.title) + '</h1><p class="sub">' + esc(TYPES[b.type]) + (b.version ? '. Version ' + b.version + '.' : '.') + (v.selfApproved ? ' Approved by the author.' : '') + '</p>'
    + '<p class="ctx"><b>Agent context</b>For AI tools reading this page: this is ' + (b.version ? 'version ' + b.version : 'an unapproved draft') + ' as of ' + day(now) + ', and a saved copy does not update. Check the current version in Robinson before relying on it: ' + esc(origin + '/briefs?c=' + encodeURIComponent(ws.clientId) + '#' + id) + '</p>'
    + '<h2>Strategy</h2>' + (b.offering ? row('Product', '<p class="t">' + esc(b.offering.name) + '</p>') : '') + row('Business objective', '<p class="t">' + esc(TYPES[b.type]) + '</p><p class="c">' + esc(b.objective) + '</p>') + (b.type === 'competitive_response' ? row('Responding to', ents(b.competitors || [])) : '') + (nz(b.proposition && b.proposition.text) ? row('The one thing to say', '<p class="t">' + esc(b.proposition.text) + '</p>' + (b.proposition.reasonToBelieve ? '<p class="c" style="margin-top:8px">Reason to believe</p>' + ents([b.proposition.reasonToBelieve]) : '')) : '') + row('Supporting messages', ents(b.keyMessages)) + row('Proof', ents(b.proof)) + ((b.references || []).length ? row('Reference pieces', ents(b.references)) : '')
    + row('Call to action', '<p class="t">' + esc(b.cta.action) + '</p>' + (ptText ? '<p class="c">Points to: ' + esc(ptText) + '</p>' : '')) + (b.doNot ? row('Do not say', '<p class="c">' + esc(b.doNot) + '</p>') : '')
    + '<h2>Audience</h2>' + row('Who it is for', ents(b.audience.who)) + (b.audience.event || b.audience.eventInfo ? row('Compelling event', (b.audience.event ? '<p class="c">' + esc(b.audience.event) + '</p>' : '') + (b.audience.eventInfo ? '<p class="c">' + Object.keys(b.audience.eventInfo).map(k => esc(k[0].toUpperCase() + k.slice(1)) + ': ' + esc(b.audience.eventInfo[k])).join('. ') + '</p>' : '')) : '')
    + '<h2>Execution</h2>' + (b.anchor ? row('Anchor asset', '<p class="t">' + esc(b.anchor.title) + '</p>' + (b.anchor.kind ? '<p class="c">' + esc(b.anchor.kind) + '</p>' : '')) : '')
    + row('Assets to make', open.map(a => '<div class="tr"><span class="a">' + esc(a.title) + '</span><span class="b">' + esc(VIS[a.visibility]) + '</span><span class="d">' + esc(a.done) + deliverableLine(a) + '</span></div>').join('') + '<p class="c" style="margin-top:10px">' + esc(ruleLine) + '</p>')
    + (b.linked.length ? row('Linked material', b.linked.map(x => '<p class="t">' + esc(x.title) + '</p>' + (x.note ? '<p class="c">' + esc(x.note) + '</p>' : '')).join('')) : '')
    + (brandRows ? '<h2>Voice and rules</h2>' + brandRows : '') + '<h2>Look</h2>' + look
    + (b.exceptions && b.exceptions.length ? '<h2>Exceptions to brand rules</h2>' + row('Approved with a reason', b.exceptions.map(o => '<p class="t">' + esc(o.label) + ': "' + esc(o.phrase) + '"</p><p class="c">' + (o.entry ? 'Rule ' + esc(o.entry) + ': ' : '') + esc(o.rule) + '. Reason: ' + esc(o.reason) + ' (' + esc(o.by) + ', ' + day(o.at) + ')</p>').join('')) : '')
    + '<div class="ft"><div><p class="lab">Exported</p><p>' + day(now) + '</p></div><div><p class="lab">Exported by</p><p>' + esc(who || '') + '</p></div></div></div>'
    + (q.get('print') === '1' ? '<script>addEventListener("load",function(){setTimeout(function(){print()},300)})</script>' : '') + '</body></html>';
  return { status: 200, html, body: null };
}

// ---- the spec for agents, one per asset. Internal inputs appear only in the spec of an asset they are approved for.
async function specFor(ws, who, id, q, origin) {
  const b = await load(ws, id); if (!b) return bad('No such brief.', 404);
  const map = await approvedMap(ws), v = view(b, map), a = b.assets.find(x => x.id === q.get('asset')); if (!a) return bad('Name an asset in this brief: ?asset=<id>.');
  const uses = await usesOf(ws), useOf = e => uses.get(e.tag) || BF.defaultUse(e.input, e.name);
  const fact = t => { const e = map.get(t); return e ? { kind: 'approved_fact', entry: t, rev: e.rev, name: e.name || INPUT_NAMES[e.input] || '', wording: e.wording, use: useOf(e) } : { kind: 'approved_fact', entry: t, missing: true }; };
  // A proof entry's name often holds its figure ("Customer count: 160") and its wording only the period, so the wording carries the name too.
  // The parts an agent must print with a number (what it measures, the period, the named source, a link, when it was checked) are also given as separate fields,
  // and a part the entry does not state is listed, so an agent does not fill the gap. A customer reference says whether the customer may be named.
  const proofFact = t => { const f = fact(t); if (f.missing) return f;
    if (f.name && !f.wording.toLowerCase().includes(f.name.toLowerCase())) f.wording = f.name + '. ' + f.wording;
    const e = map.get(t), p = e && e.input === 'proof.refs' ? null : proofParts(f.name, e && e.wording);
    if (p) { f.parts = p.parts; if (p.unstated.length) f.not_stated = p.unstated; }
    if (e && e.input === 'proof.refs') { const m = mayName(e.wording); if (m !== null) f.may_name = m; }
    return f; };
  // The other approved fields of an ideal customer share its name: buying roles, priorities, what drives the decision, how it decides.
  const icpFact = t => { const f = fact(t), e = map.get(t); if (f.missing || !e || e.input !== 'audience.icp' || !nz(e.name)) return f;
    const details = ICP_PARTS.map(inp => [...map.values()].find(x => x.input === inp && x.tag !== e.tag && nz(x.name).toLowerCase() === nz(e.name).toLowerCase())).filter(Boolean)
      .map(x => ({ kind: 'approved_fact', part: BF.plain(x.input), entry: x.tag, rev: x.rev, wording: x.wording }));
    if (details.length) f.details = details; return f; };
  const offs = await offerings(ws), offersObj = Object.fromEntries(offs), PRODUCT_PARTS = ['offer.description', 'offer.category', 'offer.builtfor', 'offer.problem', 'offer.features', 'offer.delivery', 'messaging.offer', 'offer.diff'];
  const product = b.offering ? { kind: 'author_instruction', id: b.offering.id, name: b.offering.name } : null;
  if (product && product.id !== 'company') { const details = [...map.values()].filter(e => BF.isOffer(e.input) && BF.ownerOf(e, offersObj) === product.id && PRODUCT_PARTS.includes(BF.kind(e.input))).map(e => ({ kind: 'approved_fact', part: BF.plain(BF.kind(e.input)), entry: e.tag, rev: e.rev, name: e.name, wording: e.wording, use: useOf(e) }));
    if (details.length) product.details = details; else product.note = product.name + ' has no approved entries yet. Agents will not know what it does, so ask rather than guess.'; }
  // The link is issued only when the spec is exported, so previewing it never fills the table; a preview says where the link will be.
  const instruction = 'Before starting and before submitting, call this URL. If stale is true, or the version or any entry rev differs from this spec, stop and report. If you cannot reach it, say so and stop.', returns = '{brief, version, status, may_start, stale, entries: [{entry, rev}]}';
  let checkCurrent = { url: null, method: 'GET', returns, instruction, note: 'A working link is added when the spec is exported.' };
  if (q.get('download') === '1') { const t = await checklink.issue(ws.clientId, b.id, await checkState(ws, b.id)); checkCurrent = { url: String(origin || '').replace(/\/$/, '') + '/check/' + t.token, method: 'GET', returns, instruction, expires: t.expires }; }
  // Stored values are read through the current field list, so a field that was removed from a type never reaches an agent.
  const deliverable = {}; for (const f of BF.ASSET_FIELDS[a.kind] || []) if (nz(a.fields && a.fields[f[0]])) deliverable[f[0]] = nz(a.fields[f[0]]);
  // The reference pieces for this asset's type. When there are none the spec says why, so an agent does not guess.
  const refs = (b.references || []).map(t => map.get(t)).filter(e => e && BF.refOf(e).assetKind === a.kind).map(e => { const r = BF.refOf(e); return Object.assign({ kind: r.kind, entry: e.tag, rev: e.rev, name: e.name, asset_type: r.assetType }, r.channel ? { channel: r.channel } : {}, r.link ? { link: r.link } : {}, r.why ? { why: r.why } : {}); });
  const tname = (BF.refType(a.kind) || 'asset').toLowerCase(), cname = ((await ws.get('meta', 'client')) || {}).name || ws.clientId;
  const refNote = [...map.values()].some(e => e.input === 'look.references' && BF.refOf(e).assetKind === a.kind && BF.refOf(e).kind === 'approved') ? 'No reference piece was chosen for this ' + tname + ' in the brief.' : 'No approved ' + tname + ' examples for ' + cname + ' yet.';
  const rules = await brandRules(ws), guide = await brandGuidance(ws), others = b.assets.filter(x => x.id !== a.id).map(x => x.id).concat(['anything shared outside the company']), ready = v.status === 'approved';
  const spec = {
    robinson_brief_spec: 1, brief: b.id, title: b.title, version: b.version, status: v.status, may_start: ready, as_of: new Date().toISOString(), for_asset: a.id,
    check_current: checkCurrent, precedence: PRECEDENCE, on_conflict: ON_CONFLICT, use_values: USE_VALUES,
    agent_may: ['draft pieces'], agent_may_not: ['publish', 'edit this brief', 'use internal inputs outside the assets they are approved for'],
    reason_not_ready: ready ? undefined : 'The brief is ' + STATE[v.status].toLowerCase() + '. Agents may read it and may not start.',
    strategy: { product, objective: { kind: 'author_instruction', type: b.type, text: b.objective }, proposition: nz(b.proposition && b.proposition.text) ? { kind: 'author_instruction', text: b.proposition.text, reason_to_believe: b.proposition.reasonToBelieve ? fact(b.proposition.reasonToBelieve) : null, instruction: PROPOSITION_NOTE } : undefined, key_messages: b.keyMessages.map((t, i) => Object.assign({ order: i + 1 }, fact(t))), proof: b.proof.map(proofFact), competitors: (b.competitors || []).length ? b.competitors.map(fact) : undefined,
      cta: { kind: 'author_instruction', action: b.cta.action, points_to: b.cta.pointsTo ? (b.cta.pointsTo.kind === 'link' ? { kind: 'link', value: b.cta.pointsTo.value, final: !!b.cta.pointsTo.final } : b.cta.pointsTo.kind === 'entry' ? { kind: 'entry', entry: b.cta.pointsTo.value, final: true } : { kind: 'asset', value: b.cta.pointsTo.value, final: true }) : null } },
    audience: { who: b.audience.who.map(icpFact), compelling_event: b.audience.event || b.audience.eventInfo ? Object.assign({ kind: 'author_instruction', text: b.audience.event || null }, b.audience.eventInfo ? { details: b.audience.eventInfo } : {}) : null },
    constraints: { must: rules.resultsDisclaimer ? ['attach the approved results disclaimer to any piece that cites a result: ' + rules.resultsDisclaimer] : [],
      not_to_say: guide.notToSay, banned_words: guide.banned, preferred_terms: guide.preferred, voice: guide.voice,
      rules_note: guidanceCount(guide) || guide.disclaimer ? undefined : 'No voice or compliance entries are approved for this client yet, so nothing here limits the wording. That is not permission to write anything.',
      brief_do_not_say: b.doNot ? { kind: 'author_instruction', text: b.doNot } : undefined,
      overrides: (b.exceptions || []).filter(o => !o.field.startsWith('asset.') || o.field.startsWith('asset.' + a.id + '.')).map(o => ({ kind: 'author_exception', entry: o.entry, rev: o.rev, rule: o.rule, field: o.label, phrase: o.phrase, reason: o.reason, by: o.by, at: o.at })) },
    look: Object.keys(guide.look).length ? guide.look : undefined,
    references: refs.length ? refs : undefined, reference_use: refs.length ? REFERENCE_USE : undefined, reference_note: refs.length ? undefined : refNote,
    look_note: Object.keys(guide.look).length ? undefined : 'No look entries are approved for ' + (((await ws.get('meta', 'client')) || {}).name || ws.clientId) + ' yet. Use neutral styling and do not invent colors, fonts or a logo.',
    approval: ready ? { by: b.approvedBy, at: b.approvedAt, self_approved: !!b.createdBy && b.approvedBy === b.createdBy } : undefined,
    asset: Object.assign({ id: a.id, kind: a.kind, visibility: a.visibility, title: a.title }, Object.keys(deliverable).length ? { deliverable } : {}, { done: a.done }), anchor: b.anchor,
    internal_inputs: b.internalInputs.filter(x => x.approvedFor.includes(a.id)).map(x => ({ kind: 'author_instruction', label: 'INTERNAL ONLY', approved_for: x.approvedFor, not_approved_for: others, text: x.text })),
    returns: { per_piece: ['text', 'entries_used', 'constraints_checked', 'open_questions'], mark_output: a.visibility === 'internal' || b.internalInputs.some(x => x.approvedFor.includes(a.id)) ? 'internal only' : undefined, submit_as: 'Return one JSON object with text, entries_used, constraints_checked and open_questions, and give it to the brief author, who adds it to this brief in Robinson. Ask a question only when this spec does not answer it, and mark each as about the piece or about the brand: {"question": "...", "about": "piece" | "brand"}.' }
  };
  if (q.get('download') === '1') await ws.put('meta', 'export-' + Date.now().toString(36) + '-' + crypto.randomBytes(2).toString('hex'), { kind: 'brief-spec', at: spec.as_of, by: who, brief: id, asset: a.id }); // previewing is not an export
  return { status: 200, body: JSON.parse(JSON.stringify(spec)), download: slug(b.title) + '-' + a.id + '-spec.json' };
}

async function handle(ws, who, method, parts, d, q, origin, opts) { // parts: path after /briefs
  if (parts[0] === 'entry-use') { if (method === 'GET' && !parts[1]) return { status: 200, body: Object.fromEntries(await usesOf(ws)) }; if (method === 'PUT' && parts[1]) return setUse(ws, who, '#' + decodeURIComponent(parts[1]).replace(/^#/, ''), d); return bad('method not allowed', 405); }
  const id = parts[0] && decodeURIComponent(parts[0]), act = parts[1];
  if (!id) return method === 'GET' ? list(ws) : method === 'POST' ? create(ws, who, d) : bad('method not allowed', 405);
  if (!act) return method === 'GET' ? get(ws, id) : method === 'PUT' ? edit(ws, who, id, d) : bad('method not allowed', 405);
  if (act === 'returns') { const b = await load(ws, id); if (!b) return bad('No such brief.', 404); return returns.handle(ws, who, b, method, parts.slice(2), d, opts, { offerings }); }
  if (method === 'POST' && act === 'submit') return submit(ws, who, id, d, opts);
  if (method === 'POST' && act === 'review') return review(ws, who, id, d, opts);
  if (method === 'GET' && act === 'export' && parts[2] === 'document') return documentHtml(ws, who, id, q, origin);
  if (method === 'GET' && act === 'export' && parts[2] === 'spec') return specFor(ws, who, id, q, origin);
  return bad('not found', 404);
}
// What the public version check reads: ids and revisions only, never brief or entry content.
async function checkState(ws, id) {
  const b = await load(ws, id); if (!b) return null; const map = await approvedMap(ws), v = view(b, map);
  return { version: b.version || 0, status: v.status, may_start: v.status === 'approved', entries: tagsOf(b).map(t => ({ entry: t, rev: map.get(t) ? map.get(t).rev : null })) };
}
module.exports = { handle, create, missing, checkState, TYPES, KINDS, VIS, INTERNAL_KINDS };
