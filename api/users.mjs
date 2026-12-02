import { json, query, readData, requireAuth } from './_lib.mjs';
// Per-app user list: slim fields only (no password material), filtered and paged on the server.
export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;
  const p = query(req), proj = p.get('project') || '';
  if (!/^[a-z0-9][a-z0-9._-]{1,60}$/i.test(proj)) return json(res, 400, { error: 'bad project' });
  let list = await readData(`users/${proj}.json`, 120000);
  if (!list) return json(res, 404, { error: 'No user list published for this app.' });
  const t = (p.get('q') || '').toLowerCase(), f = p.get('f') || 'all', now = Date.now(), d7 = 7 * 864e5;
  list = list.filter(x => (!t || ((x.email || '') + ' ' + (x.name || '') + ' ' + x.uid).toLowerCase().includes(t)) &&
    (f === 'all' || (f === 'admins' && x.admin) || (f === 'noemail' && !x.email) || (f === 'unverified' && x.email && !x.verified) ||
     (f === 'disabled' && x.disabled) || (f === 'active7' && x.lastSeen > now - d7) || (f === 'new7' && x.created > now - d7) || (f === 'inactive30' && x.lastSeen < now - 30 * 864e5)));
  const key = ['email', 'name', 'created', 'lastSeen'].includes(p.get('sort')) ? p.get('sort') : 'created', dir = p.get('dir') === 'asc' ? 1 : -1;
  list = [...list].sort((a, b) => { const x = a[key] ?? '', y = b[key] ?? ''; return (x > y ? 1 : x < y ? -1 : 0) * dir; });
  const size = Math.min(+p.get('size') || 50, 200), page = Math.max(+p.get('page') || 0, 0);
  json(res, 200, { total: list.length, page, size, rows: list.slice(page * size, page * size + size) });
}
