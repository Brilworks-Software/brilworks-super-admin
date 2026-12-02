// Local dev server: npm run dev -> http://localhost:4000 (127.0.0.1 only). Same handlers as Vercel.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url));
process.chdir(root);
for (const f of ['.env.local', '.env.auth', '.env.fb']) {           // local secrets, never committed
  if (!fs.existsSync(f)) continue;
  for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
    const i = l.indexOf('='); if (i < 1 || l.startsWith('#')) continue;
    const k = l.slice(0, i).trim(), v = l.slice(i + 1).trim().replace(/^"|"$/g, '');
    if (!(k in process.env)) process.env[k] = v;
  }
}
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
http.createServer(async (req, res) => {
  try {
    const u = req.url.split('?')[0];
    if (u.startsWith('/api/')) {
      const name = u.slice(5).replace(/[^a-z0-9_-]/gi, '');
      const file = path.join(root, 'api', name + '.mjs');
      if (name.startsWith('_') || !fs.existsSync(file)) { res.statusCode = 404; return res.end('not found'); }
      return (await import(pathToFileURL(file).href)).default(req, res);
    }
    const rel = u === '/' ? 'index.html' : u === '/login' ? 'login.html' : u.slice(1);
    const f = path.normalize(path.join(root, 'public', rel));
    if (!f.startsWith(path.join(root, 'public')) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end('not found'); }
    res.setHeader('content-type', types[path.extname(f)] || 'application/octet-stream');
    res.end(fs.readFileSync(f));
  } catch (e) { console.error(e); res.statusCode = 500; res.end('error'); }
}).listen(4000, '127.0.0.1', () => console.log('http://localhost:4000'));
