// Launch-ready pass, after the security and code reviews: limits that hold
// against a visitor who is trying to get round them.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addressKey, createLimiter } from '../src/rate-limit.js';
import { createWorkerApi } from '../src/worker-app.js';
import { createApp } from '../src/server.js';
import { createStore } from '../src/store.js';
import { createService } from '../src/service.js';
import { createMemoryStore } from '../src/memory-store.js';
import { createMockSeller } from '../src/seller-mock.js';
import { handleApi } from '../src/routes.js';
import { SCENARIOS } from '../src/scenarios.js';
import { createBudgetedSeller } from '../src/seller-budgeted.js';
import { createBudgetHandler } from '../src/budget-handler.js';
import { createClaudeSeller } from '../src/seller-claude.js';

const NOW = () => new Date('2026-12-15T15:00:00Z');

// A Claude seller whose model is a stub that counts its calls.
function countingClaudeFor() {
  const calls = [];
  const client = { messages: { create: async (params) => { calls.push(params); return { stop_reason: 'end_turn', usage: { input_tokens: 900, output_tokens: 80 }, content: [{ type: 'text', text: JSON.stringify({ reply: 'Fine.', new_ask: 100, accept_offer: 0 }) }] }; } } };
  return { seller: createClaudeSeller({ model: 'claude-opus-5-5', client, maxTokens: 1024, serverFallback: false, maxRetries: 0 }), calls };
}

test('an IPv6 address is counted as its /64: one home or phone, however many addresses it uses', () => {
  assert.equal(addressKey('203.0.113.7'), '203.0.113.7');
  assert.equal(addressKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), addressKey('2001:db8:1:2::1'));
  assert.equal(addressKey('2001:0DB8:0001:0002::1'), addressKey('2001:db8:1:2:ffff::'));
  assert.notEqual(addressKey('2001:db8:1:2::1'), addressKey('2001:db8:1:3::1'));
  assert.equal(addressKey('::ffff:203.0.113.7'), '203.0.113.7', 'an IPv4 address written the IPv6 way');
  assert.equal(addressKey('::1'), addressKey('0:0:0:0:0:0:0:1'));
  assert.equal(addressKey(''), 'unknown');
  assert.equal(addressKey(undefined), 'unknown');
});

test('the limiter counts per address over the last hour and forgets addresses that went quiet', () => {
  let t = 0;
  const allowed = createLimiter({ now: () => t });
  assert.equal(allowed('2001:db8::1', 2), true);
  assert.equal(allowed('2001:db8::2', 2), true, 'same /64');
  assert.equal(allowed('2001:db8::3', 2), false);
  assert.equal(allowed('198.51.100.1', 2), true);
  t = 3600_001;
  assert.equal(allowed('2001:db8::4', 2), true, 'an hour later the count starts again');
  for (let i = 0; i < 500; i += 1) allowed(`10.0.${Math.floor(i / 250)}.${i % 250}`, 2);
  assert.equal(allowed.size(), 501);
  t += 2 * 3600_000;
  allowed('192.0.2.1', 2);
  assert.equal(allowed.size(), 1, 'addresses with nothing in the last hour are dropped');
});

function workerApi(opts = {}) {
  const service = createService({ store: createMemoryStore(), seller: createMockSeller(), now: NOW });
  return createWorkerApi({ service, now: NOW, ...opts });
}

test('the Worker limits by /64, so fresh IPv6 addresses do not get round the message limit', async () => {
  const api = workerApi({ ipMessagesPerHour: 2 });
  const post = (ip) => api(new Request('https://haggle.test/api/game/nope/message', { method: 'POST', body: '{"text":"hi"}', headers: { 'CF-Connecting-IP': ip } }));
  assert.notEqual((await post('2001:db8:9:9::1')).status, 429);
  assert.notEqual((await post('2001:db8:9:9::2')).status, 429);
  const third = await post('2001:db8:9:9::3');
  assert.equal(third.status, 429);
  assert.match((await third.json()).message, /^Too many messages have come from your network in the last hour\./);
});

