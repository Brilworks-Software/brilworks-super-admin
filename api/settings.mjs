import { put } from '@vercel/blob';
import fs from 'node:fs';
import path from 'node:path';
import { E, json, readBody, readData, requireAuth } from './_lib.mjs';

export const DEFAULTS = { enabled: true, minDaily: 20, signups: true, play: true, ios: true, ext: true, muted: [] };
export async function alertSettings() { return { ...DEFAULTS, ...((await readData('alert-settings.json', 0)) || {}) }; }

// Read and saved by any signed-in admin. Only the fields below are accepted; everything else is ignored.
export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;
  if (req.method === 'GET') return json(res, 200, { settings: await alertSettings(), webhook: !!E('GCHAT_WEBHOOK') });
  if (req.method !== 'POST') return json(res, 405, { error: 'GET or POST only' });
  const b = await readBody(req), cur = await alertSettings();
  const bool = (k) => typeof b[k] === 'boolean' ? b[k] : cur[k];
  let min = Number.isFinite(+b.minDaily) && b.minDaily !== '' && b.minDaily != null ? Math.round(+b.minDaily) : cur.minDaily;
  min = Math.min(100000, Math.max(1, min));
  const muted = Array.isArray(b.muted) ? [...new Set(b.muted.filter(k => typeof k === 'string' && /^(fb|play|ios|ext):[\w.\-:@ ]{1,120}$/.test(k)))].slice(0, 1000) : cur.muted;
  const next = { enabled: bool('enabled'), minDaily: min, signups: bool('signups'), play: bool('play'), ios: bool('ios'), ext: bool('ext'), muted, updatedAt: new Date().toISOString() };
  const body = JSON.stringify(next);
  if (E('BLOB_READ_WRITE_TOKEN')) await put('alert-settings.json', body, { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 });
  else { fs.mkdirSync(path.join(process.cwd(), 'data'), { recursive: true }); fs.writeFileSync(path.join(process.cwd(), 'data', 'alert-settings.json'), body); }
  json(res, 200, { ok: true, settings: next });
}
