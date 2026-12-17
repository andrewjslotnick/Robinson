'use strict';
// Small server: JSON API plus static web app. Sign-in comes in step 5; until then bind to localhost only.
const http = require('http'), fs = require('fs'), path = require('path');
const { workspace } = require('./db');
const integrity = require('./integrity');
const { anthropic } = require('./llm');
const auth = require('./auth');
const flows = require('./flows');
// Mailer: set ROBINSON_MAILER=console for development (prints the link). No email provider is wired yet, so production sends nothing.
const mailer = { send: async (to, link) => { if (process.env.ROBINSON_MAILER === 'console') console.log('sign-in link for', to, link); } };
const PUBLIC = path.join(__dirname, '../public');

function send(res, code, body, type = 'application/json') { res.writeHead(code, { 'content-type': type }); res.end(type === 'application/json' ? JSON.stringify(body) : body); }
async function body(req) { let s = ''; for await (const c of req) s += c; return s ? JSON.parse(s) : {}; }

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x'), p = u.pathname.split('/').filter(Boolean);
    if (req.method === 'POST' && u.pathname === '/auth/request') { // same answer whether or not the email is invited
      const email = (await body(req)).email, t = auth.requestLink(email);
      if (t) await server.mailer.send(String(email).trim().toLowerCase(), (process.env.ROBINSON_BASE_URL || 'http://127.0.0.1:3000') + '/auth/callback?token=' + t);
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && u.pathname === '/auth/callback') {
      const s = auth.redeem(u.searchParams.get('token'));
      if (!s) return send(res, 401, { error: 'link invalid or expired' });
      res.writeHead(302, { 'set-cookie': `rob_session=${s}; HttpOnly; SameSite=Lax; Path=/; Max-Age=1209600${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`, location: '/' }); return res.end();
    }
    if (req.method === 'POST' && u.pathname === '/auth/logout') { auth.logout(auth.cookie(req)); return send(res, 200, { ok: true }); }
    if (p[0] === 'api') {
      const me = auth.userFor(auth.cookie(req));
      if (!me) return send(res, 401, { error: 'sign in required' });
      if (p[1] === 'me') return send(res, 200, { email: me, clients: auth.clientsOf(me) });
      if (p[1] === 'clients' && p[2] && !auth.canAccess(me, p[2])) return send(res, 403, { error: 'no access to this client' });
    }
    if (p[0] === 'api' && p[1] === 'clients' && p[2]) {
      const ws = workspace(p[2]);
      if (req.method === 'GET' && p[3] === 'records') return send(res, 200, ws.records());
      if (req.method === 'GET' && p[3] === 'model-calls') return send(res, 200, ws.modelCalls());
      if (req.method === 'POST' && p[3] === 'records') { // /records, /records/:tag/approve|reject|retire
        const b = await body(req), o = { llm: server.llm || anthropic() }, me = auth.userFor(auth.cookie(req));
        if (!p[4]) return send(res, 200, await flows.submit(ws, me, b, o));
        const tag = decodeURIComponent(p[4]);
        if (p[5] === 'approve') return send(res, 200, flows.approve(ws, me, tag));
        if (p[5] === 'reject') return send(res, 200, flows.reject(ws, me, tag, b.reason));
        if (p[5] === 'retire') return send(res, 200, await flows.retire(ws, me, tag, b, o));
      }
      if (req.method === 'POST' && p[3] === 'sources') return send(res, 200, await flows.sourceCheck(ws, auth.userFor(auth.cookie(req)), await body(req), { llm: server.llm || anthropic() }));
      if (req.method === 'POST' && p[3] === 'integrity-check') {
        const b = await body(req);
        return send(res, 200, await integrity.check(ws, { id: b.id, input: b.input, text: b.text, sourceDate: b.sourceDate, self: b.self }, { trigger: b.trigger, llm: server.llm || anthropic() }));
      }
    }
    if (req.method === 'GET') {
      const f = path.join(PUBLIC, p.join('/') || 'index.html');
      if (f.startsWith(PUBLIC) && fs.existsSync(f) && fs.statSync(f).isFile()) return send(res, 200, fs.readFileSync(f), 'text/html; charset=utf-8');
    }
    send(res, 404, { error: 'not found' });
  } catch (e) { send(res, 500, { error: String(e.message || e) }); }
});
if (require.main === module) server.listen(process.env.PORT || 3000, '127.0.0.1', () => console.log('robinson on', server.address().port));
server.mailer = mailer;
module.exports = server;