test('the Worker stops reading a request body at 4 KB instead of taking it all in first', async () => {
  const api = workerApi();
  const declared = await api(new Request('https://haggle.test/api/game', { method: 'POST', body: 'x'.repeat(5000) }));
  assert.equal(declared.status, 400);
  assert.equal((await declared.json()).error, 'too_big');

  // A body with no declared length that never ends: the read has to stop by itself.
  let pulls = 0;
  const endless = new ReadableStream({ pull(c) { pulls += 1; c.enqueue(new Uint8Array(1024).fill(120)); } });
  const res = await api(new Request('https://haggle.test/api/game', { method: 'POST', body: endless, duplex: 'half' }));
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'too_big');
  assert.ok(pulls < 20, `read ${pulls} KB of an endless body`);
});

test('a share is counted once per game, however many times the button is pressed', async () => {
  const store = createMemoryStore();
  const service = createService({ store, seller: createMockSeller(), now: NOW });
  const game = (await handleApi({ service, method: 'POST', path: '/api/game', body: {}, visitorId: 'v' })).body;
  await service.act('v', game.id, 'walk');
  for (let i = 0; i < 5; i += 1) assert.deepEqual(await service.act('v', game.id, 'share'), { ok: true });
  assert.equal(store.events().filter((e) => e.type === 'share').length, 1);
});

