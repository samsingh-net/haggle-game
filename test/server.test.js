import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.js';
import { createStore } from '../src/store.js';
import { createMockSeller } from '../src/seller-mock.js';
import { puzzleFor } from '../src/daily.js';

let server;
let base;
let dir;
let clock = new Date('2026-12-15T15:00:00Z');

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haggle-test-'));
  const handler = createApp({ store: createStore(dir), seller: createMockSeller(), now: () => clock, ipMessagesPerHour: 12, statsToken: 'owner' });
  server = http.createServer(handler);
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function client() {
  let cookie = '';
  return async (method, p, body) => {
    const res = await fetch(base + p, {
      method,
      headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, json, text, headers: res.headers };
  };
}

test('serves the page with strict security headers', async () => {
  const c = client();
  const r = await c('GET', '/');
  assert.equal(r.status, 200);
  assert.match(r.text, /<title>Haggle/);
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
});

test('serves the art with the page, and the page loads it before the app', async () => {
  const c = client();
  const page = (await c('GET', '/')).text;
  assert.ok(page.indexOf('/art-ui.js') > 0 && page.indexOf('/art-ui.js') < page.indexOf('/app.js'), 'art-ui is listening before the app draws');
  assert.match(page, /href="\/art\.css"/);
  for (const [p, type, must] of [['/art.js', 'text/javascript', 'export function artPortrait'], ['/art-ui.js', 'text/javascript', "from './art.js'"], ['/art.css', 'text/css', '--art-ink']]) {
    const r = await c('GET', p);
    assert.equal(r.status, 200, p);
    assert.match(r.headers.get('content-type'), new RegExp(type), p);
    assert.ok(r.text.includes(must), p);
  }
  // Art travels with the scenario view: the seller's look, never a price.
  const today = (await c('GET', '/api/today')).json;
  assert.equal(typeof today.scenario.look, 'object');
  assert.ok(today.scenario.look && 'hair' in today.scenario.look);
});

test('a full game: floor hidden until the end, one game per day, result and stats', async () => {
  const c = client();
  const puzzle = puzzleFor('2026-12-15');
  const today = await c('GET', '/api/today');
  assert.equal(today.json.number, 1);
  assert.equal(today.json.scenario.id, puzzle.scenario.id);
  // This player's prices: the item's, moved together by a few steps (variation.js).
  const shift = today.json.scenario.list - puzzle.scenario.list;
  assert.ok(!today.text.includes(String(puzzle.scenario.floor + shift)));

  const start = await c('POST', '/api/game', {});
  assert.equal(start.status, 201);
  const id = start.json.id;
  const again = await c('POST', '/api/game', {});
  assert.equal(again.json.id, id, 'same game when you come back the same day');

  const msg = await c('POST', `/api/game/${id}/message`, { text: `The ${puzzle.scenario.flaws[0]} worries me. Cash today?` });
  assert.equal(msg.status, 200);
  assert.ok(msg.json.ask < puzzle.scenario.list + shift);
  assert.equal(msg.json.result, null);
  assert.ok(!msg.text.includes(`"floor"`));

  const deal = await c('POST', `/api/game/${id}/accept`, {});
  assert.equal(deal.json.status, 'deal');
  assert.equal(deal.json.result.floor, puzzle.scenario.floor + shift);
  assert.match(deal.json.result.share, /^Haggle #1 /);
  assert.equal(deal.json.streak, 1);

  const late = await c('POST', `/api/game/${id}/message`, { text: 'one more' });
  assert.equal(late.status, 400);

  const share = await c('POST', `/api/game/${id}/share`, {});
  assert.equal(share.status, 200);

  const stats = await c('GET', '/api/stats?token=owner');
  assert.equal(stats.json.players >= 1, true);
  assert.equal(stats.json.perDay[0].day, '2026-12-15');
});

test('a second player sees a percentile, and nobody can touch another player\'s game', async () => {
  const a = client();
  const b = client();
  const ga = (await a('POST', '/api/game', {})).json;
  const done = await a('POST', `/api/game/${ga.id}/walk`, {});
  assert.equal(done.json.result.score, 0);
  assert.equal(typeof done.json.result.percentile, 'number');
  const stolen = await b('POST', `/api/game/${ga.id}/message`, { text: 'hi' });
  assert.equal(stolen.status, 404);
});

test('bad input is refused politely', async () => {
  const c = client();
  const g = (await c('POST', '/api/game', {})).json;
  assert.equal((await c('POST', `/api/game/${g.id}/message`, { text: 'x'.repeat(281) })).status, 400);
  assert.equal((await c('POST', `/api/game/${g.id}/message`, { text: 'y'.repeat(5000) })).status, 400);
  assert.equal((await c('POST', '/api/game/not-a-game/message', { text: 'hi' })).status, 404);
});

test('too many messages from one address are slowed down', async () => {
  let saw429 = false;
  for (let i = 0; i < 6 && !saw429; i += 1) {
    const c = client();
    const g = (await c('POST', '/api/game', {})).json;
    for (let t = 0; t < 5; t += 1) {
      const r = await c('POST', `/api/game/${g.id}/message`, { text: 'any lower?' });
      if (r.status === 429) { saw429 = true; break; }
    }
  }
  assert.ok(saw429);
});

test('the next day brings a new item and keeps the streak going', async () => {
  const c = client();
  const g1 = (await c('POST', '/api/game', {})).json;
  await c('POST', `/api/game/${g1.id}/accept`, {});
  clock = new Date('2026-12-16T15:00:00Z');
  const t2 = await c('GET', '/api/today');
  assert.equal(t2.json.number, 2);
  assert.equal(t2.json.game, null);
  const g2 = (await c('POST', '/api/game', {})).json;
  const end = await c('POST', `/api/game/${g2.id}/accept`, {});
  assert.equal(end.json.streak, 2);
});

test('the routes work over HTTP: practice, record and items (no hint since H5, no archive or global board since H11)', async () => {
  const c = client();
  const p = await c('POST', '/api/practice', { scenarioId: 'kayak', difficulty: 'easy' });
  assert.equal(p.status, 201);
  assert.equal(p.json.mode, 'practice');
  assert.equal((await c('POST', `/api/game/${p.json.id}/hint`, {})).status, 404);
  assert.equal((await c('GET', '/api/me')).status, 200);
  assert.ok(Array.isArray((await c('GET', '/api/items')).json.items));
  assert.equal((await c('GET', '/api/archive')).status, 404);
  assert.equal((await c('GET', '/api/leaderboard')).status, 404);
  assert.equal((await c('POST', '/api/practice', '[1,2]')).status, 400, 'a body that is not an object is refused');
  assert.equal((await c('GET', '/api/nothing')).status, 404);
});

test('journal and leagues over HTTP: status codes, cookies as identity, nothing hidden in the journal', async () => {
  const a = client();
  const b = client();
  const journal = await a('GET', '/api/journal');
  assert.equal(journal.status, 200);
  assert.equal(journal.json.neighbours.length, 24);
  assert.ok(!journal.text.includes('"floor"') && !journal.text.includes('"cues"') && !journal.text.includes('"reveal"'));

  const made = await a('POST', '/api/league', { name: 'Over the wire' });
  assert.equal(made.status, 201);
  const { code } = made.json;
  assert.equal((await b('POST', '/api/league/join', { code })).status, 200);
  assert.equal((await a('GET', '/api/leagues')).json.leagues[0].members, 2);
  assert.equal((await b('GET', `/api/leaderboard?league=${code}`)).status, 200);
  assert.equal((await client()('GET', `/api/leaderboard?league=${code}`)).status, 404, 'a stranger with the code still has to join');
  assert.equal((await a('POST', '/api/league', { name: '' })).status, 400);
  assert.equal((await a('POST', '/api/league', '"just a string"')).status, 400, 'a body that is not an object has no name');
  assert.equal((await a('POST', '/api/league/join', { code: 'nope' })).status, 400);
  assert.equal((await a('POST', '/api/league/join', { code: 'ZZZZZZ' })).status, 404);
  assert.equal((await b('POST', '/api/league/leave', { code })).status, 200);
  assert.equal((await b('POST', '/api/league/leave', { code })).status, 404);
});

test('league changes from one address are slowed down, without touching games or reads', async () => {
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'haggle-test-'));
  const srv = http.createServer(createApp({ store: createStore(dir2), seller: createMockSeller(), now: () => clock, ipLeagueChangesPerHour: 4 }));
  await new Promise((r) => srv.listen(0, r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  const post = (p, body) => fetch(url + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const statuses = [];
    // Fresh cookies every time: the limit is on the address, so new visitors don't get around it.
    for (let i = 0; i < 3; i += 1) statuses.push((await post('/api/league', { name: `L${i}` })).status);
    statuses.push((await post('/api/league/join', { code: 'ZZZZZZ' })).status); // a guess at a code counts too
    statuses.push((await post('/api/league', { name: 'one too many' })).status);
    statuses.push((await post('/api/league/leave', { code: 'ZZZZZZ' })).status);
    assert.deepEqual(statuses, [201, 201, 201, 404, 429, 429]);
    assert.equal((await fetch(`${url}/api/leagues`)).status, 200, 'reading is not limited');
    assert.equal((await post('/api/game', {})).status, 201, 'and games have their own budget');
  } finally {
    srv.close();
    fs.rmSync(dir2, { recursive: true, force: true });
  }
});

test('the display font is served as a font, byte for byte', async () => {
  const res = await fetch(base + '/fonts/baloo-2-800.woff2');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'font/woff2');
  const got = Buffer.from(await res.arrayBuffer());
  const want = fs.readFileSync(new URL('../public/fonts/baloo-2-800.woff2', import.meta.url));
  assert.ok(got.equals(want));
});
