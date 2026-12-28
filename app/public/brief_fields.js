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
    'offer.proof': 'Proof', 'offer.delivery': 'How it is delivered', 'offer.keywords': 'Keywords', 'offer.competitors': 'Competitors', 'offer.diff': 'What sets it apart',
    'voice.summary': 'Voice summary', 'voice.words': 'Words', 'voice.principles': 'Principles', 'voice.tone': 'Tone by context', 'voice.mechanics': 'Mechanics', 'voice.hashtags': 'Hashtags', 'voice.samples': 'Writing samples',
    'competitors.set': 'Comparison set', 'diff.set': 'What a rival could not say', 'off.never': 'Not to say', 'off.results': 'Results disclaimer'
  };
  // A part with no plain name here is named from its last word, never shown as a path.
  function plain(k) { return LABEL[k] || String(k || 'Entry').split('.').pop().replace(/^./, function (c) { return c.toUpperCase(); }); }
  var FIELDS = {
    keyMessages: { title: 'Key messages', choose: 'Choose key messages', question: 'The claims to make: positioning, what only this company can say, and the product\'s own messaging.',
      from: ['narrative.positioning', 'purpose.mission', 'narrative.descriptions', 'narrative.diff', 'diff.set', 'messaging.offer'],
      byType: { brand_awareness: ['purpose.vision', 'narrative.problem', 'narrative.how'] } },
    proof: { title: 'Proof', choose: 'Choose proof', question: 'What backs the message up? Approved numbers and customers that may be named.',
      from: ['proof.numbers', 'proof.refs', 'offer.proof'] },
    audience: { title: 'Who it is for', choose: 'Choose who it is for', question: 'Which ideal customer is this written for?',
      from: ['audience.icp'] },
    competitors: { title: 'Comparison set', choose: 'Choose who this responds to', question: 'Which rivals does this brief respond to? Their approved strengths and weaknesses go with the brief.',
      from: ['competitors.set'] },
    cta: { title: 'Call to action', choose: 'Choose a call to action', question: 'Which approved call to action or contact should the reader be sent to?',
      from: ['narrative.cta', 'narrative.contact'] }
  };
  function kind(input) { var m = /^p\.[^.]+\.(.+)$/.exec(input || ''); if (!m) return input || ''; return m[1] === 'messaging' ? 'messaging.offer' : 'offer.' + m[1]; }
  // type is the brief's objective type; a few fields take extra parts for some types (brand awareness also draws on the story).
  function parts(field, type) { var F = FIELDS[field]; return F ? F.from.concat(F.byType && F.byType[type] || []) : []; }
  function fits(field, input, type) { return parts(field, type).indexOf(kind(input)) > -1; }
  // The offering an entry belongs to, when it is an offering entry and the name is known: offers is { 'p.<id>': 'Name' }.
  function offerOf(input, offers) { var m = /^(p\.[^.]+)\./.exec(input || ''); return m && offers && offers[m[1]] || ''; }
  function label(input, offers) { var k = kind(input), l = plain(k), o = offerOf(input, offers); return o ? o + ': ' + l : l; }
  function isOffer(input) { var k = kind(input); return k === 'messaging.offer' || k.indexOf('offer.') === 0; }
  var norm = function (t) { return String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); };
  // The offering an entry is about, as 'p.<id>'; '' when it is about the company; 'unknown' for an older offering entry whose name is not a current offering (it is left out of scoped lists).
  // Offering entries are stored as p.<id>.<part>; older flat entries (Offer messaging, Features) carry the offering's name as the entry name.
  function ownerOf(e, offers) { var m = /^(p\.[^.]+)\./.exec(e.input || ''); if (m) return m[1]; if (!isOffer(e.input)) return '';
    var n = norm(e.name), id; for (id in (offers || {})) if (norm(offers[id]) === n) return id; return 'unknown'; }
  // scope: { offering: 'p.<id>' | 'company' | '' (not chosen yet), offers: { 'p.<id>': 'Name' } }.
  // Company-level entries are available to every brief. An entry about one offering is available only when that offering is the brief's product.
  function allows(field, e, scope) { if (!fits(field, e.input, scope && scope.type)) return false; var o = ownerOf(e, scope && scope.offers); if (!o) return true; return !!scope && scope.offering === o; }
  // The input's plain name, led by the offering when the entry is about one.
  function labelFor(e, offers) { var o = ownerOf(e, offers), l = plain(kind(e.input)); return o && offers && offers[o] ? offers[o] + ': ' + l : l; }
  // May an agent reword an approved entry? Figures, references, calls to action, rules and set-piece lines are used as written. Everything else may be shortened or
  // recast (person, tense, length) as long as the meaning and every figure stay. A person can change either answer for one entry.
  var VERBATIM = ['proof.numbers', 'proof.refs', 'offer.proof', 'narrative.cta', 'narrative.contact', 'narrative.terms', 'off.never', 'off.results', 'off.disclaimer', 'off.copyright', 'off.tm', 'off.privacy', 'voice.words'];
  function defaultUse(input, name) { return VERBATIM.indexOf(kind(input)) > -1 || /\b(tagline|boilerplate|slogan|disclaimer|descriptor line|sign-off)\b/i.test(String(name || '')) ? 'verbatim' : 'may_adapt'; }
  function order(field, input, type) { var i = parts(field, type).indexOf(kind(input)); return i < 0 ? 999 : i; }
  // One line per field for a prompt: which harness inputs it may cite.
  function guide() { return Object.keys(FIELDS).map(function (f) { var x = FIELDS[f].byType && FIELDS[f].byType.brand_awareness; return '- ' + f + ': ' + FIELDS[f].from.map(function (k) { return LABEL[k]; }).join(', ') + (x ? ' (for a brand awareness brief, also: ' + x.map(function (k) { return LABEL[k]; }).join(', ') + ')' : ''); }).join('\n'); }
  // Extra fields per asset type, shared by the screen and the server. Each is [key, label, placeholder].
  var ASSET_FIELDS = {
    // The deliverable only: what is being made, in what format and size. Never a field the writer fills (no subject line, preview text, headline or image direction).
    email: [['sender', 'Sender name and role', ''], ['format', 'Format', 'Plain text or HTML'], ['footer', 'Required footer elements', 'For example unsubscribe link and address']],
    paid_ad: [['channel', 'Channel', 'LinkedIn, Meta or Google'], ['variants', 'Number of variants', ''], ['format', 'Format', 'Image, video or text'], ['size', 'Image size', 'For example 1200x627'],
      ['limits', 'Field limits', 'Say what each counts: headline or body, characters or words, link included or not']],
    social_post: [['channel', 'Channel', ''], ['count', 'Number of posts or slides', ''], ['size', 'Size', 'For example 1080x1350'],
      ['limits', 'Field limits', 'Say what each counts: per post or per slide, body or caption, characters or words, link included or not']],
    one_pager: [['size', 'Page size', 'For example US Letter'], ['medium', 'Print or digital', '']],
    video: [['format', 'Format', ''], ['length', 'Length', ''], ['size', 'Size or aspect ratio', '']],
    slide_deck: [['format', 'Format', 'For example PowerPoint or PDF'], ['length', 'Number of slides', ''], ['size', 'Slide size', 'For example 16:9']],
    landing_page: [['format', 'Format', ''], ['length', 'Length or number of sections', ''], ['size', 'Page width or breakpoints', '']]
  };
  return { defaultUse: defaultUse, ASSET_FIELDS: ASSET_FIELDS, plain: plain, parts: parts, FIELDS: FIELDS, LABEL: LABEL, kind: kind, fits: fits, allows: allows, ownerOf: ownerOf, isOffer: isOffer, label: label, labelFor: labelFor, offerOf: offerOf, order: order, guide: guide };
});
