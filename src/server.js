// The web server: plain Node, no framework.
//
//   npm start                 practice seller unless an API key or `ant auth login` is set up
//   HAGGLE_SELLER=claude      force the Claude seller
//   HAGGLE_SELLER=practice    force the practice seller
//   HAGGLE_DEV=1              lets you pick another day's item with ?day=YYYY-MM-DD and replay

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { GameError } from './engine.js';
import { etDate, launchDateFrom } from './daily.js';
import { createStore } from './store.js';
import { createService } from './service.js';
import { handleApi } from './routes.js';
import { createDayLimiter, createLimiter } from './rate-limit.js';
import { createCompromisedSeller, createMockSeller } from './seller-mock.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PUBLIC = path.join(ROOT, 'public');
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/art.js': ['art.js', 'text/javascript; charset=utf-8'],
  '/art-ui.js': ['art-ui.js', 'text/javascript; charset=utf-8'],
  '/art.css': ['art.css', 'text/css; charset=utf-8'],
  '/stats': ['stats.html', 'text/html; charset=utf-8'],
  '/stats.js': ['stats.js', 'text/javascript; charset=utf-8'],
  '/models': ['models.html', 'text/html; charset=utf-8'],
  '/models.js': ['models.js', 'text/javascript; charset=utf-8'],
  '/models.css': ['models.css', 'text/css; charset=utf-8'],
  // Written by `npm run bench -- --publish`, only for a finished run with real models: a 404 until then.
  ...(fs.existsSync(path.join(PUBLIC, 'models.json')) ? { '/models.json': ['models.json', 'application/json; charset=utf-8'] } : {}),
  '/theme.js': ['theme.js', 'text/javascript; charset=utf-8'],
  '/privacy': ['privacy.html', 'text/html; charset=utf-8'],
  '/robots.txt': ['robots.txt', 'text/plain; charset=utf-8'],
  '/site.webmanifest': ['site.webmanifest', 'application/manifest+json'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  '/og.png': ['og.png', 'image/png'],
  '/og-models.png': ['og-models.png', 'image/png'],
  '/apple-touch-icon.png': ['apple-touch-icon.png', 'image/png'],
  '/icon-192.png': ['icon-192.png', 'image/png'],
  '/icon-512.png': ['icon-512.png', 'image/png'],
  '/fonts/baloo-2-800.woff2': ['fonts/baloo-2-800.woff2', 'font/woff2'],
};

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

