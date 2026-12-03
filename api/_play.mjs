// Google Play installs, read keylessly: Vercel proves its identity (OIDC) to Google, which lets it act as the read-only
// service account super-admin-stores; that account is invited in Play Console and can read the monthly install reports.
import { getVercelOidcToken } from '@vercel/oidc';
import { E } from './_lib.mjs';
const POOL = 'vercel-pool', PROVIDER = 'vercel-oidc';
const PROJECT_NUM = () => E('GCP_PROJECT_NUMBER'), SA = () => E('PLAY_SA_EMAIL'), BUCKET = () => E('PLAY_BUCKET');
const DAY = 86400000;

export async function googleToken(scope) {
  const oidc = await getVercelOidcToken();
  const sts = await (await fetch('https://sts.googleapis.com/v1/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    grantType: 'urn:ietf:params:oauth:grant-type:token-exchange', requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token', scope: 'https://www.googleapis.com/auth/cloud-platform',
    audience: `//iam.googleapis.com/projects/${PROJECT_NUM()}/locations/global/workloadIdentityPools/${POOL}/providers/${PROVIDER}`, subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt', subjectToken: oidc }) })).json();
  if (!sts.access_token) throw new Error('Google trust exchange failed: ' + (sts.error_description || sts.error || 'unknown'));
  const imp = await (await fetch(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${SA()}:generateAccessToken`, { method: 'POST', headers: { Authorization: 'Bearer ' + sts.access_token, 'content-type': 'application/json' }, body: JSON.stringify({ scope: [scope] }) })).json();
  if (!imp.accessToken) throw new Error('Could not act as the service account: ' + (imp.error?.message || 'unknown').slice(0, 120));
  return imp.accessToken;
}

const dec = buf => { const u = new Uint8Array(buf); return (u[0] === 0xff && u[1] === 0xfe) ? new TextDecoder('utf-16le').decode(u) : new TextDecoder('utf-8').decode(u); };
function csv(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(Boolean); const head = lines[0].split(',').map(s => s.trim());
  return lines.slice(1).map(l => { const c = l.split(','); return Object.fromEntries(head.map((h, i) => [h, c[i]])); });
}
const num = v => Number(String(v ?? '').replace(/[^0-9.-]/g, '')) || 0;

/** Returns { [packageName]: {date, installs1, installs7, installs30, totalUserInstalls, activeDevices, daily:[[date,n]x30]} } */
// Reports are read with the dashboard owner's own read-only Cloud Storage consent (PLAY_REFRESH_TOKEN), because Google does not
// open the report bucket to the service account. The keyless service account is the fallback.
async function storageToken() {
  if (E('PLAY_REFRESH_TOKEN') && E('GA_CLIENT_ID')) {
    const j = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: E('PLAY_REFRESH_TOKEN'), client_id: E('GA_CLIENT_ID'), client_secret: E('GA_CLIENT_SECRET') }) })).json();
    if (j.access_token) return j.access_token;
  }
  return googleToken('https://www.googleapis.com/auth/devstorage.read_only');
}

export async function playInstalls(packages = []) {
  const token = await storageToken(), H = { Authorization: 'Bearer ' + token };
  const now = new Date(), ym = d => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const months = [ym(now), ym(new Date(now.getTime() - 31 * DAY))];
  // Reports have fixed names, so read them directly instead of listing the bucket
  const names = []; for (const pkg of packages) for (const m of months) names.push(`stats/installs/installs_${pkg}_${m}_overview.csv`);
  let denied = 0, found = 0;
  const byPkg = {};
  await Promise.all(names.map(async n => {
    const pkg = n.replace(/^.*installs_/, '').replace(/_\d{6}_overview\.csv$/, '');
    const r = await fetch(`https://storage.googleapis.com/storage/v1/b/${BUCKET()}/o/${encodeURIComponent(n)}?alt=media`, { headers: H }); if (r.status === 403) { denied++; return; } if (!r.ok) return; found++;
    (byPkg[pkg] = byPkg[pkg] || []).push(...csv(dec(await r.arrayBuffer())));
  }));
  if (!found && denied) throw new Error('Play report access not active yet: Cloud Storage refused every report (permission can take time to apply)');
  const out = {};
  for (const [pkg, rows] of Object.entries(byPkg)) {
    const days = rows.filter(x => x.Date).map(x => ({ d: x.Date, inst: num(x['Daily User Installs']), tot: num(x['Total User Installs']), act: num(x['Active Device Installs']) })).sort((a, b) => a.d < b.d ? -1 : 1);
    if (!days.length) continue; const last = days[days.length - 1], sum = k => days.slice(-k).reduce((s, x) => s + x.inst, 0);
    out[pkg] = { date: last.d, installs1: last.inst, installs7: sum(7), installs30: sum(30), totalUserInstalls: last.tot, activeDevices: last.act, daily: days.slice(-30).map(x => [x.d, x.inst]) };
  }
  return out;
}
