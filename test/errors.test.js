// What a player meets when things go wrong on the server side: the seller
// label stays honest when Claude's budget runs out, limits don't shut a whole
// office out, the owner's stats stay private, and a crash answers in JSON.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createService } from '../src/service.js';
import { createMemoryStore } from '../src/memory-store.js';
import { createBudgetedSeller } from '../src/seller-budgeted.js';
import { createClaudeSeller } from '../src/seller-claude.js';
import { createWorkerApi, guarded } from '../src/worker-app.js';

const NOW = () => new Date('2026-12-15T17:00:00Z');

// A Claude seller whose every call is answered by this function.
function claudeThat(answer) {
  const client = { messages: { create: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer()) }], usage: { input_tokens: 1000, output_tokens: 100 } }) } };
  return createClaudeSeller({ model: 'claude-opus-5-5', client, maxTokens: 1024, serverFallback: false, maxRetries: 0 });
}

function serviceWith(budget, opts = {}) {
  const seller = createBudgetedSeller({ claude: claudeThat(() => ({ reply: 'I could move a little.', new_ask: 14400, accept_offer: 0 })), budget, now: NOW });
  return createService({ store: createMemoryStore(), seller, now: NOW, ...opts });
}

const granted = { reserve: async () => ({ ok: true }), settle: async () => ({}) };
const spent = { reserve: async () => ({ ok: false, reason: 'budget_spent' }), settle: async () => ({}) };

test('while Claude answers, the game says the seller is Claude', async () => {
  const service = serviceWith(granted);
  const { view } = service.startDaily('v1');
  assert.equal(view.seller, 'claude');
  const after = await service.act('v1', view.id, 'message', { text: 'The tires will need replacing soon.' });
  assert.equal(after.seller, 'claude');
});

test('once the budget is spent the stand-in answers, and the game says so, during play and on the result', async () => {
  const service = serviceWith(spent);
  const { view } = service.startDaily('v1');
  const after = await service.act('v1', view.id, 'message', { text: 'The tires will need replacing soon.' });
  assert.equal(after.seller, 'standin');
  const done = await service.act('v1', view.id, 'accept', {});
  assert.equal(done.seller, 'standin');
  // Reloading the page gives the same answer.
  assert.equal(service.getGame('v1', view.id).seller, 'standin');
  assert.equal(service.today('v1').game.seller, 'standin');
});

test('a game Claude started and the stand-in finished still says the stand-in took part', async () => {
  let ok = true;
  const service = serviceWith({ reserve: async () => (ok ? { ok: true } : { ok: false, reason: 'budget_spent' }), settle: async () => ({}) });
  const { view } = service.startDaily('v1');
  assert.equal((await service.act('v1', view.id, 'message', { text: 'The tires will need replacing soon.' })).seller, 'claude');
  ok = false;
  assert.equal((await service.act('v1', view.id, 'message', { text: 'There is a scratch on the rear bumper too.' })).seller, 'standin');
});

test('a message that is refused for being empty does not use up one of the day\'s seller calls', async () => {
  const service = serviceWith(granted, { dailyCallCap: 1 });
  const { view } = service.startDaily('v1');
  await assert.rejects(service.act('v1', view.id, 'message', { text: '   ' }), (e) => e.code === 'empty');
  await assert.rejects(service.act('v1', view.id, 'message', { text: 'x'.repeat(400) }), (e) => e.code === 'too_long');
  const after = await service.act('v1', view.id, 'message', { text: 'The tires will need replacing soon.' });
  assert.equal(after.turnsUsed, 1);
});

// ---- the Worker's /api handling ----

function workerApi(opts = {}) {
  const service = createService({ store: createMemoryStore(), seller: { name: 'practice', respond: async () => ({ reply: 'No.', new_ask: 14500, accept_offer: 0 }) }, now: NOW });
  return createWorkerApi({ service, now: NOW, ...opts });
}
const get = (api, path, headers = {}) => api(new Request(`https://haggle.test${path}`, { headers }));

test('the Worker never serves the owner\'s stats without a token', async () => {
  assert.equal((await get(workerApi(), '/api/stats')).status, 403);
  assert.equal((await get(workerApi({ statsToken: 'secret' }), '/api/stats')).status, 403);
  assert.equal((await get(workerApi({ statsToken: 'secret' }), '/api/stats?token=wrong')).status, 403);
  assert.equal((await get(workerApi({ statsToken: 'secret' }), '/api/stats?token=secret')).status, 200);
});

test('API answers are kept out of search indexes', async () => {
  assert.equal((await get(workerApi(), '/api/today')).headers.get('X-Robots-Tag'), 'noindex');
});

test('the per-address message limit leaves room for a shared network, and its words blame nobody', async () => {
  const api = workerApi();
  const cookie = (await get(api, '/api/today')).headers.get('Set-Cookie').split(';')[0];
  const send = () => api(new Request('https://haggle.test/api/game/00000000-0000-0000-0000-000000000000/message', { method: 'POST', body: '{"text":"hi"}', headers: { Cookie: cookie, 'CF-Connecting-IP': '203.0.113.9' } }));
  let res;
  for (let i = 0; i < 120; i += 1) res = await send();
  assert.notEqual(res.status, 429, '120 messages an hour from one address get through');
  for (let i = 0; i < 40; i += 1) res = await send();
  assert.equal(res.status, 429);
  const body = await res.json();
  assert.match(body.message, /network/i);
  assert.doesNotMatch(body.message, /take a breath/i);
});

test('if the game host throws, the player gets a JSON answer they can retry, not an error page', async () => {
  let calls = 0;
  const res = await guarded(async () => { calls += 1; throw new Error('Durable Object reset because its code was updated.'); }, { log() {} });
  assert.equal(calls, 2, 'it tries once more first');
  assert.equal(res.status, 503);
  assert.match(res.headers.get('Content-Type'), /json/);
  const body = await res.json();
  assert.equal(body.error, 'restarting');
  assert.doesNotMatch(body.message, /Durable Object/);
  // A second try that works is passed straight through.
  let n = 0;
  const ok = await guarded(async () => { n += 1; if (n === 1) throw new Error('reset'); return new Response('{"fine":true}', { status: 200 }); });
  assert.equal(ok.status, 200);
});

test('the Worker has no daily call cap of its own: the dollar budget is the cap, and past it the stand-in answers', () => {
  const src = fs.readFileSync('src/worker.js', 'utf8');
  assert.doesNotMatch(src, /100000, 2000\)/, 'the old default of 2,000 calls a day closed the market for everyone');
  assert.match(src, /guarded\(/);
});

test('a move is never retried by the Worker: one try, then the JSON answer', async () => {
  let calls = 0;
  const res = await guarded(async () => { calls += 1; throw new Error('reset'); }, { tries: 1, log() {} });
  assert.equal(calls, 1);
  assert.equal(res.status, 503);
});
