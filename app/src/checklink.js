'use strict';
// The version check an agent can run. An exported brief spec carries a link that answers one question without signing in: is this spec still current?
// The link is a password that travels with the spec, so it is limited: a random 128-bit token per export, stored only as a hash; it returns the brief id,
// version, status, whether the brief may start, whether the spec is stale, and the ids and revisions of the entries the brief cites, and nothing else (no
// titles, no wording, no client name); it expires after 30 days; it is rate limited; every call is logged; and it sends no CORS headers.
// A changed brief is not revoked. It answers stale: true, so an agent holding an old spec can tell "stop, this changed" from "Robinson is down".
const crypto = require('crypto');
const { db, workspace } = require('./db');

const TTL = 30 * 864e5, MAX_LIVE = 50, TOKEN = /^[A-Za-z0-9_-]{22}$/;
const PER_IP = Number(process.env.ROBINSON_CHECK_PER_IP_MINUTE) || 30, PER_ALL = Number(process.env.ROBINSON_CHECK_PER_MINUTE) || 600;
const sha = t => crypto.createHash('sha256').update(String(t)).digest('hex');
let ready = null;
function init() { // created here, not in db.js, so this feature is one file
  return ready || (ready = db().then(d => d.batch([
    { sql: 'CREATE TABLE IF NOT EXISTS check_links (hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, brief_id TEXT NOT NULL, issued INTEGER NOT NULL, expires INTEGER NOT NULL, version INTEGER, status TEXT, revs TEXT)', args: [] },
    { sql: 'CREATE INDEX IF NOT EXISTS check_links_brief ON check_links(client_id, brief_id)', args: [] },
    { sql: 'CREATE TABLE IF NOT EXISTS check_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, client_id TEXT, brief_id TEXT, result TEXT NOT NULL)', args: [] }
  ], 'write')));
}

// Called when a spec is exported. state: the brief's current { version, status, entries:[{entry,rev}] }. Returns the plain token, once.
async function issue(clientId, briefId, state, now = Date.now()) {
  await init(); const d = await db(), token = crypto.randomBytes(16).toString('base64url'), revs = {};
  (state.entries || []).forEach(e => { revs[e.entry] = e.rev; });
  await d.execute({ sql: 'INSERT INTO check_links(hash,client_id,brief_id,issued,expires,version,status,revs) VALUES(?,?,?,?,?,?,?,?)', args: [sha(token), clientId, briefId, now, now + TTL, state.version, state.status, JSON.stringify(revs)] });
  await d.execute({ sql: 'DELETE FROM check_links WHERE client_id=? AND brief_id=? AND (expires<? OR hash NOT IN (SELECT hash FROM check_links WHERE client_id=? AND brief_id=? ORDER BY issued DESC LIMIT ?))', args: [clientId, briefId, now, clientId, briefId, MAX_LIVE] });
  return { token, expires: new Date(now + TTL).toISOString() };
}

const hits = new Map(); let minute = 0, total = 0; // per process; enough to stop a casual hammering, not a determined flood
function limited(ip, now) {
  const m = Math.floor(now / 60000); if (m !== minute) { minute = m; total = 0; hits.clear(); }
  total += 1; const n = (hits.get(ip) || 0) + 1; hits.set(ip, n); return n > PER_IP || total > PER_ALL;
}
const logIt = async (client, brief, result, now) => { try { await (await db()).execute({ sql: 'INSERT INTO check_log(at,client_id,brief_id,result) VALUES(?,?,?,?)', args: [new Date(now).toISOString(), client || null, brief || null, result] }); } catch (e) { /* a failed log must not break the answer */ } };

// state(ws, briefId) comes from briefs.js (checkState) so this file never reads brief content.
async function answer(token, ip, state, now = Date.now()) {
  if (limited(String(ip || 'unknown'), now)) { await logIt(null, null, 'rate_limited', now); return { status: 429, body: { error: 'Too many checks. Try again in a minute.' } }; }
  if (!TOKEN.test(String(token || ''))) { await logIt(null, null, 'unknown', now); return { status: 404, body: { error: 'Not found.' } }; }
  await init(); const d = await db(), r = (await d.execute({ sql: 'SELECT * FROM check_links WHERE hash=?', args: [sha(token)] })).rows[0];
  if (!r) { await logIt(null, null, 'unknown', now); return { status: 404, body: { error: 'Not found.' } }; }
  if (Number(r.expires) < now) { await logIt(r.client_id, r.brief_id, 'expired', now); return { status: 410, body: { stale: true, reason: 'This link expired. Export the spec again.' } }; }
  const cur = await state(workspace(r.client_id), r.brief_id);
  if (!cur) { await logIt(r.client_id, r.brief_id, 'gone', now); return { status: 410, body: { stale: true, reason: 'This brief no longer exists. Stop and report.' } }; }
  const was = JSON.parse(r.revs || '{}'), changed = cur.entries.filter(e => was[e.entry] !== e.rev).map(e => e.entry).concat(Object.keys(was).filter(k => !cur.entries.some(e => e.entry === k)));
  const reasons = []; if (Number(r.version) !== cur.version) reasons.push('the brief is now version ' + cur.version); if (r.status !== cur.status) reasons.push('the brief is now ' + cur.status.replace(/_/g, ' ')); if (changed.length) reasons.push('cited entries changed');
  await logIt(r.client_id, r.brief_id, reasons.length ? 'stale' : 'ok', now);
  return { status: 200, body: Object.assign({ brief: r.brief_id, version: cur.version, status: cur.status, may_start: cur.may_start, stale: reasons.length > 0 }, reasons.length ? { reason: reasons.join('; '), changed_entries: changed } : {}, { entries: cur.entries, checked_at: new Date(now).toISOString() }) };
}
module.exports = { issue, answer, init, TTL, MAX_LIVE };
