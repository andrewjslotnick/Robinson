'use strict';
// Source reading. The main app's Run Robinson reads uploaded sources one harness section at a time: it builds a prompt and expects text back.
// This is that one model call, for members of the client only. It adds no meaning to the prompt and returns the text; the screen checks every quote against
// the source and saves proposals as pending entries, so nothing here approves or changes an entry. Capped in size and in calls per hour and day, and logged.
const fs = require('fs'), path = require('path');
const { logged } = require('./llm');

const VERSION = 'source_read_v1';
const SYSTEM = fs.readFileSync(path.join(__dirname, '../prompts/source_read_prompt.md'), 'utf8').split(/^---$/m)[1].trim();
const MAX_PROMPT = Number(process.env.ROBINSON_SOURCE_MAX_PROMPT) || 300000; // up to 150,000 characters of source plus the section's inputs
const MAX_TOKENS = Number(process.env.ROBINSON_SOURCE_MAX_TOKENS) || 12000;
const PER_HOUR = Number(process.env.ROBINSON_SOURCE_PER_HOUR) || 150, PER_DAY = Number(process.env.ROBINSON_SOURCE_PER_DAY) || 600;
const bad = (error, status = 400) => ({ status, body: { error } });

async function read(ws, who, b, opts) {
  const prompt = b && b.prompt;
  if (typeof prompt !== 'string' || !prompt.trim()) return bad('prompt is required');
  if (prompt.length > MAX_PROMPT) return bad('The sources are too long to read in one go. Add fewer or shorter sources.', 413);
  const now = Date.now(), since = h => new Date(now - h * 3600e3).toISOString();
  if (await ws.countModelCalls('source_read', since(1)) >= PER_HOUR) return bad('Source reading is limited to ' + PER_HOUR + ' model calls an hour for each client. Try again later.', 429);
  if (await ws.countModelCalls('source_read', since(24)) >= PER_DAY) return bad('Source reading is limited to ' + PER_DAY + ' model calls a day for each client. Try again tomorrow.', 429);
  let text;
  try { text = await logged(ws, opts.llm, 'source_read', VERSION, { system: SYSTEM, user: prompt, maxTokens: MAX_TOKENS, meta: { by: who } }); }
  catch (e) { return bad('The model call failed. Nothing was proposed. Try again.', 502); }
  return { status: 200, body: { text } };
}
module.exports = { read, VERSION, MAX_PROMPT };
