'use strict';
// Signs a test user in the way a person does: the emailed link sets a password, then the password signs in.
async function redeem(link, base, next) {
  const u = new URL(link), pw = 'test-password-1';
  const set = await fetch(base + '/auth/password', { method: 'POST', body: JSON.stringify({ token: u.searchParams.get('token'), password: pw }) }), sj = await set.json();
  if (set.status !== 200) return { status: set.status, body: sj, cookie: '' };
  const r = await fetch(base + '/auth/login', { method: 'POST', body: JSON.stringify({ email: sj.email, password: pw, remember: true, next }) });
  return { status: r.status, body: await r.json(), cookie: (r.headers.get('set-cookie') || '').split(';')[0], email: sj.email, password: pw };
}
module.exports = { redeem };
