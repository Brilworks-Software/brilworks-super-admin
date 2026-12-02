// Pulls Firebase Auth users per app via the firebase CLI (8 at a time) and writes data/summary.json. No dependencies.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
const run = promisify(execFile);
const apps = JSON.parse(fs.readFileSync('apps.json','utf8'));
const DAY = 86400000, now = Date.now();
const day = t => new Date(t + 330*60000).toISOString().slice(0,10); // IST
const read = f => { try { return JSON.parse(fs.readFileSync(f,'utf8')); } catch { return null; } };

async function one(a, retry = true) {
  const f = `data/${a.firebase}.json`;
  const r = { id:a.id, name:a.name, firebase:a.firebase, ios:a.ios, android:a.android, discovered:a.discovered };
  try {
    await run('firebase',['auth:export',f,'--format=json','--project',a.firebase],{timeout:180000,maxBuffer:1<<26});
    const users = JSON.parse(fs.readFileSync(f,'utf8')).users || [];
    const t = (u,k)=> u[k] ? Number(u[k]) : 0;
    const seen = u => Math.max(t(u,'lastSignedInAt'), t(u,'createdAt'));
    const prov = {}, daily = {}, slim = [];
    const isAdminClaim = cl => !!cl && (cl.admin === true || cl.superAdmin === true || cl.isAdmin === true || (typeof cl.role === 'string' && /^(admin|super.?admin|owner|manager|root)$/i.test(cl.role)));
    for (const u of users) {
      const p = (u.providerUserInfo||[]).map(x=>x.providerId.replace('.com','')).sort()[0] || (u.passwordHash ? 'email' : 'apple/other');
      /* CLI export omits apple.com entries: no provider and no password hash = Apple (or anonymous) */
      prov[p] = (prov[p]||0)+1;
      let cl = null; try { cl = u.customAttributes ? JSON.parse(u.customAttributes) : null; } catch {}
      slim.push({ uid:u.localId, email:u.email||null, name:u.displayName||null, provider:p, created:t(u,'createdAt')||null, lastSeen:seen(u)||null, verified:!!u.emailVerified, disabled:!!u.disabled, claims:cl, role:(cl&&typeof cl.role==='string')?cl.role:null, admin:isAdminClaim(cl) });
      const c = t(u,'createdAt'); if (c && now-c < 30*DAY) daily[day(c)] = (daily[day(c)]||0)+1;
    }
    const days = []; for (let i=29;i>=0;i--) { const k = day(now-i*DAY); days.push([k, daily[k]||0]); }
    const since = d => users.filter(u=>t(u,'createdAt')>now-d*DAY).length;
    const active = d => users.filter(u=>seen(u)>now-d*DAY).length;
    fs.mkdirSync('data/users',{recursive:true}); fs.writeFileSync(`data/users/${a.firebase}.json`, JSON.stringify(slim)); fs.unlinkSync(f);
    Object.assign(r, { ok:true, admins:slim.filter(x=>x.admin).length, total:users.length, new1:since(1), new7:since(7), new30:since(30),
      active1:active(1), active7:active(7), active30:active(30), providers:prov, daily:days, disabled:users.filter(u=>u.disabled).length });
  } catch (e) {
    const err = String(e.stdout||'')+String(e.stderr||'')+String(e.message);
    if (/CONFIGURATION_NOT_FOUND/.test(err)) Object.assign(r,{ok:true,noAuth:true,total:0,new1:0,new7:0,new30:0,active1:0,active7:0,active30:0,providers:{},daily:[],disabled:0});
    else if (retry) return one(a, false);
    else { r.ok=false; r.error = err.split('\n').filter(l=>/Error/.test(l))[0]||'export failed'; }
  }
  return r;
}
const results = new Array(apps.length); let next = 0;
await Promise.all(Array.from({length:8}, async()=>{ while (next < apps.length) { const i = next++; results[i] = await one(apps[i]); } }));

