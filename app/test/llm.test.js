'use strict';
// The model client reads only text blocks and fails loudly, with what it saw, when there is no usable answer.
const test = require('node:test'), assert = require('node:assert/strict'), http = require('http');
const { anthropic } = require('../src/llm');
let next, seen = [], srv, base;
test.before(async () => { srv = http.createServer((req, res) => { let b = ''; req.on('data', d => b += d); req.on('end', () => { seen.push(JSON.parse(b)); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(next)); }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + srv.address().port; });
test.after(() => srv.close());
const client = () => anthropic({ apiKey: 'k', baseUrl: base, model: 'm' });
const ask = () => client().complete({ system: 's', user: 'u' });

test('returns the text block even when thinking blocks come first', async () => {
  next = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"verdict":"none"}' }], usage: { output_tokens: 90 } };
  assert.equal(await ask(), '{"verdict":"none"}');
});
test('thinking with no text is an error that says what came back, never an empty answer', async () => {
  next = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }], usage: { output_tokens: 120 } };
  await assert.rejects(ask, /no text.*stop_reason=end_turn.*blocks=\[thinking\].*output_tokens=120/);
});
test('running out of tokens is reported as such', async () => {
  next = { stop_reason: 'max_tokens', content: [{ type: 'thinking', thinking: '' }], usage: { output_tokens: 400 } };
  await assert.rejects(ask, /ran out of tokens.*stop_reason=max_tokens/);
});
test('a refusal names its category', async () => {
  next = { stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'cyber' }, content: [], usage: { output_tokens: 0 } };
  await assert.rejects(ask, /no text.*refusal=cyber/);
});
test('the request leaves room to think and sends no sampling parameters', async () => {
  seen = []; next = { stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }], usage: {} };
  await ask(); assert.ok(seen[0].max_tokens >= 2000, 'max_tokens ' + seen[0].max_tokens);
  for (const k of ['temperature', 'top_p', 'top_k', 'thinking']) assert.equal(k in seen[0], false, k + ' not sent');
});
