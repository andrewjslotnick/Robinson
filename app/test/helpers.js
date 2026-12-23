'use strict';
// Redeems an emailed sign-in link the way the sign-in page does: opening the link only shows a Continue button, so the token is posted.
async function redeem(link, base) {
  const u = new URL(link), r = await fetch(base + '/auth/callback', { method: 'POST', body: JSON.stringify({ token: u.searchParams.get('token'), next: u.searchParams.get('next') }) });
  return { status: r.status, body: await r.json(), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}
module.exports = { redeem };
