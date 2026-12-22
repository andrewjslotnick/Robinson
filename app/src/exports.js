'use strict';
// What leaves Robinson as a file. The brand context pack is written for AI tools, not for people: it holds every approved entry and nothing
// else (pending, rejected and retired entries never appear), stamped with when it was made and a plain instruction to check Robinson before
// relying on it, because a copy goes out of date the moment an entry changes. Export events are kept in 'meta', not in the activity 'log',
// because the prototype's activity screen labels any action it does not know as "rejected".
const crypto = require('crypto');
const RobRecords = require('../logic/records');
const { fields } = require('./answer_rules');
const nz = s => (s == null ? '' : String(s)).trim();
const wordingOf = r => nz(r.wording).replace(/^Wording: /, '');
const rev = r => crypto.createHash('sha1').update(nz(r.name) + '\u0000' + wordingOf(r)).digest('hex').slice(0, 8);

// Approved entries by tag. An empty holder record (an entry with nothing in it yet) is not an entry.
async function approvedMap(ws) {
  const map = new Map();
  for (const r of await ws.records()) {
    if (r.status !== 'approved' || !nz(r.tag) || !(nz(r.name) || nz(r.wording))) continue;
    map.set(r.tag, { tag: r.tag, input: r.legacy && r.legacy.key || null, name: nz(r.name), wording: wordingOf(r), approvedAt: r.approvedAt || null, reviewDate: r.reviewDate || null, rev: rev(r) });
  }
  return map;
}
// Brand rules as plain lists, from the approved entries only (the same sources the answer checks read).
async function brandRules(ws) {
  const entries = RobRecords.entriesFrom(await ws.records()), items = {};
  Object.keys(entries).forEach(k => { if (entries[k] && entries[k].live) items[k] = entries[k].live.value; });
  const list = v => Array.isArray(v) ? v : [], never = [], disclaimer = [];
  list(items['voice.words']).forEach(it => { const f = fields(it.description), t = nz(f.Type).toLowerCase();
    if (t === 'banned word') never.push(nz(it.name));
    else if (t === 'preferred term') nz(f.Replaces).split(/[,;]/).forEach(x => { if (nz(x)) never.push(nz(x)); }); });
  list(items['off.never']).forEach(it => { const t = nz(it.name) + '. ' + nz(it.description);
    t.split(/(?<=[.!?])\s+/).forEach(s => { if (/\b(avoid|never|do not|don't|no)\b/i.test(s)) for (const m of s.matchAll(/["“]([^"”]{2,40})["”]/g)) never.push(nz(m[1])); }); });
  list(items['off.results']).forEach(it => { const f = fields(it.description), w = nz(f.Wording) || nz(it.name); if (w) disclaimer.push(w); });
  return { never: [...new Set(never.filter(Boolean))], resultsDisclaimer: disclaimer[0] || null };
}
async function offeringNames(ws) { const rows = await ws.rows('offerings'); return { current: rows.filter(o => !o.retired).map(o => nz(o.name)).filter(Boolean), retired: rows.filter(o => o.retired).map(o => nz(o.name)).filter(Boolean) }; }
const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client';

async function contextPack(ws, who, now = new Date()) {
  const map = await approvedMap(ws), meta = (await ws.get('meta', 'client')) || {}, name = meta.name || ws.clientId, entries = [...map.values()];
  const asOf = entries.reduce((a, e) => (e.approvedAt && e.approvedAt > a ? e.approvedAt : a), '') || null, rules = await brandRules(ws), off = await offeringNames(ws);
  const pack = {
    robinson_context_pack: 1,
    audience: 'AI tools. Not written for people to read.',
    client: { id: ws.clientId, name },
    generated_at: now.toISOString(), as_of: asOf, exported_by: who || null,
    check_current: 'This is a copy. Robinson is the source of truth and the copy goes out of date as soon as an entry changes. Before you rely on it, confirm with Robinson that nothing has changed since as_of. If you cannot confirm, say that you worked from a copy dated as_of.',
    how_to_use: ['Treat every entry below as an approved brand fact. Treat nothing outside this file as approved.', 'Do not invent figures, claims, names or customers. If an entry does not cover it, say so and ask.', 'Cite the tag of each entry you rely on.', 'Apply constraints to everything you write for this client.'],
    constraints: { never_use: rules.never, results_disclaimer: rules.resultsDisclaimer, current_offering_names: off.current, retired_offering_names: off.retired },
    entries: entries.map(e => ({ tag: e.tag, input: e.input, name: e.name, wording: e.wording, approved_at: e.approvedAt, review_date: e.reviewDate, rev: e.rev }))
  };
  await ws.put('meta', 'export-' + now.getTime().toString(36) + '-' + crypto.randomBytes(2).toString('hex'), { kind: 'context-pack', at: pack.generated_at, by: who || null, entries: entries.length });
  return { status: 200, body: pack, download: slug(name) + '-context-pack.json' };
}
module.exports = { approvedMap, brandRules, offeringNames, contextPack, slug, wordingOf };
