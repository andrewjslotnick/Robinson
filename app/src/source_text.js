'use strict';
// The text of an uploaded or pasted source, kept so Run Robinson works days later and after a reload. Before this the text lived in the browser
// tab only, so a source added yesterday answered "The source text is not available". The source's own record (name, type, date) stays in the
// sources collection; this holds only the text, one document per source, so listing sources never carries it.
// Members of the client only (the server checks that before it gets here). Capped at the same length the screen already cuts a source to.
const MAX = 200000, ID = /^[A-Za-z0-9_-]{2,60}$/;
const bad = (error, status = 400) => ({ status, body: { error } });
const key = id => 'srctext-' + id;

async function handle(ws, who, method, id, body) {
  if (!ID.test(id || '')) return bad('bad source id');
  if (method === 'GET') { const d = await ws.get('meta', key(id)); return d && typeof d.text === 'string' ? { status: 200, text: d.text } : bad('No stored text for this source.', 404); }
  if (method === 'DELETE') { await ws.del('meta', key(id)); return { status: 200, body: { ok: true } }; }
  if (method !== 'PUT') return bad('method not allowed', 405);
  const t = body && body.text;
  if (typeof t !== 'string' || !t.trim()) return bad('text is required');
  if (t.length > MAX) return bad('The text is longer than ' + MAX + ' characters.', 413);
  await ws.put('meta', key(id), { kind: 'source-text', text: t, by: who, at: new Date().toISOString() });
  return { status: 200, body: { ok: true, chars: t.length } };
}
module.exports = { handle, MAX };
