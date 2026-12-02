import { E, json, readBody, sessionCookie } from './_lib.mjs';
// Verifies a Firebase ID token with Google and allows only the configured admin email.
export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
  const b = await readBody(req);
  if (!b.idToken) return json(res, 400, { error: 'missing token' });
  const r = await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${E('FIREBASE_API_KEY')}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken: b.idToken }) })).json();
  const u = r.users?.[0];
  if (u && u.emailVerified && String(u.email).toLowerCase() === E('ADMIN_EMAIL').toLowerCase()) {
    res.setHeader('set-cookie', sessionCookie());
    return json(res, 200, { ok: true });
  }
  json(res, 403, { error: 'This Google account is not allowed' });
}
