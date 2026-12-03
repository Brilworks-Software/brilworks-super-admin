import { E, json, authed } from './_lib.mjs';
import { refreshAll, chatTest, alertCheck } from './_cloud.mjs';
import { readData } from './_lib.mjs';
// Called daily by Vercel Cron (Authorization: Bearer CRON_SECRET) or by a signed-in admin (Refresh button).
export default async function handler(req, res) {
  const bearer = (req.headers.authorization || '') === 'Bearer ' + E('CRON_SECRET') && !!E('CRON_SECRET');
  if (!bearer && !authed(req)) return json(res, 401, { error: 'Not signed in' });
  if (/[?&]preview=1/.test(req.url || '')) { try { const S = await readData('summary.json', 0); return json(res, 200, await alertCheck(S, { dryRun: true })); } catch (e) { return json(res, 500, { error: String(e.message) }); } }
  if (/[?&]test=1/.test(req.url || '')) { try { return json(res, 200, { sent: await chatTest() }); } catch (e) { return json(res, 500, { error: String(e.message) }); } }
  try { json(res, 200, { ok: true, ...(await refreshAll()) }); }
  catch (e) { json(res, 500, { ok: false, error: String(e.message).slice(0, 200) }); }
}
