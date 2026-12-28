/* Briefs screen. All text is set with textContent. The server holds the rules (what may be cited, the gates, what each export leaves out);
   this page only shows them and sends changes. */
(function () {
  'use strict';
  var TYPES = { brand_awareness: 'Brand awareness', demand_generation: 'Demand generation', product_launch: 'Product launch', competitive_response: 'Competitive response' };
  var VIS = { public: 'Public', customer: 'Customer-facing', internal: 'Internal only' };
  var KINDS = { social_post: ['Social posts', 'Posts under 200 words, each ends with the call to action'], slide_deck: ['Slide deck', 'Up to 12 slides'], battlecard: ['Battlecard', '1 page, front and back'],
    rep_training_note: ['Rep training note', '1 page, for the sales team only'], one_pager: ['One pager', '1 page'], video: ['Video', 'Up to 3 minutes, ends with the call to action'],
    landing_page: ['Landing page', '1 page with one call to action'], email: ['Email', 'Under 150 words, one call to action'], paid_ad: ['Paid ads', 'Within the channel limits, each ends with the call to action'], other: ['Other', ''] };
  var STATE = { draft: 'Draft', in_review: 'In review', approved: 'Approved', out_of_date: 'Out of date' };
  var app = document.getElementById('app'), q = new URLSearchParams(location.search);
  var BF = window.BriefFields, S = { cid: q.get('c') || '', clients: [], name: '', approved: [], offers: {}, offerList: [], briefs: [], cur: null, f: null, dirty: false, tab: 'brief', asset: '', spec: null, menu: false, msg: '', busy: false };

  function h(tag, attrs) { var e = document.createElement(tag), kids = Array.prototype.slice.call(arguments, 2);
    Object.keys(attrs || {}).forEach(function (k) { var v = attrs[k]; if (v == null || v === false) return; if (k === 'class') e.className = v; else if (k.slice(0, 2) === 'on') e[k] = v; else if (k === 'value') e.value = v; else e.setAttribute(k, v === true ? '' : v); });
    (function add(list) { list.forEach(function (c) { if (c == null || c === false) return; if (Array.isArray(c)) add(c); else e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); })(kids); return e; }
  function api(method, path, body) { return fetch('/api/clients/' + encodeURIComponent(S.cid) + path, { method: method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
    .then(function (r) { if (r.status === 401) { location.replace('/signin?next=' + encodeURIComponent(location.pathname + location.search + location.hash)); throw new Error('signed out'); }
      return r.text().then(function (t) { var j = null; try { j = JSON.parse(t); } catch (e) {} return { s: r.status, j: j, t: t, r: r }; }); }); }
  var say = function (m) { S.msg = m; render(); };
  var blank = function () { return { title: '', type: 'product_launch', offering: null, objective: '', proposition: { text: '', reasonToBelieve: null }, keyMessages: [], proof: [], references: [], competitors: [], cta: { action: '', pointsTo: null }, doNot: '', audience: { who: [], event: '' }, anchor: null, assets: [], linked: [], internalInputs: [] }; };
  var INTERNAL_KINDS = ['battlecard', 'rep_training_note'];
  var RULE_INPUTS = ['voice.summary', 'voice.principles', 'voice.tone', 'voice.mechanics', 'voice.words', 'off.never'];
  var ruleLine = function () { var n = S.approved.filter(function (e) { return RULE_INPUTS.indexOf(e.input) > -1; }).length, d = S.approved.some(function (e) { return e.input === 'off.results'; });
    return n ? n + ' approved voice and compliance ' + (n === 1 ? 'entry' : 'entries') + ' for ' + S.name + (d ? ' and its results disclaimer' : '') + ' apply to every asset.' : d ? 'The approved results disclaimer for ' + S.name + ' applies to every asset. No voice or compliance entries are approved yet.' : 'No voice or compliance entries are approved for ' + S.name + ' yet, so no wording rules apply.'; };
  var copyOf = function (b) { var f = JSON.parse(JSON.stringify(b)); ['id', 'status', 'storedStatus', 'changed', 'cited', 'version', 'history', 'review', 'builtOn', 'createdAt', 'createdBy', 'updatedAt', 'approvedAt', 'approvedBy'].forEach(function (k) { delete f[k]; }); return f; };
  var entry = function (t) { return S.approved.filter(function (e) { return e.tag === t; })[0] || (S.cur && S.cur.cited && S.cur.cited[t] && Object.assign({ tag: t }, S.cur.cited[t])) || { tag: t, name: t, wording: '' }; };
  // The reason to believe must stay one of the brief's own key messages or proof, so it is cleared when the entry it points to is taken out.
  var edit = function (fn) { fn(); var f = S.f, p = f && f.proposition; if (p && p.reasonToBelieve && f.keyMessages.indexOf(p.reasonToBelieve) < 0 && f.proof.indexOf(p.reasonToBelieve) < 0) p.reasonToBelieve = null; S.dirty = true; S.msg = ''; var old = document.getElementById('msg'); if (old) old.remove(); paintReady(); };

  // ---- load
  function boot() {
    fetch('/api/me').then(function (r) { if (r.status === 401) { location.replace('/signin?next=' + encodeURIComponent(location.pathname + location.search + location.hash)); throw new Error('signed out'); } return r.json(); }).then(function (me) {
      // The brief belongs to the client the person is working in, which the main app passes as ?c=. There is no choice here: without a client of theirs, they go back to the main app to pick one.
      S.clients = me.clients || []; if (!S.cid || S.clients.indexOf(S.cid) < 0) { location.replace('/proto'); return; }
      // The brief belongs to this client; remember it so the main app opens on the same one, and show the platform shell around the page.
      try { localStorage.setItem('rob_client', S.cid); } catch (e) {}
      return loadClient().then(function () { S.nav = S.nav || window.PlatformNav.mount(document.getElementById('shell'), { active: 'Briefs', clientName: S.name }); S.nav.setClient(S.name); route(); }); }).catch(function (e) { if (e.message !== 'signed out') app.textContent = 'Could not load: ' + e.message; });
  }
  function loadClient() {
    return Promise.all([api('GET', '/records'), api('GET', '/briefs'), fetch('/api/store/clients').then(function (r) { return r.json(); }), api('GET', '/offerings'), api('GET', '/briefs/entry-use')]).then(function (x) {
      S.uses = x[4] && x[4].s === 200 ? x[4].j || {} : {};
      S.offers = {}; S.offerList = []; (x[3].j || []).forEach(function (o) { if (o && o.id && o.name) { S.offers['p.' + o.id] = String(o.name); if (!o.retired) S.offerList.push({ id: 'p.' + o.id, name: String(o.name) }); } });
      S.approved = (x[0].j || []).filter(function (r) { return r.status === 'approved' && (r.name || r.wording); }).map(function (r) { return { tag: r.tag, name: String(r.name || '').trim(), wording: String(r.wording || '').replace(/^Wording: /, '').trim(), input: r.legacy && r.legacy.key || '' }; });
      S.briefs = x[1].j || []; var c = (x[2] || []).filter(function (c) { return c.id === S.cid; })[0]; S.name = c && c.data && c.data.name || S.cid; });
  }
  function route() {
    var id = decodeURIComponent((location.hash || '').slice(1)); S.menu = false; S.msg = ''; S.tried = false; S.tab = 'brief'; S.spec = null; S.rt = { data: null, paste: '', asset: '', note: '', draft: {} };
    if (!id) { S.cur = null; S.f = null; S.dirty = false; return render(); }
    if (id === 'new') { S.cur = null; S.f = blank(); S.f.type = S.offerList.length ? 'product_launch' : 'brand_awareness'; if (!S.offerList.length) S.f.offering = { id: 'company', name: 'Company-wide' }; S.dirty = false; return render(); }
    api('GET', '/briefs/' + encodeURIComponent(id)).then(function (r) { if (r.s !== 200) { S.msg = (r.j && r.j.error) || 'No such brief.'; S.cur = null; S.f = null; return render(); }
      S.cur = r.j; S.f = copyOf(r.j); S.dirty = false; S.asset = (r.j.assets[0] || {}).id || ''; render(); loadReturns(); });
  }
  window.addEventListener('hashchange', route);

  // ---- pickers
  function dlg(title, body, foot) { var w = h('div', { class: 'scrim', role: 'dialog', 'aria-modal': 'true', onclick: function (e) { if (e.target === w) w.remove(); } }, h('div', { class: 'dlg' }, h('h2', null, title), body, foot)); document.body.appendChild(w); return w; }
  var labelOf = function (e) { return BF.labelFor(e, S.offers); };
  var scope = function () { return { offering: S.f && S.f.offering && S.f.offering.id || '', offers: S.offers, type: S.f && S.f.type }; };
  // field is a key of BriefFields.FIELDS. The list holds only the harness inputs that belong to that field, grouped by input; the rest are one click away.
  function pickEntries(current, done, field) {
    var F = BF.FIELDS[field], sel = new Set(current), all = false, list = h('div', { class: 'pick' }), f = h('input', { class: 'fld', placeholder: 'Search these entries', 'aria-label': 'Search these entries' }), more = h('button', { class: 'pill sm', type: 'button' }), w;
    var clip = function (t, n) { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trim() + '…' : t; };
    function row(e) { var c = h('input', { type: 'checkbox', onchange: function () { if (c.checked) sel.add(e.tag); else sel.delete(e.tag); } }); c.checked = sel.has(e.tag);
      return h('label', null, c, h('span', null, h('b', null, clip(e.name || e.wording, 140)), e.name ? h('div', { class: 'cap' }, clip(e.wording, 160)) : null)); }
    function groups(rows, title) { var by = {}, keys = []; rows.forEach(function (e) { var k = labelOf(e); if (!by[k]) { by[k] = []; keys.push(k); } by[k].push(e); });
      if (title && keys.length) list.appendChild(h('p', { class: 'lab', style: 'margin-top:18px' }, title));
      keys.forEach(function (k) { list.appendChild(h('p', { class: 'lab', style: 'margin:12px 0 4px' }, k + ' (' + by[k].length + ')')); by[k].forEach(function (e) { list.appendChild(row(e)); }); }); }
    function draw() { var t = f.value.toLowerCase(), match = function (e) { return !t || (e.name + ' ' + e.wording + ' ' + labelOf(e)).toLowerCase().indexOf(t) > -1; }; list.textContent = '';
      var inField = S.approved.filter(function (e) { return BF.allows(field, e, scope()) && match(e); }).sort(function (a, b) { return BF.order(field, a.input, scope().type) - BF.order(field, b.input, scope().type); });
      var others = S.approved.filter(function (e) { return !BF.allows(field, e, scope()) && match(e) && (all || sel.has(e.tag)); }).slice(0, 200);
      groups(inField); groups(others, all ? 'Other approved entries' : 'Already cited, from other parts of the harness');
      // The sections that fit a field are the same for every client. One with nothing approved is named, not hidden.
      var none = BF.parts(field, scope().type).filter(function (k) { return (scope().offering || !BF.isOffer(k)) && !S.approved.some(function (e) { return BF.kind(e.input) === k && BF.allows(field, e, scope()); }); });
      if (none.length && !t) list.appendChild(h('p', { class: 'cap', style: 'margin-top:16px' }, 'Nothing approved yet for ' + none.map(BF.plain).join(', ') + '.'));
      if (!inField.length && !others.length) list.appendChild(h('p', { class: 'cap' }, t ? 'No entry here matches.' : 'Nothing is approved here yet. Approve entries under ' + BF.parts(field, scope().type).slice(0, 4).map(function (k) { return BF.LABEL[k]; }).join(', ') + ' in the harness, or show every approved entry.'));
      if (!scope().offering && S.approved.some(function (e) { return BF.fits(field, e.input, scope().type) && BF.ownerOf(e, S.offers); })) list.insertBefore(h('p', { class: 'cap', style: 'color:var(--ink)' }, 'Choose a product at the top of Strategy to also see its own entries.'), list.firstChild);
      more.textContent = all ? 'Show only entries that fit' : 'Show every approved entry'; }
    f.oninput = draw; more.onclick = function () { all = !all; draw(); }; draw();
    w = dlg(F.title, h('div', null, h('p', { class: 'cap' }, F.question + ' Only approved entries are listed.'), f, list),
      h('div', { class: 'row' }, h('button', { class: 'pill pri', type: 'button', onclick: function () { w.remove(); done(Array.from(sel)); } }, 'Use these'), h('button', { class: 'pill', type: 'button', onclick: function () { w.remove(); } }, 'Cancel'), more)); f.focus();
  }
  function ask(title, label, ok, done) { var t = h('textarea', { class: 'fld', 'aria-label': label, placeholder: label }), w = dlg(title, t, h('div', { class: 'row', style: 'margin-top:12px' },
    h('button', { class: 'pill pri', type: 'button', onclick: function () { if (t.value.trim().length < 3) { t.focus(); return; } w.remove(); done(t.value.trim()); } }, ok), h('button', { class: 'pill', type: 'button', onclick: function () { w.remove(); } }, 'Cancel'))); t.focus(); }

  // ---- actions
  var slug = function (t) { return String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'asset'; };
  function tidyIds(f) { // new assets get an id that says what they are, such as email-1, never one made from the title; every reference follows it
    var used = new Set(f.assets.filter(function (a) { return !/^a\d+$/.test(a.id); }).map(function (a) { return a.id; })), map = {};
    f.assets.forEach(function (a) { if (!/^a\d+$/.test(a.id)) return; var n = String(a.kind || 'other').replace(/_/g, '-'), i = 1; while (used.has(n + '-' + i)) i++; var id = n + '-' + i; used.add(id); map[a.id] = id; a.id = id; });
    f.internalInputs.forEach(function (x) { x.approvedFor = (x.approvedFor || []).map(function (y) { return map[y] || y; }); });
    if (f.cta.pointsTo && f.cta.pointsTo.kind === 'asset' && map[f.cta.pointsTo.value]) f.cta.pointsTo.value = map[f.cta.pointsTo.value]; }
  // What the author still has to do before Send for review. It repaints on every change, so it never names something already fixed.
  function icpApproved() { return S.approved.some(function (e) { return e.input === 'audience.icp'; }); }
  function paintReady() { var el = document.getElementById('ready'); if (!el) return; el.textContent = ''; el.className = '';
    if (!S.tried || !S.f || (S.cur && S.cur.status !== 'draft')) return; var g = BF.gaps(S.f, icpApproved(), false); if (!g.length) return;
    el.className = 'banner warn'; el.appendChild(h('b', null, 'Still needed before review')); g.forEach(function (x) { el.appendChild(h('div', { style: 'margin-top:6px' }, x)); }); }
  function save() { var f = S.f, bare = f.assets.filter(function (a) { return !String(a.title || '').trim(); });
    if (bare.length) { S.tried = true; S.msg = 'Not saved. Give ' + (bare.length === 1 ? 'this asset a title' : 'these assets titles') + ': ' + bare.map(function (a) { return (KINDS[a.kind] || ['Asset'])[0]; }).join(', ') + '.'; render();
      var box = Array.prototype.filter.call(document.querySelectorAll('.as input[aria-label="Title"]'), function (i) { return !i.value.trim(); }); box.forEach(function (i) { i.setAttribute('aria-invalid', 'true'); }); if (box[0]) box[0].focus(); return Promise.resolve(null); }
    S.tried = true; tidyIds(f); return (S.cur ? api('PUT', '/briefs/' + encodeURIComponent(S.cur.id), f) : api('POST', '/briefs', f)).then(function (r) {
    if (r.s !== 200) { say((r.j && r.j.error) || 'Not saved.'); return null; }
    S.cur = r.j; S.f = copyOf(r.j); S.dirty = false; S.msg = 'Saved.'; if (location.hash !== '#' + r.j.id) { history.replaceState(null, '', location.pathname + location.search + '#' + r.j.id); } S.spec = null;
    return loadClient().then(function () { render(); return r.j; }); }); }
  function act(path, body, ok) { return api('POST', '/briefs/' + encodeURIComponent(S.cur.id) + path, body).then(function (r) {
    if (r.s === 409 && r.j && r.j.unresolved) { exceptions(r.j.unresolved, r.j.error, function (list) { act(path, Object.assign({}, body, { overrides: list }), ok); }, path === '/submit' ? 'Send for review with these reasons' : 'Approve with these reasons'); return; }
    if (r.s !== 200) { if (r.j && r.j.missing && S.f) { S.tried = true; S.msg = ''; render(); return; } say((r.j && r.j.error) || 'Not done.'); return; } S.cur = r.j; S.f = copyOf(r.j); S.dirty = false; S.msg = ok; S.spec = null; loadClient().then(render); }); }
  // The brief breaks a brand rule. The person fixes the wording, or gives a reason for each hit and goes on. The reasons are kept with the brief.
  function exceptions(hits, msg, done, go) {
    var boxes = hits.map(function (x) { return h('textarea', { class: 'fld', 'aria-label': 'Reason for ' + x.phrase, placeholder: 'Why this wording is acceptable here', rows: '2' }); }), err = h('p', { class: 'cap', style: 'color:#b3261e' }), w;
    w = dlg('Check this brief before it goes on', h('div', null, h('p', { class: 'cap' }, msg), hits.map(function (x, i) { return h('div', { style: 'margin:12px 0' }, h('p', { style: 'margin:0 0 6px;font-weight:600' }, x.message), boxes[i]); }), err),
      h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { class: 'pill pri', type: 'button', onclick: function () {
        var list = []; for (var i = 0; i < hits.length; i++) { var v = boxes[i].value.trim(); if (v.length < 5) { err.textContent = 'Give a reason of at least 5 characters for each one.'; boxes[i].focus(); return; } list.push({ key: hits[i].key, reason: v }); }
        w.remove(); done(list); } }, go), h('button', { class: 'pill', type: 'button', onclick: function () { w.remove(); } }, 'Fix the wording'))); boxes[0].focus(); }
  function rulesCard(b) {
    var open = (b.warnings || []).filter(function (x) { return !x.overridden; }), done = b.exceptions || [];
    return h('div', { class: 'banner warn' }, h('b', null, open.length ? 'Check before review' : 'Exceptions, with reasons'),
      open.map(function (x) { return h('div', { style: 'margin-top:6px' }, x.message); }),
      open.length ? h('div', { class: 'cap', style: 'margin:8px 0 0' }, 'You can save with this. Sending for review needs each one fixed, or a reason for it. Reasons go to the agents with the brief.') : null,
      done.map(function (x) { return h('div', { class: 'cap', style: 'margin:6px 0 0' }, x.label + ': "' + x.phrase + '". ' + (x.entry ? 'Rule ' + x.entry + ': ' : '') + x.rule + '. Reason: ' + x.reason + ' (' + x.by + ')'); })); }
  var withSave = function (fn) { return function () { if (S.busy) return; S.busy = true; (S.dirty || !S.cur ? save() : Promise.resolve(S.cur)).then(function (b) { S.busy = false; if (b) fn(); }).catch(function () { S.busy = false; }); }; };
  function download(name, blob) { var u = URL.createObjectURL(blob), a = h('a', { href: u, download: name }); document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 4000); }
  // The asset the agent spec is for: the one chosen on the For agents tab, else the first. A brief built in this visit has none chosen yet, and a saved asset can be renamed.
  var pickAsset = function () { var a = S.cur && S.cur.assets || []; return a.some(function (x) { return x.id === S.asset; }) ? S.asset : (a[0] && a[0].id) || ''; };
  function exportSpec() { S.asset = pickAsset(); if (!S.asset) { say('Add an asset first.'); return; } api('GET', '/briefs/' + encodeURIComponent(S.cur.id) + '/export/spec?download=1&asset=' + encodeURIComponent(S.asset)).then(function (r) {
    if (r.s !== 200) { say((r.j && r.j.error) || 'Not exported.'); return; } var n = ((r.r.headers.get('content-disposition') || '').match(/filename="([^"]+)"/) || [])[1] || 'spec.json'; download(n, new Blob([r.t], { type: 'application/json' })); say('Saved ' + n + '.'); }); }
  function loadSpec() { if (S.cur) S.asset = pickAsset(); if (!S.cur || !S.asset) { S.spec = null; return; } var id = S.cur.id, a = S.asset;
    api('GET', '/briefs/' + encodeURIComponent(id) + '/export/spec?asset=' + encodeURIComponent(a)).then(function (r) { if (S.cur && S.cur.id === id && S.asset === a) { S.spec = r.s === 200 ? JSON.stringify(r.j, null, 2) : ((r.j && r.j.error) || 'No spec.'); render(); } }); }

  // ---- parts
  var fld = function (v, on, ph, extra) { return h('input', Object.assign({ class: 'fld', value: v || '', placeholder: ph || '', 'aria-label': ph || '', oninput: function (e) { edit(function () { on(e.target.value); }); } }, extra)); };
  var area = function (v, on, ph) { return h('textarea', { class: 'fld', value: v || '', placeholder: ph || '', 'aria-label': ph || '', oninput: function (e) { edit(function () { on(e.target.value); }); } }); };
  // How an agent may treat this entry's wording. It is a property of the entry, so it changes everywhere the entry is cited.
  function useSel(e) { var cur = S.uses[e.tag] || BF.defaultUse(e.input, e.name), s = h('select', { class: 'fld', 'aria-label': 'How agents may use this entry', title: 'Used as written: agents copy the wording. May adapt: agents may shorten it or change person or tense, keeping the meaning and every figure.',
      onchange: function (ev) { var v = ev.target.value; api('PUT', '/briefs/entry-use/' + encodeURIComponent(e.tag.replace(/^#/, '')), { use: v }).then(function (r) { if (r.s === 200) S.uses[e.tag] = v; else say((r.j && r.j.error) || 'Not saved.'); render(); }); } },
      [['verbatim', 'Use as written'], ['may_adapt', 'May adapt']].map(function (o) { return h('option', { value: o[0] }, o[1]); })); s.value = cur; return s; }
  function entryList(tags, setTags, label, field) {
    return h('div', { class: 'sec' }, h('p', { class: 'lab' }, label), field ? h('p', { class: 'cap', style: 'margin:0 0 8px' }, BF.FIELDS[field].question) : null, tags.map(function (t) { var e = entry(t);
      return h('div', { class: 'ent' }, h('div', null, h('b', null, e.name || e.wording), h('div', { class: 'm' }, (e.input ? labelOf(e) + (field && BF.fits(field, e.input, scope().type) && !BF.allows(field, e, scope()) ? ' (not this brief\'s product)' : '') + (e.name && e.wording ? '. ' : '') : '') + (e.name && e.wording ? e.wording.slice(0, 200) : '')) ),
        h('div', { class: 'use' }, useSel(e)),
        field === 'keyMessages' && tags.length > 1 ? h('div', { class: 'mv' }, [['\u2191', -1, 'Move up'], ['\u2193', 1, 'Move down']].map(function (m) { var i = tags.indexOf(t), j = i + m[1]; return h('button', { class: 'x', type: 'button', 'aria-label': m[2] + ': ' + t, disabled: j < 0 || j >= tags.length, onclick: function () { edit(function () { var n = tags.slice(); n.splice(j, 0, n.splice(i, 1)[0]); setTags(n); }); render(); } }, m[0]); })) : null,
        h('button', { class: 'x', type: 'button', 'aria-label': 'Remove ' + t, onclick: function () { edit(function () { setTags(tags.filter(function (x) { return x !== t; })); }); render(); } }, '×')); }),
      h('button', { class: 'pill sm', type: 'button', onclick: function () { pickEntries(tags, function (n) { edit(function () { setTags(n); }); render(); }, field); } }, tags.length ? 'Change ' + label.toLowerCase() : BF.FIELDS[field].choose)); }
  // A link is a placeholder until the author says it is the real one. Public and customer-facing assets cannot be approved with a placeholder.
  function linkFinal(f) {
    var pt = f.cta.pointsTo; if (!pt || pt.kind !== 'link' || !pt.value) return null; var open = f.assets.some(function (a) { return a.visibility !== 'internal'; });
    return h('label', { class: 'chk', style: 'display:flex;gap:8px;align-items:center;margin-top:8px' }, h('input', { type: 'checkbox', checked: !!pt.final, 'aria-label': 'This is the real link', onchange: function (e) { edit(function () { pt.final = e.target.checked; }); render(); } }),
      h('span', null, 'This is the real link', open ? h('span', { class: 'cap', style: 'display:block;margin:2px 0 0' }, pt.final ? 'Agents will treat it as final.' : 'Until it is ticked, this brief cannot be approved: it has public or customer-facing assets.') : h('span', { class: 'cap', style: 'display:block;margin:2px 0 0' }, 'Agents are told whether the link is final.'))); }
  // The one argument every asset makes. The reason to believe is picked from this brief's own key messages and proof, never typed.
  function proposition(f) {
    f.proposition = f.proposition || { text: '', reasonToBelieve: null }; var p = f.proposition, pool = f.keyMessages.concat(f.proof).filter(function (t, i, a) { return a.indexOf(t) === i; });
    var s = h('select', { class: 'fld', 'aria-label': 'Reason to believe', onchange: function (e) { edit(function () { p.reasonToBelieve = e.target.value || null; }); render(); } }, [h('option', { value: '' }, pool.length ? 'Choose the entry that backs it' : 'Choose key messages or proof first')].concat(pool.map(function (t) { var e = entry(t); return h('option', { value: t }, (e.name || e.wording || t).slice(0, 90)); })));
    s.value = p.reasonToBelieve || ''; if (!pool.length) s.disabled = true;
    return h('div', { class: 'sec' }, h('p', { class: 'lab' }, 'The one thing to say'), h('p', { class: 'cap', style: 'margin:0 0 8px' }, 'One sentence in plain words: the idea every asset makes, not the headline. The writer still writes the copy.'),
      area(p.text, function (v) { p.text = v; }, 'For example: reviews now take weeks, not quarters'), h('p', { class: 'lab', style: 'margin-top:12px' }, 'Reason to believe'), s); }
  function sel(opts, v, on, label) { var s = h('select', { class: 'fld', 'aria-label': label, onchange: function (e) { edit(function () { on(e.target.value); }); render(); } }, Object.keys(opts).map(function (k) { return h('option', { value: k }, Array.isArray(opts[k]) ? opts[k][0] : opts[k]); })); s.value = v; return s; }

  // A product with nothing approved under it gives agents nothing to go on.
  function noEntries(f) { var o = f.offering; if (!o || !o.id || o.id === 'company') return null; if (S.approved.some(function (e) { return BF.isOffer(e.input) && BF.ownerOf(e, S.offers) === o.id; })) return null;
    return h('p', { class: 'cap', style: 'margin:0 0 8px;color:#b3261e' }, (S.offers[o.id] || o.name) + ' has no approved entries yet. Agents will not know what it does, so approve its description and messaging in the harness first.'); }
  function strategy(f) {
    var pt = f.cta.pointsTo || { kind: 'link', value: '' };
    var target = pt.kind === 'asset' ? sel(f.assets.reduce(function (o, a) { o[a.id] = a.title; return o; }, { '': 'Choose an asset' }), pt.value, function (v) { f.cta.pointsTo = v ? { kind: 'asset', value: v } : null; }, 'Asset')
      : pt.kind === 'entry' ? sel(S.approved.filter(function (e) { return BF.fits('cta', e.input) || e.tag === pt.value; }).reduce(function (o, e) { o[e.tag] = (e.name || e.wording).slice(0, 70) + ' (' + labelOf(e) + ')'; return o; }, { '': S.approved.some(function (e) { return BF.fits('cta', e.input); }) ? 'Choose a call to action or contact' : 'No call to action or contact is approved yet' }), pt.value, function (v) { f.cta.pointsTo = v ? { kind: 'entry', value: v } : null; }, 'Call to action or contact entry')
      : (function () { var l = fld(pt.value, function (v) { f.cta.pointsTo = v ? { kind: 'link', value: v, final: false } : null; }, 'https://'); l.addEventListener('change', function () { render(); }); return l; })();
    var launch = f.type === 'product_launch';
    var prod = sel(S.offerList.reduce(function (o, x) { o[x.id] = x.name; return o; }, launch ? { '': 'Choose the product being launched' } : { '': 'Choose a product', company: 'Company-wide (no single product)' }), f.offering && (!launch || f.offering.id !== 'company') ? f.offering.id : '', function (v) { f.offering = v ? { id: v, name: v === 'company' ? 'Company-wide' : S.offers[v] } : null; }, 'Product');
    return h('div', { class: 'card' }, h('h2', null, 'Strategy'),
      h('div', { class: 'sec' }, h('p', { class: 'lab' }, 'Business objective'), h('div', { class: 'row', style: 'margin-bottom:8px' }, sel(TYPES, f.type, function (v) { f.type = v; if (v === 'product_launch' && f.offering && f.offering.id === 'company') f.offering = null; }, 'Objective type')),
        h('p', { class: 'lab', style: 'margin-top:12px' }, launch ? 'Product being launched' : 'Product'), h('p', { class: 'cap', style: 'margin:0 0 8px' }, launch ? 'A launch is about one product. Key messages and proof offer company-wide entries plus that product\'s own.' : 'The one product this brief is about, or the company as a whole.'), h('div', { class: 'row', style: 'margin-bottom:8px' }, prod),
        noEntries(f),
        area(f.objective, function (v) { f.objective = v; }, 'What this should achieve for the business')),
      f.type === 'competitive_response' ? entryList(f.competitors || [], function (t) { f.competitors = t; }, 'Comparison set', 'competitors') : null,
      proposition(f),
      entryList(f.keyMessages, function (t) { f.keyMessages = t; }, 'Supporting key messages', 'keyMessages'), entryList(f.proof, function (t) { f.proof = t; }, 'Proof', 'proof'),
      h('div', { class: 'sec' }, h('p', { class: 'lab' }, 'Call to action'), fld(f.cta.action, function (v) { f.cta.action = v; }, 'The action, in the words you want used'),
        h('div', { class: 'row', style: 'margin-top:8px' }, sel({ link: 'Sends them to a link', entry: 'Sends them to an approved call to action or contact', asset: 'Sends them to one of this brief\'s assets' }, pt.kind, function (v) { f.cta.pointsTo = { kind: v, value: '' }; }, 'Points to'), target),
        linkFinal(f)),
      h('div', { class: 'sec' }, h('p', { class: 'lab' }, 'Do not say · optional'), area(f.doNot, function (v) { f.doNot = v; }, 'Anything this brief must avoid, beyond the client wording rules')));
  }
  function audience(f) { return h('div', { class: 'card' }, h('h2', null, 'Audience'), entryList(f.audience.who, function (t) { f.audience.who = t; }, 'Who it is for', 'audience'),
    h('div', { class: 'sec' }, h('p', { class: 'lab' }, 'Compelling event · optional'), fld(f.audience.event, function (v) { f.audience.event = v; }, 'A date or moment that makes this timely'),
      h('div', { class: 'row', style: 'margin-top:8px' }, [['name', 'Event name'], ['dates', 'Dates'], ['venue', 'Venue'], ['booth', 'Booth']].map(function (k) { var ei = f.audience.eventInfo || {}; return fld(ei[k[0]] || '', function (v) { f.audience.eventInfo = f.audience.eventInfo || {}; f.audience.eventInfo[k[0]] = v; }, k[1] + ' · optional'); })))); }
  var defVis = function (k) { return INTERNAL_KINDS.indexOf(k) > -1 ? 'internal' : k === 'email' ? 'customer' : 'public'; };
  function execution(f) {
    var rows = f.assets.map(function (a, i) { var extra = BF.ASSET_FIELDS[a.kind] || []; return h('div', null, h('div', { class: 'as' }, sel(KINDS, a.kind, function (v) { var was = KINDS[a.kind][1]; var wasVis = defVis(a.kind); a.kind = v; if (!a.done || a.done === was) a.done = KINDS[v][1]; if (a.visibility === wasVis) a.visibility = defVis(v); }, 'Asset type'),
      fld(a.title, function (v) { a.title = v; }, 'Title'), sel(VIS, a.visibility, function (v) { a.visibility = v; }, 'Who sees it'), fld(a.done, function (v) { a.done = v; }, 'Done when'),
      h('button', { class: 'x', type: 'button', 'aria-label': 'Remove asset', onclick: function () { edit(function () { var id = a.id; f.assets.splice(i, 1); f.internalInputs.forEach(function (x) { x.approvedFor = (x.approvedFor || []).filter(function (y) { return y !== id; }); }); }); render(); } }, '×')),
      extra.length ? h('div', { class: 'row', style: 'margin:6px 0 10px' }, extra.map(function (k) { return fld((a.fields || {})[k[0]] || '', function (v) { a.fields = a.fields || {}; a.fields[k[0]] = v; }, k[1] + (k[2] ? ' (' + k[2] + ')' : '') + ' · optional'); })) : null); });
    return h('div', { class: 'card' }, h('h2', null, 'Execution'),
      h('div', { class: 'sec' }, h('p', { class: 'lab' }, 'Anchor asset · optional'), h('div', { class: 'row' }, fld(f.anchor && f.anchor.title, function (v) { f.anchor = v ? { title: v, kind: f.anchor && f.anchor.kind || '' } : null; }, 'The flagship piece the others point to, such as a webinar or a demo'),
        fld(f.anchor && f.anchor.kind, function (v) { if (f.anchor) f.anchor.kind = v; }, 'Kind, for example video'))),
      h('div', { class: 'sec' }, h('p', { class: 'lab' }, 'Assets to make'), rows, h('button', { class: 'pill sm', type: 'button', onclick: function () { edit(function () { f.assets.push({ id: 'a' + (Date.now() % 1e6) + f.assets.length, kind: 'social_post', title: '', visibility: 'public', done: KINDS.social_post[1] }); }); render(); } }, 'Add an asset'),
        h('p', { class: 'cap' }, 'Done conditions start from the asset type and can be edited. ' + ruleLine())),
      h('div', null, entryList(f.references || [], function (t) { f.references = t; }, 'Reference pieces', 'references'),
        h('button', { class: 'pill sm', type: 'button', style: 'margin-top:8px', onclick: function () { var add = BF.suggestRefs(S.approved, f.assets.map(function (a) { return a.kind; }), f.references || []); if (!add.length) { say('No more approved reference pieces fit the assets in this brief.'); return; } edit(function () { f.references = (f.references || []).concat(add); }); render(); } }, 'Add suggested pieces')),
      h('div', { class: 'sec' }, h('p', { class: 'lab' }, 'Linked material · optional'), f.linked.map(function (l, i) { return h('div', { class: 'row', style: 'margin-bottom:8px' }, fld(l.title, function (v) { l.title = v; }, 'Existing material'), fld(l.note, function (v) { l.note = v; }, 'What it is for'),
        h('button', { class: 'x', type: 'button', 'aria-label': 'Remove', onclick: function () { edit(function () { f.linked.splice(i, 1); }); render(); } }, '×')); }),
        h('button', { class: 'pill sm', type: 'button', onclick: function () { edit(function () { f.linked.push({ title: '', note: '' }); }); render(); } }, 'Add linked material'))); }
  function internal(f) {
    var ids = f.assets.filter(function (a) { return a.title; });
    return h('div', { class: 'card int' }, h('h2', null, '🔒 Internal inputs ', h('span', { style: 'font:400 15px/22px system-ui;color:var(--sub)' }, '· optional')),
      h('p', { class: 'lab', style: 'color:var(--ink)' }, 'Internal only · Not for customers or public use'),
      f.internalInputs.map(function (x, i) { var notFor = ids.filter(function (a) { return (x.approvedFor || []).indexOf(a.id) < 0; }).map(function (a) { return a.title; }).concat(['Anything shared outside the company']);
        return h('div', { class: 'sec' }, area(x.text, function (v) { x.text = v; }, 'What only your own people should know: where you win, where they win, what not to volunteer'),
          h('div', { class: 'row', style: 'margin-top:8px;align-items:flex-start;gap:24px' }, h('div', null, h('p', { class: 'lab' }, 'Approved for'), ids.length ? ids.map(function (a) { var c = h('input', { type: 'checkbox', onchange: function () { edit(function () { var s = new Set(x.approvedFor || []); if (c.checked) s.add(a.id); else s.delete(a.id); x.approvedFor = Array.from(s); }); render(); } }); c.checked = (x.approvedFor || []).indexOf(a.id) > -1; return h('label', { style: 'display:block' }, c, ' ', a.title); }) : h('p', { class: 'cap' }, 'Save the assets first.')),
            h('div', null, h('p', { class: 'lab' }, 'Not approved for'), notFor.map(function (t) { return h('div', null, t); }))),
          h('button', { class: 'pill sm', type: 'button', style: 'margin-top:8px', onclick: function () { edit(function () { f.internalInputs.splice(i, 1); }); render(); } }, 'Remove this input')); }),
      h('button', { class: 'pill sm', type: 'button', onclick: function () { edit(function () { f.internalInputs.push({ text: '', approvedFor: [] }); }); render(); } }, 'Add an internal input'),
      h('p', { class: 'cap' }, 'Written by the author and approved with the brief, for the assets above only. Not on the shared document, and not in the spec for any other asset. Everyone signed in to this client can see it here.')); }
  // ---- returned pieces: what an agent handed back, and its open questions
  function loadReturns() { if (!S.cur) return; var id = S.cur.id; api('GET', '/briefs/' + encodeURIComponent(id) + '/returns').then(function (r) { if (S.cur && S.cur.id === id && r.s === 200) { S.rt.data = r.j; render(); } }); }
  var RT_STATE = { pending: 'waiting for approval', approved: 'approved', rejected: 'not approved', retired: 'retired', gone: 'no longer in the harness' };
  function rtSay(m) { S.rt.note = m; render(); }
  function rtPost(path, body, ok) { return api('POST', '/briefs/' + encodeURIComponent(S.cur.id) + '/returns' + path, body).then(function (r) {
    if (r.s === 409 && r.j && r.j.blocked) { // the conflict check held a brand answer: show why, and send it on only with a reason
      var why = (r.j.checks || []).map(function (c) { var k = c.check || {}, m = k.model && k.model.reason ? k.model.reason : ''; return (m ? m + ' ' : '') + (k.code || []).map(function (x) { return x.message || x.rule || ''; }).filter(Boolean).join(' '); }).filter(Boolean).join(' ');
      ask('The conflict check held this answer', 'Why send it for approval anyway?' + (why ? ' (' + why.slice(0, 200) + ')' : ''), 'Send for approval', function (reason) { rtPost(path, Object.assign({}, body, { acknowledge: reason }), ok); }); return; }
    if (r.s !== 200) { rtSay((r.j && r.j.error) || 'Not done.'); return; } S.rt.note = ok || ''; loadReturns(); }); }
  function rtQuestion(rt, q) {
    var base = h('div', { class: 'rq' }, h('p', { style: 'margin:0 0 6px;font-weight:600' }, q.text));
    if (q.status === 'answered_before') return h('div', { class: 'rq' }, h('p', { style: 'margin:0 0 4px;font-weight:600' }, q.text), h('p', { class: 'cap', style: 'margin:0' }, 'Already answered for this client (' + (q.via || 'earlier') + '): entry ' + q.entry + (q.entryStatus ? ', ' + (RT_STATE[q.entryStatus] || q.entryStatus) : '') + '.'));
    if (q.status === 'dismissed') return h('div', { class: 'rq' }, h('p', { style: 'margin:0 0 4px;font-weight:600' }, q.text), h('p', { class: 'cap', style: 'margin:0' }, 'Set aside' + (q.reason ? ': ' + q.reason : '') + '.'));
    if (q.status === 'answered') return h('div', { class: 'rq' }, h('p', { style: 'margin:0 0 4px;font-weight:600' }, q.text), h('p', { style: 'margin:0 0 4px' }, q.answer),
      h('p', { class: 'cap', style: 'margin:0' }, q.scope === 'piece' ? 'Answered about this piece. It stays on this brief.' : 'Answered about the brand and proposed as ' + (q.targetLabel || 'an entry') + (q.entry ? ' (' + q.entry + ', ' + (RT_STATE[q.entryStatus] || q.entryStatus || 'waiting for approval') + ')' : '') + '. A person approves it in the harness.'));
    var key = rt.id + ':' + q.id, d = S.rt.draft[key] = S.rt.draft[key] || { scope: q.hint || 'piece', answer: '', target: '' };
    var tgt = h('select', { class: 'fld', 'aria-label': 'Where it belongs in the harness', onchange: function (e) { d.target = e.target.value; } }, h('option', { value: '' }, 'Choose where it belongs'), ((S.rt.data && S.rt.data.targets) || []).map(function (t) { return h('option', { value: t.key }, t.label); })); tgt.value = d.target;
    var tgtBox = h('div', { style: 'margin-top:8px' }, tgt);
    var scope = h('select', { class: 'fld', 'aria-label': 'This answer is about', onchange: function (e) { d.scope = e.target.value; tgtBox.style.display = d.scope === 'brand' ? '' : 'none'; hint.textContent = d.scope === 'brand' ? 'It will be proposed as a harness entry. Nothing is approved until a person approves it there.' : 'It stays on this brief and is not added to the harness.'; } }, h('option', { value: 'piece' }, 'About this piece'), h('option', { value: 'brand' }, 'About the brand')); scope.value = d.scope;
    var hint = h('p', { class: 'cap', style: 'margin:6px 0 0' }, d.scope === 'brand' ? 'It will be proposed as a harness entry. Nothing is approved until a person approves it there.' : 'It stays on this brief and is not added to the harness.'); tgtBox.style.display = d.scope === 'brand' ? '' : 'none';
    var box = h('textarea', { class: 'fld', rows: '2', 'aria-label': 'Your answer', placeholder: 'Your answer', oninput: function (e) { d.answer = e.target.value; } }); box.value = d.answer;
    base.appendChild(h('div', { class: 'row', style: 'gap:12px;align-items:flex-start' }, h('div', { style: 'flex:1' }, box, hint), h('div', { style: 'min-width:220px' }, scope, tgtBox)));
    base.appendChild(h('div', { class: 'row', style: 'margin-top:8px;gap:8px' }, h('button', { class: 'pill pri sm', type: 'button', onclick: function () { rtPost('/' + encodeURIComponent(rt.id) + '/questions/' + q.id, { scope: d.scope, answer: d.answer, target: d.target }, d.scope === 'brand' ? 'Proposed as a harness entry. Approve it in the harness when you are ready.' : 'Saved.'); } }, 'Save answer'),
      h('button', { class: 'pill sm', type: 'button', onclick: function () { rtPost('/' + encodeURIComponent(rt.id) + '/questions/' + q.id, { scope: 'dismiss' }, 'Set aside.'); } }, 'Not a question')));
    return base; }
  function returnsTab() {
    var D = S.rt.data, box = h('textarea', { class: 'fld', rows: '5', 'aria-label': 'What the agent returned', placeholder: 'Paste what the agent returned: a JSON object with text, entries_used, constraints_checked and open_questions', oninput: function (e) { S.rt.paste = e.target.value; } }); box.value = S.rt.paste;
    var as = {}; S.cur.assets.forEach(function (a) { as[a.id] = a.title; }); var pick = h('select', { class: 'fld', 'aria-label': 'Asset it is for', onchange: function (e) { S.rt.asset = e.target.value; } }, S.cur.assets.map(function (a) { return h('option', { value: a.id }, a.title); })); pick.value = S.rt.asset || S.asset || (S.cur.assets[0] || {}).id;
    var wrap = h('div', null, h('div', { class: 'card' }, h('h2', null, 'Returned pieces'),
      h('p', { class: 'cap', style: 'margin:0 0 12px' }, 'When an agent finishes a piece from this brief\'s spec, paste what it returned. Robinson keeps the piece and what it says it checked, and lists its open questions so you answer each once. An answer about this piece stays on the brief. An answer about the brand is proposed as a harness entry, and a person approves it there.'),
      box, h('div', { class: 'row', style: 'margin-top:8px;gap:8px' }, pick, h('button', { class: 'pill pri', type: 'button', onclick: function () { var j; try { j = JSON.parse(S.rt.paste); } catch (e) { rtSay('That is not JSON. Paste the object the agent returned.'); return; } if (!j || typeof j !== 'object' || Array.isArray(j)) { rtSay('Paste one JSON object.'); return; }
        S.rt.paste = ''; rtPost('', Object.assign({}, j, { asset: j.asset || j.for_asset || pick.value }), 'Added.'); } }, 'Add returned piece'))));
    if (S.rt.note) wrap.insertBefore(h('div', { class: 'banner', role: 'status' }, S.rt.note), wrap.firstChild);
    if (!D) { wrap.appendChild(h('p', { class: 'cap' }, 'Loading.')); return wrap; }
    if (!D.returns.length) wrap.appendChild(h('p', { class: 'cap' }, 'Nothing has been returned for this brief yet.'));
    D.returns.forEach(function (rt) {
      wrap.appendChild(h('div', { class: 'card' }, h('div', { class: 'bar' }, h('div', null, h('h2', { style: 'margin:0 0 4px' }, rt.title), h('p', { class: 'cap', style: 'margin:0' }, (as[rt.asset] || rt.assetTitle) + ' · ' + rt.by + ' · ' + new Date(rt.at).toLocaleString() + ' · ' + (rt.briefVersion ? 'brief version ' + rt.briefVersion : 'brief still a draft') + (rt.briefMoved ? ' (the brief has changed since)' : ''))),
        rt.questions.some(function (q) { return q.status === 'answered'; }) ? null : h('div', { class: 'acts' }, h('button', { class: 'pill sm', type: 'button', onclick: function () { api('DELETE', '/briefs/' + encodeURIComponent(S.cur.id) + '/returns/' + encodeURIComponent(rt.id)).then(function (r) { if (r.s === 200) loadReturns(); else rtSay((r.j && r.j.error) || 'Not removed.'); }); } }, 'Remove'))),
        h('details', { style: 'margin:12px 0' }, h('summary', { style: 'cursor:pointer;font-weight:600' }, 'The piece'), h('pre', { class: 'spec', style: 'margin-top:8px' }, rt.text)),
        rt.entriesUsed.length ? h('div', { class: 'sec' }, h('p', { class: 'lab' }, 'Entries it says it used'), h('div', { class: 'chips' }, rt.entriesUsed.map(function (e) { return h('span', { class: 'ch', style: 'cursor:default' }, e.entry + (e.inBrief ? '' : ' (not cited by this brief)')); }))) : null,
        rt.constraintsChecked.length ? h('div', { class: 'sec' }, h('p', { class: 'lab' }, 'What it says it checked'), rt.constraintsChecked.map(function (c) { return h('p', { class: 'cap', style: 'margin:0 0 4px' }, c.check + (c.result ? ': ' + c.result : '') + (c.note ? '. ' + c.note : '')); })) : null,
        h('div', { class: 'sec' }, h('p', { class: 'lab' }, rt.questions.length ? 'Open questions' : 'No open questions'), rt.questions.map(function (q) { return rtQuestion(rt, q); }))));
    });
    return wrap; }
  function agents() {
    if (!S.cur) return h('div', { class: 'card' }, h('p', { class: 'cap' }, 'Save the brief to see its spec for agents.'));
    var as = S.cur.assets; S.asset = pickAsset(); if (!S.spec && S.asset) loadSpec();
    return h('div', { class: 'card' }, h('div', { class: 'bar' }, h('h2', null, 'Spec for agents'), h('div', { class: 'acts' }, h('button', { class: 'pill', type: 'button', disabled: !S.spec, onclick: exportSpec }, 'Download spec'), h('button', { class: 'pill', type: 'button', disabled: !S.spec, onclick: function () { navigator.clipboard && navigator.clipboard.writeText(S.spec).then(function () { say('Spec copied.'); }); } }, 'Copy spec'))),
      as.length ? h('div', { class: 'chips' }, as.map(function (a) { return h('button', { class: 'ch' + (a.id === S.asset ? ' on' : ''), type: 'button', onclick: function () { S.asset = a.id; S.spec = null; render(); } }, h('b', null, a.title), h('span', null, VIS[a.visibility])); })) : h('p', { class: 'cap' }, 'Add an asset to the brief first.'),
      h('p', { class: 'cap', style: 'margin:0 0 12px' }, 'Generated from this brief, one spec per asset. Not edited by hand. Agents may start only once the brief is approved. Internal inputs appear only in the spec of an asset they are approved for.'),
      S.spec ? h('pre', { class: 'spec' }, S.spec) : null); }

  // What Robinson assumed, dropped and left open when it drafted this brief. Shown while the brief is a draft, gone once it is sent for review.
  function draftCard(n) {
    var list = function (title, rows, text) { return rows && rows.length ? h('div', { class: 'sec' }, h('p', { class: 'lab' }, title), rows.map(function (x) { return h('div', { style: 'margin:0 0 4px' }, '• ' + text(x)); })) : null; };
    return h('div', { class: 'card' }, h('h2', null, 'Drafted by Robinson'),
      h('p', { class: 'cap', style: 'margin:0 0 12px' }, 'From your request: "' + n.request + '". This is a proposal. The key messages and proof are approved entries; everything else is Robinson\'s suggestion. Read it all before you send it for review.'),
      list('Decide or add before review', n.open, String), list('Robinson assumed', n.assumptions, String),
      list('Removed because they are not approved entries', (n.dropped || []).filter(function (d) { return d.why !== 'wrong_section'; }), function (d) { return d.tag + ' (' + d.field + ')'; }),
      list('Removed because they do not fit that field or this product', (n.dropped || []).filter(function (d) { return d.why === 'wrong_section'; }), function (d) { return d.tag + ' (' + d.field + '): ' + (d.part || 'another part of the harness'); }),
      list('Uses a word this client bans', n.rules, function (r) { return '"' + r.word + '" in ' + r.where; }),
      n.partial ? h('p', { class: 'cap' }, n.partial) : null); }

  // ---- screens
  function render() {
    app.textContent = ''; var wrap = h('div', { class: 'wrap' }); app.appendChild(wrap);
    if (!S.f) { // list
      wrap.appendChild(h('div', { class: 'bar' }, h('div', null, h('p', { class: 'lab' }, S.name), h('h1', null, 'Briefs')), h('div', { class: 'acts' }, h('a', { class: 'pill pri', href: '#new' }, 'New brief'))));
      if (S.msg) wrap.appendChild(h('div', { class: 'banner bad' }, S.msg));
      wrap.appendChild(h('div', { class: 'card list' }, S.briefs.length ? S.briefs.map(function (b) { return h('a', { class: 'item', href: '#' + b.id }, h('div', null, h('div', { class: 't' }, b.title), h('div', { class: 'cap', style: 'margin:0' }, TYPES[b.type] + ' · ' + b.assets.length + ' asset' + (b.assets.length === 1 ? '' : 's') + (b.version ? ' · Version ' + b.version : ''))),
        h('span', { class: 'st' }, h('span', { class: 'dot ' + b.status }), STATE[b.status])); }) : h('p', { class: 'cap' }, 'No briefs yet. A brief turns approved brand facts into a plan that people and AI tools can produce from.')));
      return; }
    var b = S.cur, f = S.f, st = b ? b.status : 'draft', saved = !!b;
    var menu = S.menu ? h('div', { class: 'menu', role: 'menu' }, h('button', { type: 'button', onclick: function () { S.menu = false; window.open('/api/clients/' + encodeURIComponent(S.cid) + '/briefs/' + encodeURIComponent(b.id) + '/export/document?print=1', '_blank'); render(); } }, h('b', null, 'PDF for people'), h('span', null, 'The shared document. Internal sections are left out. Use Save as PDF in the print window.')),
      h('button', { type: 'button', onclick: function () { S.menu = false; exportSpec(); render(); } }, h('b', null, 'Spec for agents'), h('span', null, 'The For agents tab, as a file, for the asset selected there.'))) : null;
    var buttons = [saved ? h('button', { class: 'pill', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': S.menu ? 'true' : 'false', onclick: function () { S.menu = !S.menu; render(); } }, 'Export ▾') : null];
    if (st === 'draft') buttons.push(h('button', { class: 'pill', type: 'button', disabled: S.busy, onclick: function () { save(); } }, 'Save'), h('button', { class: 'pill pri', type: 'button', disabled: S.busy, onclick: withSave(function () { act('/submit', {}, 'Sent for review.'); }) }, 'Send for review'));
    else if (st === 'in_review') buttons.push(h('button', { class: 'pill', type: 'button', disabled: S.busy, onclick: function () { save(); } }, 'Save'), h('button', { class: 'pill', type: 'button', onclick: function () { ask('Request changes', 'What should change?', 'Send back', function (n) { act('/review', { decision: 'changes', note: n }, 'Sent back with your note.'); }); } }, 'Request changes'), h('button', { class: 'pill pri', type: 'button', disabled: S.busy, onclick: function () { if (S.dirty) { say('Save your changes first. Approval covers what was saved.'); return; } act('/review', { decision: 'approve' }, 'Approved.'); } }, 'Approve brief'));
    else buttons.push(h('button', { class: 'pill' + (st === 'out_of_date' ? ' pri' : ''), type: 'button', disabled: S.busy, onclick: function () { save().then(function () { say('Reopened as a draft. Send it for review to approve it again.'); }); } }, 'Reopen as draft'));
    wrap.appendChild(h('div', { class: 'bar' }, h('div', { style: 'flex:1;min-width:240px' }, h('p', { class: 'lab' }, S.name + ' · Brief'), h('input', { class: 'title', value: f.title, placeholder: 'Name this brief', 'aria-label': 'Brief title', oninput: function (e) { edit(function () { f.title = e.target.value; }); } })),
      h('div', { class: 'acts' }, h('a', { class: 'pill', href: '#' }, 'All briefs'), buttons, menu)));
    wrap.appendChild(h('div', { class: 'row', style: 'margin-top:4px' }, h('span', { class: 'st' }, h('span', { class: 'dot ' + st }), STATE[st]), b && b.version ? h('span', { class: 'cap', style: 'margin:0' }, 'Version ' + b.version) : null, b && b.selfApproved ? h('span', { class: 'cap', style: 'margin:0' }, '· Approved by the author') : null, S.dirty ? h('span', { class: 'cap', style: 'margin:0' }, '· Unsaved changes') : null,
      st !== 'draft' && S.dirty ? h('span', { class: 'cap', style: 'margin:0' }, '· Saving returns the brief to draft') : null));
    if (st === 'out_of_date') wrap.appendChild(h('div', { class: 'banner bad' }, 'Entries this brief was built on have changed since it was approved: ' + b.changed.map(function (c) { return c.tag + ' (' + c.why + ')'; }).join(', ') + '. Reopen it, update it and approve it again before anyone starts new work.'));
    if (b && st === 'draft' && b.review && b.review.decision === 'changes') wrap.appendChild(h('div', { class: 'banner warn' }, 'Changes requested by ' + b.review.by + ': ' + b.review.note));
    if (S.msg) wrap.appendChild(h('div', { class: 'banner', id: 'msg', role: 'status' }, S.msg));
    if (st === 'draft') { wrap.appendChild(h('div', { id: 'ready', role: 'status' })); paintReady(); }
    if (b && ((b.warnings && b.warnings.some(function (x) { return !x.overridden; })) || (b.exceptions && b.exceptions.length))) wrap.appendChild(rulesCard(b));
    if (b && st === 'draft' && b.draftNotes) wrap.appendChild(draftCard(b.draftNotes));
    wrap.appendChild(h('div', { class: 'tabs', role: 'tablist' }, h('button', { class: 'tab' + (S.tab === 'brief' ? ' on' : ''), type: 'button', role: 'tab', onclick: function () { S.tab = 'brief'; render(); } }, 'Brief'), h('button', { class: 'tab' + (S.tab === 'agents' ? ' on' : ''), type: 'button', role: 'tab', onclick: function () { S.tab = 'agents'; render(); } }, 'For agents'),
      saved ? h('button', { class: 'tab' + (S.tab === 'returns' ? ' on' : ''), type: 'button', role: 'tab', onclick: function () { S.tab = 'returns'; loadReturns(); render(); } }, 'Returned pieces' + (S.rt && S.rt.data && S.rt.data.open ? ' (' + S.rt.data.open + ' open)' : '')) : null));
    if (S.tab === 'agents') { wrap.appendChild(agents()); return; }
    if (S.tab === 'returns' && saved) { wrap.appendChild(returnsTab()); return; }
    wrap.appendChild(strategy(f)); wrap.appendChild(audience(f)); wrap.appendChild(execution(f)); wrap.appendChild(internal(f));
    if (b && b.history && b.history.length) wrap.appendChild(h('div', { class: 'hist' }, b.history.slice(-6).reverse().map(function (x) { return h('div', null, new Date(x.at).toLocaleString() + ' · ' + x.by + ' · ' + x.action + (x.note ? ' (' + x.note + ')' : '')); })));
  }
  boot();
})();
