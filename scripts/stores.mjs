// Optional store collector. Reads keys from env (never commit them):
//  ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH (.p8)      -> App Store Connect live version + state
//  PLAY_SA_JSON (service-account json path)            -> Google Play track versions
// Writes data/stores.json. UNTESTED until keys exist.
import crypto from 'node:crypto'; import fs from 'node:fs';
const apps = JSON.parse(fs.readFileSync('apps.json','utf8'));
const b64 = o => Buffer.from(typeof o==='string'?o:JSON.stringify(o)).toString('base64url');
const res = {};
if (process.env.ASC_KEY_ID) {
  const now = Math.floor(Date.now()/1000);
  const head = {alg:'ES256',kid:process.env.ASC_KEY_ID,typ:'JWT'};
  const body = {iss:process.env.ASC_ISSUER_ID,iat:now,exp:now+1100,aud:'appstoreconnect-v1'};
  const input = b64(head)+'.'+b64(body);
  const sig = crypto.sign('sha256',Buffer.from(input),{key:fs.readFileSync(process.env.ASC_KEY_PATH),dsaEncoding:'ieee-p1363'}).toString('base64url');
  const jwt = input+'.'+sig;
  for (const a of apps.filter(x=>x.ios)) {
    const r = await fetch(`https://api.appstoreconnect.apple.com/v1/apps/${a.ios.ascAppId}/appStoreVersions?limit=5`,{headers:{Authorization:'Bearer '+jwt}});
    const j = await r.json();
    res[a.id] = {...res[a.id], ios:(j.data||[]).map(v=>({version:v.attributes.versionString,state:v.attributes.appStoreState})), iosErr:j.errors?.[0]?.detail};
  }
}
if (process.env.PLAY_SA_JSON) {
  const sa = JSON.parse(fs.readFileSync(process.env.PLAY_SA_JSON,'utf8'));
  const now = Math.floor(Date.now()/1000);
  const input = b64({alg:'RS256',typ:'JWT'})+'.'+b64({iss:sa.client_email,scope:'https://www.googleapis.com/auth/androidpublisher',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3000});
  const jwt = input+'.'+crypto.sign('sha256',Buffer.from(input),sa.private_key).toString('base64url');
  const tok = (await (await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:jwt})})).json()).access_token;
  for (const a of apps.filter(x=>x.android)) {
    const H = {Authorization:'Bearer '+tok}, base=`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${a.android.package}`;
    const edit = await (await fetch(base+'/edits',{method:'POST',headers:H})).json();
    const tr = await (await fetch(`${base}/edits/${edit.id}/tracks`,{headers:H})).json();
    await fetch(`${base}/edits/${edit.id}`,{method:'DELETE',headers:H});
    res[a.id] = {...res[a.id], android:(tr.tracks||[]).map(t=>({track:t.track,releases:(t.releases||[]).map(r=>({name:r.name,status:r.status,codes:r.versionCodes}))})), androidErr:tr.error?.message};
  }
}
fs.writeFileSync('data/stores.json',JSON.stringify({generatedAt:new Date().toISOString(),apps:res},null,1));
console.log('stores written for', Object.keys(res).join(', ')||'(no keys set)');
