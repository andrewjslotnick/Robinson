'use strict';
// "Draft a brief" from Ask Robinson. The model proposes a brief; the server keeps only what can be checked and saves it as a draft.
// A person reads it, edits it and decides whether it goes to review. Nothing here sends a brief for review or approves one.
// What the server enforces, whatever the model said: cited tags must be approved today, the status is draft, there are no internal inputs,
// and anything the model assumed, left open or got wrong is written into draftNotes so the person sees it next to the draft.
const fs = require('fs'), path = require('path');
const { approvedMap, brandRules, offeringNames } = require('./exports');
const { logged } = require('./llm');
const { extractJson } = require('./ask');
const briefs = require('./briefs');
const BF = require('../public/brief_fields');

const VERSION = 'brief_draft_v3';
const SYSTEM = fs.readFileSync(path.join(__dirname, '../prompts/brief_draft_prompt.md'), 'utf8').split(/^---$/m)[1].trim().replace('{{FIELDS}}', BF.guide());
const MAX_CONTEXT = Number(process.env.ROBINSON_BRIEF_MAX_CONTEXT) || 90000, MAX_TOKENS = Number(process.env.ROBINSON_BRIEF_MAX_TOKENS) || 6000;
const nz = s => (s == null ? '' : String(s)).trim();
const bad = (error, status = 400) => ({ status, body: { error } });
const lines = (v, n, len) => (Array.isArray(v) ? v : []).map(x => nz(x).slice(0, len)).filter(Boolean).slice(0, n);
const history = h => (Array.isArray(h) ? h : []).slice(-8).filter(m => m && typeof m.text === 'string' && (m.role === 'u' || m.role === 'a'))
  .map(m => (m.role === 'u' ? 'Person: ' : 'Robinson: ') + m.text.slice(0, 1500));

