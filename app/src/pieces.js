'use strict';
// Work pieces: a draft deliverable (first slice: a text-only social post) that moves draft -> in_review -> approved, or back via changes_requested.
// The server checks the text against the client's approved harness by code every time it changes, and enforces the gates:
//  - a failed rule needs a typed reason (3+ characters) to go to review, and the reason is logged;
//  - any edit clears the check and the review and returns the piece to draft;
//  - only a signed-in person approves, and the text approved is the exact text last checked;
//  - export works only on an approved piece.
const crypto = require('crypto');
const { runRules } = require('./answer_rules'), { buildHarness, cleanCatalog } = require('./ask');
const TYPES = ['soc', 'lp', 'ad', 'deck', 'cs'], MAX_TEXT = 6000;
const nz = s => (typeof s === 'string' ? s.trim() : '');
const bad = (error, status = 400, extra) => ({ status, body: Object.assign({ error }, extra) });
const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const log = (ws, action, who, extra) => ws.put('log', 'l-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7), Object.assign({ action, at: new Date().toISOString(), by: who }, extra));
const view = p => Object.assign({}, p);

async function check(ws, text, rawCatalog) {
  const catalog = cleanCatalog(rawCatalog); if (!catalog) return null;
  const H = buildHarness(await ws.records(), catalog), run = runRules({ answer: text, items: H.items, offerings: await ws.rows('offerings'), approvedText: H.approvedText });
  return { rows: run.rows, summary: run.summary, ranAt: new Date().toISOString(), textHash: hash(text), judged: 'not run: tone and positioning are not verified by code' };
}
const failed = c => (c && c.rows || []).filter(r => r.status === 'fail');

async function list(ws) { return { status: 200, body: (await ws.rows('pieces')).map(view) }; }
async function get(ws, id) { const p = await ws.get('pieces', id); return p ? { status: 200, body: view(p) } : bad('No such piece.', 404); }

async function create(ws, who, b) {
  const text = nz(b.text), title = nz(b.title).slice(0, 140);
  if (!text || text.length > MAX_TEXT) return bad('Text of up to ' + MAX_TEXT + ' characters is required.');
  if (!title) return bad('A title is required.');
  const type = TYPES.includes(b.type) ? b.type : 'soc';
  const c = await check(ws, text, b.catalog); if (!c) return bad('A valid input catalog is required.');
  const o = b.origin && typeof b.origin === 'object' ? b.origin : {};
  const id = 'p-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex'), now = new Date().toISOString();
  const p = { id, type, campaign: nz(b.campaign).slice(0, 120), channel: nz(b.channel).slice(0, 60), title, text, status: 'draft', createdAt: now, createdBy: who, updatedAt: now,
    origin: { by: o.by === 'ask_robinson' ? 'ask_robinson' : 'person', mode: nz(o.mode).slice(0, 20), promptVersion: nz(o.promptVersion).slice(0, 20), question: nz(o.question).slice(0, 500) },
    cites: (Array.isArray(b.cites) ? b.cites : []).map(x => nz(String(x)).slice(0, 120)).filter(Boolean).slice(0, 40), check: c, review: null };
  await ws.put('pieces', id, p); await log(ws, 'piece-created', who, { id, title, origin: p.origin.by, failed: failed(c).length }); return { status: 200, body: view(p) };
}

async function edit(ws, who, id, b) {
  const p = await ws.get('pieces', id); if (!p) return bad('No such piece.', 404);
  const text = b.text == null ? p.text : nz(b.text), title = b.title == null ? p.title : nz(b.title).slice(0, 140);
  if (!text || text.length > MAX_TEXT || !title) return bad('A title and text of up to ' + MAX_TEXT + ' characters are required.');
  const c = await check(ws, text, b.catalog); if (!c) return bad('A valid input catalog is required.');
  const changed = text !== p.text || title !== p.title; const was = p.status;
  Object.assign(p, { text, title, campaign: b.campaign == null ? p.campaign : nz(b.campaign).slice(0, 120), channel: b.channel == null ? p.channel : nz(b.channel).slice(0, 60), updatedAt: new Date().toISOString(), check: c });
  if (changed) { p.status = 'draft'; p.review = null; delete p.approvedBy; delete p.approvedAt; delete p.approvedHash; delete p.acknowledged; }
  await ws.put('pieces', id, p); await log(ws, 'piece-edited', who, { id, was, now: p.status, failed: failed(c).length }); return { status: 200, body: view(p) };
}

