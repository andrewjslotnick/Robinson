'use strict';
// Generic per-client document store for the hosted v4 prototype, with the integrity check at its write points.
// The prototype saves whole entries; its own records layer turns each save into record writes. Those writes arrive here, so the gate
// sits on PUT records: a new or changed pending proposal (submit_for_approval) and an approved record turning retired (retire).
// A flagged or unchecked result answers 409 until a person sends a reason, which is logged. Approving never calls the model.
const integrity = require('./integrity');
const RobRecords = require('../logic/records');
const { COLLECTIONS } = require('./db');
const COLS = COLLECTIONS.filter(c => c !== 'pieces' && c !== 'briefs'); // these two have their own API with approval gates; the generic store must not write them
const ID_RE = /^[A-Za-z0-9._-]{1,80}$/;
const nz = s => (s == null ? '' : String(s)).trim();

// What a record says, for the model: its name and its wording. Many entries carry the claim in the name (a hashtag, a value, a differentiator)
// and only the explanation in the wording, so checking the wording alone leaves out the thing being named.
const said = r => { const n = nz(r.name), w = nz(r.wording).replace(/^Wording: /, ''); return n && w ? n + '. ' + w : (n || w); };
function proposals(prev, next) { // the texts this write puts forward for a decision
  const out = [], pend = r => (r && r.legacy && r.legacy.pend && r.legacy.pend.state === 'change') ? r.legacy.pend.item : null;
  const np = pend(next), pp = pend(prev);
  if (next.status === 'pending' && nz(next.wording || next.name) && (!prev || prev.status !== 'pending' || prev.wording !== next.wording || prev.name !== next.name)) out.push({ trigger: 'submit_for_approval', text: said(next) });
  if (np && nz(np.wording || np.name) && (!pp || pp.wording !== np.wording || pp.name !== np.name)) out.push({ trigger: 'submit_for_approval', text: said(np) });
  if (prev && prev.status === 'approved' && next.status === 'retired' && nz(prev.wording || prev.name)) out.push({ trigger: 'retire', text: said(prev) });
  return out;
}
async function gate(ws, who, id, next, ack, opts) {
  const prev = await ws.get('records', id), props = proposals(prev, next);
  if (!props.length) return { ok: true, props: [] };
  const key = next.legacy && next.legacy.key, date = nz(next.sourceDate) || nz(next.approvedAt).slice(0, 10) || new Date().toISOString().slice(0, 10);
  const checks = [];
  for (const p of props) {
    const r = await integrity.check(ws, { id: next.tag + ':' + p.trigger, input: key, text: p.text, sourceDate: date, self: next.tag }, { trigger: p.trigger, llm: opts.llm });
    checks.push({ trigger: p.trigger, tag: next.tag, input: key, text: p.text, check: r });
  }
  const bad = checks.filter(c => c.check.status !== 'clear');
  if (bad.length && !(ack && String(ack).trim().length >= 3)) return { ok: false, checks: bad };
  // A flagged check that went ahead keeps the person's reason with the entry, so the review card can show why it was saved. A clean check clears an older one.
  if (next.legacy && next.legacy.pendMeta && props.some(p => p.trigger === 'submit_for_approval')) {
    if (checks.some(c => c.trigger === 'submit_for_approval' && c.check.status !== 'clear')) next.legacy.pendMeta.checkReason = String(ack).trim(); else delete next.legacy.pendMeta.checkReason;
  }
  for (const c of checks) await ws.put('log', 'l-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    { action: 'integrity-checked', at: new Date().toISOString(), by: who, tag: next.tag, key, trigger: c.trigger, check: c.check.status, acknowledged: c.check.status === 'clear' ? null : String(ack).trim() });
  return { ok: true, props, checks };
}
// The prototype saves to 'entries' (its old shape) whenever a client has no records yet, and only switches to writing 'records' once one exists.
// That first save would skip the gate, so an entries write is turned into the record writes the prototype's own records layer would make
// (same reconcileEntry), and each changed record goes through the gate. The entry itself is not stored: records are the stored truth.
async function entryToRecords(ws, who, key, entry, ack, opts) {
  const existing = await ws.all('records'), res = RobRecords.reconcileEntry(key, entry, existing, {}, new Date().toISOString());
  const ready = [], blocked = [], checked = [];
  for (const r of res.changed) {
    const id = String(r.tag).replace(/^#/, ''), g = await gate(ws, who, id, r, ack, opts);
    if (!g.ok) blocked.push(...g.checks); else { ready.push([id, r]); (g.checks || []).forEach(c => checked.push(c)); }
  }
  if (blocked.length) return { status: 409, body: { blocked: true, checks: blocked } }; // nothing is written unless every record passes
  for (const [id, r] of ready) await ws.put('records', id, r);
  return { status: 200, body: checked.length ? { ok: true, checked: checked.map(c => ({ trigger: c.trigger, tag: c.tag, input: c.input, status: c.check.status, compared: c.check.shortlist.length, model: c.check.model ? c.check.model.verdict : null })) } : { ok: true } };
}
// The prototype saves a list entry as one record write per item. Sent one by one, a held item leaves its clean neighbours saved while the
// person sees "not saved". PUT records/_batch takes them together: every record is checked, and nothing is written unless all of them pass.
async function recordsBatch(ws, who, items, ack, opts) {
  if (!Array.isArray(items) || !items.length || items.length > 100) return { status: 400, body: { error: 'items: 1 to 100 records required' } };
  const ready = [], blocked = [], checked = [], seen = new Set();
  for (const it of items) {
    const id = it && it.id, data = it && it.data;
    if (!id || !ID_RE.test(id) || id === '_batch' || seen.has(id)) return { status: 400, body: { error: 'bad or repeated record id' } };
    if (!data || typeof data !== 'object' || Array.isArray(data) || !nz(data.tag)) return { status: 400, body: { error: 'every record needs data with a tag' } };
    seen.add(id);
    const g = await gate(ws, who, id, data, ack, opts);
    if (!g.ok) blocked.push(...g.checks); else { ready.push([id, data]); (g.checks || []).forEach(c => checked.push(c)); }
  }
  if (blocked.length) return { status: 409, body: { blocked: true, checks: blocked } };
  for (const [id, data] of ready) await ws.put('records', id, data);
  return { status: 200, body: checked.length ? { ok: true, checked: checked.map(c => ({ trigger: c.trigger, tag: c.tag, input: c.input, status: c.check.status, compared: c.check.shortlist.length, model: c.check.model ? c.check.model.verdict : null })) } : { ok: true } };
}
// Returns {status, body}. method: GET | PUT | DELETE.
async function handle(ws, who, method, col, rid, body, opts) {
  if (!COLS.includes(col)) return { status: 404, body: { error: 'unknown collection' } };
  if (method === 'GET' && !rid) return { status: 200, body: await ws.docs(col) };
  if (!rid || !ID_RE.test(rid)) return { status: 400, body: { error: 'bad id' } };
  if (method === 'PUT' && col === 'records' && rid === '_batch') return recordsBatch(ws, who, body && body.items, body && body.acknowledge, opts);
  if (method === 'PUT') {
    const data = body && body.data; if (!data || typeof data !== 'object' || Array.isArray(data)) return { status: 400, body: { error: 'data object required' } };
    if (col === 'entries') return entryToRecords(ws, who, rid, data, body.acknowledge, opts);
    let g0 = {};
    if (col === 'records') {
      if (!nz(data.tag)) return { status: 400, body: { error: 'record needs a tag' } };
      g0 = await gate(ws, who, rid, data, body.acknowledge, opts);
      const g = g0; if (!g.ok) return { status: 409, body: { blocked: true, checks: g.checks } };
    }
    let checked; if (col === 'records' && g0.checks && g0.checks.length) checked = g0.checks.map(c => ({ trigger: c.trigger, tag: c.tag, input: c.input, status: c.check.status, compared: c.check.shortlist.length, model: c.check.model ? c.check.model.verdict : null }));
    await ws.put(col, rid, data); return { status: 200, body: checked ? { ok: true, checked } : { ok: true } };
  }
  if (method === 'DELETE') { await ws.del(col, rid); return { status: 200, body: { ok: true } }; }
  return { status: 405, body: { error: 'method not allowed' } };
}
module.exports = { handle, proposals };
