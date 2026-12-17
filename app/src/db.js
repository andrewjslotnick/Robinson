'use strict';
// One SQLite file per client = one separate workspace. A workspace handle can only reach its own file.
const fs = require('fs'), path = require('path');
const { DatabaseSync } = require('node:sqlite');
const DIR = process.env.ROBINSON_WORKSPACES || path.join(__dirname, '../workspaces');
const COLLECTIONS = ['sources', 'offerings', 'records', 'entries', 'log', 'cal', 'backups'];
const open = {};

function safeId(id) { if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(String(id))) throw new Error('bad client id'); return String(id); }

function workspace(clientId) {
  clientId = safeId(clientId);
  if (open[clientId]) return open[clientId];
  fs.mkdirSync(DIR, { recursive: true });
  const db = new DatabaseSync(path.join(DIR, clientId + '.db'));
  db.exec('PRAGMA journal_mode=WAL');
  COLLECTIONS.forEach(c => db.exec(`CREATE TABLE IF NOT EXISTS ${c} (id TEXT PRIMARY KEY, data TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, updatedAt TEXT NOT NULL)`));
  db.exec(`CREATE TABLE IF NOT EXISTS model_calls (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, trigger TEXT, model TEXT, prompt_version TEXT, input TEXT, output TEXT, error TEXT, ms INTEGER)`);
  const ws = {
    clientId, db,
    put(col, id, data, version) {
      if (!COLLECTIONS.includes(col)) throw new Error('unknown collection ' + col);
      db.prepare(`INSERT INTO ${col}(id,data,version,updatedAt) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, version=version+1, updatedAt=excluded.updatedAt`)
        .run(id, JSON.stringify(data), version || 1, new Date().toISOString());
    },
    get(col, id) { const r = db.prepare(`SELECT data FROM ${col} WHERE id=?`).get(id); return r ? JSON.parse(r.data) : null; },
    all(col) { if (!COLLECTIONS.includes(col)) throw new Error('unknown collection ' + col); return db.prepare(`SELECT data FROM ${col} ORDER BY rowid`).all().map(r => JSON.parse(r.data)); },
    records() { return ws.all('records'); },
    logModelCall(c) {
      db.prepare('INSERT INTO model_calls(at,trigger,model,prompt_version,input,output,error,ms) VALUES(?,?,?,?,?,?,?,?)')
        .run(new Date().toISOString(), c.trigger || null, c.model || null, c.promptVersion || null, JSON.stringify(c.input), c.output == null ? null : String(c.output), c.error || null, c.ms == null ? null : c.ms);
    },
    modelCalls() { return db.prepare('SELECT * FROM model_calls ORDER BY id').all(); },
    close() { db.close(); delete open[clientId]; }
  };
  return (open[clientId] = ws);
}
module.exports = { workspace, COLLECTIONS, DIR };
