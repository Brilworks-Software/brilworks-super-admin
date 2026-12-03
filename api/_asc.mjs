// App Store downloads via the App Store Connect API (Sales and Trends daily report). Read-only key, role Sales and Reports.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { E } from './_lib.mjs';
const DAY = 86400000;
const FIRST_TIME = new Set(['1', '1F', '1T', 'F1', '1E', '1EP', '1EU']);   // first-time downloads (iPhone, iPad, universal, ...)

function jwt() {
  const key = E('ASC_PRIVATE_KEY') || '';
  if (!key || !E('ASC_KEY_ID') || !E('ASC_ISSUER_ID')) throw new Error('App Store key not set');
  const b = o => Buffer.from(JSON.stringify(o)).toString('base64url'), now = Math.floor(Date.now() / 1000);
  const h = b({ alg: 'ES256', kid: E('ASC_KEY_ID'), typ: 'JWT' }), p = b({ iss: E('ASC_ISSUER_ID'), iat: now, exp: now + 900, aud: 'appstoreconnect-v1' });
  return h + '.' + p + '.' + crypto.sign('SHA256', Buffer.from(h + '.' + p), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
}
const api = (path, token) => fetch('https://api.appstoreconnect.apple.com' + path, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/a-gzip, application/json' }, signal: AbortSignal.timeout(45000) });

/** { [bundleId]: {name, appleId, date, downloads1, downloads7, daily:[[date,n]...]} } built from the last `days` finished days */
export async function appStoreDownloads(days = 8) {
  const VENDOR = E('ASC_VENDOR_NUMBER'); if (!VENDOR) throw new Error('ASC_VENDOR_NUMBER not set');
  const token = jwt();
  const appsRes = await api('/v1/apps?limit=200&fields[apps]=name,bundleId', token);
  if (!appsRes.ok) throw new Error('App Store Connect says ' + appsRes.status);
  const byId = {}; for (const a of (await appsRes.json()).data) byId[a.id] = { bundleId: a.attributes.bundleId, name: a.attributes.name };
  const out = {}, daily = {}; let ok = 0, noData = 0, other = '';
  for (let i = 2; i < days + 2; i++) {            // reports for a day are ready about a day later
    const d = new Date(Date.now() - i * DAY).toISOString().slice(0, 10);
    const r = await api(`/v1/salesReports?filter[frequency]=DAILY&filter[reportType]=SALES&filter[reportSubType]=SUMMARY&filter[vendorNumber]=${VENDOR}&filter[reportDate]=${d}`, token);
    if (r.status === 404) { noData++; continue; }
    if (!r.ok) { other = 'Sales report says ' + r.status; continue; }
    ok++;
    const text = zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString('utf8').split('\n').filter(Boolean);
    const head = text[0].split('\t'), ix = n => head.indexOf(n);
    for (const line of text.slice(1)) {
      const c = line.split('\t'); if (!FIRST_TIME.has(c[ix('Product Type Identifier')])) continue;
      const id = c[ix('Apple Identifier')], units = Number(c[ix('Units')]) || 0, app = byId[id]; if (!app) continue;
      (daily[app.bundleId] = daily[app.bundleId] || {})[d] = (daily[app.bundleId][d] || 0) + units;
      out[app.bundleId] = { name: app.name, appleId: id };
    }
  }
  if (!ok && other) throw new Error(other);
  const dates = [...new Set(Object.values(daily).flatMap(o => Object.keys(o)))].sort(), last = dates[dates.length - 1] || null;
  for (const [b, v] of Object.entries(out)) {
    const per = Object.entries(daily[b]).sort(); v.date = last; v.downloads1 = daily[b][last] || 0; v.downloads7 = per.slice(-7).reduce((s, x) => s + x[1], 0); v.daily = per;
  }
  return { apps: out, daysRead: ok, daysWithoutData: noData };
}

/** Store listing for every app (live version, waiting version and their state), refreshed from App Store Connect.
 *  Ratings are not available to the read-only key, so they are carried over from the previous list. */
const STATE = { READY_FOR_SALE: 'Ready for Distribution', PREPARE_FOR_SUBMISSION: 'Prepare for Submission', WAITING_FOR_REVIEW: 'Waiting for Review', IN_REVIEW: 'In Review',
  REJECTED: 'Rejected', METADATA_REJECTED: 'Rejected', DEVELOPER_REJECTED: 'Developer Rejected', INVALID_BINARY: 'Invalid Binary', PENDING_DEVELOPER_RELEASE: 'Pending Developer Release',
  PENDING_APPLE_RELEASE: 'Pending Apple Release', PROCESSING_FOR_APP_STORE: 'Processing for App Store', REMOVED_FROM_SALE: 'Removed from Sale', DEVELOPER_REMOVED_FROM_SALE: 'Removed from Sale' };
const nice = s => STATE[s] || String(s || '').toLowerCase().replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
export async function appStoreListing(previous = []) {
  const token = jwt(), prev = new Map((previous || []).map(a => [a.appleId, a]));
  const appsRes = await api('/v1/apps?limit=200&fields[apps]=name,bundleId', token);
  if (!appsRes.ok) throw new Error('App Store apps list ' + appsRes.status);
  const apps = (await appsRes.json()).data, out = [];
  for (let i = 0; i < apps.length; i += 8) {
    await Promise.all(apps.slice(i, i + 8).map(async a => {
      let vs = [];
      try { const r = await api(`/v1/apps/${a.id}/appStoreVersions?limit=10&fields[appStoreVersions]=versionString,appStoreState,platform`, token); if (r.ok) vs = (await r.json()).data || []; } catch {}
      const live = vs.find(v => v.attributes.appStoreState === 'READY_FOR_SALE'), top = vs[0], pend = top && top !== live ? top : null, old = prev.get(a.id) || {};
      out.push({ name: a.attributes.name, bundleId: a.attributes.bundleId || null, appleId: a.id, platform: (live || top)?.attributes.platform || null,
        liveVersion: live?.attributes.versionString || null, liveState: live ? nice(live.attributes.appStoreState) : null,
        pendingVersion: pend?.attributes.versionString || null, pendingState: pend ? nice(pend.attributes.appStoreState) : null,
        rating: old.rating ?? null, ratingCount: old.ratingCount ?? null, notes: (live || top)?.attributes.platform === 'MAC_OS' ? 'macOS' : 'iOS' });
    }));
  }
  return out.sort((x, y) => x.name.localeCompare(y.name));
}
