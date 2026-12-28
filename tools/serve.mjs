// Serves dist/ at http://localhost:5190
import http from 'http'; import fs from 'fs'; import path from 'path';
const root = new URL('../dist/', import.meta.url).pathname, T = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.txt': 'text/plain' };
http.createServer((q, r) => { const p = path.join(root, path.normalize(decodeURIComponent(q.url.split('?')[0])).replace(/^([/\\]|\.\.)+/, '') || 'index.html'); fs.readFile(p, (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': T[path.extname(p)] || 'application/octet-stream' }); r.end(e ? 'Not found' : b); }); }).listen(5190, '127.0.0.1', () => console.log('Mumbai Local 3D is running at http://localhost:5190'));
