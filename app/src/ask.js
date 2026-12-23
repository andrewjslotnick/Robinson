'use strict';
// Ask Robinson, harness-only mode. The server builds the model's context from stored records, so the model sees approved entries and
// nothing else: pending text never leaves the database. The browser sends the question, the last few messages and the input catalog
// (names and keys only, no entry text). The answer comes back with the entries it used, whether each one is really approved, and a
// report of the brand rules it was checked against (code checks first, then rules the model judged).
const fs = require('fs'), path = require('path');
const RobRecords = require('../logic/records'), RC = require('../logic/check');
const { logged } = require('./llm');
const { runRules } = require('./answer_rules');

const PROMPT_VERSION = 'ask_v2';
const promptBody = f => fs.readFileSync(path.join(__dirname, '../prompts/' + f), 'utf8').split(/^---$/m)[1].trim();
const SYSTEM = promptBody('ask_robinson_prompt.md'), SYSTEM_OUTSIDE = promptBody('ask_robinson_outside_prompt.md'), OUTSIDE_VERSION = 'ask_o1';
const MODES = ['harness', 'outside'];
const MAX_CONTEXT = Number(process.env.ROBINSON_ASK_MAX_CONTEXT) || 90000;
const MAX_TOKENS = Number(process.env.ROBINSON_ASK_MAX_TOKENS) || 6000;
const KEY_RE = /^[A-Za-z0-9._-]{1,80}$/;
const nz = s => (s == null ? '' : String(s)).trim();
const bad = (error, status = 400) => ({ status, body: { error } });

function cleanCatalog(raw) {
  if (!Array.isArray(raw) || !raw.length || raw.length > 80) return null;
  const out = [], seen = new Set();
  for (const c of raw) {
    if (!c || typeof c.name !== 'string' || !Array.isArray(c.inputs) || c.inputs.length > 80) return null;
    const inputs = [];
    for (const i of c.inputs) {
      if (!i || typeof i.key !== 'string' || !KEY_RE.test(i.key) || typeof i.name !== 'string' || seen.has(i.key)) return null;
      seen.add(i.key);
      inputs.push({ key: i.key, name: i.name.slice(0, 120), kind: i.kind === 'text' ? 'text' : 'list', fields: (Array.isArray(i.fields) ? i.fields : []).map(f => String(f).slice(0, 60)).slice(0, 12) });
    }
    out.push({ name: c.name.slice(0, 120), inputs });
  }
  return out;
}
function valueText(v, kind, records) {
  if (v == null) return '';
  const t = kind === 'text' ? String(v) : (Array.isArray(v) ? v : []).map(x => (x.name || '') + (x.description ? ': ' + String(x.description).replace(/\n/g, ' / ') : '')).join('\n');
  return records.length ? RC.resolve(t, records) : t;
}

// What the model may use: approved entries in full; every other input by name and status only.
function buildHarness(records, catalog) {
  const entries = RobRecords.entriesFrom(records), approved = [], notApproved = [], waiting = [], byKey = {}, items = {}, labelToKey = new Map();
  let size = 0, partial = false, omitted = 0;
  for (const c of catalog) for (const i of c.inputs) {
    const e = entries[i.key], label = c.name + ' / ' + i.name;
    byKey[i.key] = { label, approved: !!(e && e.live) }; labelToKey.set(label.toLowerCase(), i.key);
    if (e && e.live && e.pending) waiting.push('- ' + label + ' [key=' + i.key + ']');
    if (e && e.live) {
      const body = valueText(e.live.value, i.kind, records), head = '## ' + label + ' [key=' + i.key + ', ' + i.kind + (i.fields.length ? ', description lines: ' + i.fields.join('; ') : '') + ', approved]';
      if (size + head.length + body.length > MAX_CONTEXT) { partial = true; omitted++; continue; }
      size += head.length + body.length + 2; approved.push(head + (body ? '\n' + body : '')); items[i.key] = e.live.value;
    } else notApproved.push('- ' + label + ' [key=' + i.key + ', ' + (e && e.pending ? 'open for review' : 'not started') + ']');
  }
  const approvedText = approved.join('\n\n');
  return { approved, notApproved, waiting, byKey, items, labelToKey, approvedText, partial, omitted, count: approved.length };
}

function extractJson(raw) {
  const s = String(raw), a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b < a) return null;
  try { const j = JSON.parse(s.slice(a, b + 1)); return j && typeof j === 'object' ? j : null; } catch (e) { return null; }
}
// The labels an answer cites inline, like (Voice / Words) or (inferred from Voice / Words, Proof / Numbers).
function citedLabels(answer) {
  const out = [];
  for (const m of String(answer).matchAll(/\(([^()]{3,240})\)/g)) {
    const body = m[1].replace(/^inferred from\s+/i, '');
    if (!body.includes(' / ')) continue;
    body.split(/\s*[;,]\s*(?=[A-Z])/).forEach(p => { const t = p.trim(); if (t.includes(' / ') && t.length <= 100) out.push(t); });
  }
  return out;
}
function history(h) {
  if (!Array.isArray(h)) return [];
  return h.slice(-8).filter(m => m && typeof m.text === 'string' && (m.role === 'u' || m.role === 'a')).map(m => ({ role: m.role, text: m.text.slice(0, 1500) }));
}

