// Cloud refresh: reads every project's users straight from Google's Identity Toolkit API (no Firebase CLI needed),
// so it can run on Vercel by itself. Credentials come from env: FIREBASE_REFRESH_TOKEN (read-only use) and SUPABASE_<ID>_URL/_KEY.
import { put } from '@vercel/blob';
import { E, readData } from './_lib.mjs';
import { listing } from './_extensions.mjs';
import { whatstackAnalytics } from './_whatstack.mjs';
import { extensionStoreStats } from './_analytics.mjs';
import { allowedExtensions, summarise } from './_usage.mjs';
import { playInstalls } from './_play.mjs';
import { appStoreDownloads, appStoreListing } from './_asc.mjs';
import { alertSettings } from './settings.mjs';

const DAY = 86400000;
const day = t => new Date(t + 330 * 60000).toISOString().slice(0, 10); // IST, same as the Mac collector
// Public OAuth client of the Firebase CLI (published in firebase-tools source); the refresh token is the secret.
const CLIENT_ID = '563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com';
const CLIENT_SECRET = 'j9iVZfS8kkCEFUPaAeJV0sAi';

let tok = null;
async function accessToken() {
  if (tok && tok.exp > Date.now() + 60000) return tok.v;
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: E('FIREBASE_REFRESH_TOKEN'), client_id: CLIENT_ID, client_secret: CLIENT_SECRET }) });
  const j = await r.json();
  if (!j.access_token) throw new Error('Google login expired: ' + (j.error_description || j.error || r.status));
  tok = { v: j.access_token, exp: Date.now() + (j.expires_in || 3000) * 1000 };
  return tok.v;
}

async function fetchFirebaseUsers(project) {
  const users = []; let pageToken = '';
  for (let i = 0; i < 200; i++) {
    const url = `https://identitytoolkit.googleapis.com/v1/projects/${project}/accounts:batchGet?maxResults=1000${pageToken ? '&nextPageToken=' + encodeURIComponent(pageToken) : ''}`;
    const call = hdr => fetch(url, { headers: { Authorization: 'Bearer ' + accessToken_, ...hdr }, signal: AbortSignal.timeout(60000) });
    const accessToken_ = await accessToken();
    let r = await call({ 'x-goog-user-project': project }), j = await r.json();
    if (r.status === 403 && /suspended|has not been used|disabled/i.test(JSON.stringify(j))) { r = await call({}); j = await r.json(); } // billing/quota project suspended: bill the CLI's own project instead
    if (!r.ok) { const m = JSON.stringify(j); if (/CONFIGURATION_NOT_FOUND/.test(m)) return { noAuth: true, users: [] }; throw new Error(`${r.status} ${(j.error?.message || m).slice(0, 100)}`); }
    users.push(...(j.users || [])); pageToken = j.nextPageToken || ''; if (!pageToken) break;
  }
  return { users };
}

const isAdminClaim = cl => !!cl && (cl.admin === true || cl.superAdmin === true || cl.isAdmin === true || (typeof cl.role === 'string' && /^(admin|super.?admin|owner|manager|root)$/i.test(cl.role)));
const num = (u, k) => u[k] ? Number(u[k]) : 0;

function slimFirebase(users) {
  return users.map(u => {
    const p = (u.providerUserInfo || []).map(x => x.providerId.replace('.com', '')).sort()[0] || (u.passwordHash ? 'email' : 'apple/other');
    let cl = null; try { cl = u.customAttributes ? JSON.parse(u.customAttributes) : null; } catch {}
    return { uid: u.localId, email: u.email || null, name: u.displayName || null, provider: p, created: num(u, 'createdAt') || null,
      lastSeen: Math.max(num(u, 'lastLoginAt'), num(u, 'lastSignedInAt'), num(u, 'createdAt')) || null, verified: !!u.emailVerified, disabled: !!u.disabled,
      claims: cl, role: (cl && typeof cl.role === 'string') ? cl.role : null, admin: isAdminClaim(cl) };
  });
}

