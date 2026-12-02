// Reads a public Chrome Web Store listing (no login, works from Vercel): users, rating, version, last updated, publisher.
const MONTHS = { January:1, February:2, March:3, April:4, May:5, June:6, July:7, August:8, September:9, October:10, November:11, December:12 };
const text = s => s.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
export async function listing(id) {
  const r = await fetch(`https://chromewebstore.google.com/detail/${id}?hl=en`, { headers: { 'user-agent': 'Mozilla/5.0', 'accept-language': 'en' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('store page ' + r.status);
  const h = await r.text();
  const title = (h.match(/<title>([^<]*)<\/title>/) || [])[1];
  if (!title) throw new Error('no title');
  const users = (h.match(/>\s*([0-9][0-9,]*)\s*users?\b/) || [])[1];
  const rating = (h.match(/Average rating ([0-9.]+) out of 5/) || [])[1];
  const ver = (h.match(/>Version<\/[^>]*>\s*<[^>]*>\s*([0-9][0-9.]*)/) || h.match(/>Version\|*([0-9][0-9.]*)/) || [])[1] || (h.replace(/<[^>]+>/g, '|').match(/Version\|+([0-9][0-9.]*)/) || [])[1];
  const flat = h.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
  const upd = (flat.match(/Updated\|([A-Za-z]+) (\d+), (\d{4})/) || []);
  const by = (flat.match(/Offered by\|([^|]+)\|/) || [])[1];
  return { id, name: text(title.replace(/ - Chrome Web Store$/, '')), users: users ? Number(users.replace(/,/g, '')) : 0, rating: rating ? Number(rating) : null,
    version: ver || (flat.match(/Version\|([0-9][0-9.]*)/) || [])[1] || null, offeredBy: by ? text(by) : null,
    updated: upd[1] ? `${upd[3]}-${String(MONTHS[upd[1]]).padStart(2, '0')}-${String(upd[2]).padStart(2, '0')}` : null };
}
export async function search(q) {
  const r = await fetch(`https://chromewebstore.google.com/search/${encodeURIComponent(q)}?hl=en`, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30000) });
  const h = await r.text(), ids = []; for (const m of h.matchAll(/\/detail\/[^/"]+\/([a-p]{32})/g)) if (!ids.includes(m[1])) ids.push(m[1]);
  return ids;
}
