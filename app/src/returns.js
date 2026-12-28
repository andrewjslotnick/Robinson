'use strict';
// Returned pieces: what an agent hands back for one asset of a brief (Fix 16 of the Dec 28 brief revision, "close the loop").
// A person pastes the agent's JSON into the brief. Robinson keeps the piece, what the agent says it checked, and every open question for the author.
// Each question is answered once:
//   about this piece -> the answer stays on the brief;
//   about the brand  -> the answer is proposed as a harness entry through the same integrity check as any typed entry. A person approves it later,
//                       one entry at a time. Nothing here approves anything, and there is no bulk answer.
// A question already answered for this client (a brand answer given before, or an approved entry that already asks it) arrives marked, not open.
// Stored in the client's meta collection under 'ret-<id>'; the brief itself is never changed by a return.
const crypto = require('crypto');
const store = require('./store'), RobRecords = require('../logic/records');
const nz = s => (s == null ? '' : String(s)).trim();
const bad = (error, status = 400, extra) => ({ status, body: Object.assign({ error }, extra) });
const norm = t => nz(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const docKey = rid => 'ret-' + rid;
const MAX_TEXT = 12000, MAX_QUESTIONS = 30, MAX_RETURNS = 200;
const str = (x, n) => nz(typeof x === 'string' || typeof x === 'number' ? x : '').slice(0, n);
const log = (ws, action, who, extra) => ws.put('log', 'l-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7), Object.assign({ action, at: new Date().toISOString(), by: who }, extra));

// The agent's open questions: strings, or objects with the question and, optionally, who it is about ("piece" or "brand").
function cleanQuestions(list) {
  const out = [], seen = new Set();
  for (const x of Array.isArray(list) ? list : []) {
    const text = str(typeof x === 'object' && x ? (x.question || x.text || x.q) : x, 400), about = typeof x === 'object' && x && ['piece', 'brand'].includes(x.about) ? x.about : '';
    if (!text || seen.has(norm(text))) continue; seen.add(norm(text)); out.push({ text, hint: about });
    if (out.length >= MAX_QUESTIONS) break;
  }
  return out;
}
// What the agent says it checked: a line each, with a result when it gave one.
function cleanChecks(list) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    if (typeof x === 'string') { if (nz(x)) out.push({ check: str(x, 300) }); continue; }
    if (!x || typeof x !== 'object') continue;
    const check = str(x.rule || x.constraint || x.check || x.name || x.text, 300); if (!check) continue;
    const raw = x.result != null ? x.result : x.status != null ? x.status : x.passed != null ? x.passed : x.outcome;
    const result = typeof raw === 'boolean' ? (raw ? 'passed' : 'failed') : str(raw, 40).toLowerCase(), note = str(x.note || x.detail || x.reason, 300);
    out.push(Object.assign({ check }, result ? { result } : {}, note ? { note } : {}));
    if (out.length >= 60) break;
  }
  return out;
}

