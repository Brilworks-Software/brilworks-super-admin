import { E, json, authed } from './_lib.mjs';
import { refreshAll } from './_cloud.mjs';
// Called daily by Vercel Cron (Authorization: Bearer CRON_SECRET) or by a signed-in admin (Refresh button).
export default async function handler(req, res) {
  const bearer = (req.headers.authorization || '') === 'Bearer ' + E('CRON_SECRET') && !!E('CRON_SECRET');
  if (!bearer && !authed(req)) return json(res, 401, { error: 'Not signed in' });
  try { json(res, 200, { ok: true, ...(await refreshAll()) }); }
  catch (e) { json(res, 500, { ok: false, error: String(e.message).slice(0, 200) }); }
}
