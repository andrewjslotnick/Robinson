'use strict';
// Model client. Every call goes through logged(), which writes input, output, model and prompt version to the workspace.
const MODEL = process.env.ROBINSON_CHECK_MODEL || 'claude-sonnet-5-5';

function anthropic({ apiKey = process.env.ANTHROPIC_API_KEY, baseUrl = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com', model = MODEL } = {}) {
  return {
    model,
    // max_tokens counts thinking tokens on current models, so it must leave room to think and still write the verdict JSON.
    async complete({ system, user, maxTokens = Number(process.env.ROBINSON_CHECK_MAX_TOKENS) || 4000 }) {
      const r = await fetch(baseUrl.replace(/\/$/, '') + '/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey || '', 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] })
      });
      if (!r.ok) throw new Error('model http ' + r.status + ': ' + (await r.text()).slice(0, 300));
      const j = await r.json();
      const blocks = Array.isArray(j.content) ? j.content : [];
      const text = blocks.filter(c => c && c.type === 'text').map(c => c.text || '').join(''); // thinking blocks carry no answer text
      const seen = 'stop_reason=' + j.stop_reason + ', blocks=[' + blocks.map(c => c && c.type).join(',') + '], output_tokens=' + (j.usage && j.usage.output_tokens)
        + (j.stop_details && j.stop_details.category ? ', refusal=' + j.stop_details.category : '');
      if (j.stop_reason === 'max_tokens') throw new Error('model ran out of tokens before finishing (' + seen + ')');
      if (!text.trim()) throw new Error('model returned no text (' + seen + ')'); // fail loudly: the check must never read an empty answer as a result
      return text;
    }
  };
}
// Test double: returns canned output per proposed-entry id.
function replay(byId, model = 'replay') {
  return { model, async complete({ meta }) { const o = byId[meta && meta.id]; if (!o) throw new Error('no replay for ' + (meta && meta.id)); return JSON.stringify(o); } };
}
async function logged(ws, client, trigger, promptVersion, req) {
  const t0 = Date.now();
  try {
    const out = await client.complete(req);
    await ws.logModelCall({ trigger, model: client.model, promptVersion, input: req, output: out, ms: Date.now() - t0 });
    return out;
  } catch (e) {
    await ws.logModelCall({ trigger, model: client.model, promptVersion, input: req, error: String(e.message || e), ms: Date.now() - t0 });
    throw e;
  }
}
module.exports = { anthropic, replay, logged, MODEL };
