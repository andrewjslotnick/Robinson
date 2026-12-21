'use strict';
// Generic per-client document store for the hosted v4 prototype, with the integrity check at its write points.
// The prototype saves whole entries; its own records layer turns each save into record writes. Those writes arrive here, so the gate
// sits on PUT records: a new or changed pending proposal (submit_for_approval) and an approved record turning retired (retire).
// A flagged or unchecked result answers 409 until a person sends a reason, which is logged. Approving never calls the model.
const integrity = require('./integrity');
const { COLLECTIONS } = require('./db');
const COLS = COLLECTIONS;
const ID_RE = /^[A-Za-z0-9._-]{1,80}$/;
const nz = s => (s == null ? '' : String(s)).trim();

function proposals(prev, next) { // the texts this write puts forward for a decision
  const out = [], pend = r => (r && r.legacy && r.legacy.pend && r.legacy.pend.state === 'change') ? r.legacy.pend.item : null;
  const np = pend(next), pp = pend(prev);
  if (next.status === 'pending' && nz(next.wording || next.name) && (!prev || prev.status !== 'pending' || prev.wording !== next.wording)) out.push({ trigger: 'submit_for_approval', text: nz(next.wording || next.name) });
  if (np && nz(np.wording || np.name) && (!pp || pp.wording !== np.wording)) out.push({ trigger: 'submit_for_approval', text: nz(np.wording || np.name) });
  if (prev && prev.status === 'approved' && next.status === 'retired' && nz(prev.wording || prev.name)) out.push({ trigger: 'retire', text: nz(prev.wording || prev.name).replace(/^Wording: /, '') });
  return out;
}
async function gate(ws, who, id, next, ack, opts) {
  const prev = await ws.get('records', id), props = proposals(prev, next);
  if (!props.length) return { ok: true, props: [] };
  const key = next.legacy && next.legacy.key, date = nz(next.sourceDate) || nz(next.approvedAt).slice(0, 10) || new Date().toISOString().slice(0, 10);
  const checks = [];
  for (const p of props) {
    const r = await integrity.check(ws, { id: next.tag + ':' + p.trigger, input: key, text: p.text, sourceDate: date, self: next.tag }, { trigger: p.trigger, llm: opts.llm });
    checks.push({ trigger: p.trigger, tag: next.tag, text: p.text, check: r });
  }
  const bad = checks.filter(c => c.check.status !== 'clear');
  if (bad.length && !(ack && String(ack).trim().length >= 3)) return { ok: false, checks: bad };
  for (const c of checks) await ws.put('log', 'l-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    { action: 'integrity-checked', at: new Date().toISOString(), by: who, tag: next.tag, key, trigger: c.trigger, check: c.check.status, acknowledged: c.check.status === 'clear' ? null : String(ack).trim() });
  return { ok: true, props, checks };
}
// Returns {status, body}. method: GET | PUT | DELETE.
async function handle(ws, who, method, col, rid, body, opts) {
  if (!COLS.includes(col)) return { status: 404, body: { error: 'unknown collection' } };
  if (method === 'GET' && !rid) return { status: 200, body: await ws.docs(col) };
  if (!rid || !ID_RE.test(rid)) return { status: 400, body: { error: 'bad id' } };
  if (method === 'PUT') {
    const data = body && body.data; if (!data || typeof data !== 'object' || Array.isArray(data)) return { status: 400, body: { error: 'data object required' } };
    let g0 = {};
    if (col === 'records') {
      if (!nz(data.tag)) return { status: 400, body: { error: 'record needs a tag' } };
      g0 = await gate(ws, who, rid, data, body.acknowledge, opts);
      const g = g0; if (!g.ok) return { status: 409, body: { blocked: true, checks: g.checks } };
    }
    let checked; if (col === 'records' && g0.checks && g0.checks.length) checked = g0.checks.map(c => ({ trigger: c.trigger, tag: c.tag, status: c.check.status, compared: c.check.shortlist.length, model: c.check.model ? c.check.model.verdict : null }));
    await ws.put(col, rid, data); return { status: 200, body: checked ? { ok: true, checked } : { ok: true } };
  }
  if (method === 'DELETE') { await ws.del(col, rid); return { status: 200, body: { ok: true } }; }
  return { status: 405, body: { error: 'method not allowed' } };
}
module.exports = { handle, proposals };
