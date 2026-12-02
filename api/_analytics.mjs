// Chrome Web Store listing analytics (page views, installs, countries, sources) via the Google Analytics Data API.
// Read-only OAuth token of the Analytics reader; the properties are managed by the Web Store, named by extension ID.
import { E } from './_lib.mjs';

async function token() {
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: E('GA_REFRESH_TOKEN'), client_id: E('GA_CLIENT_ID'), client_secret: E('GA_CLIENT_SECRET') }), signal: AbortSignal.timeout(20000) });
  const j = await r.json(); if (!j.access_token) throw new Error('Analytics sign-in expired: ' + (j.error_description || j.error));
  return j.access_token;
}

/** { [extensionId]: {propertyId, views30, installs30, visitors30, installs1, date, daily:[[date,views,installs,visitors]], countries:[[name,n]], sources:[[name,n]]} } */
export async function extensionStoreStats() {
  if (!E('GA_REFRESH_TOKEN') || !E('GA_CLIENT_ID') || !E('GA_CLIENT_SECRET')) throw new Error('Analytics not connected');
  const H = { Authorization: 'Bearer ' + await token(), 'x-goog-user-project': E('GCP_PROJECT_ID') || 'anonwhisper-38747', 'content-type': 'application/json' };
  const sum = await (await fetch('https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200', { headers: H, signal: AbortSignal.timeout(30000) })).json();
  if (sum.error) throw new Error('Analytics says: ' + String(sum.error.message).slice(0, 120));
  const props = (sum.accountSummaries || []).flatMap(a => a.propertySummaries || []).filter(p => /^[a-p]{32}$/.test(p.displayName));
  const run = async (id, body) => { const r = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${id}:runReport`, { method: 'POST', headers: H, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) }); const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status); return j.rows || []; };
  const range = [{ startDate: '29daysAgo', endDate: 'today' }], out = {};
  for (const p of props) {
    const id = p.property.split('/')[1];
    try {
      const [ev, vis, ctry, src] = await Promise.all([
        run(id, { dateRanges: range, dimensions: [{ name: 'date' }, { name: 'eventName' }], metrics: [{ name: 'eventCount' }], dimensionFilter: { filter: { fieldName: 'eventName', inListFilter: { values: ['page_view', 'install'] } } }, limit: 200 }),
        run(id, { dateRanges: range, dimensions: [{ name: 'date' }], metrics: [{ name: 'activeUsers' }], limit: 60 }),
        run(id, { dateRanges: range, dimensions: [{ name: 'country' }], metrics: [{ name: 'activeUsers' }], orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }], limit: 6 }),
        run(id, { dateRanges: range, dimensions: [{ name: 'sessionSource' }], metrics: [{ name: 'sessions' }], orderBys: [{ metric: { metricName: 'sessions' }, desc: true }], limit: 6 })]);
      const days = {}; const d = x => x.slice(0, 4) + '-' + x.slice(4, 6) + '-' + x.slice(6);
      for (const r of ev) { const k = d(r.dimensionValues[0].value); (days[k] = days[k] || [0, 0, 0])[r.dimensionValues[1].value === 'install' ? 1 : 0] += Number(r.metricValues[0].value); }
      for (const r of vis) { const k = d(r.dimensionValues[0].value); (days[k] = days[k] || [0, 0, 0])[2] = Number(r.metricValues[0].value); }
      const daily = Object.entries(days).sort().map(([k, v]) => [k, ...v]), last = daily.length ? daily[daily.length - 1] : null;
      const sum = i => daily.reduce((s, x) => s + x[i], 0);
      out[p.displayName] = { propertyId: id, views30: sum(1), installs30: sum(2), visitors30: sum(3), date: last?.[0] || null, installs1: last?.[2] || 0, daily,
        countries: ctry.map(r => [r.dimensionValues[0].value, Number(r.metricValues[0].value)]), sources: src.map(r => [r.dimensionValues[0].value, Number(r.metricValues[0].value)]) };
    } catch (e) { out[p.displayName] = { propertyId: id, error: String(e.message).slice(0, 120) }; }
  }
  return out;
}
