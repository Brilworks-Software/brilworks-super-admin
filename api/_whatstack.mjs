// WhatStack extension analytics from its Supabase tables (users, scans). Aggregates only: no IP addresses, no page URLs are kept.
const DAY = 86400000, ist = t => new Date(t + 330 * 60000).toISOString().slice(0, 10);
async function all(url, key, table, select, order) {
  const rows = [];
  for (let off = 0; off < 50000; off += 1000) {
    const r = await fetch(`${url}/rest/v1/${table}?select=${select}&order=${order}.desc&limit=1000&offset=${off}`, { headers: { apikey: key, Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error(`${table}: Supabase says ${r.status}`);
    const j = await r.json(); rows.push(...j); if (j.length < 1000) break;
  }
  return rows;
}
const top = (m, n = 10) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n);
const browser = ua => /Edg\//.test(ua || '') ? 'Edge' : /OPR\/|Opera/.test(ua || '') ? 'Opera' : /Brave/.test(ua || '') ? 'Brave' : /Chrome\//.test(ua || '') ? 'Chrome' : /Firefox\//.test(ua || '') ? 'Firefox' : /Safari\//.test(ua || '') ? 'Safari' : 'Other';
const os = ua => /Windows/.test(ua || '') ? 'Windows' : /Mac OS X|Macintosh/.test(ua || '') ? 'macOS' : /Android/.test(ua || '') ? 'Android' : /Linux|X11/.test(ua || '') ? 'Linux' : /CrOS/.test(ua || '') ? 'ChromeOS' : 'Other';

export async function whatstackAnalytics(url, key) {
  const now = Date.now();
  const [users, scans] = await Promise.all([
    all(url, key, 'users', 'id,user_agent,first_seen,last_active,total_scans,country,country_code,city', 'last_active'),
    all(url, key, 'scans', 'user_id,hostname,tech_count,technologies,scanned_at', 'scanned_at')]);
  const t = x => x ? Date.parse(x) : 0;
  const daily = {}, scanDaily = {};
  for (const u of users) { const c = t(u.first_seen); if (c && now - c < 30 * DAY) daily[ist(c)] = (daily[ist(c)] || 0) + 1; }
  for (const s of scans) { const c = t(s.scanned_at); if (c && now - c < 30 * DAY) scanDaily[ist(c)] = (scanDaily[ist(c)] || 0) + 1; }
  const days = [], sdays = []; for (let i = 29; i >= 0; i--) { const k = ist(now - i * DAY); days.push([k, daily[k] || 0]); sdays.push([k, scanDaily[k] || 0]); }
  const countries = {}, cities = {}, br = {}, oss = {}, hosts = {}, tech = {};
  for (const u of users) { const c = u.country || 'Unknown'; countries[c] = (countries[c] || 0) + 1; if (u.city) { const k = `${u.city}, ${u.country_code || ''}`; cities[k] = (cities[k] || 0) + 1; } br[browser(u.user_agent)] = (br[browser(u.user_agent)] || 0) + 1; oss[os(u.user_agent)] = (oss[os(u.user_agent)] || 0) + 1; }
  for (const s of scans) { if (/^(localhost|127\.0\.0\.1)$/.test(s.hostname) || /^192\.168\./.test(s.hostname)) continue; hosts[s.hostname] = (hosts[s.hostname] || 0) + 1; for (const x of (Array.isArray(s.technologies) ? s.technologies : [])) { const n = typeof x === 'string' ? x : x?.name; if (n) tech[n] = (tech[n] || 0) + 1; } }
  const active = d => users.filter(u => t(u.last_active) > now - d * DAY).length, since = d => users.filter(u => t(u.first_seen) > now - d * DAY).length;
  const scansSince = d => scans.filter(s => t(s.scanned_at) > now - d * DAY).length;
  const perUser = {}; for (const s of scans) perUser[s.user_id] = (perUser[s.user_id] || 0) + 1;
  return { fetchedAt: new Date(now).toISOString(), users: users.length, new1: since(1), new7: since(7), new30: since(30), active1: active(1), active7: active(7), active30: active(30),
    scans: scans.length, scans1: scansSince(1), scans7: scansSince(7), scans30: scansSince(30), avgScansPerUser: users.length ? +(scans.length / users.length).toFixed(1) : 0,
    returning: users.filter(u => t(u.last_active) - t(u.first_seen) > DAY).length, usersWithScans: Object.keys(perUser).length,
    dailyUsers: days, dailyScans: sdays, countries: top(countries, 12), cities: top(cities, 10), topSites: top(hosts, 12), topTech: top(tech, 15),
    avgTechPerScan: scans.length ? +(scans.reduce((s, x) => s + (x.tech_count || 0), 0) / scans.length).toFixed(1) : 0 };
}
