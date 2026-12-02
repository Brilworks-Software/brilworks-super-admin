import { execFileSync } from 'node:child_process';
import { E, json, readData, requireAuth } from './_lib.mjs';
export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;
  if (req.method === 'POST') {
    // Refresh needs the Firebase CLI login, which only exists on a laptop, never on Vercel.
    if (E('VERCEL')) return json(res, 501, { error: 'Refresh runs on the computer that holds the Firebase login. Run "npm run refresh" there.' });
    execFileSync('node', ['scripts/collect.mjs'], { stdio: 'inherit' });
  }
  const d = await readData('summary.json', req.method === 'POST' ? 0 : 60000);
  if (!d) return json(res, 404, { error: 'No data published yet. Run "npm run refresh".' });
  json(res, 200, d);
}
