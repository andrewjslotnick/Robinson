'use strict';
// Storage on libSQL: Turso in production (TURSO_DATABASE_URL + TURSO_AUTH_TOKEN), a local file in development and tests.
// One workspace per client: a handle is bound to one client id and every query it runs carries that id.
const fs = require('fs'), path = require('path');
const { createClient } = require('@libsql/client');
const COLLECTIONS = ['sources', 'offerings', 'records', 'entries', 'log', 'cal', 'backups', 'held', 'xreq', 'meta', 'pieces', 'briefs'];
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS items (client_id TEXT NOT NULL, col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, updatedAt TEXT NOT NULL, seq INTEGER, PRIMARY KEY (client_id, col, id))`,
  `CREATE TABLE IF NOT EXISTS model_calls (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id TEXT NOT NULL, at TEXT NOT NULL, trigger TEXT, model TEXT, prompt_version TEXT, input TEXT, output TEXT, error TEXT, ms INTEGER)`,
  `CREATE TABLE IF NOT EXISTS users (email TEXT PRIMARY KEY, createdAt TEXT)`,
  `CREATE TABLE IF NOT EXISTS memberships (email TEXT, clientId TEXT, role TEXT DEFAULT 'member', PRIMARY KEY (email, clientId))`,
  `CREATE TABLE IF NOT EXISTS user_roles (email TEXT NOT NULL, role TEXT NOT NULL, PRIMARY KEY (email, role))`,
  `CREATE TABLE IF NOT EXISTS links (hash TEXT PRIMARY KEY, email TEXT, expires INTEGER, used INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, email TEXT, expires INTEGER)`,
  `CREATE TABLE IF NOT EXISTS credentials (email TEXT PRIMARY KEY, hash TEXT NOT NULL, updatedAt TEXT)`,
  `CREATE TABLE IF NOT EXISTS login_attempts (email TEXT PRIMARY KEY, fails INTEGER NOT NULL DEFAULT 0, lastAt INTEGER NOT NULL DEFAULT 0, lockedUntil INTEGER NOT NULL DEFAULT 0)`
];
let shared = null;
function conn() { // one connection per process, created on first use so tests can set the environment first
  if (shared) return shared;
  let url = process.env.TURSO_DATABASE_URL, authToken = process.env.TURSO_AUTH_TOKEN;
  if (!url) { const dir = process.env.ROBINSON_WORKSPACES || path.join(__dirname, '../workspaces'); fs.mkdirSync(dir, { recursive: true }); url = 'file:' + path.join(dir, 'robinson.db'); }
  const client = createClient({ url, authToken });
  return (shared = { client, ready: client.batch(SCHEMA.map(sql => ({ sql, args: [] })), 'write') });
}
async function db() { const c = conn(); await c.ready; return c.client; }
const safeId = id => { if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(String(id))) throw new Error('bad client id'); return String(id); };
const parse = r => JSON.parse(r.data);

function workspace(clientId) {
  clientId = safeId(clientId);
  const need = col => { if (!COLLECTIONS.includes(col)) throw new Error('unknown collection ' + col); };
  const ws = {
    clientId,
    async put(col, id, data, version) {
      need(col); const d = await db();
      await d.execute({ sql: `INSERT INTO items(client_id,col,id,data,version,updatedAt,seq) VALUES(?,?,?,?,?,?,(SELECT COALESCE(MAX(seq),0)+1 FROM items WHERE client_id=? AND col=?))
        ON CONFLICT(client_id,col,id) DO UPDATE SET data=excluded.data, version=version+1, updatedAt=excluded.updatedAt`,
        args: [clientId, col, String(id), JSON.stringify(data), version || 1, new Date().toISOString(), clientId, col] });
    },
    async putMany(col, rows) { // rows: [{id, data, version}]. Batched writes, used for seeding.
      need(col); const d = await db();
      for (let i = 0; i < rows.length; i += 100) await d.batch(rows.slice(i, i + 100).map((r, j) => ({ sql: `INSERT INTO items(client_id,col,id,data,version,updatedAt,seq) VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(client_id,col,id) DO UPDATE SET data=excluded.data, updatedAt=excluded.updatedAt`, args: [clientId, col, String(r.id), JSON.stringify(r.data), r.version || 1, new Date().toISOString(), i + j + 1] })), 'write');
    },
    async count(col) { need(col); return Number((await (await db()).execute({ sql: 'SELECT COUNT(*) AS n FROM items WHERE client_id=? AND col=?', args: [clientId, col] })).rows[0].n); },
    async get(col, id) { need(col); const r = (await (await db()).execute({ sql: 'SELECT data FROM items WHERE client_id=? AND col=? AND id=?', args: [clientId, col, String(id)] })).rows[0]; return r ? parse(r) : null; },
    async all(col) { need(col); return (await (await db()).execute({ sql: 'SELECT data FROM items WHERE client_id=? AND col=? ORDER BY seq', args: [clientId, col] })).rows.map(parse); },
    async rows(col) { need(col); return (await (await db()).execute({ sql: 'SELECT id, data FROM items WHERE client_id=? AND col=? ORDER BY seq', args: [clientId, col] })).rows.map(r => Object.assign({ id: r.id }, parse(r))); },
    async docs(col) { need(col); return (await (await db()).execute({ sql: 'SELECT id, data FROM items WHERE client_id=? AND col=? ORDER BY seq', args: [clientId, col] })).rows.map(r => ({ id: r.id, data: parse(r) })); },
    async del(col, id) { need(col); await (await db()).execute({ sql: 'DELETE FROM items WHERE client_id=? AND col=? AND id=?', args: [clientId, col, String(id)] }); },
    records() { return ws.all('records'); },
    async logModelCall(c) {
      await (await db()).execute({ sql: 'INSERT INTO model_calls(client_id,at,trigger,model,prompt_version,input,output,error,ms) VALUES(?,?,?,?,?,?,?,?,?)',
        args: [clientId, new Date().toISOString(), c.trigger || null, c.model || null, c.promptVersion || null, JSON.stringify(c.input), c.output == null ? null : String(c.output), c.error || null, c.ms == null ? null : c.ms] });
    },
    async countModelCalls(trigger, sinceIso) { return Number((await (await db()).execute({ sql: 'SELECT COUNT(*) AS n FROM model_calls WHERE client_id=? AND trigger=? AND at>=?', args: [clientId, trigger, sinceIso] })).rows[0].n); },
    async modelCalls() { return (await (await db()).execute({ sql: 'SELECT * FROM model_calls WHERE client_id=? ORDER BY id', args: [clientId] })).rows.map(r => Object.assign({}, r)); }
  };
  return ws;
}
async function close() { if (shared) { shared.client.close(); shared = null; } }
module.exports = { workspace, db, close, COLLECTIONS };