async function submit(ws, who, id, b) {
  const p = await ws.get('pieces', id); if (!p) return bad('No such piece.', 404);
  if (!['draft', 'changes_requested'].includes(p.status)) return bad('Only a draft or a piece with changes requested can go to review.', 409);
  const c = await check(ws, p.text, b.catalog); if (!c) return bad('A valid input catalog is required.');
  p.check = c; const f = failed(c), reason = nz(b.acknowledge);
  if (f.length && reason.length < 3) { await ws.put('pieces', id, p); return bad('A rule failed. Fix the text, or type a reason (3 or more characters) to send it to review anyway.', 409, { check: c, failed: f.map(r => r.rule) }); }
  p.status = 'in_review'; p.review = null; p.submittedBy = who; p.submittedAt = new Date().toISOString(); p.acknowledged = f.length ? { reason, rules: f.map(r => r.rule), by: who, at: p.submittedAt } : null;
  await ws.put('pieces', id, p); await log(ws, 'piece-submitted', who, { id, failed: f.length, acknowledged: p.acknowledged ? reason : null }); return { status: 200, body: view(p) };
}

async function review(ws, who, id, b) {
  const p = await ws.get('pieces', id); if (!p) return bad('No such piece.', 404);
  if (p.status !== 'in_review') return bad('Only a piece in review can be approved or sent back.', 409);
  const note = nz(b.note).slice(0, 600), at = new Date().toISOString();
  if (b.decision === 'changes') {
    if (note.length < 3) return bad('A note saying what to change is required.');
    p.status = 'changes_requested'; p.review = { decision: 'changes', by: who, at, note };
    await ws.put('pieces', id, p); await log(ws, 'piece-changes-requested', who, { id, note }); return { status: 200, body: view(p) };
  }
  if (b.decision !== 'approve') return bad('Decision must be approve or changes.');
  const c = await check(ws, p.text, b.catalog); if (!c) return bad('A valid input catalog is required.');
  if (c.textHash !== hash(p.text)) return bad('The text changed after it was checked.', 409);
  const f = failed(c); if (f.length && !p.acknowledged) return bad('A rule now fails and no reason was recorded. Send it back to draft.', 409, { check: c, failed: f.map(r => r.rule) });
  p.check = c; p.status = 'approved'; p.review = { decision: 'approve', by: who, at, note }; p.approvedBy = who; p.approvedAt = at; p.approvedHash = c.textHash;
  await ws.put('pieces', id, p); await log(ws, 'piece-approved', who, { id, failed: f.length }); return { status: 200, body: view(p) };
}

async function exportPiece(ws, who, id) {
  const p = await ws.get('pieces', id); if (!p) return bad('No such piece.', 404);
  if (p.status !== 'approved' || hash(p.text) !== p.approvedHash) return bad('Only an approved piece can be exported.', 409);
  p.exportedAt = new Date().toISOString(); p.exportedBy = who; await ws.put('pieces', id, p); await log(ws, 'piece-exported', who, { id });
  return { status: 200, body: { id, title: p.title, type: p.type, channel: p.channel, text: p.text, approvedBy: p.approvedBy, approvedAt: p.approvedAt, cites: p.cites, check: p.check.summary } };
}

async function handle(ws, who, method, parts, b) { // parts: path after /pieces
  const id = parts[0] && decodeURIComponent(parts[0]), act = parts[1];
  if (!id) return method === 'GET' ? list(ws) : method === 'POST' ? create(ws, who, b) : bad('method not allowed', 405);
  if (!act) return method === 'GET' ? get(ws, id) : method === 'PUT' ? edit(ws, who, id, b) : bad('method not allowed', 405);
  if (method === 'POST' && act === 'submit') return submit(ws, who, id, b);
  if (method === 'POST' && act === 'review') return review(ws, who, id, b);
  if (method === 'GET' && act === 'export') return exportPiece(ws, who, id);
  return bad('not found', 404);
}
module.exports = { handle, TYPES };
