// The game and /models on this PC, with the stand-in sellers' made-up numbers
// on /models: npm run preview, then http://localhost:8790/models
// The site itself never serves these: they are not in public/.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createApp } from '../src/server.js';
import { createStore } from '../src/store.js';
import { createMockSeller } from '../src/seller-mock.js';

export const previewHandler = (app) => (req, res) => {
  if (req.url.split('?')[0] !== '/models.json') return app(req, res);
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  return res.end(fs.readFileSync(path.join('bench', 'results', 'stub.json')));
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 8790);
  const app = createApp({ store: createStore(path.join('data', 'preview')), seller: createMockSeller(), dev: true });
  http.createServer(previewHandler(app)).listen(port, '127.0.0.1', () => console.log(`The game:            http://localhost:${port}\nThe model ranking:   http://localhost:${port}/models  (made-up numbers)`));
}
