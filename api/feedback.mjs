// Public uninstall-feedback endpoint (the page opens when someone removes an extension). Anonymous: answers only.
import { readBody } from './_lib.mjs';
import { allowedExtensions, installHash, recordFeedback, recordUninstall, REASONS, WANTS } from './_usage.mjs';

export default async function handler(req, res) {
  res.setHeader('access-control-allow-origin', '*'); res.setHeader('access-control-allow-methods', 'POST, OPTIONS'); res.setHeader('access-control-allow-headers', 'content-type');
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
  const reject = c => { res.statusCode = c; res.end(); };
  if (Number(req.headers['content-length'] || 0) > 4096) return reject(413);
  const b = await readBody(req), ext = String(b.e || ''), iid = String(b.i || ''), ver = String(b.v || '').slice(0, 20);
  if (!allowedExtensions().has(ext) || !/^[A-Za-z0-9-]{16,64}$/.test(iid)) return reject(400);
  const hash = installHash(ext, iid);
  try {
    if (b.ping) await recordUninstall({ ext, hash });
    else if (!b.hp) {
      if (!REASONS.includes(b.r)) return reject(400);
      const c = String(req.headers['x-vercel-ip-country'] || '').toUpperCase();
      await recordFeedback({ ext, hash, version: /^[0-9][0-9A-Za-z.\-]{0,19}$/.test(ver) ? ver : '', country: /^[A-Z]{2}$/.test(c) ? c : '', reason: b.r,
        keep: [...new Set((Array.isArray(b.k) ? b.k : []).filter(k => WANTS.includes(k)))].slice(0, 6), text: String(b.t || '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 500) });
    }
    res.statusCode = 204; res.end();
  } catch (e) { console.error('feedback failed', e.message); reject(502); }
}
