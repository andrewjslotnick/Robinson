'use strict';
// Small server: JSON API plus static web app. Locally: node src/server.js. On Vercel: api/index.js exports the handler.
const http = require('http'), fs = require('fs'), path = require('path');
const { workspace } = require('./db');
const integrity = require('./integrity');
const { anthropic } = require('./llm');
const auth = require('./auth');
const flows = require('./flows');
const store = require('./store'), ask = require('./ask'), pieces = require('./pieces'), briefs = require('./briefs'), briefDraft = require('./brief_draft'), sourceRead = require('./source_read'), sourceText = require('./source_text'), exportsMod = require('./exports')
const clients = require('./clients');
const bootstrap = require('./bootstrap');
// Mailer: Resend when RESEND_API_KEY is set (sender in ROBINSON_MAIL_FROM), console when ROBINSON_MAILER=console, otherwise nothing is sent.
const mailer = { send: async (to, link, opts) => {
  if (process.env.ROBINSON_MAILER === 'console') console.log('sign-in link for', to, link);
  const key = process.env.RESEND_API_KEY || process.env.Robinson_Key; // Robinson_Key: the name it was first saved under
  if (!key) return;
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    body: JSON.stringify({ from: process.env.ROBINSON_MAIL_FROM, to: [to], subject: opts && opts.invite ? opts.invite.by + ' invited you to Robinson' : 'Set your Robinson password', text: opts && opts.invite
      ? (opts.invite.existing
        ? opts.invite.by + ' gave you access to ' + opts.invite.client + ' on Robinson.\n\nSign in with your email and password: ' + link
        : opts.invite.by + ' gave you access to ' + opts.invite.client + ' on Robinson.\n\nSet your password to get in: ' + link + '\n\nThe link works once and lasts 7 days. After that, use Forgot password at ' + baseUrl() + '/signin.')
      : 'Set or reset your Robinson password: ' + link + '\n\nThe link works once and expires in 15 minutes. If you did not ask for it, ignore this email.' }) });
  if (!r.ok) console.error('mail failed', r.status, (await r.text()).slice(0, 200));
} };
const baseUrl = () => process.env.ROBINSON_BASE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL : 'http://127.0.0.1:3000');
const PUBLIC = path.join(__dirname, '../public');
const safeNext = n => (typeof n === 'string' && /^\/[A-Za-z0-9_\-./#]*$/.test(n) && !n.startsWith('//')) ? n : null; // sign-in may return only to a path on this site
const MIME = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8' };

function send(res, code, body, type = 'application/json', headers) { res.writeHead(code, Object.assign({ 'content-type': type }, headers)); res.end(type === 'application/json' ? JSON.stringify(body) : body); }
const reply = (res, r) => r.html ? send(res, r.status, r.html, 'text/html; charset=utf-8') : send(res, r.status, r.body, 'application/json', r.download ? { 'content-disposition': 'attachment; filename="' + r.download + '"' } : undefined);
async function body(req) { let s = ''; for await (const c of req) s += c; return s ? JSON.parse(s) : {}; }

const handler = async (req, res) => {
  try {
    await bootstrap.ensure();
    const u = new URL(req.url, 'http://x'), p = u.pathname.split('/').filter(Boolean);
    const cookieHdr = (s, remember) => `rob_session=${s}; HttpOnly; SameSite=Lax; Path=/${remember ? '; Max-Age=1209600' : ''}${(process.env.NODE_ENV === 'production' || process.env.VERCEL) ? '; Secure' : ''}`;
    if (req.method === 'POST' && u.pathname === '/auth/request') { // asks for a link to set or reset a password; same answer whether or not the email is invited
      const email = (await body(req)).email, t = await auth.requestLink(email);
      if (t) await server.mailer.send(String(email).trim().toLowerCase(), baseUrl() + '/auth/callback?token=' + t);
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && u.pathname === '/auth/login') {
      const b2 = await body(req), r = await auth.login(b2.email, b2.password, !!b2.remember);
      if (r.ok) return send(res, 200, { ok: true, next: safeNext(b2.next) || '/proto' }, 'application/json', { 'set-cookie': cookieHdr(r.session, r.remember) });
      return send(res, r.locked ? 429 : 401, { error: r.locked ? 'Too many attempts. Try again in 15 minutes, or reset your password.' : 'That email and password don\u2019t match.' });
    }
    // Opening the emailed link only shows the new-password form: mail scanners that fetch the link must not use it up. Saving a password does.
    if (req.method === 'GET' && u.pathname === '/auth/callback') {
      res.writeHead(302, { location: '/signin?token=' + encodeURIComponent(u.searchParams.get('token') || '') }); return res.end();
    }
    if (req.method === 'POST' && u.pathname === '/auth/password') {
      const b1 = await body(req), bad = auth.passwordProblem(b1.password);
      if (bad) return send(res, 400, { error: bad }); // checked first, so a typo does not use the link up
      const email = await auth.consumeLink(b1.token);
      if (!email) return send(res, 401, { error: 'link invalid or expired' });
      await auth.setPassword(email, b1.password); return send(res, 200, { ok: true, email });
    }
    // The one route that needs no sign-in: the version check an exported brief spec carries. Read-only, rate limited, answers ids and revisions only.
    if (req.method === 'GET' && /^\/check\/[^/]+$/.test(u.pathname)) {
      const r = await require('./checklink').answer(decodeURIComponent(u.pathname.slice(7)), String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(), require('./briefs').checkState);
      return send(res, r.status, r.body, 'application/json', { 'cache-control': 'no-store' });
    }
    if (req.method === 'POST' && u.pathname === '/auth/logout') { await auth.logout(auth.cookie(req)); return send(res, 200, { ok: true }); }
    if (p[0] === 'api') {
      const me = await auth.userFor(auth.cookie(req));
      if (!me) return send(res, 401, { error: 'sign in required' });
      if (p[1] === 'me') return send(res, 200, { email: me, clients: await auth.clientsOf(me), roles: await auth.rolesOf(me), can: { createClient: await auth.can(me, 'client.create'), invite: await auth.can(me, 'member.invite') } });
      if (p[1] === 'store' && p[2] === 'clients' && p[3]) { // the prototype's client profile: create (admin only) and update (members)
        if (req.method === 'PUT') { const r = await clients.put(me, decodeURIComponent(p[3]), (await body(req)).data); return send(res, r.status, r.body); }
        return send(res, 405, { error: 'method not allowed' });
      }
      if (p[1] === 'store' && p[2] === 'clients' && req.method === 'GET') { // the prototype's top-level 'clients' collection: only the signed-in user's clients
        const ids = await auth.clientsOf(me), out = [];
        for (const id of ids) out.push({ id, data: (await workspace(id).get('meta', 'client')) || { name: id.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase()), createdAt: '2026-01-01T00:00:00.000Z' } });
        return send(res, 200, out);
      }
      if (p[1] === 'clients' && p[2] && !(await auth.canAccess(me, p[2]))) return send(res, 403, { error: 'no access to this client' });
    }
    if (p[0] === 'api' && p[1] === 'clients' && p[2]) {
      const ws = workspace(p[2]);
      if (p[3] === 'members') { // who can open this client: an admin invites by email and can remove people
        const who = await auth.userFor(auth.cookie(req));
        if (!(await auth.can(who, 'member.invite'))) return send(res, 403, { error: 'only an administrator can manage who has access' });
        if (req.method === 'GET' && !p[4]) return send(res, 200, await auth.membersOf(p[2]));
        if (req.method === 'POST' && !p[4]) {
          const email = String((await body(req)).email || '').trim().toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return send(res, 400, { error: 'enter a valid email address' });
          await auth.grant(email, p[2], 'member');
          const existing = await auth.hasPassword(email), name = ((await ws.get('meta', 'client')) || {}).name || p[2];
          const t = existing ? null : await auth.requestLink(email, Date.now(), 7 * 864e5, 0); // someone who already has a password just signs in
          await server.mailer.send(email, t ? baseUrl() + '/auth/callback?token=' + t : baseUrl() + '/signin', { invite: { by: who, client: name, existing } });
          await ws.put('meta', 'invite-' + Date.now().toString(36), { at: new Date().toISOString(), by: who, email });
          return send(res, 200, { ok: true, email });
        }
        if (req.method === 'DELETE' && p[4]) {
          const email = decodeURIComponent(p[4]).toLowerCase();
          if (email === who) return send(res, 409, { error: 'you cannot remove your own access' });
          return send(res, 200, { ok: true, removed: await auth.revoke(email, p[2]) });
        }
        return send(res, 405, { error: 'method not allowed' });
      }
      if (req.method === 'GET' && p[3] === 'records') return send(res, 200, await ws.records());
      if (p[3] === 'store' && p[4]) {
        const m = req.method === 'PUT' || req.method === 'DELETE' || req.method === 'GET' ? req.method : null;
        if (!m) return send(res, 405, { error: 'method not allowed' });
        const r = await store.handle(ws, await auth.userFor(auth.cookie(req)), m, p[4], p[5] && decodeURIComponent(p[5]), m === 'PUT' ? await body(req) : {}, { llm: server.llm || anthropic() });
        return send(res, r.status, r.body);
      }
      if (p[3] === 'source-text' && p[4] && !p[5]) { const m = req.method; if (!['GET', 'PUT', 'DELETE'].includes(m)) return send(res, 405, { error: 'method not allowed' }); const r = await sourceText.handle(ws, await auth.userFor(auth.cookie(req)), m, decodeURIComponent(p[4]), m === 'PUT' ? await body(req) : {}); return r.text !== undefined ? send(res, r.status, r.text, 'text/plain; charset=utf-8') : send(res, r.status, r.body); }
      if (req.method === 'POST' && p[3] === 'source-read' && !p[4]) { const r = await sourceRead.read(ws, await auth.userFor(auth.cookie(req)), await body(req), { llm: server.llm || anthropic() }); return send(res, r.status, r.body); }
      if (req.method === 'POST' && p[3] === 'ask' && !p[4]) { const r = await ask.ask(ws, await auth.userFor(auth.cookie(req)), await body(req), { llm: server.llm || anthropic() }); return send(res, r.status, r.body); }
      if (req.method === 'GET' && p[3] === 'export' && p[4] === 'context-pack') return reply(res, await exportsMod.contextPack(ws, await auth.userFor(auth.cookie(req))));
      if (req.method === 'POST' && p[3] === 'briefs' && p[4] === 'draft' && !p[5]) { const r = await briefDraft.draft(ws, await auth.userFor(auth.cookie(req)), await body(req), { llm: server.llm || anthropic() }); return send(res, r.status, r.body); }
      if (p[3] === 'briefs') { const m = req.method; return reply(res, await briefs.handle(ws, await auth.userFor(auth.cookie(req)), m, p.slice(4), m === 'POST' || m === 'PUT' ? await body(req) : {}, u.searchParams, baseUrl(), { getLlm: () => server.llm || anthropic() })); }
      if (p[3] === 'pieces') { const m = req.method; const r = await pieces.handle(ws, await auth.userFor(auth.cookie(req)), m, p.slice(4), m === 'POST' || m === 'PUT' ? await body(req) : {}); return send(res, r.status, r.body); }
      if (req.method === 'GET' && p[3] === 'offerings') return send(res, 200, await ws.rows('offerings'));
      if (req.method === 'GET' && p[3] === 'log') return send(res, 200, await ws.all('log'));
      if (req.method === 'GET' && p[3] === 'model-calls') return send(res, 200, await ws.modelCalls());
      if (req.method === 'POST' && p[3] === 'records') { // /records, /records/:tag/approve|reject|retire
        const b = await body(req), o = { llm: server.llm || anthropic() }, me = await auth.userFor(auth.cookie(req));
        if (!p[4]) return send(res, 200, await flows.submit(ws, me, b, o));
        const tag = decodeURIComponent(p[4]);
        if (p[5] === 'approve') return send(res, 200, await flows.approve(ws, me, tag));
        if (p[5] === 'reject') return send(res, 200, await flows.reject(ws, me, tag, b.reason));
        if (p[5] === 'retire') return send(res, 200, await flows.retire(ws, me, tag, b, o));
      }
      if (req.method === 'POST' && p[3] === 'sources') return send(res, 200, await flows.sourceCheck(ws, await auth.userFor(auth.cookie(req)), await body(req), { llm: server.llm || anthropic() }));
      if (req.method === 'POST' && p[3] === 'integrity-check') {
        const b = await body(req);
        return send(res, 200, await integrity.check(ws, { id: b.id, input: b.input, text: b.text, sourceDate: b.sourceDate, self: b.self }, { trigger: b.trigger, llm: server.llm || anthropic() }));
      }
    }
    if (req.method === 'GET') {
      const f = path.join(PUBLIC, u.pathname === '/v4' ? 'v4.html' : u.pathname === '/proto' ? 'proto.html' : u.pathname === '/briefs' ? 'briefs.html' : u.pathname === '/invite' ? 'invite.html' : u.pathname === '/signin' ? 'signin.html' : (p.join('/') || 'index.html'));
      if (f.startsWith(PUBLIC + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) return send(res, 200, fs.readFileSync(f), MIME[path.extname(f)] || 'text/html; charset=utf-8');
    }
    send(res, 404, { error: 'not found' });
  } catch (e) { console.error(e); send(res, 500, { error: 'server error' }); }
};
const server = http.createServer(handler);
server.handler = handler;
if (require.main === module) server.listen(process.env.PORT || 3000, process.env.HOST || '127.0.0.1', () => console.log('robinson on', server.address().port));
server.mailer = mailer;
module.exports = server;
