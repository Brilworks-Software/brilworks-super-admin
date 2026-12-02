// Spike + problem alerts to Google Chat. Usage: node collect.mjs && node alerts.mjs
// Set GCHAT_WEBHOOK (Chat space -> Apps & integrations -> Webhooks) to really send; without it this only prints (dry run).
// WATCH (optional, comma-separated Firebase project ids) limits which apps are checked; default = apps with >= 50 users.
import fs from 'node:fs';
const S = JSON.parse(fs.readFileSync('data/summary.json','utf8'));
const STATE = 'data/alert-state.json';
const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE,'utf8')) : { lastAlert:{}, seenProblems:[] };
const watch = process.env.WATCH ? process.env.WATCH.split(',') : null;
const COOLDOWN = 6*3600e3, MULT = 3, MIN_EXTRA = 50, now = Date.now();
const msgs = [];
for (const a of S.apps.filter(x=>x.ok && !x.noAuth && (watch ? watch.includes(x.firebase) : x.total >= 50))) {
  const hist = a.daily.slice(-15,-1).map(d=>d[1]);               // 14 full days before today
  if (hist.length < 7) continue;
  const base = hist.reduce((s,v)=>s+v,0)/hist.length, today = a.new1;
  if (today >= Math.max(base*MULT, base+MIN_EXTRA) && now-(state.lastAlert[a.firebase]||0) > COOLDOWN) {
    state.lastAlert[a.firebase] = now;
    msgs.push(`*Spike* · ${a.name}*: ${today} new users today so far, about ${(today/Math.max(base,1)).toFixed(1)}x the usual ${Math.round(base)}/day. All-time sign-in mix: ${Object.entries(a.providers).sort((x,y)=>y[1]-x[1]).slice(0,3).map(([k,v])=>k+' '+v).join(', ')}.`);
  }
}
// New store problems since the last run (suspended / removed / rejected)
const probs = [];
for (const p of S.snapshots?.play?.data||[]) if (/suspend|remov/i.test(p.status||'')) probs.push(`${p.name}: ${p.status} on Google Play`);
for (const i of S.snapshots?.ios?.data||[]) if (/reject/i.test(i.liveState||'')) probs.push(`${i.name}: Rejected on the App Store`);
const fresh = probs.filter(p=>!state.seenProblems.includes(p));
if (fresh.length && state.seenProblems.length) msgs.push('*New store problems*\n' + fresh.map(p=>'• '+p).join('\n'));
state.seenProblems = probs;
fs.writeFileSync(STATE, JSON.stringify(state,null,1));
if (!msgs.length) { console.log('No alerts.'); process.exit(0); }
const text = msgs.join('\n\n');
if (!process.env.GCHAT_WEBHOOK) { console.log('[dry run – set GCHAT_WEBHOOK to send]\n'+text); process.exit(0); }
const r = await fetch(process.env.GCHAT_WEBHOOK, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ text }) });
console.log(r.ok ? 'Sent to Google Chat.' : 'Chat webhook failed: '+r.status);