// Where a brand answer can go. Every target is a list where one item is a question and its answer, so an answer adds an item and never rewrites one.
async function targets(ws, deps) {
  const t = [{ key: 'audience.questions', label: 'Buyer questions' }, { key: 'narrative.descriptions', label: 'Corporate narrative: Descriptions' }];
  for (const [k, name] of await deps.offerings(ws)) t.push({ key: k + '.questions', label: name + ': Questions' });
  return t;
}
// Add one item to a list input as a pending record. The record is built the way the entry merge would build it (same tag rules, scope and metadata),
// but only that one record is written: the merge also rewrites approval details on every approved sibling, and an answer must not touch those.
// Approving a pending item works on that record alone, so nothing else is needed. Returns { record } or { error }.
function plan(existing, key, item, who, now) {
  const recs = existing.filter(r => r.legacy && r.legacy.key === key && !r.variantOf && r.status !== 'retired' && r.status !== 'rejected' && !r.legacy.holder);
  if (recs.some(r => norm(r.name) === norm(item.name))) return { error: 'An item with that question is already in that part of the harness, so nothing was added.' };
  const waiting = recs.filter(r => r.legacy.liveIdx == null && r.legacy.pendPos != null).sort((a, b) => a.legacy.pendPos - b.legacy.pendPos);
  const cur = RobRecords.entryFor(key, existing) || { key, live: null, pending: null };
  const value = ((cur.live && Array.isArray(cur.live.value)) ? cur.live.value : []).concat(waiting.map(r => ({ name: r.name, description: r.wording })), [item]);
  const entry = Object.assign({}, cur, { key, pending: Object.assign({ by: who, at: now, source: null, evidence: [], confirmations: [], interval: null }, cur.pending || {}, { value }) });
  const known = new Set(existing.map(r => r.tag)), made = RobRecords.reconcileEntry(key, entry, existing, {}, now).changed.filter(r => !known.has(r.tag));
  if (made.length !== 1 || made[0].status !== 'pending' || made[0].name !== item.name || made[0].legacy.liveIdx != null) return { error: 'An item with that question is already in that part of the harness, so nothing was added.' };
  return { record: made[0] };
}
// Questions this client has already answered about the brand, or that an approved entry already asks. Used to mark a repeat instead of raising it again.
async function known(ws) {
  const out = new Map();
  for (const r of (await ws.all('records'))) if (r && r.status === 'approved' && nz(r.name)) out.set(norm(r.name), { entry: r.tag, via: 'approved entry' });
  for (const d of await ws.docs('meta')) if (String(d.id).startsWith('ret-') && d.data) for (const q of d.data.questions || []) if (q.scope === 'brand' && q.status === 'answered' && q.entry) out.set(norm(q.text), { entry: q.entry, via: 'earlier answer', from: { return: d.data.id, question: q.id } });
  return out;
}

async function create(ws, who, b, d, deps) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return bad('Paste the JSON the agent returned.');
  const aid = str(d.asset || d.for_asset, 80), asset = b.assets.find(a => a.id === aid);
  if (!asset) return bad('Say which asset this is for. Choose one of: ' + b.assets.map(a => a.id).join(', ') + '.');
  const text = nz(d.text); if (!text) return bad('The returned piece has no text.'); if (text.length > MAX_TEXT) return bad('The piece is longer than ' + MAX_TEXT + ' characters.');
  if ((await ws.docs('meta')).filter(x => String(x.id).startsWith('ret-')).length >= MAX_RETURNS) return bad('This client holds ' + MAX_RETURNS + ' returned pieces. Remove some first.', 409);
  const seen = await known(ws), now = new Date().toISOString(), rid = 'r-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex');
  const questions = cleanQuestions(d.open_questions || d.openQuestions).map((q, i) => {
    const k = seen.get(norm(q.text)); return Object.assign({ id: 'q' + (i + 1) }, q, k ? { status: 'answered_before', scope: 'brand', entry: k.entry, via: k.via, from: k.from } : { status: 'open' }); });
  const doc = { id: rid, brief: b.id, briefVersion: b.version || 0, asset: asset.id, assetTitle: asset.title, title: str(d.title, 140) || asset.title, text,
    entriesUsed: (Array.isArray(d.entries_used || d.entriesUsed) ? d.entries_used || d.entriesUsed : []).map(x => str(x, 60)).filter(Boolean).slice(0, 80),
    constraintsChecked: cleanChecks(d.constraints_checked || d.constraintsChecked), questions, by: who, at: now };
  await ws.put('meta', docKey(rid), doc); await log(ws, 'return-added', who, { brief: b.id, id: rid, asset: asset.id, questions: questions.length, repeated: questions.filter(q => q.status === 'answered_before').length });
  return { status: 200, body: await shape(ws, b, doc) };
}

