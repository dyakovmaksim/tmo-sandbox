import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';

const mime = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain',
};
export function serve(root = 'web') {
  return createServer(async (req, res) => {
    try {
      let path = new URL(req.url, 'http://localhost').pathname;
      if (path === '/' || (root === 'web' && path === '/network.html')) path = '/index.html';
      const type = mime[extname(path)];
      if (!type || !/^\/(?:assets\/)?[\w.-]+$/.test(path)) throw Error('Unknown file');
      const data = await readFile(root + path);
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(data);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  serve().listen(8765, '127.0.0.1', () => console.log('http://127.0.0.1:8765/'));
}
