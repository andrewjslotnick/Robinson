'use strict';
// Sign-in by email and password. Emailed links only set or reset a password (they never sign anyone in). Tokens and session ids are stored as SHA-256 hashes only;
// passwords are stored as scrypt hashes with a random salt.
const crypto = require('crypto');
const { db } = require('./db');
const LINK_TTL_MS = 15 * 60e3, SESSION_TTL_MS = 14 * 864e5, SHORT_SESSION_MS = 12 * 36e5; // a session without Remember this device lasts 12 hours
const MIN_PW = 8, MAX_PW = 200, MAX_FAILS = 5, LOCK_MS = 15 * 60e3;
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const rnd = () => crypto.randomBytes(32).toString('base64url');
const norm = e => String(e || '').trim().toLowerCase();
const one = async (sql, args) => (await (await db()).execute({ sql, args })).rows[0];
const run = async (sql, args) => (await db()).execute({ sql, args });

// Global roles, separate from per-client membership. A role is a named bundle of permissions; code asks about permissions, never about role names,
// so a new role is one line here and assigning it to someone is one call to grantRole.
const ROLES = { admin: ['client.create', 'member.invite'] };
async function grantRole(email, role) { email = norm(email);
  if (!ROLES[role]) throw new Error('unknown role ' + role);
  await run('INSERT OR IGNORE INTO users VALUES(?,?)', [email, new Date().toISOString()]); // a role holder can sign in even with no client yet
  await run('INSERT OR IGNORE INTO user_roles VALUES(?,?)', [email, role]); }
async function revokeRole(email, role) { await run('DELETE FROM user_roles WHERE email=? AND role=?', [norm(email), role]); }
async function rolesOf(email) { return email ? (await run('SELECT role FROM user_roles WHERE email=? ORDER BY role', [norm(email)])).rows.map(r => r.role) : []; }
async function can(email, permission) { return (await rolesOf(email)).some(r => (ROLES[r] || []).includes(permission)); }
async function hasMembers(clientId) { return !!(await one('SELECT 1 AS x FROM memberships WHERE clientId=? LIMIT 1', [clientId])); }

async function grant(email, clientId, role) { email = norm(email);
  await run('INSERT OR IGNORE INTO users VALUES(?,?)', [email, new Date().toISOString()]);
  await run('INSERT OR REPLACE INTO memberships VALUES(?,?,?)', [email, clientId, role || 'member']); }
// Only invited users get a link, and not more than one a minute. Returns the raw token (for the mailer) or null; callers must answer identically either way.
async function requestLink(email, now = Date.now(), ttl = LINK_TTL_MS, throttleMs = process.env.ROBINSON_LINK_THROTTLE_MS !== undefined ? Number(process.env.ROBINSON_LINK_THROTTLE_MS) : 60e3) { email = norm(email);
  if (!(await one('SELECT 1 AS x FROM users WHERE email=?', [email]))) return null;
  if (throttleMs && await one('SELECT 1 AS x FROM links WHERE email=? AND expires > ?', [email, now + ttl - throttleMs])) return null;
  const t = rnd(); await run('INSERT INTO links VALUES(?,?,?,0)', [sha(t), email, now + ttl]); return t; }
// Uses a link up (once, even under races) and returns whose it was; it does not sign anyone in.
async function consumeLink(token, now = Date.now()) {
  const r = await one('SELECT * FROM links WHERE hash=?', [sha(String(token))]);
  if (!r || r.used || r.expires < now) return null;
  const u = await run('UPDATE links SET used=1 WHERE hash=? AND used=0', [r.hash]); if (!u.rowsAffected) return null;
  return r.email; }
async function createSession(email, ttl = SESSION_TTL_MS, now = Date.now()) { const s = rnd(); await run('INSERT INTO sessions VALUES(?,?,?)', [sha(s), email, now + ttl]); return s; }

