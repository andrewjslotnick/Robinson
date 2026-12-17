'use strict';
// Runs the labeled cases. Usage:
//   node --experimental-sqlite test/eval.js [cases.json] [--live] [--replay]
// --live calls the model (needs ANTHROPIC_API_KEY). --replay uses the model verdicts recorded in seed/results_v2.csv. Default: code check only.
const fs = require('fs'), path = require('path');
const { workspace } = require('../src/db');
const integrity = require('../src/integrity');
const llm = require('../src/llm');

function csv(t) { const rows = []; let r = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ',') { r.push(f); f = ''; } else if (c === '\n') { r.push(f); rows.push(r); r = []; f = ''; } else if (c !== '\r') f += c; }
  if (f || r.length) { r.push(f); rows.push(r); } return rows; }
function recorded() { const rows = csv(fs.readFileSync(path.join(__dirname, '../seed/results_v2.csv'), 'utf8')), h = rows[0], o = {};
  rows.slice(1).forEach(r => { const g = n => r[h.indexOf(n)]; o[g('Case')] = { id: g('Case'), verdict: g('Model verdict'), against: (g('Model matched') || '').split(/[,\s]+/).filter(Boolean), confidence: g('Model confidence'), reason: g('Model reason') }; }); return o; }

let runs = 0;
async function run({ casesFile, mode = 'code', recordsFile, workspaceDir }) {
  if (!process.env.TURSO_DATABASE_URL && !process.env.ROBINSON_WORKSPACES) process.env.ROBINSON_WORKSPACES = workspaceDir || fs.mkdtempSync(path.join(require('os').tmpdir(), 'rob-eval-'));
  const ws = workspace('eval-' + Date.now().toString(36) + '-' + (++runs)); // fresh workspace per run, so no records leak between runs
  const recs = JSON.parse(fs.readFileSync(recordsFile || path.join(__dirname, '../seed/harness_records.json'), 'utf8'));
  for (const r of recs) await ws.put('records', r.tag, r);
  const cases = JSON.parse(fs.readFileSync(casesFile || path.join(__dirname, '../seed/test_cases.json'), 'utf8'));
  const client = mode === 'live' ? llm.anthropic() : mode === 'replay' ? llm.replay(recorded()) : null;
  const out = [];
  for (const c of cases) {
    const r = await integrity.check(ws, { id: c.id, input: c.key, text: c.text, sourceDate: c.source_date }, { llm: client, skipModel: !client });
    const codeHit = r.code.some(f => (c.against || []).includes(f.tag));
    const modelHit = !!r.model && r.model.verdict !== 'none' && r.model.against.some(t => (c.against || []).includes(t));
    out.push({ id: c.id, cat: c.cat, label: c.label, codeFlag: r.code.length > 0, codeHit, modelFlag: !!r.model && r.model.verdict !== 'none', modelHit, modelError: r.modelError });
  }
  return { rows: out, summary: summarize(out), ws };
}
function summarize(rows) {
  const by = {};
  rows.forEach(r => { const b = by[r.cat] = by[r.cat] || { label: r.label, n: 0, codeCaught: 0, modelCaught: 0, codeFlagged: 0, modelFlagged: 0, errors: 0 };
    b.n++; if (r.modelError) b.errors++; if (r.label === 'conflict') { b.codeCaught += r.codeHit; b.modelCaught += r.modelHit; } else { b.codeFlagged += r.codeFlag; b.modelFlagged += r.modelFlag; } });
  const tot = { conflicts: 0, codeCaught: 0, modelCaught: 0, clean: 0, codeFalse: 0, modelFalse: 0 };
  rows.forEach(r => { if (r.label === 'conflict') { tot.conflicts++; tot.codeCaught += r.codeHit; tot.modelCaught += r.modelHit; } else { tot.clean++; tot.codeFalse += r.codeFlag; tot.modelFalse += r.modelFlag; } });
  return { by, tot };
}
function report(s, mode) {
  const lines = ['| Case type | n | Code catches/flags | Model catches/flags |', '|---|---|---|---|'];
  Object.keys(s.by).sort().forEach(k => { const b = s.by[k], c = b.label === 'conflict'; lines.push(`| ${k} (${b.label}) | ${b.n} | ${c ? b.codeCaught : b.codeFlagged} | ${mode === 'code' ? 'n/a' : (c ? b.modelCaught : b.modelFlagged)}${b.errors ? ' (' + b.errors + ' model errors)' : ''} |`); });
  const t = s.tot; lines.push('', `Conflicts caught: code ${t.codeCaught}/${t.conflicts}` + (mode === 'code' ? '' : `, model ${t.modelCaught}/${t.conflicts}`), `Clean wrongly flagged: code ${t.codeFalse}/${t.clean}` + (mode === 'code' ? '' : `, model ${t.modelFalse}/${t.clean}`));
  return lines.join('\n');
}
module.exports = { run, report, summarize, recorded };
if (require.main === module) {
  const a = process.argv.slice(2), mode = a.includes('--live') ? 'live' : a.includes('--replay') ? 'replay' : 'code', cf = a.find(x => x.endsWith('.json'));
  run({ casesFile: cf, mode, recordsFile: cf && /main/.test(cf) ? path.join(__dirname, '../seed/main/records_flat.json') : undefined }).then(async r => { console.log(report(r.summary, mode)); await require('../src/db').close(); });
}
