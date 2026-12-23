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
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function ask(checks) { // one dialog at a time; resolves with the reason, or null if cancelled
    return (queue = queue.then(function () { return new Promise(function (res) {
      var w = el('div', 'modalw'), m = el('div', 'modal'); w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
      m.appendChild(el('h2', '', 'Check before saving'));
      checks.forEach(function (c) { var r = c.check, box = el('div', 'ckbox');
        box.appendChild(el('div', 'ckh', (c.trigger === 'retire' ? 'Retiring ' : 'Submitting ') + c.tag + ': ' + (r.status === 'unchecked' ? 'not checked, the model check failed' : 'flagged for your review')));
        box.appendChild(el('div', 'note', c.text.slice(0, 280)));
        (r.code || []).forEach(function (f) { var d = el('div', 'ckf'); d.appendChild(el('div', 'ckh', 'Code check: ' + f.kind + ' with ' + f.tag)); d.appendChild(el('div', 'ckq', 'Stored: ' + f.stored)); box.appendChild(d); });
        if (r.model && r.model.verdict !== 'none') { var d = el('div', 'ckf'); d.appendChild(el('div', 'ckh', 'Model check: ' + r.model.verdict + ' with ' + (r.model.against || []).join(', ') + ' (' + r.model.confidence + '). ' + (r.model.reason || ''))); if (r.model.quote_stored) d.appendChild(el('div', 'ckq', 'Stored: ' + r.model.quote_stored)); box.appendChild(d); }
        if (r.modelError) box.appendChild(el('div', 'note', r.modelError));
        m.appendChild(box); });
      m.appendChild(el('div', 'note', 'The model advises only. You decide.'));
      var inp = el('input', 'fld one'); inp.placeholder = 'Why proceed anyway? At least 3 characters. Logged.'; m.appendChild(inp);
      var row = el('div', 'row'), ok = el('button', 'pill pri', 'Save anyway'), no = el('button', 'pill', 'Cancel'); ok.type = no.type = 'button';
      function done(v) { w.remove(); res(v); }
      ok.onclick = function () { if (inp.value.trim().length < 3) { inp.focus(); return; } done(inp.value.trim()); }; no.onclick = function () { done(null); };
      row.appendChild(ok); row.appendChild(no); m.appendChild(row); w.appendChild(m); document.body.appendChild(w); inp.focus(); }); })); }
  function toast(lines) { var t = el('div', 'note'); t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite');
    t.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#1f2937;color:#fff;padding:10px 16px;border-radius:14px;z-index:99;max-width:min(560px,90vw)';
    lines.forEach(function (l, i) { t.appendChild(el('div', '', l)); }); document.body.appendChild(t); setTimeout(function () { t.remove(); }, 7000); }
  function said(c) { return c.tag + ' ' + (c.trigger === 'retire' ? 'retire' : 'submit') + ': ' + (c.status === 'clear' ? 'checked, no conflict found' : 'saved with your reason') + ' (compared with ' + c.compared + ' stored entries' + (c.model ? '; model said ' + c.model : '') + ').'; }
  function write(p, id, d, ack) { return req(url(p) + '/' + encodeURIComponent(id), 'PUT', { data: d, acknowledge: ack }).then(function (r) {
    if (r.s === 200) { if (r.j && r.j.checked) toast(r.j.checked.map(said));
      if (/\/entries$/.test(p)) { var rp = p.replace(/entries$/, 'records'); return req(url(rp)).then(function (x) { if (x.s === 200) { cache[rp] = x.j; emit(rp); } }); } // the server turned this entry into records: reload them
      put(p, id, d); return; }
    if (r.s === 409 && r.j && r.j.blocked) return ask(r.j.checks).then(function (reason) { if (!reason) throw new Error('Not saved: the integrity check was not acknowledged.'); return write(p, id, d, reason); });
    if (r.s === 403) toast([(r.j && r.j.error) || 'You do not have access to do that.']);
    throw new Error((r.j && r.j.error) || ('save failed ' + r.s)); }); }
  // The prototype writes a list entry as one doc.set per record, all in the same tick. Sent separately, a held item leaves the rest saved.
  // Record writes made in one tick go out as one all-or-nothing request: one check, one dialog, one reason, and either all are saved or none.
  var pend = {};
  function writeBatch(p, id, d) { return new Promise(function (resolve, reject) {
    var b = pend[p]; if (!b) { b = pend[p] = { items: [] }; setTimeout(function () { var run = b; delete pend[p]; flush(p, run); }, 0); }
    b.items.push({ id: id, data: d, resolve: resolve, reject: reject }); }); }
  function flush(p, run) {
    var items = run.items, one = items.length === 1;
    if (one) { var it = items[0]; write(p, it.id, it.data).then(it.resolve, it.reject); return; }
    function send(ack) { return req(url(p) + '/_batch', 'PUT', { items: items.map(function (x) { return { id: x.id, data: x.data }; }), acknowledge: ack }).then(function (r) {
      if (r.s === 200) { if (r.j && r.j.checked) toast(r.j.checked.map(said)); items.forEach(function (x) { put(p, x.id, x.data); }); return; }
      if (r.s === 409 && r.j && r.j.blocked) return ask(r.j.checks).then(function (reason) { if (!reason) throw new Error('Not saved: the integrity check was not acknowledged. Nothing in this entry was saved.'); return send(reason); });
      if (r.s === 403) toast([(r.j && r.j.error) || 'You do not have access to do that.']);
      throw new Error((r.j && r.j.error) || ('save failed ' + r.s)); }); }
    send().then(function () { items.forEach(function (x) { x.resolve(); }); }, function (e) { items.forEach(function (x) { x.reject(e); }); }); }
  var db = { collection: function (p) { return {
    onSnapshot: function (cb, err) { var rec = { cb: cb }; (subs[p] = subs[p] || []).push(rec);
      if (cache[p]) setTimeout(function () { cb(snap(p)); }, 0);
      else req(url(p)).then(function (r) { if (r.s !== 200) throw new Error((r.j && r.j.error) || 'load failed'); cache[p] = r.j; emit(p); }).catch(function (e) { if (err) err(e); });
      return function () { subs[p] = (subs[p] || []).filter(function (f) { return f !== rec; }); }; },
    doc: function (id) { return { set: function (d) { d = JSON.parse(JSON.stringify(d)); return /\/records$/.test(p) ? writeBatch(p, id, d) : write(p, id, d); },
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
