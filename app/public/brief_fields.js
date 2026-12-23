/* Which parts of the harness feed which field of a brief. One list, used by the brief screen (what each picker offers) and by the server
   (what a Robinson draft may cite), so the two cannot drift apart. Plain script: runs in the browser and in Node. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.BriefFields = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // The harness input each entry belongs to, in plain words. Offering entries are stored as p.<offering id>.<part> and are read as offer.<part>.
  var LABEL = {
    'purpose.mission': 'Mission', 'purpose.vision': 'Vision', 'purpose.values': 'Values',
    'narrative.problem': 'The problem', 'narrative.positioning': 'Positioning', 'narrative.descriptions': 'Descriptions', 'narrative.terms': 'Category terms',
    'narrative.diff': 'Company-wide differentiators', 'proof.numbers': 'Company-wide numbers', 'proof.refs': 'Customer references', 'narrative.how': 'How it works',
    'narrative.cta': 'Calls to action', 'narrative.contact': 'Contact',
    'audience.icp': 'Ideal customer', 'audience.roles': 'Buying roles', 'audience.process': 'Decision process', 'audience.cares': 'Priorities',
    'audience.mind': 'State of mind', 'audience.channels': 'Information sources', 'audience.decisions': 'Past decisions', 'audience.questions': 'Buyer questions',
    'offer.description': 'Offer description', 'offer.category': 'Category', 'offer.questions': 'Search questions', 'offer.problem': 'The problem it solves',
    'offer.features': 'Features', 'offer.builtfor': 'Who it was built for', 'messaging.offer': 'Offer messaging',
    'competitors.set': 'Comparison set', 'diff.set': 'What a rival could not say', 'off.never': 'Not to say'
  };
  var FIELDS = {
    keyMessages: { title: 'Key messages', choose: 'Choose key messages', question: 'What should the audience take away? These are the claims and the story.',
      from: ['narrative.positioning', 'purpose.mission', 'purpose.vision', 'narrative.problem', 'narrative.how', 'narrative.diff', 'diff.set', 'messaging.offer', 'offer.problem', 'offer.features', 'offer.description', 'narrative.descriptions'] },
    proof: { title: 'Proof', choose: 'Choose proof', question: 'What backs the message up? Approved numbers and customers that may be named.',
      from: ['proof.numbers', 'proof.refs'] },
    audience: { title: 'Who it is for', choose: 'Choose who it is for', question: 'Which buyer is this written for, and what do they care about?',
      from: ['audience.icp', 'audience.roles', 'audience.cares', 'audience.mind', 'audience.process', 'audience.channels', 'audience.decisions', 'audience.questions', 'offer.builtfor'] },
    cta: { title: 'Call to action', choose: 'Choose a call to action', question: 'Which approved call to action or contact should the reader be sent to?',
      from: ['narrative.cta', 'narrative.contact'] }
  };
  function kind(input) { var m = /^p\.[^.]+\.(.+)$/.exec(input || ''); if (!m) return input || ''; return m[1] === 'messaging' ? 'messaging.offer' : 'offer.' + m[1]; }
  function fits(field, input) { return !!FIELDS[field] && FIELDS[field].from.indexOf(kind(input)) > -1; }
  // The offering an entry belongs to, when it is an offering entry and the name is known: offers is { 'p.<id>': 'Name' }.
  function offerOf(input, offers) { var m = /^(p\.[^.]+)\./.exec(input || ''); return m && offers && offers[m[1]] || ''; }
  function label(input, offers) { var k = kind(input), l = LABEL[k] || input || 'Entry', o = offerOf(input, offers); return o ? o + ': ' + l : l; }
  function order(field, input) { var i = FIELDS[field] ? FIELDS[field].from.indexOf(kind(input)) : -1; return i < 0 ? 999 : i; }
  // One line per field for a prompt: which harness inputs it may cite.
  function guide() { return Object.keys(FIELDS).map(function (f) { return '- ' + f + ': ' + FIELDS[f].from.map(function (k) { return LABEL[k]; }).join(', '); }).join('\n'); }
  return { FIELDS: FIELDS, LABEL: LABEL, kind: kind, fits: fits, label: label, offerOf: offerOf, order: order, guide: guide };
});