async function fetchSupabaseUsers(app) {
  const id = app.id.toUpperCase().replace(/[^A-Z0-9]/g, '_'), url = E(`SUPABASE_${id}_URL`), key = E(`SUPABASE_${id}_KEY`);
  if (!url || !key) throw new Error(`Supabase key missing in Vercel env (SUPABASE_${id}_URL / _KEY)`);
  const all = [];
  for (let page = 1; ; page++) {
    const r = await fetch(`${url}/auth/v1/admin/users?page=${page}&per_page=1000`, { headers: { apikey: key, Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error('Supabase says ' + r.status);
    const u = (await r.json()).users || []; all.push(...u); if (u.length < 1000) break;
  }
  const ts = x => x ? Date.parse(x) : 0, now = Date.now();
  return all.map(u => { const role = [u.app_metadata?.role, u.user_metadata?.role].find(x => typeof x === 'string') || null;
    return { uid: u.id, email: u.email || null, name: u.user_metadata?.full_name || u.user_metadata?.name || null, provider: u.app_metadata?.provider || u.identities?.[0]?.provider || 'email',
      created: ts(u.created_at) || null, lastSeen: Math.max(ts(u.last_sign_in_at), ts(u.created_at)) || null, verified: !!u.email_confirmed_at, disabled: ts(u.banned_until) > now,
      claims: role ? { role } : null, role, admin: !!role && /^(admin|super.?admin|owner|manager|root)$/i.test(role) }; });
}

function statsFrom(slim, now) {
  const prov = {}, daily = {};
  for (const x of slim) { prov[x.provider] = (prov[x.provider] || 0) + 1; if (x.created && now - x.created < 30 * DAY) daily[day(x.created)] = (daily[day(x.created)] || 0) + 1; }
  const days = []; for (let i = 29; i >= 0; i--) { const k = day(now - i * DAY); days.push([k, daily[k] || 0]); }
  const since = d => slim.filter(x => x.created > now - d * DAY).length, active = d => slim.filter(x => x.lastSeen > now - d * DAY).length;
  return { ok: true, error: undefined, noAuth: undefined, admins: slim.filter(x => x.admin).length, total: slim.length, new1: since(1), new7: since(7), new30: since(30),
    active1: active(1), active7: active(7), active30: active(30), providers: prov, daily: days, disabled: slim.filter(x => x.disabled).length };
}

const up = (name, data) => put(name, JSON.stringify(data), { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 });


/* ---------- Google Chat alert: any app with N or more new sign-ups in a day ---------- */
const devName = /[\s_-]*(dev|development|test|testing|staging|stage|qa)$/i;
async function sendChat(text, hookFromSettings) {
  const hook = hookFromSettings || E('GCHAT_WEBHOOK');
  if (!hook) return false;
  const r = await fetch(hook, { method: 'POST', headers: { 'content-type': 'application/json; charset=UTF-8' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('Google Chat said ' + r.status);
  return true;
}
export async function alertCheck(S, { dryRun = false } = {}) {
  const cfg = await alertSettings();   // set from the dashboard (Notifications page)
  if (!cfg.enabled) return { sent: false, count: 0, note: 'Alerts are switched off in settings' };
  const min = Number(cfg.minDaily || E('ALERT_MIN_DAILY') || 20), muted = new Set(cfg.muted || []);
  const state = (await readData('alerts-state.json', 0)) || {};   // { "<project>|<date>": lastAlertedCount }
  const lines = [], next = { ...state };
  for (const a of cfg.signups ? S.apps : []) {
    if (muted.has('fb:' + a.firebase)) continue;
    if (!a.ok || a.noAuth || !Array.isArray(a.daily) || devName.test(a.name || '') || devName.test(a.firebase)) continue;
    for (const [d, n] of a.daily.slice(-2)) {            // yesterday and today (IST), so a daily run still catches yesterday
      const level = n, prev = state[a.firebase + '|' + d] || 0, key = a.firebase + '|' + d;
      if (n >= min && (prev === 0 || n >= prev * 2)) {   // first time it passes the limit, then again only if it doubles
        lines.push(`${a.name}: ${n} new sign-ups on ${d}` + (S.tags?.[a.firebase]?.tags?.includes('client') ? ' (client project)' : '') + ` — ${a.total.toLocaleString('en-US')} users in total`);
        next[key] = level;
      }
    }
  }
  // Play downloads: same 20-a-day rule, using the store's own daily installs
  for (const [pkg, v] of Object.entries(cfg.play ? S.playStats?.apps || {} : {})) {
    if (muted.has('play:' + pkg)) continue;
    const key = 'play:' + pkg + '|' + v.date, prev = state[key] || 0, n = v.installs1;
    const app = (S.snapshots?.play?.data || []).find(a => a.package === pkg);
    if (n >= min && (prev === 0 || n >= prev * 2)) { lines.push(`${app?.title || pkg} (Google Play): ${n} downloads on ${v.date}`); next[key] = n; }
  }
  // App Store downloads: same rule
  for (const [b, v] of Object.entries(cfg.ios ? S.appStoreStats?.apps || {} : {})) {
    if (muted.has('ios:' + b)) continue;
    const key = 'ios:' + b + '|' + v.date, prev = state[key] || 0, n = v.downloads1;
    if (v.date && n >= min && (prev === 0 || n >= prev * 2)) { lines.push(`${v.name} (App Store): ${n} downloads on ${v.date}`); next[key] = n; }
  }
  // Chrome extension installs (store listing analytics): same rule
  for (const [id, v] of Object.entries(cfg.ext ? S.extensionStore?.items || {} : {})) {
    if (!v.date || muted.has('ext:' + id)) continue; const x = (S.extensions?.items || []).find(e => e.id === id), key = 'ext:' + id + '|' + v.date, prev = state[key] || 0, n = v.installs1;
    if (n >= min && (prev === 0 || n >= prev * 2)) { lines.push(`${x?.name || id} (Chrome extension): ${n} installs on ${v.date}`); next[key] = n; }
  }
  const keep = new Date(Date.now() - 10 * DAY).toISOString().slice(0, 10);
  for (const k of Object.keys(next)) if (k.split('|')[1] < keep) delete next[k];
  if (!lines.length) return { sent: false, count: 0 };
  const text = `*Sign-up alert: ${min}+ in a day*\n` + lines.map(l => '• ' + l).join('\n') + `\nOpen the dashboard: https://brilworks-super-admin.vercel.app`;
  if (dryRun) return { sent: false, count: lines.length, preview: text };
  const sent = await sendChat(text, cfg.webhook);
  if (sent) await up('alerts-state.json', next);     // only remember it once Google Chat accepted the message
  return { sent, count: lines.length, note: sent ? undefined : 'No Google Chat webhook is set, nothing sent' };
}
export async function chatTest() { const c = await alertSettings(); return sendChat(`Super Admin dashboard: Google Chat connection works. You will get a message here when an app has ${c.minDaily} or more new sign-ups or downloads in a day.`, c.webhook); }

/** Re-reads every project, updates stats + users + admins + daily history in the live data store. `only` limits to some project ids (for tests). */
export async function refreshAll({ only = null, dryRun = false, log = () => {} } = {}) {
  const S = await readData('summary.json', 0);
  if (!S) throw new Error('No summary.json in the data store yet. Run "npm run refresh" once from a computer.');
  const now = Date.now(), published = new Set(S.publishedProjects || []);
  const apps = S.apps.filter(a => !only || only.includes(a.firebase));
  const lists = {}; let next = 0, failed = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < apps.length) {
      const a = apps[next++];
      try {
        let slim, noAuth = false;
        if (a.source === 'supabase') slim = await fetchSupabaseUsers(a);
        else { const r = await fetchFirebaseUsers(a.firebase); noAuth = !!r.noAuth; slim = slimFirebase(r.users); }
        Object.assign(a, noAuth ? { ok: true, noAuth: true, total: 0, new1: 0, new7: 0, new30: 0, active1: 0, active7: 0, active30: 0, providers: {}, daily: [], disabled: 0, admins: 0, error: undefined } : statsFrom(slim, now));
        if (published.has(a.firebase)) lists[a.firebase] = slim;
      } catch (e) {
        // keep the last good numbers, only flag the error
        failed++; a.error = String(e.message).slice(0, 160); if (a.total == null) a.ok = false;
        log('failed', a.firebase, a.error);
      }
    }
  }));
  // Chrome extensions: refresh users / rating / version / last updated from the public store listing
  let extFailed = 0;
  await Promise.all((S.extensions?.items || []).filter(x => x.id && (!only)).map(async x => {
    try {
      let l = await listing(x.id);
      for (let t = 0; t < 3 && !l.users; t++) { await new Promise(r => setTimeout(r, 1200)); try { const l2 = await listing(x.id); if (l2.users) l = l2; } catch {} }   // the page sometimes arrives without the count
      if (l.users || !x.users) { x.users = l.users; delete x.usersStale; } else x.usersStale = true;                                           // never replace a known count with 0
      if (l.rating != null) x.rating = l.rating; if (l.version) x.version = l.version; if (l.updated) x.updated = l.updated; x.checkedAt = S.generatedAt = new Date(now).toISOString(); }
    catch (e) { extFailed++; x.checkError = String(e.message).slice(0, 80); }
  }));
  if (S.extensions) { S.extensions.asOf = new Date(now).toISOString().slice(0, 10); S.extensions.source = 'Chrome Web Store public listings, refreshed daily'; }
  // App Store downloads (read-only key)
  try { if (!only && E('ASC_PRIVATE_KEY')) { S.appStoreStats = { fetchedAt: new Date(now).toISOString(), ...(await appStoreDownloads(8)) }; } }
  catch (e) { S.appStoreStats = { ...(S.appStoreStats || {}), error: String(e.message).slice(0, 160) }; log('app store failed', e.message); }
  // App Store listing (live and waiting versions), refreshed each run; keeps the old list if Apple fails
  try { if (!only && E('ASC_PRIVATE_KEY')) { const data = await appStoreListing(S.snapshots?.ios?.data); if (data.length) { S.snapshots = { ...(S.snapshots || {}), ios: { ...(S.snapshots?.ios || {}), at: new Date(now).toISOString(), data } }; } } }
  catch (e) { log('app store listing failed', e.message); }
  // Google Play installs (keyless, read-only); only when running on Vercel
  try { if (!only && E('VERCEL')) { S.playStats = { fetchedAt: new Date(now).toISOString(), apps: await playInstalls((S.snapshots?.play?.data || []).map(a => a.package).filter(Boolean)) }; } }
  catch (e) { S.playStats = { ...(S.playStats || {}), error: String(e.message).slice(0, 160), fetchedAt: S.playStats?.fetchedAt }; log('play failed', e.message); }
  // Chrome Web Store listing analytics (views, installs, countries, sources)
  try { if (!only && E('GA_REFRESH_TOKEN')) { S.extensionStore = { fetchedAt: new Date(now).toISOString(), items: await extensionStoreStats() }; } }
  catch (e) { S.extensionStore = { ...(S.extensionStore || {}), error: String(e.message).slice(0, 140) }; log('store analytics failed', e.message); }
  // In-extension usage reported by the extensions themselves (anonymous counters in Firestore)
  try { if (!only && E('VERCEL') && allowedExtensions().size) { const items = {}; for (const id of allowedExtensions()) { try { items[id] = await summarise(id); } catch (e) { items[id] = { error: String(e.message).slice(0, 100) }; } } S.extensionUsage = { fetchedAt: new Date(now).toISOString(), items }; } }
  catch (e) { S.extensionUsage = { ...(S.extensionUsage || {}), error: String(e.message).slice(0, 140) }; log('usage failed', e.message); }
  // WhatStack: its own usage data (users, scans) from its Supabase project
  try { if (!only && E('WHATSTACK_URL') && E('WHATSTACK_KEY')) { S.extensionAnalytics = S.extensionAnalytics || {}; S.extensionAnalytics.jjhagjfpflmoloejdpcchceacgofaahl = await whatstackAnalytics(E('WHATSTACK_URL'), E('WHATSTACK_KEY')); } }
  catch (e) { S.extensionAnalytics = S.extensionAnalytics || {}; log('whatstack failed', e.message); if (S.extensionAnalytics.jjhagjfpflmoloejdpcchceacgofaahl) S.extensionAnalytics.jjhagjfpflmoloejdpcchceacgofaahl.error = String(e.message).slice(0, 100); }
  S.generatedAt = new Date(now).toISOString();
  const H = S.history || {}, k = new Date(now).toISOString().slice(0, 10), snap = { ...(H[k] || {}) };
  for (const a of S.apps) if (a.ok && !a.noAuth && typeof a.total === 'number') snap[a.firebase] = a.total;
  for (const x of (S.extensions?.items || [])) snap['ext:' + x.name] = x.users;
  const wa = S.extensionAnalytics?.jjhagjfpflmoloejdpcchceacgofaahl; if (wa) { snap['wa:whatstack-users'] = wa.users; snap['wa:whatstack-scans'] = wa.scans; }
  for (const [p, v] of Object.entries(S.playStats?.apps || {})) snap['play:' + p] = v.totalUserInstalls;
  for (const [b, v] of Object.entries(S.appStoreStats?.apps || {})) snap['ios:' + b] = v.downloads1;
  H[k] = snap; S.history = Object.fromEntries(Object.keys(H).sort().slice(-400).map(d => [d, H[d]]));
  const admins = []; for (const [p, l] of Object.entries(lists)) for (const x of l) if (x.admin) admins.push({ project: p, app: S.apps.find(a => a.firebase === p)?.name, ...x });
  if (!dryRun) {
    for (const [p, l] of Object.entries(lists)) await up(`users/${p}.json`, l);
    if (!only) { await up('admins.json', admins); }
    await up('summary.json', S);
  }
  let alerts = null; try { alerts = await alertCheck(S, { dryRun }); } catch (e) { alerts = { error: String(e.message).slice(0, 120) }; }
  return { alerts, extensions: (S.extensions?.items || []).length, extFailed, projects: apps.length, failed, usersLists: Object.keys(lists).length, admins: admins.length, totals: Object.fromEntries(apps.slice(0, 5).map(a => [a.firebase, a.total])) };
}
