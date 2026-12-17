'use strict';
// Port of code/shortlist.py. Same-input entries are always included; the rest rank by weighted word overlap.
const EXCLUDED = /^(off|voice|look)\./;
const STOP = new Set('that this with from have they their will your what when which into about also than then them been were more most each every does just only some such over under there these those other would could should while where being'.split(' '));
const toks = s => new Set((String(s).toLowerCase().match(/[a-z0-9$%]+/g) || []).filter(w => w.length >= 4 && !STOP.has(w)).map(w => w.slice(0, 5)));
const inputOf = r => (r.legacy && r.legacy.key) || null;

function build(records) {
  const H = records.filter(r => (r.status === 'approved' || r.status === 'pending') && r.wording && !EXCLUDED.test(inputOf(r) || ''))
    .map(r => ({ tag: r.tag, input: inputOf(r), name: r.name || '', wording: String(r.wording).replace(/^Wording: /, '').slice(0, 900),
      approvedAt: (r.approvedAt || '').slice(0, 10), reviewDate: r.reviewDate || '', status: r.status }));
  const T = H.map(h => toks(h.wording + ' ' + h.name)), df = new Map();
  T.forEach(s => s.forEach(t => df.set(t, (df.get(t) || 0) + 1)));
  return { H, T, df, N: H.length };
}
function shortlist(idx, text, key, top = 8, cap = 12) {
  const ct = toks(text);
  const sc = idx.H.map((h, i) => {
    let s = 0; ct.forEach(t => { if (idx.T[i].has(t)) s += Math.log(1 + idx.N / idx.df.get(t)); });
    return [s / Math.sqrt(1 + idx.T[i].size) + (key && h.input === key ? 0.25 : 0), i];
  }).sort((a, b) => b[0] - a[0] || b[1] - a[1]); // python sorts tuples descending, so ties break on higher index
  const out = sc.slice(0, top).filter(x => x[0] > 0).map(x => idx.H[x[1]]);
  for (const [, i] of sc) if (key && idx.H[i].input === key && !out.includes(idx.H[i]) && out.length < cap) out.push(idx.H[i]);
  return out;
}
module.exports = { build, shortlist, toks };