// ---------- Supabase-backed apps (e.g. TRUSSQUANT): same output shape as the Firebase apps ----------
// Config (git-ignored): supabase-apps.json  [{ id, name, ref, urlVar, keyVar, packageIds:[...] }]
// Secrets (git-ignored): .env.supabase       e.g. SUPABASE_TRUSSQUANT_URL=...  SUPABASE_TRUSSQUANT_KEY=<service role key>
const sbEnv = {};
try { for (const l of fs.readFileSync('.env.supabase','utf8').split('\n')) { const i = l.indexOf('='); if (i > 0 && !l.startsWith('#')) sbEnv[l.slice(0,i).trim()] = l.slice(i+1).trim().replace(/^"|"$/g,''); } } catch {}
const sbApps = read('supabase-apps.json') || [];
const sbIds = {};
for (const s of sbApps) {
  const r = { id:s.id, name:s.name, firebase:s.ref, source:'supabase', discovered:false };
  try {
    const url = sbEnv[s.urlVar], key = sbEnv[s.keyVar];
    if (!url || !key || key.length < 80 || /your|placeholder|paste|xxx/i.test(key)) throw new Error('Supabase service-role key not set. Paste it into .env.supabase as ' + s.keyVar);
    const all = [];
    for (let page = 1; ; page++) {
      const resp = await fetch(`${url}/auth/v1/admin/users?page=${page}&per_page=1000`, { headers:{ apikey:key, Authorization:'Bearer '+key }, signal: AbortSignal.timeout(60000) });
      if (!resp.ok) throw new Error('Supabase says ' + resp.status + ' ' + ((await resp.text()).slice(0,80)));
      const j = await resp.json(); const u = j.users || []; all.push(...u); if (u.length < 1000) break;
    }
    const ts = x => x ? Date.parse(x) : 0;
    const slim = all.map(u => { const role = [u.app_metadata?.role, u.user_metadata?.role].find(x => typeof x === 'string') || null;
      const p = u.app_metadata?.provider || (u.identities?.[0]?.provider) || 'email';
      return { uid:u.id, email:u.email||null, name:u.user_metadata?.full_name||u.user_metadata?.name||null, provider:p, created:ts(u.created_at)||null,
        lastSeen:Math.max(ts(u.last_sign_in_at), ts(u.created_at))||null, verified:!!u.email_confirmed_at, disabled:ts(u.banned_until) > now,
        claims: role ? { role } : null, role, admin: !!role && /^(admin|super.?admin|owner|manager|root)$/i.test(role) }; });
    fs.mkdirSync('data/users',{recursive:true}); fs.writeFileSync(`data/users/${s.ref}.json`, JSON.stringify(slim));
    const prov = {}; slim.forEach(x => prov[x.provider] = (prov[x.provider]||0)+1);
    const daily = {}; slim.forEach(x => { if (x.created && now-x.created < 30*DAY) daily[day(x.created)] = (daily[day(x.created)]||0)+1; });
    const days = []; for (let i=29;i>=0;i--) { const k = day(now-i*DAY); days.push([k, daily[k]||0]); }
    const since = d => slim.filter(x=>x.created>now-d*DAY).length, active = d => slim.filter(x=>x.lastSeen>now-d*DAY).length;
    Object.assign(r, { ok:true, admins:slim.filter(x=>x.admin).length, total:slim.length, new1:since(1), new7:since(7), new30:since(30),
      active1:active(1), active7:active(7), active30:active(30), providers:prov, daily:days, disabled:slim.filter(x=>x.disabled).length });
  } catch (e) { r.ok = false; r.error = String(e.message).slice(0,160); }
  results.push(r);
  if (s.packageIds?.length) sbIds[s.ref] = s.packageIds.map(id => ({ platform:'ANDROID', id, name:s.name }));
}
const out = { generatedAt: new Date(now).toISOString(), apps: results };
out.stores = read('data/stores.json');
out.links = read('links.json') || {};
out.adminLinks = read('admin-links.json') || {};
out.tags = read('tags.json') || {};
out.extensions = read('data/extensions.json');
try { const { whatstackAnalytics } = await import('../api/_whatstack.mjs'); if (sbEnv.WHATSTACK_URL && sbEnv.WHATSTACK_KEY) out.extensionAnalytics = { jjhagjfpflmoloejdpcchceacgofaahl: await whatstackAnalytics(sbEnv.WHATSTACK_URL, sbEnv.WHATSTACK_KEY) }; } catch (e) { console.log('whatstack analytics skipped:', e.message); }
out.playDev = (read('config.json') || {}).playDeveloperId || null;
out.fbApps = { ...(read('data/firebase-apps.json') || {}), ...sbIds };
const snap = f => { try { return { data: JSON.parse(fs.readFileSync(f,'utf8')), at: fs.statSync(f).mtime.toISOString() }; } catch { return null; } };
out.snapshots = { play: snap('data/store-play.json'), ios: snap('data/store-asc.json') };

// ---- daily history: one snapshot per day (re-running the same day overwrites it) ----
{
  const day = new Date(now).toISOString().slice(0, 10);
  const H = read('data/history.json') || {};
  const snap = {};
  for (const a of results) if (a.ok && !a.noAuth && typeof a.total === 'number') snap[a.firebase] = a.total;
  for (const x of (out.extensions?.items || [])) snap['ext:' + x.name] = x.users;
  H[day] = snap;
  const keep = Object.keys(H).sort().slice(-400);
  const slimH = Object.fromEntries(keep.map(k => [k, H[k]]));
  fs.writeFileSync('data/history.json', JSON.stringify(slimH));
  out.history = slimH;
}
fs.writeFileSync('data/summary.json.tmp', JSON.stringify(out,null,1)); fs.renameSync('data/summary.json.tmp','data/summary.json');
// Admin accounts across all projects (small file the Admins page reads)
const admins = [];
for (const a of results) { const l = read(`data/users/${a.firebase}.json`) || []; for (const x of l) if (x.admin) admins.push({ project:a.firebase, app:a.name, ...x }); }
fs.writeFileSync('data/admins.json', JSON.stringify(admins));
console.log('collected', results.filter(a=>a.ok).length+'/'+results.length, 'projects in', Math.round((Date.now()-now)/1000)+'s');
