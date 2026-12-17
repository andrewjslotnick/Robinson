'use strict';
// Magic-link sign-in. Auth data lives in its own SQLite file, apart from every client workspace.
// Tokens and session ids are stored as SHA-256 hashes only.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const { DIR } = require('./db');
const LINK_TTL_MS = 15 * 60e3, SESSION_TTL_MS = 14 * 864e5;
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const rnd = () => crypto.randomBytes(32).toString('base64url');
let db;
function open() {
  if (db) return db;
  fs.mkdirSync(DIR, { recursive: true });
  db = new DatabaseSync(path.join(DIR, '_auth.db'));
  db.exec(`CREATE TABLE IF NOT EXISTS users (email TEXT PRIMARY KEY, createdAt TEXT);
    CREATE TABLE IF NOT EXISTS memberships (email TEXT, clientId TEXT, role TEXT DEFAULT 'member', PRIMARY KEY(email, clientId));
    CREATE TABLE IF NOT EXISTS links (hash TEXT PRIMARY KEY, email TEXT, expires INTEGER, used INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, email TEXT, expires INTEGER)`);
  return db;
}
const norm = e => String(e || '').trim().toLowerCase();
function grant(email, clientId, role) { open(); email = norm(email);
  db.prepare('INSERT OR IGNORE INTO users VALUES(?,?)').run(email, new Date().toISOString());
  db.prepare('INSERT OR REPLACE INTO memberships VALUES(?,?,?)').run(email, clientId, role || 'member'); }
// Only invited users get a link. Returns the raw token (for the mailer) or null; callers must answer identically either way.
function requestLink(email, now = Date.now()) { open(); email = norm(email);
  if (!db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return null;
  const t = rnd(); db.prepare('INSERT INTO links VALUES(?,?,?,0)').run(sha(t), email, now + LINK_TTL_MS); return t; }
function redeem(token, now = Date.now()) { open();
  const r = db.prepare('SELECT * FROM links WHERE hash=?').get(sha(String(token)));
  if (!r || r.used || r.expires < now) return null;
  db.prepare('UPDATE links SET used=1 WHERE hash=?').run(r.hash);
  const s = rnd(); db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(sha(s), r.email, now + SESSION_TTL_MS); return s; }
function userFor(session, now = Date.now()) { open(); if (!session) return null;
  const r = db.prepare('SELECT email, expires FROM sessions WHERE hash=?').get(sha(String(session)));
  return r && r.expires >= now ? r.email : null; }
function logout(session) { open(); db.prepare('DELETE FROM sessions WHERE hash=?').run(sha(String(session))); }
function canAccess(email, clientId) { open(); return !!email && !!db.prepare('SELECT 1 FROM memberships WHERE email=? AND clientId=?').get(email, clientId); }
function clientsOf(email) { open(); return db.prepare('SELECT clientId FROM memberships WHERE email=? ORDER BY clientId').all(email).map(r => r.clientId); }
function reset() { if (db) { db.close(); db = null; } }
const cookie = req => (String(req.headers.cookie || '').match(/(?:^|;\s*)rob_session=([^;]+)/) || [])[1];
module.exports = { grant, requestLink, redeem, userFor, logout, canAccess, clientsOf, cookie, reset, LINK_TTL_MS };
