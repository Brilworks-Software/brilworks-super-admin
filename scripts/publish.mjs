// Uploads the collected data to the private Vercel Blob store so the deployed dashboard can read it.
// Run on the computer that has the Firebase login:  npm run refresh   (= collect + publish)
// Needs BLOB_READ_WRITE_TOKEN (run `vercel env pull .env.vercel` once after linking the project).
import fs from 'node:fs';
import { put } from '@vercel/blob';
for (const f of ['.env.vercel']) if (fs.existsSync(f)) for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
  const i = l.indexOf('='); if (i > 0 && !l.startsWith('#')) { const k = l.slice(0, i).trim(); if (!(k in process.env)) process.env[k] = l.slice(i + 1).trim().replace(/^"|"$/g, ''); }
}
if (!process.env.BLOB_READ_WRITE_TOKEN) { console.error('BLOB_READ_WRITE_TOKEN missing. Run: vercel env pull .env.vercel'); process.exit(1); }
const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const S = read('data/summary.json');
if (!S) { console.error('No data/summary.json. Run: npm run collect'); process.exit(1); }

// Only publish user lists for projects that belong to an app live on a store (exact package / bundle id match),
// plus anything listed in links.json. Everything else stays on this computer.
const storeIds = new Set([
  ...(S.snapshots?.play?.data || []).map(a => a.package),
  ...(S.snapshots?.ios?.data || []).map(a => a.bundleId),
].filter(Boolean));
const linked = new Set(Object.keys(S.links || {}));
const projects = S.apps.filter(a => a.ok && !a.noAuth && a.total > 0 &&
  (linked.has(a.firebase) || (S.fbApps?.[a.firebase] || []).some(x => storeIds.has(x.id)))).map(a => a.firebase);

S.publishedProjects = projects;   // the cloud refresh keeps these user lists up to date
const up = (name, data) => put(name, JSON.stringify(data), { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 });
let bytes = 0;
for (const p of projects) { const d = read(`data/users/${p}.json`); if (!d) continue; await up(`users/${p}.json`, d); bytes += JSON.stringify(d).length; }
const admins = (read('data/admins.json') || []).filter(a => projects.includes(a.project));
await up('admins.json', admins);
await up('summary.json', S);                       // last, so the page never points at missing user files
console.log(`published summary + ${projects.length} user lists (${(bytes / 1e6).toFixed(1)} MB) + ${admins.length} admin rows`);
