/* Robinson harness records, step 2: the adapter between v3 entries and schema records.
   Pure functions, no DOM, no storage. Runs in Node (tests) and in the page (embedded).

   v3 stores one entry per input key: {key, live, pending}. A list input holds many items in one entry.
   The schema stores one record per fact. This module splits entries into records and rebuilds the
   exact v3 entry from the records, so the existing screens keep working while they are converted.

   Round trip is lossless: entriesFrom(buildRecords(entries).records) deep-equals entries.
   Nothing here approves, merges or drops anything. */
(function (root) {
  'use strict';
  var S = (typeof require === 'function' && typeof module !== 'undefined') ? require('./schema.js') : root.RobSchema;

  // v3 input key -> record type and facet. A facet says which input the record came from.
  // Judgment calls are marked 'review': they are Claude's mapping and need Andrew's eye before step 5.
  var KEYMAP = {
    'audience.icp': ['icp', 'profile'],
    'audience.cares': ['icp', 'cares'], 'audience.decisions': ['icp', 'decisions'], 'audience.process': ['icp', 'process'],
    'audience.roles': ['icp', 'roles'], 'audience.questions': ['q', 'buyer-questions'],
    'competitors.set': ['comp', 'set'],
    'diff.set': ['diff', 'set'], 'narrative.diff': ['diff', 'narrative'],
    'proof.numbers': ['proof', 'numbers'],
    'messaging.offer': ['msg', 'offer'],
    'narrative.positioning': ['desc', 'positioning'], 'narrative.how': ['desc', 'how'], 'narrative.descriptions': ['desc', 'descriptions'],
    'narrative.problem': ['problem', 'company'], 'narrative.cta': ['cta', 'cta'], 'narrative.contact': ['cta', 'contact'],
    'purpose.mission': ['msg', 'mission'], 'purpose.vision': ['msg', 'vision'], 'purpose.values': ['msg', 'values'],
    'offer.name': ['prod', 'name'], 'offer.description': ['prod', 'description'], 'offer.features': ['prod', 'features'],
    'offer.builtfor': ['prod', 'builtfor'], 'offer.problem': ['problem', 'offer'], 'offer.questions': ['q', 'offer'],
    'offer.delivery': ['desc', 'delivery']
  };
  var PREFIX = { look: 'look', voice: 'voice', off: 'legal' };
  var PFIELD = { description: 'prod', features: 'prod', builtfor: 'prod', category: 'prod', problem: 'problem',
    questions: 'q', messaging: 'msg', proof: 'proof' };

  function typeOfKey(key) {
    if (KEYMAP[key]) return { type: KEYMAP[key][0], facet: KEYMAP[key][1] };
    var m = /^p\.([^.]+)\.(.+)$/.exec(key);
    if (m && PFIELD[m[2]]) return { type: PFIELD[m[2]], facet: m[2], offeringId: m[1] };
    var pre = key.split('.')[0];
    if (PREFIX[pre]) return { type: PREFIX[pre], facet: key.slice(pre.length + 1) };
    return { type: 'desc', facet: 'unmapped', unmapped: true }; // kept, never dropped
  }

  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function addMonths(iso, n) {
    var p = iso.slice(0, 10).split('-').map(Number), t = p[0] * 12 + (p[1] - 1) + n, y = Math.floor(t / 12), m = t % 12;
    var d = Math.min(p[2], new Date(Date.UTC(y, m + 1, 0)).getUTCDate());
    return y + '-' + (m + 1 < 10 ? '0' : '') + (m + 1) + '-' + (d < 10 ? '0' : '') + d;
  }

  // An entry value is a string or a list of {name, description, file?, ...}. Split it into items.
  function itemsOf(value) {
    if (value == null) return { shape: 'list', items: [] };
    if (typeof value === 'string') return { shape: 'str', items: [{ name: null, wording: value, file: undefined, extra: {} }] };
    return { shape: 'list', items: value.map(function (v) {
      var extra = clone(v) || {}; var name = extra.name, wording = extra.description, file = extra.file;
      delete extra.name; delete extra.description; delete extra.file;
      return { name: name, wording: wording, file: file, extra: extra, hasFile: 'file' in v, hasDesc: 'description' in v };
    }) };
  }
  function toItem(rec) { // back to the v3 item shape
    if (rec.legacy.shape === 'str') return rec.wording;
    var o = {};
    o.name = rec.name; if (rec.legacy.hasDesc !== false) o.description = rec.wording;
    if (rec.file !== undefined) o.file = clone(rec.file);
    Object.keys(rec.legacy.itemExtra || {}).forEach(function (k) { o[k] = clone(rec.legacy.itemExtra[k]); });
    return o;
  }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  function splitMeta(obj) { var m = clone(obj) || {}; delete m.value; return m; }

  // Split one v3 entry into records. `all` holds every record issued so far, so tags are never reused.
  function splitEntry(key, entry, all, opts) {
    opts = opts || {};
    var info = typeOfKey(key), out = [];
    var live = entry.live ? itemsOf(entry.live.value) : null;
    var pend = entry.pending ? itemsOf(entry.pending.value) : null;
    var shape = (live || pend || { shape: 'list' }).shape;
    var liveMeta = entry.live ? splitMeta(entry.live) : null, pendMeta = entry.pending ? splitMeta(entry.pending) : null;
    var extra = clone(entry) || {}; delete extra.key; delete extra.live; delete extra.pending;

    function make(it, status, extraLegacy) {
      var tag = S.nextTag(info.type, all.concat(out));
      var r = {
        tag: tag, type: info.type, facet: info.facet, rev: status === 'approved' ? 1 : 0, status: status,
        scope: info.offeringId ? { kind: 'offerings', ids: [] } : { kind: 'company', ids: [] },
        name: it.name, wording: it.wording, source: null, proofLink: null, variantOf: null,
        legacy: Object.assign({ key: key, shape: shape, itemExtra: it.extra, hasDesc: it.hasDesc, entryExtra: extra }, extraLegacy)
      };
      if (it.file !== undefined) r.file = clone(it.file);
      if (info.offeringId) r.scopeNote = 'offering:' + info.offeringId; // resolved to #prod tags in step 3
      if (info.unmapped) r.unmapped = true;
      return r;
    }
    function approve(r) {
      var m = liveMeta; r.source = m.source || null; r.approvedAt = m.at || null; r.approvedBy = m.by || null;
      r.evidence = clone(m.evidence) || []; r.confirmations = clone(m.confirmations) || [];
      r.interval = clone(m.interval) || null;
      if (m.interval && m.interval.kind === 'never') { r.noExpiry = true; r.reviewDate = null; } // allowed only for legal text, with a logged reason
      else if (opts.reviewDateFor) r.reviewDate = opts.reviewDateFor(key, m) || null; // the page supplies the v3 rule
      else {
        var months = (m.interval && m.interval.months) || (opts.monthsFor ? opts.monthsFor(key, m.interval) : null);
        r.reviewDate = (months && m.at) ? addMonths(m.at, months) : null;
      }
      r.legacy.liveMeta = clone(liveMeta);
    }

    var used = {};
    if (live) live.items.forEach(function (it, i) {
      var r = make(it, 'approved', { liveIdx: i }); approve(r);
      if (pend) { // find the proposed counterpart: same name first, then same position
        var j = -1, k;
        for (k = 0; k < pend.items.length; k++) if (!used[k] && pend.items[k].name === it.name) { j = k; break; }
        if (j < 0 && !used[i] && pend.items[i] && live.items.length === pend.items.length) j = i;
        r.legacy.pendMeta = clone(pendMeta);
        if (j < 0) r.legacy.pend = { state: 'remove' };
        else {
          used[j] = true;
          var pi = pend.items[j];
          var changed = pi.name !== it.name || pi.wording !== it.wording || !same(pi.file, it.file) || !same(pi.extra, it.extra);
          r.legacy.pend = changed ? { state: 'change', pos: j, item: { name: pi.name, wording: pi.wording, file: pi.file, extra: pi.extra, hasDesc: pi.hasDesc } } : { state: 'same', pos: j };
        }
      }
      out.push(r);
    });
    if (pend) pend.items.forEach(function (it, j) {
      if (used[j]) return;
      var r = make(it, 'pending', { pendPos: j, pendMeta: clone(pendMeta), liveMeta: liveMeta ? clone(liveMeta) : null });
      r.source = (pendMeta && pendMeta.source) || null; r.evidence = clone(pendMeta && pendMeta.evidence) || [];
      out.push(r);
    });
    // An entry with nothing in it still has to come back: keep one empty holder so it is not lost.
    if (!out.length) {
      var h = make({ name: null, wording: shape === 'str' ? '' : null, extra: {} }, 'draft', { holder: true, hadLive: !!entry.live, hadPending: !!entry.pending, liveMeta: liveMeta, pendMeta: pendMeta });
      out.push(h);
    }
    return out;
  }

  // All entries -> records. Keys go in sorted order so tags are the same on every run.
  function buildRecords(entries, opts) {
    var records = [], report = { unmapped: [], noReviewDate: [], offeringScoped: 0 };
    Object.keys(entries).sort().forEach(function (key) {
      splitEntry(key, entries[key], records, opts).forEach(function (r) {
        records.push(r);
        if (r.unmapped && report.unmapped.indexOf(key) < 0) report.unmapped.push(key);
        if (r.status === 'approved' && !r.reviewDate && !r.noExpiry && report.noReviewDate.indexOf(key) < 0) report.noReviewDate.push(key);
        if (r.scopeNote) report.offeringScoped++;
      });
    });
    return { records: records, report: report };
  }

  // Records -> the exact v3 entry for one key.
  function entryFor(key, records) {
    var recs = records.filter(function (r) { return r.legacy && r.legacy.key === key && !r.variantOf && r.status !== 'retired' && r.status !== 'rejected'; });
    if (!recs.length) return null;
    var shape = recs[0].legacy.shape, extra = recs[0].legacy.entryExtra || {};
    var holder = recs.every(function (r) { return r.legacy.holder; }) ? recs[0] : null; // a stale empty holder must not hide real items saved after it
    var e = { key: key };
    Object.keys(extra).forEach(function (k) { e[k] = clone(extra[k]); });
    if (holder) {
      e.live = holder.legacy.hadLive ? Object.assign({}, clone(holder.legacy.liveMeta), { value: shape === 'str' ? '' : [] }) : null;
      e.pending = holder.legacy.hadPending ? Object.assign({}, clone(holder.legacy.pendMeta), { value: shape === 'str' ? '' : [] }) : null;
      return e;
    }
    var liveRecs = recs.filter(function (r) { return r.legacy.liveIdx != null; }).sort(function (a, b) { return a.legacy.liveIdx - b.legacy.liveIdx; });
    function val(items) { return shape === 'str' ? (items[0] === undefined ? '' : items[0]) : items; }
    e.live = liveRecs.length ? Object.assign({}, clone(liveRecs[0].legacy.liveMeta), { value: val(liveRecs.map(toItem)) }) : null;
    var pl = [], hasPend = false, meta = null;
    liveRecs.forEach(function (r) {
      var p = r.legacy.pend; if (!p) return; hasPend = true; meta = meta || r.legacy.pendMeta;
      if (p.state === 'same') pl.push({ pos: p.pos, item: toItem(r) });
      else if (p.state === 'change') pl.push({ pos: p.pos, item: toItem({ name: p.item.name, wording: p.item.wording, file: p.item.file, legacy: { shape: shape, itemExtra: p.item.extra, hasDesc: p.item.hasDesc } }) });
    });
    recs.filter(function (r) { return r.legacy.liveIdx == null && r.legacy.pendPos != null; }).forEach(function (r) {
      hasPend = true; meta = meta || r.legacy.pendMeta; pl.push({ pos: r.legacy.pendPos, item: toItem(r) });
    });
    pl.sort(function (a, b) { return a.pos - b.pos; });
    e.pending = hasPend ? Object.assign({}, clone(meta), { value: val(pl.map(function (x) { return x.item; })) }) : null;
    return e;
  }

  function entriesFrom(records) {
    var keys = {}, out = {};
    records.forEach(function (r) { if (r.legacy && !r.variantOf && r.status !== 'retired' && r.status !== 'rejected') keys[r.legacy.key] = 1; });
    Object.keys(keys).forEach(function (k) { out[k] = entryFor(k, records); });
    return out;
  }

  // A v3 screen saves a whole entry. This turns that save into record changes without losing tags.
  // existingAll = every record in the harness (retired and rejected included). Returns the full record set
  // for this key: matched records keep their tag, an edit to approved wording bumps the revision, an item that
  // left the entry is retired (was approved) or rejected (was only proposed). Tags are never reused.
  function reconcileEntry(key, entry, existingAll, opts, nowIso) {
    var mine = existingAll.filter(function (r) { return r.legacy && r.legacy.key === key && !r.variantOf; }); // variants are saved on their own, never through the original's input
    var active = mine.filter(function (r) { return r.status !== 'retired' && r.status !== 'rejected' && !r.legacy.holder; });
    var holders = mine.filter(function (r) { return r.legacy.holder; });
    var fresh = splitEntry(key, entry, existingAll, opts), taken = {}, final = [];
    function find(f) {
      var i, e;
      if (f.legacy.holder) { for (i = 0; i < holders.length; i++) { e = holders[i]; if (!taken[e.tag]) return e; } return null; }
      for (i = 0; i < active.length; i++) { e = active[i]; if (!taken[e.tag] && f.name != null && e.name === f.name) return e; }
      if (f.name == null) for (i = 0; i < active.length; i++) { e = active[i]; if (!taken[e.tag] && e.name == null) return e; }
      return null;
    }
    fresh.forEach(function (f) {
      var e = find(f);
      if (!e) { final.push(f); return; }
      taken[e.tag] = true;
      var wordsChanged = e.wording !== f.wording || e.name !== f.name || canon(e.file) !== canon(f.file);
      f.tag = e.tag;
      f.rev = f.status === 'approved' ? ((e.status === 'approved' && !wordsChanged) ? e.rev : Math.max(e.rev, 0) + 1) : e.rev;
      if (e.status === 'approved' && f.status === 'approved' && !wordsChanged) { f.approvedAt = e.approvedAt; f.approvedBy = e.approvedBy; if (!entryLiveChanged(e, f)) f.reviewDate = e.reviewDate; }
      ['variantOf', 'variantReason', 'reason', 'proofLink', 'history', 'pinKept', 'checkKept'].forEach(function (k) { if (e[k] != null && f[k] == null) f[k] = clone(e[k]); });
      if (e.status === 'approved' && f.status === 'approved' && wordsChanged) f.history = (f.history || []).concat([{ rev: e.rev, name: e.name, wording: e.wording, at: e.approvedAt || null, by: e.approvedBy || null }]); // old revisions stay readable for pinned links
      if (e.scope && e.scope.ids && e.scope.ids.length) f.scope = clone(e.scope);
      final.push(f);
    });
    // New records get tags after the matching, so no number is wasted and none collides.
    var issued = existingAll.concat(final.filter(function (f) { return taken[f.tag]; }));
    final.forEach(function (f) {
      if (taken[f.tag]) return;
      f.tag = S.nextTag(f.type, issued); issued.push(f);
    });
    // Leavers keep their tag and their history.
    active.forEach(function (e) {
      if (taken[e.tag]) return;
      var gone = clone(e); gone.status = e.status === 'approved' ? 'retired' : 'rejected'; gone.endedAt = nowIso || null;
      final.push(gone);
    });
    var hadReal = final.some(function (r) { return !r.legacy.holder; });
    mine.filter(function (r) { return r.status === 'retired' || r.status === 'rejected'; }).forEach(function (r) { final.push(r); });
    if (!hadReal) holders.forEach(function (h) { if (!taken[h.tag]) final.push(h); });
    var changed = final.filter(function (r) {
      var before = mine.filter(function (m) { return m.tag === r.tag; })[0];
      return !before || canon(before) !== canon(r);
    });
    return { records: final, changed: changed };
  }
  function canon(x) { return JSON.stringify(x === undefined ? null : x, function (k, v) { if (v && typeof v === 'object' && !Array.isArray(v)) { var o = {}; Object.keys(v).sort().forEach(function (q) { o[q] = v[q]; }); return o; } return v; }); }
  function entryLiveChanged(e, f) { return canon(e.legacy.liveMeta) !== canon(f.legacy.liveMeta); }


  // Approval by tag. A person approves one record at a time. Each function returns the changed records only
  // (copies), so the caller writes just those. A record with no review date cannot be approved (zombie rule).
  function stamp(r, who, nowIso, reviewDate) {
    r.approvedBy = who; r.approvedAt = nowIso; r.reviewDate = reviewDate;
  }
  function approveRecord(records, tag, who, nowIso, reviewDate) {
    var r0 = records.filter(function (x) { return x.tag === tag; })[0];
    if (!r0) return { error: 'No record ' + tag + '.' };
    if (!reviewDate && !(r0.noExpiry)) return { error: 'A record needs a review date before it can be approved.' };
    var r = clone(r0), p = r.legacy && r.legacy.pend;
    if (r.status === 'approved' && p && p.state === 'change') { // approved record with a proposed new wording
      r.name = p.item.name; r.wording = p.item.wording; if (p.item.file !== undefined) r.file = clone(p.item.file); r.legacy.itemExtra = clone(p.item.extra) || {};
      r.history = (r.history || []).concat([{ rev: r0.rev || 0, name: r0.name, wording: r0.wording, at: r0.approvedAt || null, by: r0.approvedBy || null }]); // old revisions stay readable for pinned links
      r.legacy.hasDesc = p.item.hasDesc; r.rev = (r.rev || 0) + 1; stamp(r, who, nowIso, reviewDate); delete r.legacy.pend;
      r.legacy.liveMeta = Object.assign({}, clone(r.legacy.liveMeta), { at: nowIso, by: who });
      return { changed: [r] };
    }
    if (r.status === 'approved' && p && p.state === 'same') { delete r.legacy.pend; return { changed: [r] }; }
    if (r.status !== 'pending') return { error: tag + ' is ' + r.status + ', not pending.' };
    var mine = records.filter(function (x) { return x.legacy && x.legacy.key === r.legacy.key && !x.variantOf && x.status === 'approved' && x.legacy.liveIdx != null; });
    var next = mine.reduce(function (m, x) { return Math.max(m, x.legacy.liveIdx); }, -1) + 1;
    var pm = clone(r.legacy.pendMeta) || {};
    r.status = 'approved'; r.rev = Math.max(r.rev || 0, 0) + 1; stamp(r, who, nowIso, reviewDate);
    r.legacy.liveIdx = next; r.legacy.pendPos = null; r.legacy.liveMeta = Object.assign({}, pm, { at: nowIso, by: who, confirmations: pm.confirmations || [], evidence: pm.evidence || r.evidence || [], source: r.source || pm.source || null });
    delete r.legacy.pendMeta;
    return { changed: [r] };
  }
  function rejectRecord(records, tag, who, nowIso, reason) {
    var r0 = records.filter(function (x) { return x.tag === tag; })[0];
    if (!r0) return { error: 'No record ' + tag + '.' };
    var r = clone(r0), p = r.legacy && r.legacy.pend;
    if (r.status === 'approved' && p) { delete r.legacy.pend; return { changed: [r] }; } // decline the proposed change, keep the approved wording
    if (r.status !== 'pending') return { error: tag + ' is ' + r.status + ', not pending.' };
    r.status = 'rejected'; r.endedAt = nowIso; r.rejectedBy = who; if (reason) r.reason = reason;
    return { changed: [r] };
  }


  // Editing and duplicates. All return changed copies only.
  function editRecord(records, tag, wording, who, nowIso) {
    var r0 = records.filter(function (x) { return x.tag === tag; })[0];
    if (!r0) return { error: 'No record ' + tag + '.' };
    if (r0.status === 'retired' || r0.status === 'rejected') return { error: tag + ' is ' + r0.status + ' and cannot be edited.' };
    wording = String(wording == null ? '' : wording).trim();
    if (!wording) return { error: 'Wording cannot be empty.' };
    if (wording === r0.wording) return { changed: [] };
    var r = clone(r0);
    if (r.status === 'approved' && r.legacy && r.legacy.liveIdx != null) { // approved wording stays live until a person approves the change
      r.legacy.pend = { state: 'change', pos: (r.legacy.pend && r.legacy.pend.pos != null) ? r.legacy.pend.pos : r.legacy.liveIdx,
        item: { name: r.name, wording: wording, file: r.file, extra: clone((r.legacy && r.legacy.itemExtra) || {}), hasDesc: r.legacy.hasDesc } };
      r.legacy.pendMeta = Object.assign({}, clone(r.legacy.pendMeta) || {}, { by: who, at: nowIso, source: 'Edited in Robinson', value: wording });
      return { changed: [r] };
    }
    r.wording = wording; // pending or draft, no approved wording to protect
    if (r.legacy && r.legacy.pendMeta) r.legacy.pendMeta = Object.assign({}, r.legacy.pendMeta, { by: who, at: nowIso });
    return { changed: [r] };
  }
  function retireRecord(records, tag, who, nowIso, reason) {
    var r0 = records.filter(function (x) { return x.tag === tag; })[0];
    if (!r0) return { error: 'No record ' + tag + '.' };
    if (r0.status === 'retired' || r0.status === 'rejected') return { changed: [] };
    var r = clone(r0), deps = S.dependents ? S.dependents(tag, records) : [];
    r.status = r0.status === 'approved' ? 'retired' : 'rejected'; r.endedAt = nowIso; r.retiredBy = who; if (reason) r.reason = reason;
    delete r.duplicateOf;
    var changed = [r];
    records.forEach(function (x) { if (x.tag !== tag && x.duplicateOf && x.duplicateOf.indexOf(tag) >= 0) { var c = clone(x); c.duplicateOf = c.duplicateOf.filter(function (t) { return t !== tag; }); if (!c.duplicateOf.length) delete c.duplicateOf; changed.push(c); } });
    return { changed: changed, warn: deps.length ? deps : null };
  }
  function keepOne(records, keepTag, dropTag, who, nowIso) { return retireRecord(records, dropTag, who, nowIso, 'Duplicate of ' + keepTag); }
  function notDuplicate(records, a, b) {
    var out = [];
    [[a, b], [b, a]].forEach(function (p) {
      var x = records.filter(function (r) { return r.tag === p[0]; })[0]; if (!x) return;
      var c = clone(x); c.duplicateOf = (c.duplicateOf || []).filter(function (t) { return t !== p[1]; }); if (!c.duplicateOf.length) delete c.duplicateOf;
      c.notDuplicate = (c.notDuplicate || []).concat([p[1]]); out.push(c);
    });
    return { changed: out };
  }


  // Variants. A deliberate second wording of another record, for a different scope. Uses fields the schema
  // already has: variantOf, reason, scope, proofLink. One level deep, same type, approved on its own.
  function sameScope(a, b) { return a && b && a.kind === b.kind && (a.ids || []).slice().sort().join('|') === (b.ids || []).slice().sort().join('|'); }
  function makeVariant(records, origTag, v, who, nowIso) {
    var o = records.filter(function (x) { return x.tag === origTag; })[0];
    if (!o) return { error: 'No record ' + origTag + '.' };
    if (o.variantOf) return { error: origTag + ' is itself a variant of ' + o.variantOf + '. Make the variant from ' + o.variantOf + '.' };
    if (o.status !== 'approved' && o.status !== 'pending') return { error: origTag + ' is ' + o.status + '.' };
    var wording = String(v.wording == null ? '' : v.wording).trim(), reason = String(v.reason || '').trim();
    if (!wording) return { error: 'Wording cannot be empty.' };
    if (!reason) return { error: 'A variant needs a one-line reason.' };
    if (!v.scope || !v.scope.kind) return { error: 'Choose where the variant applies.' };
    if (sameScope(v.scope, o.scope)) return { error: 'The variant has the same scope as ' + origTag + '. Same scope with different words is a second copy. Choose another scope, or propose a change to ' + origTag + '.' };
    if (wording === String(o.wording).trim()) return { error: 'The wording matches ' + origTag + '. Add the scope to ' + origTag + ' rather than storing it twice.' };
    var L = o.legacy || {};
    var r = {
      tag: S.nextTag(o.type, records), type: o.type, facet: o.facet || null, rev: 0, status: 'pending',
      scope: clone(v.scope), name: o.name, wording: wording, source: 'Variant of ' + origTag, proofLink: v.proofLink || o.proofLink || null,
      variantOf: origTag, reason: reason, evidence: [],
      legacy: { key: L.key, shape: L.shape, itemExtra: clone(L.itemExtra || {}), hasDesc: L.hasDesc, entryExtra: clone(L.entryExtra || {}),
        pendMeta: { by: who, at: nowIso, source: 'Variant of ' + origTag } }
    };
    var errs = S.validate(records.concat([r])).filter(function (e) { return e.tag === r.tag && e.rule !== 'scope-ref'; });
    if (errs.length) return { error: errs.map(function (e) { return e.msg; }).join(' ') };
    return { changed: [r], tag: r.tag };
  }
  // Approved variants whose original was approved again with new wording after the variant was approved.
  function variantsDue(records) {
    var by = {}; records.forEach(function (r) { by[r.tag] = r; });
    return records.filter(function (v) {
      var o = v.variantOf && by[v.variantOf];
      return v.status === 'approved' && o && o.status === 'approved' && (o.history || []).length && String(o.approvedAt || '') > String(v.approvedAt || '');
    }).map(function (v) { var o = by[v.variantOf], h = o.history[o.history.length - 1]; return { rec: v, orig: o, was: h.wording, now: o.wording }; });
  }
  // "Still holds": the variant keeps its wording and is confirmed against the original as it stands now.
  function confirmVariant(records, tag, who, nowIso, reviewDate) {
    var v0 = records.filter(function (x) { return x.tag === tag; })[0];
    if (!v0 || !v0.variantOf) return { error: tag + ' is not a variant.' };
    var o = records.filter(function (x) { return x.tag === v0.variantOf; })[0];
    var v = clone(v0); stamp(v, who, nowIso, reviewDate || v0.reviewDate);
    v.confirmations = (v.confirmations || []).concat([{ at: nowIso, source: 'Confirmed against ' + v0.variantOf + ' revision ' + (o ? o.rev : '?'), by: who }]);
    return { changed: [v] };
  }

  // What feeds outputs: approved, in-date records only (the zombie rule), grouped by type.
  function usableRecords(records, now) {
    return records.filter(function (r) { return S.usable(r, now); });
  }

  var api = { KEYMAP: KEYMAP, typeOfKey: typeOfKey, splitEntry: splitEntry, buildRecords: buildRecords,
    entryFor: entryFor, entriesFrom: entriesFrom, reconcileEntry: reconcileEntry, usableRecords: usableRecords, addMonths: addMonths, canon: canon, approveRecord: approveRecord, rejectRecord: rejectRecord, editRecord: editRecord, retireRecord: retireRecord, keepOne: keepOne, notDuplicate: notDuplicate, makeVariant: makeVariant, variantsDue: variantsDue, confirmVariant: confirmVariant };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RobRecords = api;
})(typeof window !== 'undefined' ? window : this);
