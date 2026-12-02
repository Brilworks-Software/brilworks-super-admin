import crypto from 'node:crypto';
import { E, json, readBody, sessionCookie } from './_lib.mjs';
// Best-effort lockout (per warm instance): 5 wrong tries, then 10 minutes.
const fails = new Map();
export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
  if (E('ENABLE_PASSWORD_LOGIN') === '0') return json(res, 403, { error: 'Password sign-in is turned off. Use Google.' });
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  const f = fails.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - f.t > 600e3) { f.n = 0; f.t = Date.now(); }
  if (f.n >= 5) return json(res, 429, { error: 'Too many attempts. Wait 10 minutes.' });
  const b = await readBody(req);
  let ok = false;
  try {
    const h = crypto.scryptSync(String(b.password || ''), Buffer.from(E('PW_SALT'), 'hex'), 32);
    ok = String(b.email || '').trim().toLowerCase() === E('ADMIN_EMAIL').toLowerCase() && crypto.timingSafeEqual(h, Buffer.from(E('PW_HASH'), 'hex'));
  } catch {}
  if (!ok) { f.n++; fails.set(ip, f); return json(res, 401, { error: 'Wrong email or password' }); }
  res.setHeader('set-cookie', sessionCookie());
  json(res, 200, { ok: true });
}