async function draft(ws, who, b, opts) {
  const request = nz(b && b.request);
  if (!request || request.length > 2000) return bad('Describe what the brief is for, in up to 2000 characters.');
  const answer = nz(b.answer).slice(0, 6000), hist = history(b.history);
  const map = await approvedMap(ws); if (!map.size) return bad('Nothing is approved yet, so there is nothing to build a brief on.', 409);

  const offers = {}, live = new Set(); for (const o of await ws.rows('offerings')) if (o && o.id && nz(o.name)) { offers['p.' + o.id] = nz(o.name); if (!o.retired) live.add('p.' + o.id); }
  let size = 0, omitted = 0; const ents = [];
  for (const e of map.values()) {
    const line = e.tag + ' | ' + (e.input ? BF.labelFor(e, offers) : '') + ' | ' + (e.name ? e.name + ': ' : '') + e.wording.replace(/\s*\n\s*/g, ' / ').slice(0, 700);
    if (size + line.length > MAX_CONTEXT) { omitted++; continue; } size += line.length + 1; ents.push(line);
  }
  const meta = (await ws.get('meta', 'client')) || {}, off = await offeringNames(ws);
  const system = SYSTEM.replace(/\{\{CLIENT\}\}/g, nz(meta.name) || 'a client');
  const user = ['APPROVED ENTRIES (tag | input | entry)', '', ents.join('\n'), '', 'CURRENT OFFERINGS', '', off.current.join('\n') || '(none listed)', '',
    hist.length ? 'CONVERSATION SO FAR\n' + hist.join('\n') + '\n' : '', answer ? 'ROBINSON\'S LAST ANSWER (may contain outside ideas, which are not facts)\n' + answer + '\n' : '', 'PERSON\'S REQUEST: ' + request].join('\n');

  let raw;
  try { raw = await logged(ws, opts.llm, 'brief_draft', VERSION, { system, user, maxTokens: MAX_TOKENS, meta: { by: who } }); }
  catch (e) { return bad('The model call failed. No brief was saved. Try again.', 502); }
  const j = extractJson(raw);
  if (!j || typeof j !== 'object') return bad('The model did not return a brief in the expected format. No brief was saved. Try again.', 502);

  const dropped = [], assumptions = lines(j.assumptions, 8, 300), open = lines(j.open, 8, 300);
  // The product the model chose: an exact current offering name, or company-wide. Anything else leaves it for a person to choose.
  const wantName = nz(j.offering).toLowerCase(); let offering = null;
  const typeKey = briefs.TYPES[j.type] ? j.type : 'product_launch';
  if (wantName === 'company' || wantName === 'company-wide') { if (typeKey === 'product_launch') assumptions.push('A product launch is about one product, and the draft named none, so choose the product being launched.'); else offering = { id: 'company', name: 'Company-wide' }; }
  else if (wantName) { const hit = Object.keys(offers).find(id => offers[id].toLowerCase() === wantName && live.has(id)); if (hit) offering = { id: hit, name: offers[hit] }; else assumptions.push('The product named in the draft (' + nz(j.offering).slice(0, 80) + ') is not one of the current offerings, so none is chosen.'); }
  const scope = { offering: offering ? offering.id : '', offers, type: typeKey };
  const keep = (list, field, key) => [...new Set((Array.isArray(list) ? list : []).map(nz).filter(Boolean))].filter(t => {
    const e = map.get(t); if (!e) { dropped.push({ field, tag: t, why: 'not_approved' }); return false; }
    if (!BF.allows(key, e, scope)) { dropped.push({ field, tag: t, why: 'wrong_section', part: BF.fits(key, e.input, typeKey) ? 'about ' + (offers[BF.ownerOf(e, offers)] || 'another product') + ', not this brief\'s product' : BF.labelFor(e, offers) }); return false; }
    return true; });
  const type = briefs.TYPES[j.type] ? j.type : (assumptions.push('The type of brief was not clear, so it is set to Product launch. Change it if that is wrong.'), 'product_launch');
  const c = j.cta && typeof j.cta === 'object' ? j.cta : {}, pk = c.pointsTo && typeof c.pointsTo === 'object' ? c.pointsTo : null;
  let pointsTo = null;
  if (pk && nz(pk.value)) {
    if (pk.kind === 'entry') { const t = nz(pk.value), e = map.get(t);
      if (!e) dropped.push({ field: 'call to action target', tag: t, why: 'not_approved' });
      else if (!BF.fits('cta', e.input)) dropped.push({ field: 'call to action target', tag: t, why: 'wrong_section', part: BF.label(e.input, offers) });
      else pointsTo = { kind: 'entry', value: t }; }
    else if (pk.kind === 'link') pointsTo = { kind: 'link', value: nz(pk.value) };
  }
  const a = j.audience && typeof j.audience === 'object' ? j.audience : {}, event = nz(a.event).slice(0, 400);
  if (event) assumptions.push('The compelling event came from the conversation, not the harness: ' + event);
  const anchor = j.anchor && typeof j.anchor === 'object' && nz(j.anchor.title) ? { title: nz(j.anchor.title), kind: nz(j.anchor.kind) } : null;
  if (anchor) assumptions.push('The anchor asset came from the conversation, not the harness: ' + anchor.title);
  const assets = (Array.isArray(j.assets) ? j.assets : []).filter(x => x && typeof x === 'object' && nz(x.title)).slice(0, 8)
    .map(x => ({ kind: briefs.KINDS[x.kind] ? x.kind : 'other', title: nz(x.title), visibility: briefs.VIS[x.visibility] ? x.visibility : briefs.INTERNAL_KINDS.includes(x.kind) ? 'internal' : 'public', done: nz(x.done) }));
  const request1 = request.slice(0, 200), title = nz(j.title).slice(0, 140) || 'Brief: ' + request1.slice(0, 80);
  const km = keep(j.keyMessages, 'key messages', 'keyMessages'), pr = keep(j.proof, 'proof', 'proof'), pj = j.proposition && typeof j.proposition === 'object' ? j.proposition : {}, ptag = nz(pj.reasonToBelieve);
  const proposition = { text: nz(pj.text).slice(0, 300), reasonToBelieve: km.concat(pr).includes(ptag) ? ptag : null };
  const value = { title, type, offering, objective: nz(j.objective), proposition, keyMessages: km, proof: pr, cta: { action: nz(c.action), pointsTo },
    doNot: nz(j.doNot), audience: { who: keep(a.who, 'audience', 'audience'), event }, anchor, assets, linked: [], internalInputs: [] };

  // The model may not use a word the client bans. It is reported, not rewritten: a person decides what to do about it.
  const rules = await brandRules(ws), where = { title: value.title, objective: value.objective, 'call to action': value.cta.action, 'when it is timely': event };
  assets.forEach(x => { where['asset "' + x.title + '"'] = x.title + ' ' + x.done; });
  const ruleHits = [];
  for (const w of rules.never) { const re = new RegExp('(^|[^a-z0-9])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-z0-9])', 'i');
    for (const k of Object.keys(where)) if (re.test(where[k])) ruleHits.push({ word: w, where: k }); }

  const made = await briefs.create(ws, who, value, { action: 'drafted by Robinson from Ask Robinson', note: request1 });
  if (made.status !== 200) return bad('The draft could not be saved: ' + made.body.error, 502);
  const need = briefs.missing(made.body, map).map(m => 'Add ' + m + ' before it can go to review.');
  const notes = { request: request1, promptVersion: VERSION, assumptions, open: open.concat(need.filter(n => !open.includes(n))), dropped, rules: ruleHits, partial: omitted ? omitted + ' approved entries were left out of what the model saw because of size.' : null };
  const rec = await ws.get('briefs', made.body.id); rec.draftNotes = notes; await ws.put('briefs', made.body.id, rec);
  return { status: 200, body: { brief: Object.assign({}, made.body, { draftNotes: notes }), notes } };
}
module.exports = { draft, VERSION };
