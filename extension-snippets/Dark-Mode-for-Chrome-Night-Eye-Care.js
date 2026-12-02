// Brilworks anonymous usage report. Sends: a random install id, the extension version, the country (server side), and the event names you pass.
// Never sends: IP address, page addresses, page content, email or any personal data.
// Needs the "storage" permission in manifest.json. Paste into the background service worker (or any script that runs at least once a day).
const BW = { id: 'hnjcjcghfnjfonceacdfpfhcjadffdhe', url: 'https://brilworks-super-admin.vercel.app/api/collect' };
async function bwTrack(...events) {            // bwTrack() on startup; bwTrack('scan') or bwTrack('export_pdf') for features
  events = events.filter(e => typeof e === 'string');
  try {
    const s = await chrome.storage.local.get(['bw_iid', 'bw_day']);
    const iid = s.bw_iid || crypto.randomUUID(), today = new Date().toISOString().slice(0, 10), opened = s.bw_day !== today;
    if (!opened && !events.length) return;      // at most one report a day unless there is a feature event
    if (!s.bw_iid || opened) await chrome.storage.local.set({ bw_iid: iid, bw_day: today });
    await fetch(BW.url, { method: 'POST', headers: { 'content-type': 'application/json' }, keepalive: true,
      body: JSON.stringify({ e: BW.id, i: iid, v: chrome.runtime.getManifest().version, o: opened ? 1 : 0, ev: events.slice(0, 10) }) });
  } catch (e) { /* never let tracking break the extension */ }
}
