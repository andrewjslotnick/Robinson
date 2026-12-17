// Extracted from v4 page. Plain functions; no DOM use expected.
var Freshness = (function () {
  var PRESETS = [1, 2, 3, 6, 12];
  var MAX_MONTHS = 24;
  var DUE_SOON_DAYS = 14; // Claude's proposal, not confirmed by Andrew
  var DEFAULT_MONTHS = { competitors: 3, offer: 6, audience: 6, purpose: 12, look: 12, voice: 12, proof: 12,
    narrative: 6, messaging: 6, diff: 6 }; // not confirmed. The last three are Claude's extension: the spec does not name them

  function parse(iso) { var p = iso.split('-').map(Number); return { y: p[0], m: p[1], d: p[2] }; }
  function fmt(y, m, d) { return y + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d; }
  function daysBetween(a, b) {
    var pa = parse(a), pb = parse(b);
    return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000);
  }
  function addDays(iso, n) {
    var p = parse(iso), t = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
    return fmt(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  function addMonths(iso, n) {
    var p = parse(iso), t = p.y * 12 + (p.m - 1) + n;
    var y = Math.floor(t / 12), m = t % 12;
    var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return fmt(y, m + 1, Math.min(p.d, last));
  }
  function addInterval(iso, iv) {
    if (iv.kind === 'preset') return addMonths(iso, iv.months);
    if (iv.kind === 'other') {
      if (iv.unit === 'days') return addDays(iso, iv.n);
      if (iv.unit === 'weeks') return addDays(iso, iv.n * 7);
      if (iv.unit === 'months') return addMonths(iso, iv.n);
    }
    return null;
  }
  function dueDate(e) {
    var iv = e.interval;
    if (iv.kind === 'never') return null;
    if (iv.kind === 'counsel') return iv.dueOn || null;
    return addInterval(e.approvedOn, iv);
  }
  // state: live, due_soon, past, or not_live (open for review, not started)
  function reviewState(e, today, window) {
    if (e.status !== 'live') return { state: 'not_live' };
    var due = dueDate(e);
    if (!due) return { state: 'live', due: null };
    var left = daysBetween(today, due);
    if (left <= 0) return { state: 'past', due: due, daysLate: -left };
    if (left <= (window == null ? DUE_SOON_DAYS : window)) return { state: 'due_soon', due: due, daysLeft: left };
    return { state: 'live', due: due, daysLeft: left };
  }

  function defaultInterval(e) {
    if (e.type === 'compliance') return { kind: 'counsel', dueOn: null };
    return { kind: 'preset', months: DEFAULT_MONTHS[e.type] };
  }
  function same(a, b) { return a.kind === 'preset' && b.kind === 'preset' && a.months === b.months; }
  function fail(code) { return { ok: false, error: code }; }

  function validateApproval(e, iv, reason, today) {
    var hasReason = !!(reason && String(reason).trim());
    if (iv.kind === 'never') {
      if (!e.legalText) return fail('never_not_allowed');
      return hasReason ? { ok: true } : fail('reason_required');
    }
    if (iv.kind === 'counsel') return e.type === 'compliance' ? { ok: true } : fail('counsel_not_allowed');
    if (iv.kind === 'preset') {
      if (PRESETS.indexOf(iv.months) < 0) return fail('bad_preset');
    } else if (iv.kind === 'other') {
      if (!(Number.isInteger(iv.n) && iv.n >= 1) || ['days', 'weeks', 'months'].indexOf(iv.unit) < 0) return fail('bad_length');
      if (daysBetween(addInterval(today, iv), addMonths(today, MAX_MONTHS)) < 0) return fail('too_long');
    } else return fail('bad_kind');
    var needsReason = iv.kind === 'other' || !same(iv, defaultInterval(e));
    if (needsReason && !hasReason) return fail('reason_required');
    return { ok: true };
  }

  function approve(e, iv, reason, today, who) {
    var v = validateApproval(e, iv, reason, today);
    if (!v.ok) return v;
    var next = Object.assign({}, e, { status: 'live', approvedOn: today, interval: iv, reason: reason || null });
    return { ok: true, entry: next, log: { id: e.id, action: 'approved', on: today, by: who, interval: iv, reason: reason || null } };
  }

  // Confirm still current: one entry at a time, only after the tick. Counts as an approval.
  function confirmStillCurrent(e, today, ticked, who) {
    if (e.status !== 'live') return fail('not_approved');
    if (!ticked) return fail('tick_required');
    var next = Object.assign({}, e, { approvedOn: today });
    return { ok: true, entry: next, log: { id: e.id, action: 'confirmed_current', on: today, by: who } };
  }

  function healthCheck(entries, today, window) {
    var r = { past: [], dueSoon: [], live: [], unconfirmed: [] };
    entries.forEach(function (e) {
      var s = reviewState(e, today, window).state;
      if (s === 'past') r.past.push(e.id);
      else if (s === 'due_soon') r.dueSoon.push(e.id);
      else if (s === 'live') r.live.push(e.id);
      else r.unconfirmed.push(e.id);
    });
    return r;
  }

  // The pill on a card or Home tile shows the worst entry.
  function rollup(entries, today, window) {
    var h = healthCheck(entries, today, window);
    if (h.past.length) return { state: 'past', count: h.past.length, label: h.past.length + ' Past review date' };
    if (h.dueSoon.length) return { state: 'due_soon', count: h.dueSoon.length, label: h.dueSoon.length + ' Due soon' };
    return { state: 'live', count: 0, label: 'Live' };
  }

  // Ready only when every required entry is live and none is past its review date. Due soon still counts as ready.
  function readiness(requiredIds, entries, today) {
    var byId = {}; entries.forEach(function (e) { byId[e.id] = e; });
    var missing = [], past = [];
    requiredIds.forEach(function (id) {
      var e = byId[id];
      if (!e || e.status !== 'live') { missing.push(id); return; }
      if (reviewState(e, today).state === 'past') past.push(id);
    });
    return { ready: !missing.length && !past.length, missing: missing, past: past };
  }

  // A claim fails when its entry does not exist, is not approved, or is past its review date.
  function claimCheck(claim, entries, today) {
    var e = entries.filter(function (x) { return x.id === claim.entryId; })[0];
    if (!e) return { result: 'fail', reason: 'no_entry' };
    if (e.status !== 'live') return { result: 'fail', reason: 'not_approved' };
    if (reviewState(e, today).state === 'past') return { result: 'fail', reason: 'past_review_date' };
    return { result: 'pass' };
  }

  return {
    PRESETS: PRESETS, MAX_MONTHS: MAX_MONTHS, DUE_SOON_DAYS: DUE_SOON_DAYS, DEFAULT_MONTHS: DEFAULT_MONTHS,
    addMonths: addMonths, addDays: addDays, daysBetween: daysBetween, dueDate: dueDate, reviewState: reviewState,
    defaultInterval: defaultInterval, validateApproval: validateApproval, approve: approve,
    confirmStillCurrent: confirmStillCurrent, healthCheck: healthCheck, rollup: rollup,
    readiness: readiness, claimCheck: claimCheck
  };
})();
if (typeof module!=='undefined') module.exports = Freshness;
