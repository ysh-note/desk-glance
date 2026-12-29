// dist/를 배포 환경과 같은 주소 규칙(cleanUrls)으로 보여 주는 로컬 서버
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
};

async function find(pathname) {
  const base = path.normalize(path.join(ROOT, pathname));
  if (base !== ROOT && !base.startsWith(ROOT + path.sep)) return null;
  for (const file of [base, path.join(base, 'index.html'), `${base.replace(/\/$/, '')}.html`]) {
    if (await stat(file).then((s) => s.isFile(), () => false)) return file;
  }
  return null;
}

// intercept(req, res)가 true를 돌려주면 테스트가 응답을 대신한 것으로 본다.
export function start({ port = 0, intercept } = {}) {
  const server = createServer(async (req, res) => {
    try {
      if (intercept && (await intercept(req, res))) return;
      let pathname;
      try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { pathname = '/404'; }
      const file = await find(pathname);
      const target = file ?? path.join(ROOT, '404.html');
      const body = await readFile(target);
      res.writeHead(file ? 200 : 404, { 'content-type': TYPES[path.extname(target)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(body);
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); } }));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await start({ port: Number(process.env.PORT) || 4173 });
  console.log(`${url} 에서 확인하세요`);
}
