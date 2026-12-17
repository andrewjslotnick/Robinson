/* ---------- v4: harness records. Source files: schema.js, records.js (tested in Node) ---------- */
/* Robinson harness schema, step 1.
   Pure functions, no DOM, no storage. Runs in Node (tests) and in the page (embedded).
   One record = one fact. Every record has a permanent tag and an explicit scope. */
(function (root) {
  'use strict';

  // Tag types. First seven come from the intake spec. The rest are the generic types in the
  // schema proposal. #platform and #agent are left out until the proliferation call is made.
  var TAG_TYPES = {
    icp: 'icp', prod: 'prod', problem: 'problem', proof: 'proof', ref: 'ref', comp: 'comp', diff: 'diff', claim: 'claim',
    q: 'q', msg: 'msg', otype: 'otype', look: 'look', voice: 'voice', legal: 'legal', desc: 'desc', cta: 'cta'
  };
  var STATUSES = ['draft', 'pending', 'approved', 'retired', 'rejected'];
  var SCOPE_KINDS = ['company', 'offerings', 'icps'];
  var TAG_RE = /^#([a-z]+)([1-9][0-9]*)$/;

  function parseTag(tag) {
    var m = TAG_RE.exec(String(tag || ''));
    if (!m || !TAG_TYPES[m[1]]) return null;
    return { type: m[1], n: parseInt(m[2], 10) };
  }

  // Next tag for a type. Counts every record ever issued, retired and rejected included,
  // so a tag is never reused. Pass all records, not only live ones.
  function nextTag(type, records) {
    if (!TAG_TYPES[type]) throw new Error('Unknown tag type: ' + type);
    var max = 0;
    (records || []).forEach(function (r) {
      var p = parseTag(r.tag);
      if (p && p.type === type && p.n > max) max = p.n;
    });
    return '#' + type + (max + 1);
  }

  // Scope is explicit. Company-wide is a stated choice, never the result of an empty list.
  function scopeOf(kind, ids) {
    if (kind === 'company') return { kind: 'company', ids: [] };
    return { kind: kind, ids: (ids || []).slice() };
  }
  function inScope(record, ctx) {
    // ctx: {offering: '#prod2', icp: '#icp1'}. Nothing is inherited.
    var s = record.scope;
    if (!s) return false;
    if (s.kind === 'company') return true;
    if (s.kind === 'offerings') return !!ctx.offering && s.ids.indexOf(ctx.offering) >= 0;
    if (s.kind === 'icps') return !!ctx.icp && s.ids.indexOf(ctx.icp) >= 0;
    return false;
  }

  var INSERT_RE = /\{(#[a-z]+[1-9][0-9]*)@([0-9]+)(?::[0-9]+(?:-[0-9]+)?)?\}/g; // {#proof3@2} = insert #proof3 pinned to revision 2; {#msg4@1:2-3} = its sentences 2 to 3
  function insertsOf(wording) {
    var out = [], m;
    INSERT_RE.lastIndex = 0;
    while ((m = INSERT_RE.exec(String(wording || '')))) out.push({ tag: m[1], rev: parseInt(m[2], 10) });
    return out;
  }
  var NUM_RE = /\d[\d,.]*\s?(%|x|\+|k|m|b)?/gi;
  function numbersIn(text) {
    return (String(text || '').match(NUM_RE) || []).map(function (s) { return s.replace(/\s/g, ''); });
  }

  // Validate a set of records. Returns a list of {tag, rule, msg}. Empty list = valid.
  function validate(records) {
    var errs = [], by = {};
    function bad(r, rule, msg) { errs.push({ tag: r.tag || '(no tag)', rule: rule, msg: msg }); }

    records.forEach(function (r) {
      var p = parseTag(r.tag);
      if (!p) { bad(r, 'tag-format', 'Tag is missing or malformed.'); return; }
      if (by[r.tag]) { bad(r, 'tag-unique', 'Tag is used twice.'); return; }
      by[r.tag] = r;
      if (p.type !== r.type) bad(r, 'tag-type', 'Tag type ' + p.type + ' does not match record type ' + r.type + '.');
    });

    records.forEach(function (r) {
      if (!by[r.tag]) return;
      if (STATUSES.indexOf(r.status) < 0) bad(r, 'status', 'Unknown status.');
      // scope
      if (!r.scope || SCOPE_KINDS.indexOf(r.scope.kind) < 0) bad(r, 'scope-explicit', 'Scope is not set.');
      else if (r.scope.kind !== 'company' && !(r.scope.ids && r.scope.ids.length))
        bad(r, 'scope-empty', 'An empty list does not mean company-wide. Choose company, or list the ' + r.scope.kind + '.');
      else (r.scope.ids || []).forEach(function (id) {
        if (!by[id]) bad(r, 'scope-ref', 'Scope names ' + id + ', which does not exist.');
      });
      // approval
      if (r.status === 'approved') {
        if (!r.approvedAt || !r.approvedBy) bad(r, 'approval', 'Approved without who and when.');
        if (!r.reviewDate && !r.noExpiry) bad(r, 'review-date', 'Approved without a review date.');
        if (!r.source) bad(r, 'source', 'Approved without a source.');
        if (!(r.rev >= 1)) bad(r, 'rev', 'Approved without a revision number.');
      }
      // unresolved template placeholders in approved wording, such as [Company Name]
      if (r.status === 'approved' && /\[(?:[A-Z][A-Za-z\/ ]{2,40})\]/.test(String(r.wording || '')))
        bad(r, 'placeholder', 'Approved wording still holds a template placeholder.');
      // proof
      if ((r.type === 'proof') && r.status === 'approved' && !(r.proofLink || r.source))
        bad(r, 'proof-link', 'A number needs a source or proof link.');
      // pinned inserts
      insertsOf(r.wording).forEach(function (ins) {
        var t = by[ins.tag];
        if (!t) bad(r, 'insert-ref', 'Inserts ' + ins.tag + ', which does not exist.');
        else if (ins.rev > (t.rev || 0)) bad(r, 'insert-rev', 'Pinned to revision ' + ins.rev + ' of ' + ins.tag + ', which has only ' + (t.rev || 0) + '.');
        else if (ins.tag === r.tag) bad(r, 'insert-self', 'A record cannot insert itself.');
      });
      // variants: one level, same type, own proof for any new number
      if (r.variantOf) {
        var o = by[r.variantOf];
        if (!o) bad(r, 'variant-ref', 'Variant of ' + r.variantOf + ', which does not exist.');
        else {
          if (o.variantOf) bad(r, 'variant-depth', 'A variant points to the original only, one level deep.');
          if (o.type !== r.type) bad(r, 'variant-type', 'A variant has the same type as its original.');
          if (!r.reason) bad(r, 'variant-reason', 'A variant needs a one-line reason.');
          var known = numbersIn(o.wording);
          numbersIn(r.wording).forEach(function (n) {
            if (known.indexOf(n) < 0 && !r.proofLink) bad(r, 'variant-new-number', 'Adds ' + n + ' without its own proof link.');
          });
        }
      }
    });
    return errs;
  }

  // Everything that points at a record: inserts, variants, and scope lists. Feeds "used in" and reconcile.
  function dependents(tag, records) {
    var out = { inserts: [], variants: [], scopes: [] };
    records.forEach(function (r) {
      if (r.tag === tag) return;
      if (insertsOf(r.wording).some(function (i) { return i.tag === tag; })) out.inserts.push(r.tag);
      if (r.variantOf === tag) out.variants.push(r.tag);
      if (r.scope && (r.scope.ids || []).indexOf(tag) >= 0) out.scopes.push(r.tag);
    });
    return out;
  }

  // Zombie rule: a record feeds outputs only when approved and in date.
  function usable(r, now) {
    if (!r || r.status !== 'approved') return false;
    if (r.noExpiry) return true; // legal text set to never expire, with a logged reason
    return !!r.reviewDate && new Date(r.reviewDate).getTime() >= new Date(now).getTime();
  }
  // Why a record is held back. Null when it is usable.
  function holdReason(r, now) {
    if (usable(r, now)) return null;
    if (!r) return 'missing';
    if (r.status === 'approved') return 'past review date';
    return r.status;
  }

  var api = {
    TAG_TYPES: TAG_TYPES, STATUSES: STATUSES, SCOPE_KINDS: SCOPE_KINDS,
    parseTag: parseTag, nextTag: nextTag, scopeOf: scopeOf, inScope: inScope,
    insertsOf: insertsOf, numbersIn: numbersIn, validate: validate, dependents: dependents,
    usable: usable, holdReason: holdReason
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RobSchema = api;
})(typeof window !== 'undefined' ? window : this);
