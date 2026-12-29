/* Stand-in for the artifact environment's database, for the hosted v4 prototype.
   The prototype calls window.claude.use('db') and then collection(path).onSnapshot / doc(id).set / doc(id).delete.
   Here those go to the authenticated, per-client API. Writes to 'records' run the integrity check on the server; a flagged or unchecked
   result comes back as 409 and is shown in a dialog, and the save only goes ahead once the person types a reason. All text is set with textContent. */
(function () {
  var cache = {}, subs = {}, queue = Promise.resolve();
  // Signed out: go to the sign-in page before the prototype boots, so it never falls back to its in-memory store.
  (function () { var x = new XMLHttpRequest(); x.open('GET', '/api/me', false); try { x.send(); } catch (e) {}
    if (x.status === 401) { location.replace('/signin?next=' + encodeURIComponent(location.pathname + location.hash)); }
    else if (x.status === 200) { try { window.robinsonMe = JSON.parse(x.responseText); } catch (e) {} } })();
  function url(p) { if (p === 'clients') return '/api/store/clients'; var m = p.split('/'); return '/api/clients/' + m[1] + '/store/' + m.slice(2).join('/'); }
  function req(u, method, body) { return fetch(u, { method: method || 'GET', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }).then(function (r) {
    if (r.status === 401) { location.replace('/signin?next=' + encodeURIComponent(location.pathname + location.hash)); throw new Error('signed out'); }
    return r.json().then(function (j) { return { s: r.status, j: j }; }); }); }
  function snap(p) { return { docs: (cache[p] || []).map(function (x) { return { id: x.id, data: function () { return JSON.parse(JSON.stringify(x.data)); } }; }) }; }
  function emit(p) { (subs[p] || []).forEach(function (f) { try { f.cb(snap(p)); } catch (e) { console.error(e); } }); }
  function put(p, id, d) { var a = cache[p] || (cache[p] = []), i = a.findIndex(function (x) { return x.id === id; }); if (i < 0) a.push({ id: id, data: d }); else a[i].data = d; emit(p); }
  // People see the section and input an entry belongs to, never its id or field path.
  function label(key) { return (key && window.robinsonLabel && window.robinsonLabel(key)) || 'an entry'; }
  function recOf(tag) { var ks = Object.keys(cache); for (var i = 0; i < ks.length; i++) { if (!/records$/.test(ks[i])) continue; var a = cache[ks[i]]; for (var j = 0; j < a.length; j++) if (a[j].data && a[j].data.tag === tag) return a[j].data; } return null; }
  function named(tag) { var r = recOf(tag); if (!r) return 'another stored entry'; var w = String(r.wording || '').replace(/^Wording: /, '').trim(), n = String(r.name || '').trim() || (w.length > 70 ? w.slice(0, 70).replace(/\s+\S*$/, '') + '...' : w), l = r.legacy && r.legacy.key ? label(r.legacy.key) : ''; return (l && l !== 'an entry' ? l + ': ' : '') + n; }
  // A field path such as purpose.values is the app's name for a section and input. People see "Brand Purpose > Values" instead.
  function paths(t) { return String(t || '').replace(/\b[a-z]+\.[a-z]+(?:\.[a-z0-9_]+)?\b/g, function (m) { return (window.robinsonLabel && window.robinsonLabel(m)) || m; }); }
  function plain(t) { return paths(String(t || '').replace(/#[a-z]+\d+/gi, function (x) { return named(x); })); }
  var VERDICT = { same_fact: 'Restates', contradicts: 'Contradicts', wrong_field: 'Belongs in a different input' };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function ask(checks) { // one dialog at a time; resolves with the reason, or null if cancelled
    return (queue = queue.then(function () { return new Promise(function (res) {
      var w = el('div', 'modalw'), m = el('div', 'modal'); w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
      m.style.maxHeight = 'calc(100vh - 32px)'; m.style.overflow = 'hidden'; // the text scrolls, the reason box and buttons stay in view
      var body = el('div'); body.style.cssText = 'overflow-y:auto;min-height:0;flex:1 1 auto;display:flex;flex-direction:column;gap:12px'; body.appendChild(el('h2', '', 'Check before saving'));
      checks.forEach(function (c) { var r = c.check, box = el('div', 'ckbox');
        box.appendChild(el('div', 'ckh', (c.trigger === 'retire' ? 'Retiring ' : 'Submitting ') + label(c.input) + ': ' + (r.status === 'unchecked' ? 'not checked, the model check failed' : 'flagged for your review')));
        box.appendChild(el('div', 'note', c.text.slice(0, 280)));
        (r.code || []).forEach(function (f) { var d = el('div', 'ckf'); d.appendChild(el('div', 'ckh', 'Code check: ' + String(f.kind || '').replace(/_/g, ' ') + ' with ' + named(f.tag))); d.appendChild(el('div', 'ckq', 'Stored: ' + f.stored)); box.appendChild(d); });
        if (r.model && r.model.verdict !== 'none') { var d = el('div', 'ckf'); d.appendChild(el('div', 'ckh', 'Model check: ' + (VERDICT[r.model.verdict] || r.model.verdict) + ' ' + (r.model.against || []).map(named).join(', ') + (r.model.confidence ? ' (' + r.model.confidence + ' confidence)' : '') + '. ' + plain(r.model.reason))); if (r.model.quote_stored) d.appendChild(el('div', 'ckq', 'Stored: ' + r.model.quote_stored)); box.appendChild(d); }
        if (r.modelError) box.appendChild(el('div', 'note', r.modelError));
        // Any other reason the check gave (for example a Built for name that is not an approved ideal customer) is shown as it was said. A flag never appears with no reason.
        var other = (r.reasons || []).filter(function (x) { return !/^(code:|model:|model unavailable)/.test(x); });
        other.forEach(function (x) { box.appendChild(el('div', 'note', 'Check: ' + plain(x))); });
        if (!(r.code || []).length && !(r.model && r.model.verdict !== 'none') && !r.modelError && !other.length) box.appendChild(el('div', 'note', 'The check flagged this but did not say why. Read the text above against the approved entries before saving.'));
        body.appendChild(box); });
      body.appendChild(el('div', 'note', 'The model advises only. You decide.')); m.appendChild(body);
      var foot = el('div'); foot.style.cssText = 'flex:0 0 auto;display:flex;flex-direction:column;gap:12px';
      var inp = el('input', 'fld one'); inp.placeholder = 'Why proceed anyway? At least 3 characters. Logged.'; foot.appendChild(inp);
      var row = el('div', 'row'), ok = el('button', 'pill pri', 'Save anyway'), no = el('button', 'pill', 'Cancel'); ok.type = no.type = 'button';
      function done(v) { w.remove(); res(v); }
      ok.onclick = function () { if (inp.value.trim().length < 3) { inp.focus(); return; } done(inp.value.trim()); }; no.onclick = function () { done(null); };
      row.appendChild(ok); row.appendChild(no); foot.appendChild(row); m.appendChild(foot); w.appendChild(m); document.body.appendChild(w); inp.focus(); }); })); }
  function cancelled(msg) { var e = new Error(msg); e.cancelled = true; toast(['Not saved. You cancelled the check.']); return e; }
  function toast(lines) { var t = el('div', 'note'); t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite');
    t.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#1f2937;color:#fff;padding:10px 16px;border-radius:14px;z-index:99;max-width:min(560px,90vw)';
    lines.forEach(function (l, i) { t.appendChild(el('div', '', l)); }); document.body.appendChild(t); setTimeout(function () { t.remove(); }, 7000); }
  function said(c) { var where = label(c.input);
    return (where === 'an entry' ? 'The entry' : where) + ': ' + (c.status === 'clear' ? 'checked against ' + c.compared + ' stored ' + (c.compared === 1 ? 'entry' : 'entries') + ', no conflict found.' : 'the check flagged it. Saved with your reason.'); }
  function write(p, id, d, ack) { return req(url(p) + '/' + encodeURIComponent(id), 'PUT', { data: d, acknowledge: ack }).then(function (r) {
    if (r.s === 200) { if (r.j && r.j.checked) toast(r.j.checked.map(said));
      if (/\/entries$/.test(p)) { var rp = p.replace(/entries$/, 'records'); return req(url(rp)).then(function (x) { if (x.s === 200) { cache[rp] = x.j; emit(rp); } }); } // the server turned this entry into records: reload them
      put(p, id, d); return; }
    if (r.s === 409 && r.j && r.j.blocked) return ask(r.j.checks).then(function (reason) { if (!reason) throw cancelled('Not saved: the integrity check was not acknowledged.'); return write(p, id, d, reason); });
    if (r.s === 403) toast([(r.j && r.j.error) || 'You do not have access to do that.']);
    throw new Error((r.j && r.j.error) || ('save failed ' + r.s)); }); }
  // The prototype writes a list entry as one doc.set per record, all in the same tick. Sent separately, a held item leaves the rest saved.
  // Record writes made in one tick go out as one all-or-nothing request: one check, one dialog, one reason, and either all are saved or none.
  // A change-log row records what the person has just done, after the entry itself saved. It shows at once, so the Harness header (which names the latest change)
  // changes in the same moment as the entry's own card instead of one request later, and it is taken back if the server refuses it.
  function logWrite(p, id, d) { put(p, id, d);
    return write(p, id, d).catch(function (e) { cache[p] = (cache[p] || []).filter(function (x) { return x.id !== id; }); emit(p); throw e; }); }
  var pend = {};
  function writeBatch(p, id, d) { return new Promise(function (resolve, reject) {
    var b = pend[p]; if (!b) { b = pend[p] = { items: [] }; setTimeout(function () { var run = b; delete pend[p]; flush(p, run); }, 0); }
    b.items.push({ id: id, data: d, resolve: resolve, reject: reject }); }); }
  function flush(p, run) {
    var items = run.items, one = items.length === 1;
    if (one) { var it = items[0]; write(p, it.id, it.data).then(it.resolve, it.reject); return; }
    function send(ack) { return req(url(p) + '/_batch', 'PUT', { items: items.map(function (x) { return { id: x.id, data: x.data }; }), acknowledge: ack }).then(function (r) {
      if (r.s === 200) { if (r.j && r.j.checked) toast(r.j.checked.map(said)); items.forEach(function (x) { put(p, x.id, x.data); }); return; }
      if (r.s === 409 && r.j && r.j.blocked) return ask(r.j.checks).then(function (reason) { if (!reason) throw cancelled('Not saved: the integrity check was not acknowledged. Nothing in this entry was saved.'); return send(reason); });
      if (r.s === 403) toast([(r.j && r.j.error) || 'You do not have access to do that.']);
      throw new Error((r.j && r.j.error) || ('save failed ' + r.s)); }); }
    send().then(function () { items.forEach(function (x) { x.resolve(); }); }, function (e) { items.forEach(function (x) { x.reject(e); }); }); }
  var db = { collection: function (p) { return {
    onSnapshot: function (cb, err) { var rec = { cb: cb }; (subs[p] = subs[p] || []).push(rec);
      if (cache[p]) setTimeout(function () { cb(snap(p)); }, 0);
      else req(url(p)).then(function (r) { if (r.s !== 200) throw new Error((r.j && r.j.error) || 'load failed'); cache[p] = r.j; emit(p); }).catch(function (e) { if (err) err(e); });
      return function () { subs[p] = (subs[p] || []).filter(function (f) { return f !== rec; }); }; },
    doc: function (id) { return { set: function (d) { d = JSON.parse(JSON.stringify(d)); if (/\/log$/.test(p)) return logWrite(p, id, d); return /\/records$/.test(p) ? writeBatch(p, id, d) : write(p, id, d); },
      delete: function () { return req(url(p) + '/' + encodeURIComponent(id), 'DELETE').then(function (r) { if (r.s !== 200) throw new Error('delete failed'); cache[p] = (cache[p] || []).filter(function (x) { return x.id !== id; }); emit(p); }); } }; } }; } };
  // Other people's changes: refresh every watched collection when the tab regains focus.
  document.addEventListener('visibilitychange', function () { if (document.hidden) return; Object.keys(subs).forEach(function (p) { if (!(subs[p] || []).length) return;
    req(url(p)).then(function (r) { if (r.s === 200 && JSON.stringify(r.j) !== JSON.stringify(cache[p])) { cache[p] = r.j; emit(p); } }).catch(function () {}); }); });
  // Ask Robinson. The server builds the context from approved records, so only the question, the last messages and the input names go up.
  window.robinsonAsk = function (cid, question, hist, CAT, mode) {
    var catalog = (CAT || []).map(function (c) { return { name: c.name, inputs: (c.inputs || []).map(function (i) { return { key: i.key, name: i.name, kind: i.kind, fields: (i.fields || []).map(function (f) { return f.k; }) }; }) }; });
    return req('/api/clients/' + encodeURIComponent(cid) + '/ask', 'POST', { question: question, history: hist || [], catalog: catalog, mode: mode === 'outside' ? 'outside' : 'harness' }).then(function (r) {
      if (r.s !== 200) throw new Error((r.j && r.j.error) || ('ask failed ' + r.s));
      return { text: JSON.stringify(r.j) }; }); };
  // Draft a brief from an Ask Robinson answer. The server saves a draft that cites approved entries only; it is never sent for review from here.
  window.robinsonBrief = function (cid, request, answer, hist) {
    return req('/api/clients/' + encodeURIComponent(cid) + '/briefs/draft', 'POST', { request: request, answer: answer || '', history: hist || [] }).then(function (r) {
      if (r.s !== 200) throw new Error((r.j && r.j.error) || ('The brief was not drafted (' + r.s + ').'));
      return r.j; }); };
  // Source reading: Run Robinson (and the type and date it suggests for an upload) send one prompt and expect {text}. The server makes the model call for members of the client.
  window.robinsonSample = function (cid, prompt) { return req('/api/clients/' + encodeURIComponent(cid) + '/source-read', 'POST', { prompt: prompt }).then(function (r) {
      if (r.s !== 200) throw new Error((r.j && r.j.error) || ('Source reading failed (' + r.s + ').'));
      return { text: r.j.text }; }); };
  // Downloads: the prototype's Export screen saves files through this. The browser saves the blob; nothing is sent anywhere.
  var downloads = { save: function (o) { return new Promise(function (res, rej) { try {
    var u = URL.createObjectURL(o.data), a = document.createElement('a'); a.href = u; a.download = o.filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 4000); res(); } catch (e) { rej(e); } }); } };
  // The brand context pack: one file of every approved entry for AI tools, built by the server and stamped with when it was made.
  window.robinsonPack = function (cid) { return fetch('/api/clients/' + encodeURIComponent(cid) + '/export/context-pack').then(function (r) {
    if (r.status === 401) { location.replace('/signin?next=' + encodeURIComponent(location.pathname + location.hash)); throw new Error('signed out'); }
    if (!r.ok) throw new Error('The context pack could not be made (' + r.status + ').');
    var name = ((r.headers.get('content-disposition') || '').match(/filename="([^"]+)"/) || [])[1] || 'context-pack.json';
    return r.blob().then(function (b) { return { name: name, blob: b }; }); }); };
  window.claude = { use: function (n) { return Promise.resolve(n === 'db' ? db : n === 'downloads' ? downloads : null); } }; // sample and assets arrive with later stages
})();
