'use strict';
// Model client. Every call goes through logged(), which writes input, output, model and prompt version to the workspace.
const MODEL = process.env.ROBINSON_CHECK_MODEL || 'claude-sonnet-5-5';

function anthropic({ apiKey = process.env.ANTHROPIC_API_KEY, baseUrl = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com', model = MODEL } = {}) {
  return {
    model,
    async complete({ system, user, maxTokens = 400 }) {
      const r = await fetch(baseUrl.replace(/\/$/, '') + '/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey || '', 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: maxTokens, temperature: 0, system, messages: [{ role: 'user', content: user }] })
      });
      if (!r.ok) throw new Error('model http ' + r.status + ': ' + (await r.text()).slice(0, 300));
      const j = await r.json();
      return (j.content || []).map(c => c.text || '').join('');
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
