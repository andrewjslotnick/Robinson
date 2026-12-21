'use strict';
// Integrity check. Code check first (with the same-input fix), then the model check on a shortlist.
// The model only advises. It never edits, approves or retires anything.
const fs = require('fs'), path = require('path');
const RC = require('../logic/check.js');
const SL = require('./shortlist');
const { logged } = require('./llm');

const TRIGGERS = ['submit_for_approval', 'retire', 'source_upload'];
const VERDICTS = ['same_fact', 'contradicts', 'supersedes', 'wrong_field', 'none'];
const PROMPT_VERSION = 'semantic_check_v2';
const PROMPT_FILE = fs.readFileSync(path.join(__dirname, '../prompts/semantic_check_prompt.md'), 'utf8');
const SYSTEM = PROMPT_FILE.split(/^---$/m)[1].trim();

function parseVerdict(raw, id) {
  const m = String(raw).match(/\{[\s\S]*\}/); if (!m) throw new Error('model returned no JSON');
  const j = JSON.parse(m[0]);
  if (!VERDICTS.includes(j.verdict)) throw new Error('bad verdict ' + j.verdict);
  return { id: j.id || id, verdict: j.verdict, against: Array.isArray(j.against) ? j.against : [], quote_new: j.quote_new || '', quote_stored: j.quote_stored || '',
    confidence: j.confidence || 'low', reason: j.reason || '' };
}
function modelUserMessage(entry, list) {
  return JSON.stringify({ proposed: { id: entry.id, input: entry.input, source_date: entry.sourceDate, text: entry.text }, shortlist: list }, null, 1);
}

const BUILT_FOR = /(^|\.)builtfor$/;
function builtForRule(entry, records) {
  if (!BUILT_FOR.test(String(entry.input || ''))) return null;
  const icp = records.filter(r => r.legacy && r.legacy.key === 'audience.icp' && r.status === 'approved' && r.name);
  const names = new Map(icp.map(r => [String(r.name).trim().toLowerCase(), r.tag]));
  const picked = String(entry.text || '').split(/\n|;/).map(x => x.trim()).filter(Boolean);
  const unknown = picked.filter(x => !names.has(x.toLowerCase()));
  /* The ideal customer and its buying roles describe one audience, so a restatement may name either. */
  const roles = records.filter(r => r.legacy && r.legacy.key === 'audience.roles' && r.status === 'approved').map(r => r.tag);
  const tags = new Set(picked.map(x => names.get(x.toLowerCase())).filter(Boolean));
  if (tags.size) roles.forEach(t => tags.add(t));
  return { tags, unknown, allRestate: picked.length > 0 && !unknown.length };
}
/* entry: {id?, input, text, sourceDate (YYYY-MM-DD, required), period?}. opts: {trigger, llm, names, skipModel}
   Returns {trigger, code:[findings], model:verdict|null, modelError, flagged, reasons[], shortlist:[tags]} */
async function check(ws, entry, opts = {}) {
  const trigger = opts.trigger || 'submit_for_approval';
  if (!TRIGGERS.includes(trigger)) throw new Error('unknown trigger ' + trigger);
  if (!entry.sourceDate) throw new Error('sourceDate is required: the model judges dates, so every entry needs one');
  const records = opts.records || await ws.records();
  const idx = opts.codeIndex || RC.index(records);
  const ctx = { key: entry.input, names: opts.names || [], kept: [], sameKeyOk: true, self: entry.self || undefined };
  const code = RC.excludedKey(entry.input) ? [] : RC.check(entry.text, idx, ctx).map(f => ({ kind: f.kind, level: f.level, tag: f.tag, sim: f.sim, text: f.text, stored: f.stored }));
  const out = { trigger, code, model: null, modelError: null, shortlist: [], flagged: false, reasons: [] };
  if (!opts.skipModel && opts.llm) {
    const sl = SL.shortlist(opts.shortIndex || SL.build(records), entry.text, entry.input).filter(h => h.tag !== entry.self);
    out.shortlist = sl.map(h => h.tag);
    try {
      const raw = await logged(ws, opts.llm, trigger, PROMPT_VERSION, { system: SYSTEM, user: modelUserMessage(entry, sl), meta: { id: entry.id } });
      out.model = parseVerdict(raw, entry.id);
    } catch (e) { out.modelError = String(e.message || e); }
  }
  // An offering's 'built for' is a pick from the approved ideal customers, so it is meant to restate one. Restating is allowed; naming
  // something that is not an approved ideal customer is not (that would change the audience from the offering's side).
  const ref = builtForRule(entry, records);
  const waived = f => ref && ref.allRestate && f.kind === 'same' && ref.tags.has(f.tag);
  code.filter(f => !waived(f)).forEach(f => out.reasons.push('code:' + f.kind + ' ' + (f.tag || '')));
  const waivedModel = ref && ref.allRestate && out.model && out.model.verdict === 'same_fact' && out.model.against.length && out.model.against.every(t => ref.tags.has(t));
  if (waivedModel) out.waived = 'built for restates the approved ideal customer or its roles (' + out.model.against.join(', ') + ')';
  else if (out.model && out.model.verdict !== 'none') out.reasons.push('model:' + out.model.verdict + ' ' + out.model.against.join(','));
  if (ref && ref.unknown.length) out.reasons.push('built-for names something that is not an approved ideal customer: ' + ref.unknown.join('; '));
  if (out.modelError) out.reasons.push('model unavailable: ' + out.modelError); // fail closed: cannot be reported as clear
  out.flagged = out.reasons.length > 0;
  out.status = out.modelError ? 'unchecked' : out.flagged ? 'flagged' : 'clear';
  return out;
}
module.exports = { check, parseVerdict, TRIGGERS, PROMPT_VERSION, SYSTEM };