export function createApp({
  store,
  seller,
  now = () => new Date(),
  random = Math.random,
  dev = false,
  dailyCallCap = 2000,
  ipMessagesPerHour = 150, // the same as the Worker (worker-app.js)
  ipStartsPerHour = 60,
  ipDailyGamesPerDay = 20, // new daily games from one address in a day: a cleared cookie is a new player, so this is what bounds replays
  ipLeagueChangesPerHour = 30,
  publicUrl = '',
  statsToken = '',
  secureCookies = false,
  launchDate,
}) {
  const service = createService({ store, seller, now, random, publicUrl, dailyCallCap, launchDate });
  const ms = () => now().getTime();
  const limit = { msg: createLimiter({ now: ms }), start: createLimiter({ now: ms }), league: createLimiter({ now: ms }), daily: createDayLimiter({ day: () => etDate(now()) }) };

  function send(res, status, body, headers = {}) {
    const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
    res.writeHead(status, {
      ...SECURITY_HEADERS,
      'Cache-Control': 'no-store',
      ...(isJson ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
      ...headers,
    });
    res.end(isJson ? JSON.stringify(body) : body);
  }

  function visitorOf(req, res) {
    const m = (req.headers.cookie || '').match(/(?:^|;\s*)hv=([0-9a-f]{32})/);
    if (m) return m[1];
    const id = randomBytes(16).toString('hex');
    res.setHeader('Set-Cookie', `hv=${id}; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax${secureCookies ? '; Secure' : ''}`);
    return id;
  }

  async function readJson(req) {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 4096) throw new GameError('too_big', 'Message too large.');
      chunks.push(chunk);
    }
    if (!chunks.length) return {};
    try {
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      throw new GameError('bad_json', 'Bad request.');
    }
  }

  // Messages can cost money (with the Claude seller) and each new game writes
  // a file, so both are limited per address, each with its own budget.

  return async function handle(req, res) {
    const url = new URL(req.url, 'http://local');
    const p = url.pathname;
    try {
      if ((req.method === 'GET' || req.method === 'HEAD') && STATIC[p]) {
        const [file, type] = STATIC[p];
        const body = req.method === 'HEAD' ? '' : fs.readFileSync(path.join(PUBLIC, file));
        return send(res, 200, body, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      }
      if (!p.startsWith('/api/')) {
        // A wrong address gets a page with a way back, as on the Worker (wrangler.jsonc, not_found_handling).
        return send(res, 404, fs.readFileSync(path.join(PUBLIC, '404.html')), { 'Content-Type': 'text/html; charset=utf-8' });
      }

      const visitorId = visitorOf(req, res);
      const body = req.method === 'POST' ? await readJson(req) : {};
      const ip = req.socket.remoteAddress || 'unknown';
      if (req.method === 'POST' && p.endsWith('/message') && !limit.msg(ip, ipMessagesPerHour)) {
        return send(res, 429, { error: 'slow_down', message: 'Too many messages have come from your network in the last hour. Try again in a few minutes.' });
      }
      if (req.method === 'POST' && (p === '/api/game' || p === '/api/practice') && !limit.start(ip, ipStartsPerHour)) {
        return send(res, 429, { error: 'slow_down', message: 'Too many new games. Try again in a bit.' });
      }
      // Making, joining and leaving leagues: a cookie is free to throw away, so
      // the per-player limits in the service need a per-address one behind
      // them. It also keeps anyone from guessing league codes at speed.
      if (req.method === 'POST' && (p === '/api/league' || p.startsWith('/api/league/')) && !limit.league(ip, ipLeagueChangesPerHour)) {
        return send(res, 429, { error: 'slow_down', message: 'Too many league changes. Try again in a bit.' });
      }
      // The owner's numbers need the token; only a developer's own machine (HAGGLE_DEV) shows them without one.
      if (p === '/api/stats' && !statsToken && !dev) return send(res, 403, { error: 'forbidden', message: 'Stats are private.' });
      const out = await handleApi({ service, method: req.method, path: p, query: url.searchParams, body, visitorId, dev, statsToken, mayStartDaily: () => limit.daily(ip, ipDailyGamesPerDay) });
      return send(res, out.status, out.body);
    } catch (err) {
      if (err instanceof GameError) return send(res, 400, { error: err.code, message: err.message });
      console.error(err);
      return send(res, 500, { error: 'server', message: 'Something broke on our side.' });
    }
  };
}

async function chooseSeller() {
  const wanted = process.env.HAGGLE_SELLER;
  if (wanted === 'practice') return createMockSeller();
  if (wanted === 'compromised' && process.env.HAGGLE_DEV === '1') return createCompromisedSeller();
  const hasCredentials = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE);
  if (wanted === 'claude' || hasCredentials) {
    const { createClaudeSeller } = await import('./seller-claude.js');
    return createClaudeSeller();
  }
  return createMockSeller();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const port = Number(process.env.PORT || 8787);
  const store = createStore(process.env.HAGGLE_DATA_DIR || path.join(ROOT, 'data'));
  const seller = await chooseSeller();
  const handler = createApp({
    store,
    seller,
    dev: process.env.HAGGLE_DEV === '1',
    dailyCallCap: Number(process.env.HAGGLE_DAILY_CALL_CAP || 2000),
    publicUrl: process.env.HAGGLE_PUBLIC_URL || '',
    statsToken: process.env.HAGGLE_STATS_TOKEN || '',
    secureCookies: process.env.HAGGLE_SECURE_COOKIES === '1',
    launchDate: launchDateFrom(process.env.HAGGLE_LAUNCH_DATE),
  });
  http.createServer(handler).listen(port, () => {
    console.log(`Haggle on http://localhost:${port}  (seller: ${seller.name}${seller.model ? `, ${seller.model}` : ''})`);
  });
}
