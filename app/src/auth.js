'use strict';
// Magic-link sign-in. Tokens and session ids are stored as SHA-256 hashes only.
const crypto = require('crypto');
const { db } = require('./db');
const LINK_TTL_MS = 15 * 60e3, SESSION_TTL_MS = 14 * 864e5;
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
// Only invited users get a link. Returns the raw token (for the mailer) or null; callers must answer identically either way.
async function requestLink(email, now = Date.now(), ttl = LINK_TTL_MS) { email = norm(email);
  if (!(await one('SELECT 1 AS x FROM users WHERE email=?', [email]))) return null;
  const t = rnd(); await run('INSERT INTO links VALUES(?,?,?,0)', [sha(t), email, now + ttl]); return t; }
async function redeem(token, now = Date.now()) {
  const r = await one('SELECT * FROM links WHERE hash=?', [sha(String(token))]);
  if (!r || r.used || r.expires < now) return null;
  const u = await run('UPDATE links SET used=1 WHERE hash=? AND used=0', [r.hash]); if (!u.rowsAffected) return null; // single use even under races
  const s = rnd(); await run('INSERT INTO sessions VALUES(?,?,?)', [sha(s), r.email, now + SESSION_TTL_MS]); return s; }
async function userFor(session, now = Date.now()) { if (!session) return null;
  const r = await one('SELECT email, expires FROM sessions WHERE hash=?', [sha(String(session))]);
  return r && r.expires >= now ? r.email : null; }
async function logout(session) { if (session) await run('DELETE FROM sessions WHERE hash=?', [sha(String(session))]); }
async function membersOf(clientId) { return (await run('SELECT email, role FROM memberships WHERE clientId=? ORDER BY email', [clientId])).rows.map(r => ({ email: r.email, role: r.role })); }
async function revoke(email, clientId) { const r = await run('DELETE FROM memberships WHERE email=? AND clientId=?', [norm(email), clientId]); return r.rowsAffected > 0; }
async function canAccess(email, clientId) { return !!email && !!(await one('SELECT 1 AS x FROM memberships WHERE email=? AND clientId=?', [email, clientId])); }
async function clientsOf(email) { return (await run('SELECT clientId FROM memberships WHERE email=? ORDER BY clientId', [email])).rows.map(r => r.clientId); }
const cookie = req => (String(req.headers.cookie || '').match(/(?:^|;\s*)rob_session=([^;]+)/) || [])[1];
module.exports = { ROLES, grantRole, revokeRole, rolesOf, can, hasMembers, grant, membersOf, revoke, requestLink, redeem, userFor, logout, canAccess, clientsOf, cookie, LINK_TTL_MS };
