// Anonymous in-extension usage: counters in Firestore (collections usage_installs, usage_days), written by api/collect.mjs
// and summarised for the dashboard. Reached keylessly through Vercel OIDC as the super-admin-stores service account.
import crypto from 'node:crypto';
import { E } from './_lib.mjs';
import { googleToken } from './_play.mjs';

const DB = () => `projects/${E('GCP_PROJECT_ID') || 'anonwhisper-38747'}/databases/(default)/documents`;
const API = () => `https://firestore.googleapis.com/v1/${DB()}`;
let tok = { v: '', t: 0 };
async function token() { if (Date.now() - tok.t > 45 * 60000) tok = { v: await googleToken('https://www.googleapis.com/auth/datastore'), t: Date.now() }; return tok.v; }
const post = async (path, body) => { const r = await fetch(API() + path, { method: 'POST', headers: { Authorization: 'Bearer ' + await token(), 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) }); return { ok: r.ok, status: r.status, json: await r.json().catch(() => ({})) }; };

export const allowedExtensions = () => new Set((E('USAGE_EXT_IDS') || '').split(',').map(s => s.trim()).filter(Boolean));
export const installHash = (ext, iid) => crypto.createHash('sha256').update((E('USAGE_SALT') || E('CRON_SECRET')) + '|' + ext + '|' + iid).digest('hex').slice(0, 24);
const str = v => ({ stringValue: String(v) }), int = n => ({ integerValue: String(n) });
const inc = (name, paths) => ({ transform: { document: `${DB()}/${name}`, fieldTransforms: paths.map(([fieldPath, n]) => ({ fieldPath, increment: int(n) })) } });

/** Record one report from an extension. {ext, hash, version, country, opened, events[]} */
export async function record({ ext, hash, version, country, opened, events }) {
  const today = new Date().toISOString().slice(0, 10), day = `usage_days/${ext}__${today}`, counters = events.map(n => ['ev.' + n, 1]);
  const dayWrite = (extra = []) => ({ update: { name: `${DB()}/${day}`, fields: { ext: str(ext), day: str(today) } }, updateMask: { fieldPaths: ['ext', 'day'] } });
  if (!opened) { if (!counters.length) return; const r = await post(':commit', { writes: [dayWrite(), inc(day, counters)] }); if (!r.ok) throw new Error('usage write ' + r.status); return; }
  const inst = `usage_installs/${ext}__${hash}`;
  const created = await post(':commit', { writes: [
    { update: { name: `${DB()}/${inst}`, fields: { ext: str(ext), first: str(today), last: str(today), v: str(version), c: str(country) } }, currentDocument: { exists: false } },
    dayWrite(), inc(day, [['new', 1], ['dau', 1], ['pings', 1], ...counters])] });
  if (created.ok) return;
  if (created.json?.error?.status !== 'ALREADY_EXISTS') throw new Error('usage write ' + created.status);
  const seen = await post(':commit', { writes: [
    { update: { name: `${DB()}/${inst}`, fields: { last: str(today), v: str(version), c: str(country) } }, updateMask: { fieldPaths: ['last', 'v', 'c'] } },
    dayWrite(), inc(day, [['dau', 1], ['pings', 1], ...counters])] });
  if (!seen.ok) throw new Error('usage write ' + seen.status);
}

async function query(collection, ext, select) {
  const r = await post(':runQuery', { structuredQuery: { from: [{ collectionId: collection }], where: { fieldFilter: { field: { fieldPath: 'ext' }, op: 'EQUAL', value: str(ext) } }, select: { fields: select.map(fieldPath => ({ fieldPath })) }, limit: 50000 } });
  if (!r.ok) throw new Error('usage read ' + r.status + ' ' + String(r.json?.[0]?.error?.message || r.json?.error?.message || '').slice(0, 80));
  return (Array.isArray(r.json) ? r.json : []).filter(x => x.document).map(x => x.document.fields || {});
}
const top = (m, k = 8) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, k);
const day = (off) => new Date(Date.now() - off * 86400000).toISOString().slice(0, 10);

/** Summary of one extension: installs, active users, new users, retention, versions, countries, events. */
export async function summarise(ext) {
  const [inst, days] = await Promise.all([query('usage_installs', ext, ['first', 'last', 'v', 'c']), query('usage_days', ext, ['day', 'dau', 'new', 'pings', 'ev'])]);
  const g = (f, k) => f[k]?.stringValue || '', today = day(0), d1 = day(1), d6 = day(6), d29 = day(29), d7 = day(7);
  const vers = {}, ctry = {}; let a1 = 0, a7 = 0, a30 = 0, n7 = 0, n30 = 0, cohort = 0, kept = 0;
  for (const f of inst) {
    const first = g(f, 'first'), last = g(f, 'last'); vers[g(f, 'v')] = (vers[g(f, 'v')] || 0) + 1; ctry[g(f, 'c') || '??'] = (ctry[g(f, 'c') || '??'] || 0) + 1;
    if (last >= d1) a1++; if (last >= d6) a7++; if (last >= d29) a30++; if (first >= d6) n7++; if (first >= d29) n30++;
    if (first <= d7) { cohort++; if (last > first && last >= d6) kept++; }
  }
  const ev = {}, series = days.map(f => ({ day: g(f, 'day'), dau: Number(f.dau?.integerValue || 0), nw: Number(f.new?.integerValue || 0), ev: Object.fromEntries(Object.entries(f.ev?.mapValue?.fields || {}).map(([k, v]) => [k, Number(v.integerValue || 0)])) })).filter(x => x.day >= d29).sort((a, b) => a.day < b.day ? -1 : 1);
  for (const s of series) for (const [k, n] of Object.entries(s.ev)) ev[k] = (ev[k] || 0) + n;
  return { installs: inst.length, active1: a1, active7: a7, active30: a30, new7: n7, new30: n30, retention7: cohort ? Math.round(kept / cohort * 100) : null, retentionBase: cohort,
    versions: top(vers, 6), countries: top(ctry, 8), events: top(ev, 10), dailyActive: series.map(s => [s.day, s.dau]), dailyNew: series.map(s => [s.day, s.nw]), today };
}
