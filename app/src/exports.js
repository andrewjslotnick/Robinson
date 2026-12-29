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
// Quoted phrases in a sentence that says to avoid them. Not to say entries often hold the exact wording to avoid only inside the reason, so each entry carries them as avoid_phrases.
function phrasesIn(text) { const out = []; String(text || '').split(/(?<=[.!?])\s+/).forEach(s => { if (/\b(avoid|never|do not|don't|no)\b/i.test(s)) for (const m of s.matchAll(/["“]([^"”]{2,40})["”]/g)) out.push(nz(m[1])); }); return out.filter(Boolean); }
const uniqueText = list => { const seen = new Set(); return list.filter(x => { const k = String(x).trim().toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; }); };
async function brandRules(ws) {
  const entries = RobRecords.entriesFrom(await ws.records()), items = {};
  Object.keys(entries).forEach(k => { if (entries[k] && entries[k].live) items[k] = entries[k].live.value; });
  const list = v => Array.isArray(v) ? v : [], never = [], disclaimer = [];
  list(items['voice.words']).forEach(it => { const f = fields(it.description), t = nz(f.Type).toLowerCase();
    if (t === 'banned word') never.push(nz(it.name));
    else if (t === 'preferred term') nz(f.Replaces).split(/[,;]/).forEach(x => { if (nz(x)) never.push(nz(x)); }); });
  list(items['off.never']).forEach(it => phrasesIn(nz(it.name) + '. ' + nz(it.description)).forEach(p => never.push(p)));
  list(items['off.results']).forEach(it => { const f = fields(it.description), w = nz(f.Wording) || nz(it.name); if (w) disclaimer.push(w); });
  return { never: uniqueText(never), resultsDisclaimer: disclaimer[0] || null };
}
// The approved voice and compliance entries a writer must follow, each with its entry id and rev so an agent can cite it and Robinson can
// tell when the copy it holds is out of date. Nothing here is guessed from text: an entry is included only because it is approved under the
// input that holds it. brandRules above stays the plain-list view the checks use.
const LOOK_PARTS = { 'look.colors': 'colors', 'look.fonts': 'fonts', 'look.logo': 'logo', 'look.templates': 'templates', 'look.graphics': 'graphics', 'look.icons': 'icons', 'look.imagery': 'imagery', 'look.shapes': 'shapes' };
const VOICE_PARTS = { 'voice.summary': 'Voice summary', 'voice.principles': 'Principles', 'voice.tone': 'Tone by context', 'voice.mechanics': 'Mechanics' };
async function brandGuidance(ws) {
  const g = { voice: [], banned: [], preferred: [], notToSay: [], disclaimer: null, look: {} };
  for (const e of (await approvedMap(ws)).values()) {
    const f = fields(e.wording), at = { entry: e.tag, rev: e.rev };
    if (VOICE_PARTS[e.input]) g.voice.push(Object.assign({ kind: 'approved_fact', section: VOICE_PARTS[e.input], name: e.name || VOICE_PARTS[e.input], wording: e.wording }, at));
    else if (LOOK_PARTS[e.input]) { const part = LOOK_PARTS[e.input], hex = (/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/i.exec(e.name + ' ' + e.wording) || [])[0];
      (g.look[part] = g.look[part] || []).push(Object.assign({ kind: 'approved_fact', name: e.name, wording: e.wording }, hex ? { hex: hex.toUpperCase() } : {}, at)); }
    else if (e.input === 'voice.words') { const t = nz(f.Type).toLowerCase();
      if (t === 'banned word') g.banned.push(Object.assign({ kind: 'approved_fact', word: e.name }, at));
      else if (t === 'preferred term') { const instead = nz(f.Replaces).split(/[,;]/).map(nz).filter(Boolean); g.preferred.push(Object.assign({ kind: 'approved_fact', use: e.name }, instead.length ? { instead_of: instead } : {}, at)); } }
    else if (e.input === 'off.never') { const ph = uniqueText(phrasesIn(nz(e.name) + '. ' + nz(e.wording))); g.notToSay.push(Object.assign({ kind: 'approved_fact', name: e.name, reason: nz(f.Reason) || e.wording }, ph.length ? { avoid_phrases: ph } : {}, at)); }
    else if (e.input === 'off.results' && !g.disclaimer) g.disclaimer = nz(f.Wording) || e.name;
  }
  g.banned = g.banned.filter((x, i, all) => all.findIndex(y => String(y.word).trim().toLowerCase() === String(x.word).trim().toLowerCase()) === i);
  return g;
}
const guidanceCount = g => g.voice.length + g.banned.length + g.preferred.length + g.notToSay.length;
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
module.exports = { approvedMap, brandRules, brandGuidance, guidanceCount, offeringNames, contextPack, slug, wordingOf };
