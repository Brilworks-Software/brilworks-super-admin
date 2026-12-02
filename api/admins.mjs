import { json, query, readData, requireAuth } from './_lib.mjs';
export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;
  const only = (query(req).get('projects') || '').split(',').filter(Boolean);
  const all = (await readData('admins.json')) || [];
  json(res, 200, { rows: only.length ? all.filter(r => only.includes(r.project)) : all });
}
