// Launch-ready pass: what a visitor, a link preview and a search engine get
// from the site besides the game itself: the page's head, the privacy page,
// robots.txt, a 404 page, the icons, and share links that are well formed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createApp } from '../src/server.js';
import { createStore } from '../src/store.js';
import { createService } from '../src/service.js';
import { createMemoryStore } from '../src/memory-store.js';
import { createMockSeller } from '../src/seller-mock.js';
import { handleApi } from '../src/routes.js';

const page = fs.readFileSync('public/index.html', 'utf8');
const SITE = 'https://haggle.samsingh.net';

// Width and height from a PNG file's header.
function pngSize(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.subarray(1, 4).toString(), 'PNG', `${file} is a PNG`);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

test('a pasted link gets a preview: title, description, image and address, all absolute', () => {
  const meta = (key) => page.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`))?.[1];
  assert.equal(meta('og:title'), 'Haggle: the daily haggling game');
  assert.equal(meta('og:type'), 'website');
  assert.equal(meta('og:url'), `${SITE}/`);
  assert.equal(meta('og:image'), `${SITE}/og.png`);
  assert.equal(meta('og:image:width'), '1200');
  assert.equal(meta('og:image:height'), '630');
  assert.ok(meta('og:image:alt'));
  assert.equal(meta('twitter:card'), 'summary_large_image');
  assert.ok(meta('og:description').length <= 160);
  assert.match(page, new RegExp(`<link rel="canonical" href="${SITE}/">`));
  assert.deepEqual(pngSize('public/og.png'), [1200, 630]);
  assert.ok(fs.statSync('public/og.png').size < 300 * 1024, 'small enough for a chat app to fetch');
});

test('the description promises only what every visitor gets: the seller is not always an AI', () => {
  const d = page.match(/<meta name="description" content="([^"]*)"/)[1];
  assert.doesNotMatch(d, /\bAI\b/);
  assert.match(d, /five messages/i);
  assert.ok(d.length >= 70 && d.length <= 160, `${d.length} characters`);
});

test('home-screen icons and a manifest', () => {
  assert.match(page, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/);
  assert.match(page, /<link rel="manifest" href="\/site\.webmanifest">/);
  assert.deepEqual(pngSize('public/apple-touch-icon.png'), [180, 180]);
  const m = JSON.parse(fs.readFileSync('public/site.webmanifest', 'utf8'));
  assert.equal(m.name, 'Haggle');
  assert.equal(m.start_url, '/');
  assert.equal(m.display, 'standalone');
  assert.equal(m.background_color, '#e4f1ef');
  for (const icon of m.icons) {
    const n = Number(icon.sizes.split('x')[0]);
    assert.deepEqual(pngSize(path.join('public', icon.src)), [n, n]);
  }
  assert.deepEqual(m.icons.map((i) => i.sizes), ['192x192', '512x512']);
});

test('with scripts off the page says so', () => {
  assert.match(page, /<noscript>[\s\S]*JavaScript[\s\S]*<\/noscript>/);
});

test('robots.txt keeps crawlers off the API, and the stats page asks not to be listed', () => {
  const robots = fs.readFileSync('public/robots.txt', 'utf8');
  assert.match(robots, /^User-agent: \*$/m);
  assert.match(robots, /^Disallow: \/api\/$/m);
  assert.doesNotMatch(robots, /Disallow: \/stats/, 'a blocked page cannot show its noindex');
  assert.match(fs.readFileSync('public/stats.html', 'utf8'), /<meta name="robots" content="noindex">/);
});

test('the privacy page says what the code does: one cookie, saved messages, the AI company, and no trackers', () => {
  const html = fs.readFileSync('public/privacy.html', 'utf8');
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(text, /one cookie/i);
  assert.match(text, /400 days/);
  assert.match(text, /messages you type/i);
  assert.match(text, /Anthropic/);
  assert.match(text, /no ads/i);
  assert.match(text, /no accounts?/i);
  // What the reviews found missing: the page has to say these too.
  assert.match(text, /third-party/i, 'the owner does count plays, so "no analytics" alone would be untrue');
  assert.match(text, /seller's replies/i, 'the whole conversation goes to the model, not only the player\'s side');
  assert.match(text, /how you played earlier/i);
  assert.match(text, /Cloudflare/);
  assert.match(text, /owner can read/i);
  assert.match(text, /clearing your cookie does not delete/i);
  assert.match(html, /<link rel="canonical" href="https:\/\/haggle\.samsingh\.net\/privacy">/);
  assert.doesNotMatch(html, /—/, 'no em dashes');
  assert.match(html, /<a [^>]*href="\/"/);
  assert.match(html, /<html lang="en">/);
  // The numbers on the page are the code's own.
  assert.match(fs.readFileSync('src/server.js', 'utf8') + fs.readFileSync('src/worker-app.js', 'utf8'), /34560000/, 'the cookie lasts 400 days');
  assert.match(fs.readFileSync('src/engine.js', 'utf8') + fs.readFileSync('public/index.html', 'utf8'), /maxlength="280"/);
  assert.match(page, /<a href="\/privacy">Privacy<\/a>/, 'linked from the game');
});

test('the demo build leaves out everything that points at the site', () => {
  execFileSync(process.execPath, ['scripts/build-demo.js']);
  const demo = fs.readFileSync('demo/haggle-demo.html', 'utf8');
  for (const gone of ['og:image', 'rel="canonical"', 'site.webmanifest', 'apple-touch-icon', 'href="/privacy"', SITE]) assert.ok(!demo.includes(gone), `${gone} is still in the demo`);
});

test('share links are well formed whether or not the site address ends in a slash', async () => {
  for (const publicUrl of ['https://haggle.example', 'https://haggle.example/']) {
    const service = createService({ store: createMemoryStore(), seller: createMockSeller(), now: () => new Date('2026-12-15T15:00:00Z'), publicUrl });
    const game = (await handleApi({ service, method: 'POST', path: '/api/game', query: new URLSearchParams(), body: {}, visitorId: 'v' })).body;
    const done = await service.act('v', game.id, 'walk');
    assert.match(done.result.share, /\nBeat my score: https:\/\/haggle\.example\/\?challenge=[A-Z2-9]+$/, publicUrl);
  }
});

// ---- the Node server ----
let server;
let base;
let dir;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haggle-public-'));
  server = http.createServer(createApp({ store: createStore(dir), seller: createMockSeller() }));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the Node server serves the new files with the right types', async () => {
  for (const [p, type] of [['/privacy', 'text/html'], ['/robots.txt', 'text/plain'], ['/og.png', 'image/png'], ['/apple-touch-icon.png', 'image/png'], ['/icon-192.png', 'image/png'], ['/icon-512.png', 'image/png'], ['/site.webmanifest', 'application/manifest+json']]) {
    const res = await fetch(base + p);
    assert.equal(res.status, 200, p);
    assert.ok(res.headers.get('content-type').startsWith(type), `${p}: ${res.headers.get('content-type')}`);
    await res.arrayBuffer();
  }
});

test('the side pages keep the Night mode and High contrast chosen in the game', async () => {
  for (const file of ['privacy.html', '404.html', 'stats.html']) assert.match(fs.readFileSync(`public/${file}`, 'utf8'), /<script src="\/theme\.js"><\/script>/, file);
  const res = await fetch(`${base}/theme.js`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/javascript/);
  const js = await res.text();
  // Run it against a fake page.
  const run = (saved, more = false) => {
    const attrs = {};
    new Function('localStorage', 'document', 'matchMedia', js)({ getItem: (k) => saved[k] ?? null }, { documentElement: { setAttribute: (k, v) => { attrs[k] = v; } } }, () => ({ matches: more }));
    return attrs;
  };
  assert.deepEqual(run({ 'haggle:theme': 'night', 'haggle:contrast': 'on' }), { 'data-theme': 'night', 'data-contrast': 'high' });
  assert.deepEqual(run({ 'haggle:theme': 'day', 'haggle:contrast': 'off' }, true), { 'data-theme': 'day' });
  assert.deepEqual(run({}), {}, 'nothing saved: the stylesheet follows the device');
  assert.deepEqual(run({}, true), { 'data-contrast': 'high' });
});

test('a wrong address gets a page with a way back, not raw JSON; the API still answers in JSON', async () => {
  const res = await fetch(`${base}/nope`);
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type'), /^text\/html/);
  const html = await res.text();
  assert.match(html, /<a [^>]*href="\/"/);
  assert.match(html, /<meta name="robots" content="noindex">/);
  const api = await fetch(`${base}/api/nope`);
  assert.equal(api.status, 404);
  assert.match(api.headers.get('content-type'), /^application\/json/);
  await api.text();
});

test('the Worker lets Cloudflare serve /stats and unknown pages itself', () => {
  const worker = fs.readFileSync('src/worker.js', 'utf8');
  assert.doesNotMatch(worker, /stats\.html/, 'asking the assets for /stats.html gets a redirect back to /stats: a loop');
  const config = fs.readFileSync('wrangler.jsonc', 'utf8');
  assert.match(config, /"not_found_handling": "404-page"/);
  assert.ok(fs.existsSync('public/404.html'));
});
