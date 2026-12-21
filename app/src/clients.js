'use strict';
// Creating and updating the client profile the prototype keeps in its top-level 'clients' collection.
// Creating a client needs the 'client.create' permission (held through a role). Updating one needs membership of that client.
// An admin cannot take over a client that already exists: if it exists, the normal membership rule applies.
const auth = require('./auth');
const { workspace } = require('./db');
const ID_OK = /^[a-z0-9][a-z0-9_-]{0,63}$/i; // same rule the workspace layer enforces
const bad = error => ({ status: 400, body: { error } });

function clean(data) { // only the fields the prototype writes; anything else is dropped
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  if (!name || name.length > 120) return null;
  const out = { name, createdAt: typeof data.createdAt === 'string' && data.createdAt.length <= 40 ? data.createdAt : new Date().toISOString() };
  if (typeof data.website === 'string' && data.website.length <= 300) out.website = data.website;
  if (data.v2Closed !== undefined) out.v2Closed = !!data.v2Closed;
  if (typeof data.accent === 'string' && data.accent.length <= 40) out.accent = data.accent;
  return out;
}

async function put(me, id, data) {
  if (!ID_OK.test(String(id))) return bad('bad client id');
  const next = clean(data); if (!next) return bad('a client needs a name of 1 to 120 characters');
  const ws = workspace(id), prev = await ws.get('meta', 'client');
  if (!prev && !(await auth.hasMembers(id))) { // a new client
    if (!(await auth.can(me, 'client.create'))) return { status: 403, body: { error: 'Only an administrator can create clients.', needs: 'client.create' } };
    await ws.put('meta', 'client', next);
    await auth.grant(me, id, 'owner');
    await ws.put('meta', 'created', { at: new Date().toISOString(), by: me, name: next.name }); // not the prototype's activity log: it labels any action it does not know as 'rejected'
    return { status: 200, body: { ok: true, created: true } };
  }
  if (!(await auth.canAccess(me, id))) return { status: 403, body: { error: 'no access to this client' } };
  if (prev && prev.createdAt) next.createdAt = prev.createdAt; // the creation date is not editable
  await ws.put('meta', 'client', next);
  return { status: 200, body: { ok: true } };
}
module.exports = { put, clean };
