// Public, anonymous usage collector for the Chrome extensions. No login (extensions cannot sign in), so it is strict:
// known extension IDs only, tiny validated payload, nothing stored that identifies a person (no IP, no page, no email).
import { E, readBody } from './_lib.mjs';
import { allowedExtensions, installHash, record } from './_usage.mjs';

export default async function handler(req, res) {
  res.setHeader('access-control-allow-origin', '*'); res.setHeader('access-control-allow-methods', 'POST, OPTIONS'); res.setHeader('access-control-allow-headers', 'content-type');
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
  const reject = c => { res.statusCode = c; res.end(); };
  if (Number(req.headers['content-length'] || 0) > 2048) return reject(413);
  const b = await readBody(req), ext = String(b.e || ''), iid = String(b.i || ''), ver = String(b.v || '');
  if (!allowedExtensions().has(ext) || !/^[A-Za-z0-9-]{16,64}$/.test(iid) || !/^[0-9][0-9A-Za-z.\-]{0,19}$/.test(ver)) return reject(400);
  const events = (Array.isArray(b.ev) ? b.ev : []).slice(0, 10).filter(n => typeof n === 'string' && /^[a-z][a-z0-9_]{0,31}$/.test(n));
  const c = String(req.headers['x-vercel-ip-country'] || '').toUpperCase(), country = /^[A-Z]{2}$/.test(c) ? c : '';
  try { await record({ ext, hash: installHash(ext, iid), version: ver, country, opened: !!b.o, events }); res.statusCode = 204; res.end(); }
  catch (e) { console.error('collect failed', e.message); reject(502); }
}