// One return as the screen reads it: each cited entry marked as in the brief or not, and each brand answer with where its entry stands now.
async function shape(ws, b, doc, recs, inBrief) {
  recs = recs || await ws.all('records'); const st = new Map(recs.map(r => [r.tag, r.status]));
  const cited = inBrief || new Set((b.keyMessages || []).concat(b.proof || [], b.competitors || [], b.references || [], (b.audience && b.audience.who) || [], b.proposition && b.proposition.reasonToBelieve ? [b.proposition.reasonToBelieve] : []));
  return Object.assign({}, doc, { entriesUsed: doc.entriesUsed.map(t => ({ entry: t, inBrief: cited.has(t) })), briefMoved: (b.version || 0) !== doc.briefVersion,
    questions: doc.questions.map(q => q.entry ? Object.assign({}, q, { entryStatus: st.get(q.entry) || 'gone' }) : q) });
}
async function list(ws, b, deps) {
  const docs = (await ws.docs('meta')).filter(x => String(x.id).startsWith('ret-') && x.data && x.data.brief === b.id).map(x => x.data).sort((a, c) => String(c.at).localeCompare(String(a.at)));
  const recs = await ws.all('records'), out = []; for (const d of docs) out.push(await shape(ws, b, d, recs));
  return { status: 200, body: { returns: out, open: docs.reduce((n, d) => n + d.questions.filter(q => q.status === 'open').length, 0), targets: await targets(ws, deps) } };
}

async function answer(ws, who, b, rid, qid, d, opts, deps) {
  const doc = await ws.get('meta', docKey(rid)); if (!doc || doc.brief !== b.id) return bad('No such returned piece.', 404);
  const q = doc.questions.find(x => x.id === qid); if (!q) return bad('No such question.', 404);
  if (q.status !== 'open') return bad('That question is already settled. Each one is answered once.', 409);
  const now = new Date().toISOString(), scope = d && d.scope;
  if (scope === 'dismiss') { Object.assign(q, { status: 'dismissed', reason: str(d.reason, 300), by: who, at: now }); }
  else if (scope === 'piece' || scope === 'brand') {
    const text = nz(d.answer); if (text.length < 3) return bad('Write the answer (3 or more characters).'); if (text.length > 1500) return bad('The answer is longer than 1500 characters.');
    if (scope === 'piece') Object.assign(q, { status: 'answered', scope: 'piece', answer: text, by: who, at: now });
    else {
      const T = (await targets(ws, deps)).find(x => x.key === d.target); if (!T) return bad('Choose where in the harness this answer belongs.');
      const item = { name: q.text.slice(0, 200), description: text }, planned = plan(await ws.all('records'), T.key, item, who, now);
      if (planned.error) return bad(planned.error, 409, { waiting: true }); const rec = planned.record;
      const llm = opts && (opts.llm || (opts.getLlm && opts.getLlm())); // resolved only now: a piece answer or a dismissal never needs the model
      const res = await store.handle(ws, who, 'PUT', 'records', String(rec.tag).replace(/^#/, ''), { data: rec, acknowledge: d.acknowledge }, { llm });
      if (res.status !== 200) return res; // held by the integrity check: the caller shows why and may send a reason
      Object.assign(q, { status: 'answered', scope: 'brand', answer: text, target: T.key, targetLabel: T.label, entry: rec ? rec.tag : null, by: who, at: now });
    }
  } else return bad('scope must be piece, brand or dismiss.');
  await ws.put('meta', docKey(rid), doc); await log(ws, 'return-question-' + q.status, who, { brief: b.id, id: rid, question: qid, scope: q.scope || 'dismiss', entry: q.entry || null });
  return { status: 200, body: await shape(ws, b, doc) };
}

async function remove(ws, who, b, rid) {
  const doc = await ws.get('meta', docKey(rid)); if (!doc || doc.brief !== b.id) return bad('No such returned piece.', 404);
  if (doc.questions.some(q => q.status === 'answered')) return bad('Answers are recorded against this piece, so it stays.', 409);
  await ws.del('meta', docKey(rid)); await log(ws, 'return-removed', who, { brief: b.id, id: rid }); return { status: 200, body: { ok: true } };
}

// parts: the path after /briefs/<id>/returns
async function handle(ws, who, b, method, parts, d, opts, deps) {
  const rid = parts[0] && decodeURIComponent(parts[0]);
  if (!rid) return method === 'GET' ? list(ws, b, deps) : method === 'POST' ? create(ws, who, b, d, deps) : bad('method not allowed', 405);
  if (parts[1] === 'questions' && parts[2] && method === 'POST') return answer(ws, who, b, rid, decodeURIComponent(parts[2]), d || {}, opts, deps);
  if (!parts[1] && method === 'DELETE') return remove(ws, who, b, rid);
  return bad('not found', 404);
}
module.exports = { handle, plan };
