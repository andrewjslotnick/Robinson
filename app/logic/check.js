/* ---------- v4: entry check and change impact. Source file: check.js (tested in Node) ---------- */
/* Robinson entry check (moment 1) and change impact helpers (moment 2).
   Pure functions, no DOM, no storage. Runs in Node (tests) and in the page.
   Checks 1 to 3 from the harness schema proposal:
   1 same words (typos allowed), 2 same line with a different number, 3 known names (retired offerings, other offerings).
   Checks 4 and 5 (same meaning, wrong card) need the model and are not here.
   Typo fixing uses the harness's own words as the dictionary. */
(function (root) {
  'use strict';
  var MIN_WORDS = 5, STRONG = 0.9, ASK = 0.72, NUM_ASK = 0.8;
  var INSERT_RE = /\{(#[a-z]+[1-9][0-9]*)@([0-9]+)(?::([0-9]+)(?:-([0-9]+))?)?\}/g;

  function str(x) { return String(x == null ? '' : x); }
  function plain(w) { return str(w).replace(/^Wording: /, ''); }
  // Sentences with their place in the text. Splits on . ! ? followed by space, and on new lines.
  function sentences(text) {
    var t = str(text), out = [], re = /[^.!?\n]+(?:[.!?]+["”’)]*|$)/g, m;
    while ((m = re.exec(t))) {
      var raw = m[0], lead = raw.match(/^\s*/)[0].length, s = raw.trim();
      if (s) out.push({ text: s, start: m.index + lead, end: m.index + lead + s.length });
      if (m[0] === '') re.lastIndex++;
    }
    return out;
  }
  function isNum(w) { return /^\d[\d,.]*%?$/.test(w); }
  function words(s) {
    return str(s).toLowerCase().replace(/[’‘]/g, "'").replace(INSERT_RE, ' ')
      .replace(/[^a-z0-9%'.,\s-]/g, ' ').replace(/(\D)[.,]|[.,](\D|$)/g, '$1 $2').replace(/'s\b/g, '').replace(/'/g, '')
      .split(/[\s-]+/).filter(Boolean);
  }
  function dl(a, b) { // optimal string alignment distance (Damerau-Levenshtein, adjacent swaps count once)
    var i, j, d = [];
    for (i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (j = 0; j <= b.length; j++) d[0][j] = j;
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++) {
      var c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length];
  }
  // Vocabulary = every word in the harness, so a typo is a word one or two keystrokes from a harness word.
  function vocabOf(texts) { var v = {}; texts.forEach(function (t) { words(t).forEach(function (w) { v[w] = (v[w] || 0) + 1; }); }); return v; }
  function fixWord(w, vocab, cache) {
    if (vocab[w] || w.length < 4 || isNum(w)) return w;
    if (cache && cache[w] !== undefined) return cache[w];
    var max = w.length >= 7 ? 2 : 1, best = null, bd = 99, tie = false;
    Object.keys(vocab).forEach(function (v) {
      if (Math.abs(v.length - w.length) > max || isNum(v)) return;
      var d = dl(w, v);
      if (d < bd) { bd = d; best = v; tie = false; } else if (d === bd && v !== best) tie = true;
    });
    var out = (bd <= max && !tie) ? best : w;
    if (cache) cache[w] = out;
    return out;
  }
  function fixed(ws, vocab, cache, typos) {
    return ws.map(function (w) { var f = fixWord(w, vocab, cache); if (f !== w && typos) typos.push({ from: w, to: f }); return f; });
  }
  // Two words count as the same when one is a typo of the other (one keystroke, two for long words).
  var nearCache = {};
  function near(a, b) {
    if (a === b) return true;
    if (a.length < 4 || b.length < 4 || isNum(a) || isNum(b)) return false;
    var k = a + '|' + b; if (nearCache[k] !== undefined) return nearCache[k];
    return (nearCache[k] = dl(a, b) <= (Math.max(a.length, b.length) >= 7 ? 2 : 1));
  }
  function seqSim(a, b) { // word-level edit similarity, typos allowed
    if (!a.length && !b.length) return 1;
    var i, j, d = [];
    for (i = 0; i <= a.length; i++) d[i] = [i];
    for (j = 0; j <= b.length; j++) d[0][j] = j;
    for (i = 1; i <= a.length; i++) for (j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (near(a[i - 1], b[j - 1]) ? 0 : 1));
    return 1 - d[a.length][b.length] / Math.max(a.length, b.length);
  }
  function typosAgainst(mine, stored) {
    var out = [];
    mine.forEach(function (w) { if (stored.indexOf(w) > -1) return; var m = stored.filter(function (x) { return near(w, x); })[0]; if (m) out.push({ from: w, to: m }); });
    return out;
  }
  function mask(ws) { return ws.map(function (w) { return isNum(w) ? '#n' : w; }); }
  function diff(a, b) { return (a || []).filter(function (x) { return (b || []).indexOf(x) < 0; }); }
  function nums(ws) { return ws.filter(isNum).map(function (n) { return n.replace(/,/g, ''); }); }

  // Windows of 1 to 3 sentences that are long enough to judge. Short phrases on their own are never checked.
  function windows(text, vocab, cache) {
    var ss = sentences(text), out = [], i, k;
    ss.forEach(function (s) { s.w = words(s.text); });
    for (i = 0; i < ss.length; i++) for (k = 1; k <= 3 && i + k <= ss.length; k++) {
      var part = ss.slice(i, i + k), ws = [].concat.apply([], part.map(function (p) { return p.w; }));
      if (ws.length < MIN_WORDS) continue;
      if (k > 1 && part.every(function (p) { return p.w.length >= MIN_WORDS; })) continue; // each sentence already judged alone
      out.push({ from: i, to: i + k - 1, start: part[0].start, end: part[k - 1].end, text: str(text).slice(part[0].start, part[k - 1].end), w: ws, n: ss.length });
    }
    return out;
  }

  // Legal text, voice rules and writing samples (which quote copy on purpose) and look specs are not checked.
  function excludedKey(key) { return /^(off|voice|look)\./.test(key || ''); }
  function checkable(r) { return r && (r.status === 'approved' || r.status === 'pending') && r.wording && !excludedKey(r.legacy && r.legacy.key); }

  // Index of stored lines. Built once per screen render.
  function index(records) {
    var vocab = vocabOf(records.filter(checkable).map(function (r) { return plain(r.wording) + ' ' + str(r.name); })), cache = {}, items = [];
    records.filter(checkable).forEach(function (r) {
      windows(plain(r.wording), vocab, cache).forEach(function (wn) {
        wn.fw = fixed(wn.w, vocab, cache); wn.tag = r.tag; wn.rev = r.rev || 0; wn.rec = r;
        items.push(wn);
      });
    });
    return { vocab: vocab, cache: cache, items: items, records: records };
  }

  function sig(kind, tag, ws) { return kind + ':' + tag + ':' + ws.join(' '); }

  /* Check one piece of text against the stored lines.
     ctx: {self: tag to skip, key: input key to skip, kept: [{sig}], names: [{name, retired, offering, tag}], offering: name of the offering this text is for}
     Returns findings, strongest first. Each finding: {kind: 'same'|'number'|'retired'|'other-offering', level: 'strong'|'ask', start, end, text, tag, rev, stored, sim, typos, insert, sig} */
  function check(text, idx, ctx) {
    ctx = ctx || {};
    var kept = {}; (ctx.kept || []).forEach(function (k) { kept[k.sig] = 1; });
    var mine = windows(text, idx.vocab, idx.cache), cands = [];
    mine.forEach(function (d) {
      var typos = [], fw = fixed(d.w, idx.vocab, idx.cache, typos), mfw = mask(fw);
      idx.items.forEach(function (s) {
        if (s.tag === ctx.self || (ctx.key && s.rec.legacy && s.rec.legacy.key === ctx.key && ctx.sameKeyOk !== true)) return;
        if (ctx.self && s.rec.variantOf === ctx.self) return; // a marked variant never sets off the check
        if (ctx.variantOf && (s.tag === ctx.variantOf || s.rec.variantOf === ctx.variantOf)) return;
        if (Math.abs(s.fw.length - fw.length) > Math.max(3, fw.length * 0.4)) return;
        var sim = seqSim(fw, s.fw), dn = nums(fw), sn = nums(s.fw), sameNums = dn.join('|') === sn.join('|');
        // A stretch made only of bookkeeping lines (Period, Named source, Link, Date checked) that matches a stored one word for word is not a copy of the claim:
        // two figures from one report share them. The same line with a different number still reaches the next branch.
        if (sim >= ASK && sameNums) { if (!sentences(d.text).every(function (x) { return /^(?:period|named source|link|date checked)\s*:/i.test(x.text); })) cands.push({ kind: 'same', level: sim >= STRONG ? 'strong' : 'ask', d: d, s: s, sim: sim, typos: typosAgainst(d.w, s.w) }); }
        else if (dn.length && sn.length && !sameNums && seqSim(mfw, mask(s.fw)) >= NUM_ASK) cands.push({ kind: 'number', level: 'ask', d: d, s: s, sim: seqSim(mfw, mask(s.fw)), typos: typos, mine: dn, theirs: sn });
      });
    });
    // Strong matches first, the longest stretch of text first, so two sentences that match one stored line become one link.
    cands.sort(function (a, b) {
      var sa = a.level === 'strong' ? 1 : 0, sb = b.level === 'strong' ? 1 : 0;
      return (sb - sa) || (sa ? (b.d.w.length - a.d.w.length) || (b.sim - a.sim) : (b.sim - a.sim) || (b.d.w.length - a.d.w.length)) || (a.kind === 'number' ? 1 : -1);
    });
    var used = {}, seen = {}, out = [];
    cands.forEach(function (c) {
      var span = []; for (var i = c.d.from; i <= c.d.to; i++) span.push(i);
      if (span.some(function (i) { return used[i]; }) || seen[c.kind + c.s.tag]) return;
      var g = sig(c.kind, c.s.tag, c.d.w); if (kept[g]) return;
      span.forEach(function (i) { used[i] = 1; }); seen[c.kind + c.s.tag] = 1;
      var others = c.kind !== 'number' ? [] : cands.filter(function (o) { return o.kind === 'number' && o.d === c.d && o.s.tag !== c.s.tag; })
        .map(function (o) { return { tag: o.s.tag, theirs: diff(o.theirs, o.mine) }; })
        .filter(function (o, i, a) { return a.map(function (x) { return x.tag; }).indexOf(o.tag) === i && o.theirs.join() !== diff(c.theirs, c.mine).join(); });
      var whole = c.s.from === 0 && c.s.to === c.s.n - 1;
      out.push({ kind: c.kind, level: c.level, start: c.d.start, end: c.d.end, text: c.d.text, tag: c.s.tag, rev: c.s.rev, stored: c.s.text,
        sim: Math.round(c.sim * 100) / 100, typos: c.typos, mine: c.mine && diff(c.mine, c.theirs), theirs: c.theirs && diff(c.theirs, c.mine), others: others, sig: g,
        insert: '{' + c.s.tag + '@' + c.s.rev + (whole ? '' : ':' + (c.s.from + 1) + (c.s.to > c.s.from ? '-' + (c.s.to + 1) : '')) + '}' });
    });
    // Check 3: names. A retired offering named anywhere, or another offering named in text scoped to one offering.
        (ctx.names || []).forEach(function (nm) {
      var n = str(nm.name).trim(); if (n.length < 4) return;
      var at = str(text).indexOf(n); if (at < 0) return; // names are proper nouns, so case must match
      var kind = nm.retired ? 'retired' : (nm.offering && ctx.offering && nm.name !== ctx.offering ? 'other-offering' : null);
      if (!kind) return;
      var g = sig(kind, nm.tag || n, [n.toLowerCase()]); if (kept[g]) return;
      out.push({ kind: kind, level: 'ask', start: at, end: at + n.length, text: str(text).slice(at, at + n.length), tag: nm.tag || null, name: n, sig: g });
    });
    return out.sort(function (a, b) { return a.start - b.start; });
  }

  // Replace a span of text.
  function splice(text, f, repl) { var t = str(text); return t.slice(0, f.start) + repl + t.slice(f.end); }

  // Wording of a record at a revision, from the record or its history.
  function wordingAt(r, rev) {
    if (!r) return null;
    if ((r.rev || 0) === rev || rev == null) return plain(r.wording);
    var h = (r.history || []).filter(function (x) { return x.rev === rev; })[0];
    return h ? plain(h.wording) : null;
  }
  function resolve(text, records, depth) {
    var by = {}; (records || []).forEach(function (r) { by[r.tag] = r; });
    depth = depth || 0;
    return str(text).replace(INSERT_RE, function (all, tag, rev, a, b) {
      var w = wordingAt(by[tag], parseInt(rev, 10));
      if (w == null) return '[' + tag + ' missing]';
      if (a) { var ss = sentences(w), i = parseInt(a, 10) - 1, j = b ? parseInt(b, 10) - 1 : i; w = w.slice(ss[i] ? ss[i].start : 0, ss[j] ? ss[j].end : w.length); }
      return depth < 3 ? resolve(w, records, depth + 1) : w;
    });
  }
  function insertsIn(text) { var out = [], m; INSERT_RE.lastIndex = 0; while ((m = INSERT_RE.exec(str(text)))) out.push({ all: m[0], tag: m[1], rev: parseInt(m[2], 10), from: m[3] ? parseInt(m[3], 10) : null, to: m[4] ? parseInt(m[4], 10) : null }); return out; }

  // Moment 2. Records that link to an older revision of a record whose wording has since changed.
  function stale(records) {
    var by = {}, out = [];
    records.forEach(function (r) { by[r.tag] = r; });
    records.forEach(function (r) {
      if (r.status !== 'approved' && r.status !== 'pending') return;
      insertsIn(r.wording).forEach(function (ins) {
        var t = by[ins.tag]; if (!t || !(t.rev > ins.rev)) return;
        var kept = (r.pinKept || {})[ins.tag + '@' + ins.rev]; if (kept) return;
        out.push({ rec: r, ins: ins, target: t, old: resolve(ins.all, records), now: resolve(ins.all.replace('@' + ins.rev, '@' + t.rev), records) });
      });
    });
    return out;
  }
  // What an edit to one record reaches: records that link to it, records that repeat its words without a link,
  // and records that name it (offerings and competitors).
  function impact(tag, records, idx) {
    var by = {}; records.forEach(function (r) { by[r.tag] = r; });
    var r = by[tag]; if (!r) return { linked: [], copies: [], named: [], variants: [] };
    var live = function (x) { return x.status === 'approved' || x.status === 'pending'; };
    var linked = records.filter(function (x) { return x.tag !== tag && live(x) && insertsIn(x.wording).some(function (i) { return i.tag === tag; }); }).map(function (x) { return x.tag; });
    var copies = {};
    if (checkable(r)) records.filter(function (x) { return x.tag !== tag && checkable(x) && x.variantOf !== tag && !(r.variantOf && (x.tag === r.variantOf || x.variantOf === r.variantOf)); }).forEach(function (x) {
      check(plain(x.wording), { vocab: idx.vocab, cache: idx.cache, items: idx.items.filter(function (it) { return it.tag === tag; }) }, { self: x.tag })
        .forEach(function (f) { if (f.kind === 'same' || f.kind === 'number') copies[x.tag] = f.kind; });
    });
    var named = [];
    if ((r.type === 'prod' || r.type === 'comp' || r.type === 'icp') && r.name && str(r.name).length >= 4) {
      var n = str(r.name).toLowerCase();
      named = records.filter(function (x) { return x.tag !== tag && live(x) && x.name !== r.name && (plain(x.wording) + ' ' + str(x.name)).toLowerCase().indexOf(n) > -1; }).map(function (x) { return x.tag; });
    }
    var variants = records.filter(function (x) { return x.variantOf === tag && live(x); }).map(function (x) { return x.tag; });
    return { linked: linked, copies: Object.keys(copies).map(function (t) { return { tag: t, kind: copies[t] }; }), named: named, variants: variants };
  }
  // Harness-wide scan: repeats and conflicts already stored. Reports each pair once, on the later record.
  function scan(records, idx, names) {
    var out = [], pairs = {};
    function keptOf(r) { return [].concat(r.checkKept || [], (r.legacy && r.legacy.liveMeta && r.legacy.liveMeta.checkKept) || []); }
    records.filter(function (r) { return r.status === 'approved' && checkable(r); }).forEach(function (r) {
      check(plain(r.wording), idx, { self: r.tag, kept: keptOf(r), names: names, key: r.legacy && r.legacy.key, variantOf: r.variantOf || null }).forEach(function (f) {
        if (f.kind === 'other-offering') return;
        var k = f.tag ? [r.tag, f.tag].sort().join('|') + f.kind : r.tag + f.sig;
        if (pairs[k]) return; pairs[k] = 1;
        out.push({ rec: r, f: f });
      });
    });
    return out;
  }

  var api = { sentences: sentences, words: words, dl: dl, fixWord: fixWord, index: index, check: check, splice: splice, resolve: resolve,
    insertsIn: insertsIn, wordingAt: wordingAt, stale: stale, impact: impact, scan: scan, excludedKey: excludedKey, INSERT_RE: INSERT_RE,
    MIN_WORDS: MIN_WORDS, STRONG: STRONG, ASK: ASK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RobCheck = api;
})(typeof window !== 'undefined' ? window : this);
