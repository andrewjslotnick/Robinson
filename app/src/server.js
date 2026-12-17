'use strict';
// Small server: JSON API plus static web app. Sign-in comes in step 5; until then bind to localhost only.
const http = require('http'), fs = require('fs'), path = require('path');
const { workspace } = require('./db');
const integrity = require('./integrity');
const { anthropic } = require('./llm');
const PUBLIC = path.join(__dirname, '../public');

function send(res, code, body, type = 'application/json') { res.writeHead(code, { 'content-type': type }); res.end(type === 'application/json' ? JSON.stringify(body) : body); }
async function body(req) { let s = ''; for await (const c of req) s += c; return s ? JSON.parse(s) : {}; }

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x'), p = u.pathname.split('/').filter(Boolean);
    if (p[0] === 'api' && p[1] === 'clients' && p[2]) {
      const ws = workspace(p[2]);
      if (req.method === 'GET' && p[3] === 'records') return send(res, 200, ws.records());
      if (req.method === 'GET' && p[3] === 'model-calls') return send(res, 200, ws.modelCalls());
      if (req.method === 'POST' && p[3] === 'integrity-check') {
        const b = await body(req);
        return send(res, 200, await integrity.check(ws, { id: b.id, input: b.input, text: b.text, sourceDate: b.sourceDate, self: b.self }, { trigger: b.trigger, llm: anthropic() }));
      }
    }
    if (req.method === 'GET') {
      const f = path.join(PUBLIC, p.join('/') || 'index.html');
      if (f.startsWith(PUBLIC) && fs.existsSync(f) && fs.statSync(f).isFile()) return send(res, 200, fs.readFileSync(f), 'text/html');
    }
    send(res, 404, { error: 'not found' });
  } catch (e) { send(res, 500, { error: String(e.message || e) }); }
});
if (require.main === module) server.listen(process.env.PORT || 3000, '127.0.0.1', () => console.log('robinson on', server.address().port));
module.exports = server;
