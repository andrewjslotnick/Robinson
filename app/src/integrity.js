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
  code.forEach(f => out.reasons.push('code:' + f.kind + ' ' + (f.tag || '')));
  if (out.model && out.model.verdict !== 'none') out.reasons.push('model:' + out.model.verdict + ' ' + out.model.against.join(','));
  if (out.modelError) out.reasons.push('model unavailable: ' + out.modelError); // fail closed: cannot be reported as clear
  out.flagged = out.reasons.length > 0;
  out.status = out.modelError ? 'unchecked' : out.flagged ? 'flagged' : 'clear';
  return out;
}
module.exports = { check, parseVerdict, TRIGGERS, PROMPT_VERSION, SYSTEM };
