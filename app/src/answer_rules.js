'use strict';
// Rules a finished Ask Robinson answer is checked against. Everything here is deterministic code over the client's approved entries:
// the same answer and the same harness give the same result. Rules that cannot be checked this way (tone, positioning, free-text
// mechanics) are handed to the model to judge, and are always reported as judged, never as verified.
//
// A rule family only appears in the report when the harness holds something to check it against.

const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const nz = s => (s == null ? '' : String(s)).trim();
const asItems = v => Array.isArray(v) ? v : [];
const textOf = v => Array.isArray(v) ? v.map(x => (x && x.name || '') + (x && x.description ? '. ' + x.description : '')).join('\n') : nz(v);

// "Field: value" lines in a list item's description.
function fields(description) {
  const out = {};
  String(description || '').split('\n').forEach(l => { const i = l.indexOf(':'); if (i > 0) { const k = l.slice(0, i).trim(), v = l.slice(i + 1).trim(); if (k && !(k in out)) out[k] = v; } });
  return out;
}
// A term as a whole word or phrase; a single word may take a short ending (plural, -ed, -ing).
function termRe(term) {
  const t = nz(term).replace(/\s+/g, ' ');
  if (t.length < 2) return null;
  const tail = /^[A-Za-z]{4,}$/.test(t) ? '[A-Za-z]{0,4}' : '';
  return new RegExp('(?<![A-Za-z0-9])' + esc(t).replace(/ /g, '\\s+') + tail + '(?![A-Za-z0-9])', 'i');
}
const hit = (text, term) => { const re = termRe(term); const m = re && re.exec(text); return m ? m[0] : null; };
// Where a term appears in the answer, split into uses and quoted mentions. A mention is the term alone inside
// double quotation marks ("unlock"), which is how an answer warns against it. A longer quoted line that holds
// the term, such as a draft headline, still counts as a use.
function usesOf(text, term) {
  const re = termRe(term); if (!re) return { used: [], mentioned: [] };
  const g = new RegExp(re.source, 'gi'), quotes = [];
  for (const q of text.matchAll(/["\u201c]([^"\u201d\n]{1,200})["\u201d]/g)) quotes.push({ from: q.index, to: q.index + q[0].length, inner: q[1] });
  const used = [], mentioned = [];
  for (const m of text.matchAll(g)) {
    const q = quotes.find(x => m.index > x.from && m.index < x.to);
    const alone = q && q.inner.trim().replace(/[.,;:!?]+$/, '').length <= m[0].length + 2;
    (alone ? mentioned : used).push(m[0]);
  }
  return { used, mentioned };
}
const verdict = (found, fmt) => {
  const used = found.filter(x => x.u.used.length), said = found.filter(x => !x.u.used.length && x.u.mentioned.length);
  const note = said.length ? 'Mentioned in quotation marks, not used: ' + said.map(x => '"' + x.u.mentioned[0] + '"').join('; ') : '';
  if (used.length) return { status: 'fail', detail: used.map(fmt).join('; ') + (note ? '. ' + note : '') };
  return note ? { status: 'note', detail: note } : { status: 'pass', detail: '' };
};

// 1. Preferred and banned words (voice.words)
function wordsRule(answer, items) {
  const bans = [];
  asItems(items['voice.words']).forEach(it => {
    const f = fields(it.description), type = nz(f.Type).toLowerCase();
    if (type === 'banned word') bans.push({ term: nz(it.name), instead: nz(f['Write instead']) });
    else if (type === 'preferred term') nz(f.Replaces).split(/[,;]/).forEach(t => bans.push({ term: nz(t), instead: nz(f['Write instead']) || nz(it.name) }));
  });
  const live = bans.filter(b => termRe(b.term));
  if (!live.length) return null;
  const v = verdict(live.map(b => ({ b, u: usesOf(answer, b.term) })), x => '"' + x.u.used[0] + '"' + (x.b.instead ? ', write "' + x.b.instead + '" instead' : ', a banned word'));
  return { id: 'words', rule: 'Preferred and banned words', checked: live.length, status: v.status, detail: v.detail };
}
// 2. Phrases the harness says never to use (off.never): a quoted phrase inside a sentence that says avoid / never / do not.
function neverRule(answer, items) {
  const phrases = [], unquoted = [];
  asItems(items['off.never']).forEach(it => {
    const t = nz(it.name) + '. ' + nz(it.description); let found = false;
    t.split(/(?<=[.!?])\s+/).forEach(s => { if (!/\b(avoid|never|do not|don't|no)\b/i.test(s)) return;
      for (const m of s.matchAll(/["“]([^"”]{2,40})["”]/g)) { phrases.push(nz(m[1])); found = true; } });
    if (!found) unquoted.push(it);
  });
  const live = phrases.filter(termRe);
  if (!live.length) return { row: null, unquoted };
  const v = verdict(live.map(p => ({ p, u: usesOf(answer, p) })), x => '"' + x.u.used[0] + '"');
  return { unquoted, row: { id: 'never', rule: 'Phrases the brand never uses', checked: live.length, status: v.status, detail: v.detail } };
}
// 3. Figures: every percentage, amount or number with a unit must appear in an approved entry.
const FIG = /(?:[$€£]\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|m|b|million|billion|thousand)\b)?|\d[\d,]*(?:\.\d+)?\s?(?:%|percent\b|x\b|times\b|minutes?\b|hours?\b|days?\b|weeks?\b|months?\b|years?\b))/gi;
function figuresIn(text) { return [...String(text).matchAll(FIG)].map(m => ({ token: m[0].trim(), num: m[0].match(/\d[\d,]*(?:\.\d+)?/)[0].replace(/,/g, '') })); }
function figuresRule(answer, approvedText) {
  const figs = figuresIn(answer), pool = String(approvedText).replace(/(\d),(?=\d)/g, '$1');
  const found = n => new RegExp('(?<![\\d.])' + esc(n) + '(?!\\d)(?!\\.\\d)').test(pool);
  const missing = figs.filter(f => !found(f.num));
  return { figs, matched: figs.filter(f => found(f.num)), row: { id: 'figures', rule: 'Figures match approved entries', checked: figs.length, status: missing.length ? 'fail' : 'pass',
    detail: missing.length ? missing.map(f => f.token).join(', ') + ' not in any approved entry' : (figs.length ? 'every figure appears in an approved entry' : 'no figures in the answer') } };
}
// 4. Retired offering names.
function namesRule(answer, offerings) {
  const retired = (offerings || []).filter(o => o && o.retired && nz(o.name));
  if (!retired.length) return null;
  const bad = retired.filter(o => hit(answer, o.name));
  return { id: 'names', rule: 'No retired offering names', checked: retired.length, status: bad.length ? 'fail' : 'pass', detail: bad.map(o => '"' + o.name + '" is retired').join('; ') };
}
// 5. Numerals, only when an approved mechanics rule asks for them.
const SMALL = 'one|two|three|four|five|six|seven|eight|nine', BIG = 'ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion';
function numeralsRule(answer, items) {
  const rule = asItems(items['voice.mechanics']).find(it => /numeral/i.test(textOf([it])));
  if (!rule) return { row: null, rule: null };
  const bad = [];
  for (const m of answer.matchAll(new RegExp('\\b(?:' + SMALL + '|' + BIG + ')(?:[- ](?:' + SMALL + '))?\\s+percent\\b', 'gi'))) bad.push(m[0]);
  for (const m of answer.matchAll(new RegExp('\\b(?:' + BIG + ')(?:[- ](?:' + SMALL + '))?\\b', 'gi'))) if (!bad.some(b => b.includes(m[0]))) bad.push(m[0]);
  return { rule, row: { id: 'numerals', rule: 'Numerals ("' + nz(rule.name) + '")', checked: 1, status: bad.length ? 'fail' : 'pass', detail: bad.map(x => '"' + x + '" written out').join('; ') } };
}
// 6. Hashtags.
function hashtagsRule(answer, items) {
  const entries = asItems(items['voice.hashtags']), tags = [...answer.matchAll(/#[A-Za-z][A-Za-z0-9_]*/g)].map(m => m[0]);
  if (!entries.length && !tags.length) return null;
  const allowed = new Map(entries.map(it => [nz(it.name).toLowerCase(), nz(fields(it.description).Type).toLowerCase()]));
  const bad = tags.filter(t => !allowed.has(t.toLowerCase()) || allowed.get(t.toLowerCase()) === 'banned')
    .map(t => allowed.get(t.toLowerCase()) === 'banned' ? t + ' is a barred hashtag' : t + ' is not an approved hashtag');
  return { id: 'hashtags', rule: 'Approved hashtags only', checked: Math.max(tags.length, entries.length), status: bad.length ? 'fail' : 'pass', detail: bad.join('; ') };
}
// 7. Results disclaimer: not a pass or fail. When the answer cites an approved figure, the harness's own wording for results is shown with it.
function disclaimerNote(cited, items) {
  const it = asItems(items['off.results'])[0];
  if (!cited || !it) return null;
  const f = fields(it.description), wording = nz(f.Wording) || nz(it.name) + (nz(it.description) && !/^Wording:/i.test(it.description) ? ' ' + it.description : '');
  return { id: 'disclaimer', rule: 'Results disclaimer', checked: 1, status: 'note', detail: 'This answer cites a result. The approved wording to carry with it: ' + wording.slice(0, 400) };
}

// Rules for the model to judge, with ids the server controls. Verified rules above are left out of this list.
function judgeRules(items, extra) {
  const out = [], add = (label, text) => { if (out.length < 12 && nz(text)) out.push({ id: 'r' + (out.length + 1), text: (label + ': ' + nz(text).replace(/\s*\n\s*/g, ' / ')).slice(0, 260) }); };
  asItems(items['voice.tone']).forEach(it => add('Tone, ' + nz(it.name), it.description));
  asItems(items['voice.mechanics']).forEach(it => { if (!/numeral/i.test(textOf([it]))) add('Mechanics, ' + nz(it.name), it.description); });
  asItems(items['voice.words']).forEach(it => { const f = fields(it.description); if (nz(f.Type).toLowerCase() === 'construction to avoid') add('Avoid, ' + nz(it.name), (f['Write instead'] ? 'Write instead: ' + f['Write instead'] + '. ' : '') + (f.Replaces ? 'Replaces: ' + f.Replaces : '')); });
  ((extra && extra.unquoted) || []).forEach(it => add('Never, ' + nz(it.name), it.description));
  return out;
}

// answer: the model's answer text. items: approved entry values by input key (string, or array of {name, description}).
// Returns {rows: [...], judge: [...rules offered to the model], summary: {passed, failed, notes}}.
function runRules({ answer, items, offerings, approvedText }) {
  const rows = [], text = nz(answer);
  const w = wordsRule(text, items); if (w) rows.push(w);
  const nv = neverRule(text, items); if (nv.row) rows.push(nv.row);
  const fg = figuresRule(text, approvedText); if (fg.figs.length || nz(approvedText)) rows.push(fg.row);
  const nm = namesRule(text, offerings); if (nm) rows.push(nm);
  const nu = numeralsRule(text, items); if (nu.row) rows.push(nu.row);
  const hs = hashtagsRule(text, items); if (hs) rows.push(hs);
  const dc = disclaimerNote(fg.matched.length > 0, items); if (dc) rows.push(dc);
  return { rows, judge: judgeRules(items, { unquoted: nv.unquoted }),
    summary: { passed: rows.filter(r => r.status === 'pass').length, failed: rows.filter(r => r.status === 'fail').length, notes: rows.filter(r => r.status === 'note').length } };
}
module.exports = { runRules, judgeRules, fields, figuresIn, textOf };