async function ask(ws, who, b, opts) {
  const question = nz(b && b.question);
  if (!question || question.length > 2000) return bad('A question of up to 2000 characters is required.');
  const mode = b.mode == null ? 'harness' : b.mode;
  if (!MODES.includes(mode)) return bad('Mode must be harness or outside.');
  const outsideMode = mode === 'outside', version = outsideMode ? OUTSIDE_VERSION : PROMPT_VERSION;
  const catalog = cleanCatalog(b.catalog); if (!catalog) return bad('A valid input catalog is required.');
  const records = await ws.records(), offerings = await ws.rows('offerings'), meta = (await ws.get('meta', 'client')) || {};
  const H = buildHarness(records, catalog);
  const rules = runRules({ answer: '', items: H.items, offerings, approvedText: H.approvedText }), judge = rules.judge;
  const hist = history(b.history).map(m => (m.role === 'u' ? 'Person: ' : 'Robinson: ') + m.text).join('\n');
  const system = (outsideMode ? SYSTEM_OUTSIDE : SYSTEM).replace(/\{\{CLIENT\}\}/g, nz(meta.name) || 'a client');
  const user = ['APPROVED HARNESS', '', H.approvedText || '(nothing is approved yet)', '',
    'NOT APPROVED (names and statuses only, the text is not available)', '', H.notApproved.join('\n') || '(none)', '',
    'CHANGES WAITING FOR REVIEW (approved entries with a proposed change in review; the proposed text is not available)', '', H.waiting.join('\n') || '(none)', '',
    judge.length ? 'RULES TO JUDGE\n' + judge.map(r => r.id + ': ' + r.text).join('\n') + '\n' : '', hist ? 'CONVERSATION SO FAR\n' + hist + '\n' : '', 'PERSON: ' + question].join('\n');
  let raw;
  try { raw = await logged(ws, opts.llm, 'ask', version, { system, user, maxTokens: MAX_TOKENS, meta: { by: who, mode } }); }
  catch (e) { return bad('The model call failed. Nothing was answered. Try again.', 502); }

  const j = extractJson(raw), base = { mode, promptVersion: version, harness: { approved: H.count, notApproved: H.notApproved.length, waiting: H.waiting.length, partial: H.partial, omitted: H.omitted } };
  if (!j || typeof j.answer !== 'string') // the model did not follow the format: show what it said, but nothing about it can be verified
    return { status: 200, body: { answer: nz(raw).slice(0, 4000), proposal: null, meta: Object.assign(base, { unparsed: true, answered: false, basis: 'unverified', sources: [], unverified: [], outside: [], rules: { rows: [], judged: [], summary: { passed: 0, failed: 0, notes: 0 } } }) } };

  const answer = j.answer.slice(0, 6000), srcKeys = new Set(), unverified = [];
  // Outside thinking: only in outside mode, a short labeled list. It is checked by the same rules as the answer.
  const outside = !outsideMode || !Array.isArray(j.outside) ? [] : j.outside.filter(x => x && typeof x.text === 'string' && nz(x.text))
    .slice(0, 6).map(x => ({ kind: x.kind === 'practice' ? 'practice' : 'general', text: nz(x.text).slice(0, 600) }));
  (Array.isArray(j.sources) ? j.sources : []).slice(0, 40).forEach(k => { const key = nz(k); if (H.byKey[key] && H.byKey[key].approved) srcKeys.add(key); else if (key) unverified.push(key + (H.byKey[key] ? ' (not approved)' : ' (not in this harness)')); });
  for (const label of citedLabels(answer)) {
    const key = H.labelToKey.get(label.toLowerCase());
    if (key && H.byKey[key].approved) srcKeys.add(key); else if (!unverified.some(u => u.startsWith(label))) unverified.push(label + (key ? ' (not approved)' : ' (not in this harness)'));
  }
  const sources = [...srcKeys].map(key => ({ key, label: H.byKey[key].label }));
  const answered = j.answered !== false, inferred = /\(inferred from/i.test(answer);
  const basis = !answered ? 'not_in_harness' : outside.length ? (sources.length ? 'harness_and_outside' : 'outside_only') : inferred ? 'harness_and_inference' : sources.length ? 'harness' : 'no_source';
  const run = runRules({ answer: [answer].concat(outside.map(x => x.text)).join('\n'), items: H.items, offerings, approvedText: H.approvedText });
  const ids = new Map(judge.map(r => [r.id, r.text]));
  // A rule the model says does not apply is not a failure and is dropped (seen live: a deck rule marked not_met on a pricing page, "Not a deck, so it does not apply").
  const NOT_APPLICABLE = /\b(does not apply|doesn'?t apply|not applicable|n\/a|not relevant|no deck|not a deck)\b/i;
  const judged = (Array.isArray(j.judged) ? j.judged : []).filter(x => x && ids.has(x.id) && ['met', 'unsure', 'not_met'].includes(x.status) && !(x.status !== 'met' && NOT_APPLICABLE.test(nz(x.note))))
    .slice(0, 12).map(x => ({ id: x.id, rule: ids.get(x.id), status: x.status, note: nz(x.note).slice(0, 200) }));
  const p = j.proposal && typeof j.proposal === 'object' && typeof j.proposal.key === 'string' ? { key: j.proposal.key, value: j.proposal.value, reason: nz(j.proposal.reason).slice(0, 300) } : null;
  return { status: 200, body: { answer, proposal: p, meta: Object.assign(base, { answered, basis, sources, unverified, outside, rules: { rows: run.rows, judged, summary: run.summary } }) } };
}
module.exports = { ask, buildHarness, cleanCatalog, citedLabels, extractJson, PROMPT_VERSION };
