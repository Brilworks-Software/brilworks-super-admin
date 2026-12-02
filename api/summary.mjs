import { execFileSync } from 'node:child_process';
import { refreshAll } from './_cloud.mjs';
import { E, json, readData, requireAuth } from './_lib.mjs';
export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;
  if (req.method === 'POST') {
    if (E('VERCEL')) { try { await refreshAll(); } catch (e) { return json(res, 500, { error: String(e.message).slice(0, 200) }); } }
    else execFileSync('node', ['scripts/collect.mjs'], { stdio: 'inherit' });
  }
  const d = await readData('summary.json', req.method === 'POST' ? 0 : 60000);
  if (!d) return json(res, 404, { error: 'No data published yet. Run "npm run refresh".' });
  json(res, 200, d);
}