// ---- the Node server ----
let server;
let base;
let dir;
const servers = [];
async function listen(opts) {
  const s = http.createServer(createApp({ store: createStore(fs.mkdtempSync(path.join(dir, 's-'))), seller: createMockSeller(), now: NOW, ...opts }));
  await new Promise((r) => s.listen(0, r));
  servers.push(s);
  return `http://127.0.0.1:${s.address().port}`;
}
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haggle-hard-'));
  base = await listen({});
});
after(() => {
  for (const s of servers) s.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the Node server keeps the owner\'s stats private too: a token, or dev mode', async () => {
  assert.equal((await fetch(`${base}/api/stats`)).status, 403);
  const withToken = await listen({ statsToken: 'secret' });
  assert.equal((await fetch(`${withToken}/api/stats`)).status, 403);
  assert.equal((await fetch(`${withToken}/api/stats?token=secret`)).status, 200);
  const dev = await listen({ dev: true });
  assert.equal((await fetch(`${dev}/api/stats`)).status, 200, 'open on a developer\'s own machine');
});

test('the Node server answers HEAD for its pages, and uses the same message limit and words as the Worker', async () => {
  const head = await fetch(`${base}/`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.match(head.headers.get('content-type'), /^text\/html/);
  assert.equal(await head.text(), '');
  assert.equal((await fetch(`${base}/privacy`, { method: 'HEAD' })).status, 200);

  const src = fs.readFileSync('src/server.js', 'utf8') + fs.readFileSync('src/worker-app.js', 'utf8');
  assert.equal(src.match(/ipMessagesPerHour = 150/g)?.length, 2);
  const tight = await listen({ ipMessagesPerHour: 1 });
  const post = () => fetch(`${tight}/api/game/nope/message`, { method: 'POST', body: '{"text":"hi"}', headers: { 'content-type': 'application/json' } });
  await post();
  const second = await post();
  assert.equal(second.status, 429);
  assert.match((await second.json()).message, /^Too many messages have come from your network in the last hour\./);
});

test('an empty setting is no setting: a blank call cap does not close the market', () => {
  const src = fs.readFileSync('src/worker.js', 'utf8');
  const clampInt = new Function(`${src.match(/const clampInt = [\s\S]*?\n};/)[0]}; return clampInt;`)();
  assert.equal(clampInt('', 0, 1000000, Infinity), Infinity);
  assert.equal(clampInt(undefined, 0, 10, 7), 7);
  assert.equal(clampInt('5', 0, 10, 7), 5);
  assert.equal(clampInt('99', 0, 10, 7), 10);
});

// ---- one game a day, and clearing the cookie is not a way round it for ever ----

test('the Worker gives one network a set number of new daily games a day; coming back to your own game always works', async () => {
  let clock = new Date('2026-12-16T03:30:00Z'); // 10:30pm Eastern on the 15th
  const service = createService({ store: createMemoryStore(), seller: createMockSeller(), now: () => clock });
  const api = createWorkerApi({ service, now: () => clock, ipDailyGamesPerDay: 2 });
  const start = (ip, cookie) => api(new Request('https://haggle.test/api/game', { method: 'POST', body: '{}', headers: { 'CF-Connecting-IP': ip, ...(cookie ? { Cookie: cookie } : {}) } }));
  const cookieOf = (res) => res.headers.get('Set-Cookie').split(';')[0];
  const first = await start('2001:db8:7:7::1');
  assert.equal(first.status, 201);
  const mine = cookieOf(first);
  const todayItem = (await first.json()).scenario.id;
  const other = SCENARIOS.find((x) => x.id !== todayItem).id;
  const practice = await api(new Request('https://haggle.test/api/practice', { method: 'POST', body: JSON.stringify({ scenarioId: other }), headers: { 'CF-Connecting-IP': '2001:db8:7:7::1', Cookie: mine } }));
  assert.equal(practice.status, 201, 'a practice game starts');
  assert.equal((await start('2001:db8:7:7::2')).status, 201, 'a second player in the same /64: practice was not counted');
  const third = await start('2001:db8:7:7::3');
  assert.equal(third.status, 429);
  const said = await third.json();
  assert.equal(said.error, 'too_many_today');
  assert.match(said.message, /^Too many new games have started from your network today\./);
  assert.equal((await start('2001:db8:7:7::9', mine)).status, 200, 'the first player still gets their own game back');
  assert.equal((await start('198.51.100.9')).status, 201, 'another network is not affected');
  clock = new Date('2026-12-16T05:30:00Z'); // half past midnight Eastern: a new item, and a new count
  assert.equal((await start('2001:db8:7:7::4')).status, 201, 'the count starts again with the new day\'s item');
});

test('the Node server has the same daily limit on new games', async () => {
  const at = await listen({ ipDailyGamesPerDay: 1 });
  const first = await fetch(`${at}/api/game`, { method: 'POST', body: '{}' });
  assert.equal(first.status, 201);
  const second = await fetch(`${at}/api/game`, { method: 'POST', body: '{}' });
  assert.equal(second.status, 429);
  assert.equal((await second.json()).error, 'too_many_today');
  const back = await fetch(`${at}/api/game`, { method: 'POST', body: '{}', headers: { Cookie: first.headers.get('set-cookie').split(';')[0] } });
  assert.equal(back.status, 200);
});

test('a hit can be given back to the limiter', () => {
  const allowed = createLimiter({ now: () => 0 });
  assert.equal(allowed('203.0.113.7', 1), true);
  assert.equal(allowed('203.0.113.7', 1), false);
  allowed.undo('203.0.113.7');
  assert.equal(allowed('203.0.113.7', 1), true);
  allowed.undo('198.51.100.9'); // nothing to give back: no error
});

test('the Worker hands the seller a per-network AI allowance that lasts a day and is counted by /64', async () => {
  let clock = new Date('2026-12-15T15:00:00Z');
  const seen = [];
  const mock = createMockSeller();
  // A seller that uses the allowance the way the budgeted Claude seller does.
  const seller = { name: 'mock', respond: async (ctx) => { seen.push(Boolean(ctx.network.takeAi())); return mock.respond(ctx); } };
  const service = createService({ store: createMemoryStore(), seller, now: () => clock });
  const api = createWorkerApi({ service, now: () => clock, ipAiRepliesPerDay: 2 });
  const call = (path, ip, cookie, body = {}) => api(new Request(`https://haggle.test${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'CF-Connecting-IP': ip, ...(cookie ? { Cookie: cookie } : {}) } }));
  const play = async (ip, n) => {
    const started = await call('/api/game', ip);
    const cookie = started.headers.get('Set-Cookie').split(';')[0];
    const { id } = await started.json();
    for (let i = 0; i < n; i += 1) await call(`/api/game/${id}/message`, ip, cookie, { text: `Could you do a bit better? I can pay cash today, try ${i}.` });
  };
  await play('2001:db8:5:5::1', 2);
  await play('2001:db8:5:5::2', 1); // a fresh cookie and a fresh address in the same /64
  assert.deepEqual(seen, [true, true, false]);
  await play('198.51.100.9', 1);
  assert.equal(seen.at(-1), true, 'another network has its own allowance');
  clock = new Date('2026-12-16T15:00:01Z');
  await play('2001:db8:5:5::3', 1);
  assert.equal(seen.at(-1), true, 'a day later the allowance is back');
});

test('messages sent at the same moment from one network cannot overshoot its AI allowance', async () => {
  const { seller: claude, calls } = countingClaudeFor();
  const h = createBudgetHandler({ perVisitorCalls: 10 });
  const slowBudget = { reserve: async (b) => { await new Promise((r) => setTimeout(r, 5)); return h(new Request('https://budget/reserve', { method: 'POST', body: JSON.stringify(b) })).then((r) => r.json()); }, settle: async () => {} };
  const service = createService({ store: createMemoryStore(), seller: createBudgetedSeller({ claude, budget: slowBudget, now: NOW }), now: NOW });
  const api = createWorkerApi({ service, now: NOW, ipAiRepliesPerDay: 3, ipDailyGamesPerDay: 50 });
  const call = (path, cookie, body = {}) => api(new Request(`https://haggle.test${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'CF-Connecting-IP': '203.0.113.7', ...(cookie ? { Cookie: cookie } : {}) } }));
  const games = [];
  for (let i = 0; i < 12; i += 1) {
    const started = await call('/api/game');
    games.push({ cookie: started.headers.get('Set-Cookie').split(';')[0], id: (await started.json()).id });
  }
  const replies = await Promise.all(games.map((g) => call(`/api/game/${g.id}/message`, g.cookie, { text: 'Could you do a bit better? I can pay cash today.' }).then((r) => r.json())));
  assert.equal(calls.length, 3, 'twelve players at once, three AI replies');
  assert.equal(replies.filter((v) => v.seller === 'standin').length, 9, 'the rest got the stand-in, and their games say so');
});

// ---- the day's counts survive the host's memory being dropped, under a hash ----

test('day counts: kept under a salted hash, loaded again after a restart, cleared by the next day', async () => {
  const { createDayLimiter } = await import('../src/rate-limit.js');
  const { dayCountsFor } = await import('../src/day-counts.js');
  const disk = new Map(); // a stand-in for Durable Object storage
  const storage = {
    async list({ prefix }) { return new Map([...disk].filter(([k]) => k.startsWith(prefix)).sort()); },
    async put(k, v) { disk.set(k, v); },
    async delete(keys) { for (const k of keys) disk.delete(k); },
  };
  let day = '2026-12-20';
  const boot = async () => createDayLimiter({ day: () => day, ...(await dayCountsFor(storage, 'daily')) });
  let limiter = await boot();
  assert.ok(limiter('203.0.113.7', 2) && limiter('203.0.113.7', 2));
  assert.equal(limiter('203.0.113.7', 2), false, 'the third is refused');
  await new Promise((r) => setTimeout(r, 5));
  assert.ok(![...disk.keys()].some((k) => k.includes('203.0.113.7')), 'no address is stored');
  assert.ok(![...disk.values()].some((v) => JSON.stringify(v).includes('203.0.113.7')), 'nor in a value');

  limiter = await boot(); // the host was dropped from memory and started again
  assert.equal(limiter('203.0.113.7', 2), false, 'the count came back');
  assert.ok(limiter('198.51.100.9', 2), 'another network is untouched');

  day = '2026-12-21';
  assert.ok(limiter('203.0.113.7', 2), 'a new day starts again');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal([...disk.keys()].filter((k) => k.includes(':c:')).length, 1, 'yesterday\'s counts are gone');
  limiter = await boot();
  assert.ok(limiter('203.0.113.7', 1) === false, 'today\'s count is the one that came back');
});
