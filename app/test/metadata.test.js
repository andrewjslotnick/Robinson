'use strict';
// Two figures from one report share their Period and Named source lines. That must not read as a copy of the claim.
const test = require('node:test'), assert = require('node:assert/strict'), C = require('../logic/check');
const rec = (tag, wording) => ({ tag, rev: 1, status: 'approved', wording, legacy: { key: 'proof.numbers' } });
const stored = [
  rec('#proof1', 'Measures the share of submitted claims denied on first pass at three pilot hospitals. Period: January to June 2026. Named source: Brindle pilot report, July 2026. Link: none. Date checked: 2026-12-10.'),
  rec('#proof2', 'Measures time from flag to corrected claim in the billing queue. Period: January to June 2026. Named source: Brindle pilot report, July 2026. Link: none. Date checked: 2026-12-10.')];
const idx = C.index(stored), run = t => C.check(t, idx, { self: '#new' });

test('a new figure that reuses the Period, source, link and date lines raises no copy finding', () => {
  const f = run('Measures days from denial to filed appeal across the pilot. Period: January to June 2026. Named source: Brindle pilot report, July 2026. Link: none. Date checked: 2026-12-10.');
  assert.deepEqual(f.map(x => x.kind + ' ' + x.text), []); });
test('the claim line itself still counts as a copy', () => {
  const f = run('Measures time from flag to corrected claim in the billing queue. Period: January to June 2026.');
  assert.ok(f.some(x => x.kind === 'same' && x.tag === '#proof2' && /Measures time from flag/.test(x.text)), JSON.stringify(f)); });
test('the same Period line with a different year still reaches the number check', () => {
  const f = run('Measures days from denial to filed appeal across the pilot. Period: January to June 2025. Named source: Brindle pilot report, July 2026.');
  assert.ok(f.some(x => x.kind === 'number' && /Period: January to June 2025/.test(x.text)), JSON.stringify(f));
  assert.ok(!f.some(x => x.kind === 'same'), 'no copy finding for the shared source line'); });
test('a stretch that mixes a bookkeeping line with a claim line still counts as a copy', () => {
  const f = run('Period: January to June 2026. Measures time from flag to corrected claim in the billing queue.');
  assert.ok(f.some(x => x.kind === 'same' && x.tag === '#proof2'), JSON.stringify(f)); });
test('a line that is not a bookkeeping line still counts as a copy', () => {
  const f = run('Billers rework claims by hand after the payer denies them every single day. Measures the share of submitted claims denied on first pass at three pilot hospitals.');
  assert.ok(f.some(x => x.kind === 'same' && x.tag === '#proof1'), JSON.stringify(f)); });
