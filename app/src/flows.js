'use strict';
// Entry lifecycle. The integrity check runs at three triggers; the model never edits or approves.
// A flagged or unchecked result blocks the action until a person acknowledges it with a reason, which is logged.
const S = require('../logic/schema.js');
const integrity = require('./integrity');

const log = (ws, action, who, extra) => ws.put('log', 'l-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7), Object.assign({ action, at: new Date().toISOString(), by: who }, extra));
// Seeded rows are stored under the bare tag ('comp1'), rows created here under the full tag ('#comp1'). Find either, and write back to the same id.
async function find(ws, tag) {
  for (const id of [tag, String(tag).replace(/^#/, '')]) { const r = await ws.get('records', id); if (r) return { id, r }; }
  throw new Error('no such record');
}
const gate = (r, ack) => (r.status === 'clear' || (ack && String(ack).trim().length >= 3)) ? null : { blocked: true, check: r };

// Trigger 1: submit for approval. Creates a pending record only if the check is clear or acknowledged.
async function submit(ws, who, b, opts) {
  if (!b.type || !S.parseTag('#' + b.type + '1')) throw new Error('unknown type');
  if (!b.wording || !b.input || !b.sourceDate) throw new Error('input, wording and sourceDate are required');
  const r = await integrity.check(ws, { id: b.id, input: b.input, text: b.wording, sourceDate: b.sourceDate }, Object.assign({ trigger: 'submit_for_approval' }, opts));
  const g = gate(r, b.acknowledge); if (g) return g;
  const tag = S.nextTag(b.type, await ws.records());
  await ws.put('records', tag, { tag, type: b.type, name: b.name || '', wording: b.wording, status: 'pending', rev: 1, scope: S.scopeOf('company'), legacy: { key: b.input },
    sourceDate: b.sourceDate, period: b.period || '', proposedBy: who, proposedAt: new Date().toISOString(), reviewDate: b.reviewDate || '', integrity: { status: r.status, acknowledged: b.acknowledge || null, reasons: r.reasons } });
  await log(ws, 'proposed', who, { tag, check: r.status, acknowledged: b.acknowledge || null });
  return { tag, check: r };
}
// Approval is a person's action. It does not call the model.
async function approve(ws, who, tag) {
  const { id, r } = await find(ws, tag); if (r.status !== 'pending') throw new Error('only pending records can be approved');
  r.status = 'approved'; r.approvedAt = new Date().toISOString(); r.approvedBy = who; await ws.put('records', id, r); await log(ws, 'approved', who, { tag }); return r;
}
async function reject(ws, who, tag, reason) {
  const { id, r } = await find(ws, tag); r.status = 'rejected'; r.rejectReason = reason || ''; await ws.put('records', id, r); await log(ws, 'rejected', who, { tag }); return r;
}
// Trigger 2: retire. Restated-fact case: other live entries that repeat the retiring wording would keep stating it.
async function retire(ws, who, tag, b, opts) {
  const { id, r } = await find(ws, tag);
  const res = await integrity.check(ws, { id: 'retire-' + tag, input: r.legacy && r.legacy.key, text: String(r.wording).replace(/^Wording: /, ''), sourceDate: (r.sourceDate || r.approvedAt || '').slice(0, 10) || new Date().toISOString().slice(0, 10), self: tag },
    Object.assign({ trigger: 'retire' }, opts));
  const g = gate(res, b.acknowledge); if (g) return g;
  r.status = 'retired'; r.retiredAt = new Date().toISOString(); r.retiredBy = who; await ws.put('records', id, r);
  await log(ws, 'retired', who, { tag, check: res.status, acknowledged: b.acknowledge || null }); return { tag, check: res };
}
// Trigger 3: source upload. Checks each paragraph of the source text (capped) against the harness; nothing is stored as a record.
async function sourceCheck(ws, who, b, opts) {
  if (!b.name || !b.text || !b.sourceDate) throw new Error('name, text and sourceDate are required');
  const MAX = 25, paras = String(b.text).split(/\n\s*\n/).map(s => s.trim()).filter(s => s.split(/\s+/).length >= 6).slice(0, MAX);
  const findings = [];
  for (const p of paras) {
    const r = await integrity.check(ws, { id: 'src-' + findings.length, input: null, text: p, sourceDate: b.sourceDate }, Object.assign({ trigger: 'source_upload' }, opts));
    if (r.status !== 'clear') findings.push({ text: p.slice(0, 300), check: r });
  }
  const id = 's' + Date.now().toString(36);
  await ws.put('sources', id, { name: b.name, addedAt: new Date().toISOString(), chars: String(b.text).length, sourceDate: b.sourceDate, checked: paras.length, flagged: findings.length, type: b.type || '' });
  await log(ws, 'source-checked', who, { id, checked: paras.length, flagged: findings.length });
  return { id, checked: paras.length, truncated: String(b.text).split(/\n\s*\n/).filter(s => s.split(/\s+/).length >= 6).length > MAX, findings };
}
module.exports = { submit, approve, reject, retire, sourceCheck };
