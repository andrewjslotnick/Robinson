// Step 3: one-time migration of v3 entries to harness records. Pure function, no writes. Decisions: Andrew, Dec 15.
(function (root) {
  var S = typeof require !== 'undefined' ? require('./schema.js') : root.RobSchema;
  var R = typeof require !== 'undefined' ? require('./records.js') : root.RobRecords;
  var FILLS = { '[Company Name]': 'Grain House, LLC', '[Year]': '2026', '[Website URL]': 'www.grainhouse.ai', '[Home Country]': 'United States' };
  var APPROVED_NOW = { 'off.copyright': 1, 'off.forward': 1, 'off.internal': 1 }; // Andrew approved these fills Dec 15
  var HELD_PENDING = { 'off.privacy': 'Terms and Privacy pages not yet confirmed at www.grainhouse.ai' };
  var RETIRED = { 'off.tm': 'Grain House holds no trademark (Andrew, Dec 15). No replacement drafted.' };
  var LEGAL_MONTHS = 12;
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9% ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function fill(w) { return String(w).replace(/\[[^\]]+\]/g, function (m) { return FILLS[m] != null ? FILLS[m] : m; }); }

  // raw: {key: v3 entry}. offerings: [{id, name, seq, retired}]. opts: {reviewDateFor, today}
  function migrate(raw, offerings, opts) {
    opts = opts || {}; var today = opts.today || '2026-12-15', report = { anchors: [], retiredOfferingRecords: 0, legal: {}, flagged: [], duplicates: [], unresolvedOffering: [] };
    var recs = R.buildRecords(raw, opts).records;

    // 1. one #prod anchor per offering, so offering-scoped records can point at a tag.
    // v3 already shows offerings as #prod1 to #prod4 (their sequence number), so those four tags belong to the offerings
    // and every other #prod record moves up behind them.
    var shift = offerings.reduce(function (m, o) { return Math.max(m, +o.seq || 0); }, 0);
    recs.forEach(function (r) { if (r.type === 'prod') r.tag = '#prod' + (S.parseTag(r.tag).n + shift); });
    var anchorOf = {}, companyOff = {};
    offerings.forEach(function (o) { if (/\(overall\)/i.test(o.name || '')) companyOff[o.id] = o.name; }); // the company itself, not an offering (Andrew, Dec 15)
    offerings.slice().sort(function (a, b) { return a.seq - b.seq; }).forEach(function (o) {
      if (companyOff[o.id]) return;
      var retired = o.retired === true || o.retired === 'True';
      var a = { tag: '#prod' + o.seq, type: 'prod', facet: 'offering', rev: 0, status: retired ? 'retired' : 'pending',
        scope: { kind: 'company', ids: [] }, name: o.name, wording: o.name, source: 'Offerings list in Robinson v3', proofLink: null, variantOf: null,
        offeringId: o.id, note: 'Offering name carried over from v3. A person confirms it.' };
      if (retired) a.retiredReason = 'Offering retired in v3';
      recs.push(a); anchorOf[o.id] = a; report.anchors.push({ tag: a.tag, name: o.name, status: a.status });
    });

    recs.forEach(function (r) {
      // 2. resolve offering scope; records of a retired offering are retired
      if (r.scopeNote) {
        var oid = r.scopeNote.replace('offering:', '');
        if (companyOff[oid]) { r.scope = { kind: 'company', ids: [] }; r.fromOffering = companyOff[oid]; delete r.scopeNote; report.movedToCompany = (report.movedToCompany || 0) + 1; return; }
        var a = anchorOf[oid];
        if (!a) { report.unresolvedOffering.push(r.tag); return; }
        r.scope = { kind: 'offerings', ids: [a.tag] }; r.offeringId = a.offeringId; delete r.scopeNote;
        if (a.status === 'retired' && r.status !== 'retired') { r.status = r.status === 'pending' ? 'rejected' : 'retired'; r.retiredReason = 'Offering retired in v3'; report.retiredOfferingRecords++; }
      }
      var key = r.legacy && r.legacy.key;
      // 3. legal notices
      if (key && /^off\./.test(key)) {
        if (RETIRED[key]) { r.status = 'retired'; r.retiredReason = RETIRED[key]; report.legal[key] = 'retired'; return; }
        var before = r.wording; r.wording = fill(r.wording);
        var filled = before !== r.wording;
        if (HELD_PENDING[key]) { r.status = 'pending'; r.rev = 0; r.holdNote = HELD_PENDING[key]; report.legal[key] = 'pending: ' + HELD_PENDING[key]; return; }
        if (APPROVED_NOW[key]) { r.approvedBy = 'Andrew'; r.approvedAt = today; if (filled) r.rev = 2; }
        if (r.status === 'approved') { r.reviewDate = R.addMonths(r.approvedAt.slice(0, 10), LEGAL_MONTHS); r.interval = { kind: 'preset', months: LEGAL_MONTHS }; report.legal[key] = 'approved, review ' + r.reviewDate; }
      }
      // 4. test data is a draft, never an output
      if (r.status === 'approved' && /^test[_ ]?\d*$/i.test(String(r.name || '').trim())) { r.status = 'draft'; r.flag = 'test-data'; report.flagged.push(r.tag); }
    });

    // 5. duplicates are flagged, never merged
    var live = recs.filter(function (r) { return (r.status === 'approved' || r.status === 'pending') && r.wording && norm(r.wording).length > 25; });
    for (var i = 0; i < live.length; i++) for (var j = i + 1; j < live.length; j++) {
      var x = live[i], y = live[j]; if (x.type !== y.type) continue;
      var a1 = norm(x.wording), b1 = norm(y.wording);
      if (a1 === b1 || (Math.min(a1.length, b1.length) > 40 && (a1.indexOf(b1) >= 0 || b1.indexOf(a1) >= 0))) {
        (x.duplicateOf = x.duplicateOf || []).push(y.tag); (y.duplicateOf = y.duplicateOf || []).push(x.tag); report.duplicates.push([x.tag, y.tag]);
      }
    }
    return { records: recs, report: report };
  }
  var api = { migrate: migrate, FILLS: FILLS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RobMigrate = api;
})(typeof window !== 'undefined' ? window : this);
