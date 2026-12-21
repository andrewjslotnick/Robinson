'use strict';
// The hosted prototype: page routes, content types, the sync script, and sign-in returning to the right page.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
process.env.ROBINSON_WORKSPACES = fs.mkdtempSync(path.join(require('os').tmpdir(), 'rob-proto-'));
const auth = require('../src/auth'), server = require('../src/server'), { close } = require('../src/db');
let base, sent = [];
test.before(async () => { server.mailer.send = async (to, link) => sent.push(link); await auth.grant('a@x.com', 'ca');
  await new Promise(r => server.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + server.address().port; });
test.after(async () => { server.close(); await close(); });
const request = (email, next) => fetch(base + '/auth/request', { method: 'POST', body: JSON.stringify({ email, next }) });

test('hosted pages and the database stand-in are served with their own content types', async () => {
  for (const [p, type] of [['/proto', 'text/html'], ['/signin', 'text/html'], ['/proto-db.js', 'javascript']]) {
    const r = await fetch(base + p); assert.equal(r.status, 200, p); assert.match(r.headers.get('content-type'), new RegExp(type), p); }
  const html = await (await fetch(base + '/proto')).text();
  assert.ok(html.indexOf('/proto-db.js') > 0 && html.indexOf('/proto-db.js') < html.indexOf('RobRecords'), 'the stand-in loads before the prototype script');
  assert.equal(html.split('<script src="/proto-db.js">').length, 2, 'added exactly once');
});

test('proto.html is the prototype file plus one script tag, so a re-sync cannot drift', () => {
  const ref = fs.readFileSync(path.join(__dirname, '../../ui_reference/robinson_v4_index.html'), 'utf8');
  const out = path.join(__dirname, '../public/proto.html'), before = fs.readFileSync(out, 'utf8');
  execFileSync('node', [path.join(__dirname, '../scripts/sync_proto.js')], { stdio: 'pipe' });
  const after = fs.readFileSync(out, 'utf8');
  assert.equal(after, before, 'committed proto.html matches a fresh sync');
  let undone = after.replace('<script src="/proto-db.js"></script>\n', '');
  for (const q of require('../scripts/proto_patches')) undone = undone.replace(q.to, () => q.from);
  assert.equal(undone, ref, 'the only differences from the prototype are the script tag and the listed patches');
});

test('sign-in returns to the page asked for, and only to a path on this site', async () => {
  const back = async next => { sent.length = 0; await request('a@x.com', next);
    return (await fetch(sent[0].replace('http://127.0.0.1:3000', base), { redirect: 'manual' })).headers.get('location'); };
  assert.equal(await back('/proto'), '/proto');
  assert.equal(await back(undefined), '/');
  for (const bad of ['https://evil.example/x', '//evil.example', 'javascript:alert(1)', '/a b', '/\\evil.example'])
    assert.equal(await back(bad), '/', 'refused: ' + bad);
});

test('the stand-in sets text, never markup, in its dialog', () => {
  const src = fs.readFileSync(path.join(__dirname, '../public/proto-db.js'), 'utf8');
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|document\.write|eval\(/.test(src));
});