const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => e ? rej(e) : res(k)));
async function hashPassword(pw) { const salt = crypto.randomBytes(16); return 'scrypt1$' + salt.toString('base64url') + '$' + (await scrypt(pw, salt)).toString('base64url'); }
async function checkPassword(pw, stored) { const [tag, s, h] = String(stored || '').split('$'); if (tag !== 'scrypt1' || !s || !h) return false;
  const a = await scrypt(pw, Buffer.from(s, 'base64url')), b = Buffer.from(h, 'base64url'); return a.length === b.length && crypto.timingSafeEqual(a, b); }
let dummy; // checked when the email is unknown, so a wrong email takes as long as a wrong password
const dummyHash = async () => dummy || (dummy = await hashPassword(rnd()));
const passwordProblem = pw => typeof pw !== 'string' || pw.length < MIN_PW ? 'Use at least ' + MIN_PW + ' characters.' : pw.length > MAX_PW ? 'Use ' + MAX_PW + ' characters or fewer.' : null;
async function hasPassword(email) { return !!(await one('SELECT 1 AS x FROM credentials WHERE email=?', [norm(email)])); }
// Sets or replaces the password. Replacing it signs out every other session, so a reset removes whoever had the old password.
async function setPassword(email, pw) { email = norm(email); const h = await hashPassword(pw);
  await run('INSERT OR REPLACE INTO credentials VALUES(?,?,?)', [email, h, new Date().toISOString()]);
  await run('DELETE FROM sessions WHERE email=?', [email]); await run('DELETE FROM login_attempts WHERE email=?', [email]); }
// Five wrong passwords in 15 minutes lock that email for 15 minutes. Unknown emails are counted the same way, so the answer never shows who has an account.
async function login(email, pw, remember, now = Date.now()) { email = norm(email); pw = typeof pw === 'string' ? pw : '';
  const a = await one('SELECT fails, lastAt, lockedUntil FROM login_attempts WHERE email=?', [email]);
  if (a && a.lockedUntil > now) return { ok: false, locked: true };
  const c = await one('SELECT hash FROM credentials WHERE email=?', [email]), u = await one('SELECT 1 AS x FROM users WHERE email=?', [email]);
  const good = pw.length <= MAX_PW && await checkPassword(pw, c ? c.hash : await dummyHash()) && !!c && !!u;
  if (!good) { const fails = (a && a.lastAt > now - LOCK_MS ? a.fails : 0) + 1, locked = fails >= MAX_FAILS;
    await run('INSERT OR REPLACE INTO login_attempts VALUES(?,?,?,?)', [email, fails, now, locked ? now + LOCK_MS : 0]); return { ok: false, locked }; }
  await run('DELETE FROM login_attempts WHERE email=?', [email]);
  return { ok: true, session: await createSession(email, remember ? SESSION_TTL_MS : SHORT_SESSION_MS, now), remember: !!remember }; }
async function userFor(session, now = Date.now()) { if (!session) return null;
  const r = await one('SELECT email, expires FROM sessions WHERE hash=?', [sha(String(session))]);
  return r && r.expires >= now ? r.email : null; }
async function logout(session) { if (session) await run('DELETE FROM sessions WHERE hash=?', [sha(String(session))]); }
async function membersOf(clientId) { return (await run('SELECT email, role FROM memberships WHERE clientId=? ORDER BY email', [clientId])).rows.map(r => ({ email: r.email, role: r.role })); }
async function revoke(email, clientId) { const r = await run('DELETE FROM memberships WHERE email=? AND clientId=?', [norm(email), clientId]); return r.rowsAffected > 0; }
async function canAccess(email, clientId) { return !!email && !!(await one('SELECT 1 AS x FROM memberships WHERE email=? AND clientId=?', [email, clientId])); }
async function clientsOf(email) { return (await run('SELECT clientId FROM memberships WHERE email=? ORDER BY clientId', [email])).rows.map(r => r.clientId); }
const cookie = req => (String(req.headers.cookie || '').match(/(?:^|;\s*)rob_session=([^;]+)/) || [])[1];
module.exports = { ROLES, grantRole, revokeRole, rolesOf, can, hasMembers, grant, membersOf, revoke, requestLink, consumeLink, createSession, setPassword, hasPassword, passwordProblem, login, userFor, logout, canAccess, clientsOf, cookie, LINK_TTL_MS };
