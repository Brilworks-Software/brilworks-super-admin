// Shared helpers for the API (runs on Vercel Functions and on the local dev server).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { get } from '@vercel/blob';

export const E = k => process.env[k] || '';
const ROOT = process.cwd();

/* ---------- session: stateless signed cookie ---------- */
const sign = v => crypto.createHmac('sha256', E('SESSION_SECRET')).update(v).digest('hex');
export const sessionCookie = () => {
  const exp = Date.now() + 12 * 3600e3;
  return `sa=${exp}.${sign(String(exp))}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${E('VERCEL') ? '; Secure' : ''}`;
};
export const clearCookie = () => 'sa=; Max-Age=0; Path=/';
export function authed(req) {
  if (!E('SESSION_SECRET')) return false;
  const m = /(?:^|; )sa=(\d+)\.([a-f0-9]{64})/.exec(req.headers.cookie || '');
  if (!m || Date.now() > +m[1]) return false;
  return crypto.timingSafeEqual(Buffer.from(m[2]), Buffer.from(sign(m[1])));
}

/* ---------- http helpers ---------- */
export function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'private, no-store');
  res.end(JSON.stringify(obj));
}
export async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } }
  return await new Promise(r => { let b = ''; req.on('data', c => b += c); req.on('end', () => { try { r(JSON.parse(b)); } catch { r({}); } }); });
}
export const query = req => new URL(req.url, 'http://x').searchParams;
export function requireAuth(req, res) {
  if (authed(req)) return true;
  json(res, 401, { error: 'login required' });
  return false;
}

/* ---------- data store: private Vercel Blob in the cloud, ./data on a laptop ---------- */
const cache = new Map();
export async function readData(pathname, ttl = 60000) {
  const c = cache.get(pathname);
  if (c && Date.now() - c.t < ttl) return c.v;
  let v = null;
  if (E('BLOB_READ_WRITE_TOKEN')) {
    const r = await get(pathname, { access: 'private', useCache: false });
    if (r) v = JSON.parse(await new Response(r.stream).text());
  } else {
    try { v = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', pathname), 'utf8')); } catch {}
  }
  cache.set(pathname, { t: Date.now(), v });
  return v;
}
