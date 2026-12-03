import { E, json, requireAuth } from './_lib.mjs';
import { googleToken } from './_play.mjs';
export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;
  const out = { bucket: E('PLAY_BUCKET'), sa: E('PLAY_SA_EMAIL') };
  try {
    const t = await googleToken('https://www.googleapis.com/auth/devstorage.read_only'); const H = { Authorization: 'Bearer ' + t };
    const b = E('PLAY_BUCKET');
    for (const [k, u] of [['bucket', `https://storage.googleapis.com/storage/v1/b/${b}`], ['list', `https://storage.googleapis.com/storage/v1/b/${b}/o?maxResults=3&prefix=stats/installs/`], ['listroot', `https://storage.googleapis.com/storage/v1/b/${b}/o?maxResults=3&delimiter=/`]]) {
      const r = await fetch(u, { headers: H }); const j = await r.json().catch(() => ({})); out[k] = [r.status, (j.error?.message || (j.items || []).map(i => i.name).join(',') || (j.prefixes || []).join(',') || 'ok').slice(0, 220)];
    }
  } catch (e) { out.storageErr = e.message.slice(0, 200); }
  try {
    const t = await googleToken('https://www.googleapis.com/auth/androidpublisher'); const H = { Authorization: 'Bearer ' + t };
    const r = await fetch('https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.brilworks.fit4steps.trainer/edits', { method: 'POST', headers: H });
    const j = await r.json().catch(() => ({})); out.publisher = [r.status, (j.error?.message || 'edit ok').slice(0, 200)];
    if (j.id) await fetch(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.brilworks.fit4steps.trainer/edits/${j.id}`, { method: 'DELETE', headers: H });
  } catch (e) { out.publisherErr = e.message.slice(0, 200); }
  json(res, 200, out);
}
