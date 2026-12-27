// The daily AI spend cap: it holds under parallel requests, it can't be raised
// above $1, and no path calls the model without a granted reservation.

import test from 'node:test';
import assert from 'node:assert/strict';
import { reserve, settle, emptyDay, worstCaseMicros, actualMicros, utf8Bytes } from '../src/budget.js';
import { createBudgetHandler, HARD_MAX_MICROS } from '../src/budget-handler.js';
import { createBudgetedSeller, durableBudget } from '../src/seller-budgeted.js';
import { createClaudeSeller } from '../src/seller-claude.js';
import { createGame, sellerContext } from '../src/engine.js';
import { SCENARIOS } from '../src/scenarios.js';
import { etDate } from '../src/daily.js';

const DAY = '2026-12-15';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The handler as the Durable Object runs it, reached through a stub like env.AI_BUDGET.get(...).
function fakeStub(handler) {
  return { fetch: (url, init) => handler(new Request(url, init)) };
}

test('reserve books the worst case and refuses once the cap is spent', () => {
  const s = emptyDay(DAY);
  const args = { day: DAY, visitorId: 'a', micros: 400, capMicros: 1000, perVisitorCalls: 99 };
  assert.equal(reserve(s, args).ok, true);
  assert.equal(reserve(s, args).ok, true);
  assert.deepEqual(reserve(s, args), { ok: false, reason: 'budget_spent' });
  assert.equal(s.spentMicros, 800);
});

test('a visitor is limited per day', () => {
  const s = emptyDay(DAY);
  const args = { day: DAY, visitorId: 'v', micros: 1, capMicros: 1000, perVisitorCalls: 2 };
  reserve(s, args);
  reserve(s, args);
  assert.deepEqual(reserve(s, args), { ok: false, reason: 'visitor_limit' });
  assert.equal(reserve(s, { ...args, visitorId: 'w' }).ok, true);
});

test('settle swaps the reservation for the real cost, and an overrun still counts', () => {
  const s = emptyDay(DAY);
  reserve(s, { day: DAY, visitorId: 'a', micros: 500, capMicros: 1000, perVisitorCalls: 9 });
  settle(s, { reservedMicros: 500, actual: 100 });
  assert.equal(s.spentMicros, 100);
  reserve(s, { day: DAY, visitorId: 'a', micros: 500, capMicros: 1000, perVisitorCalls: 9 });
  settle(s, { reservedMicros: 500, actual: 950 });
  assert.equal(s.spentMicros, 1050);
  assert.equal(reserve(s, { day: DAY, visitorId: 'b', micros: 1, capMicros: 1000, perVisitorCalls: 9 }).ok, false);
});

test('a new day starts with an empty budget once yesterday\'s calls have settled', () => {
  const s = emptyDay(DAY);
  reserve(s, { day: DAY, visitorId: 'a', micros: 1000, capMicros: 1000, perVisitorCalls: 9 });
  settle(s, { reservedMicros: 1000, actual: 1000 });
  assert.equal(reserve(s, { day: '2026-12-16', visitorId: 'a', micros: 1000, capMicros: 1000, perVisitorCalls: 9 }).ok, true);
});

test('the cap can be lowered by a setting but never raised above $1', async () => {
  const h = createBudgetHandler({ capMicros: 5_000_000 });
  const st = await (await h(new Request('https://budget/status'))).json();
  assert.equal(st.capMicros, HARD_MAX_MICROS);
  const bad = createBudgetHandler({ capMicros: Number('not a number') });
  assert.equal((await (await bad(new Request('https://budget/status'))).json()).capMicros, 0);
});

test('500 parallel reservations against the Durable Object handler: exactly what fits is granted', async () => {
  const h = createBudgetHandler({ capMicros: 1000, perVisitorCalls: 99 });
  const budget = durableBudget(fakeStub(h));
  const results = await Promise.all(Array.from({ length: 500 }, (_, i) => budget.reserve({ day: DAY, visitorId: `v${i}`, micros: 300 })));
  assert.equal(results.filter((r) => r.ok).length, 3);
  const st = await (await h(new Request('https://budget/status'))).json();
  assert.equal(st.spentMicros, 900);
  assert.equal(st.refused, 497);
});

test('worst case covers the prompt bytes, framing and max_tokens; real cost uses usage', () => {
  assert.equal(worstCaseMicros({ model: 'claude-opus-5-5', promptBytes: 1000, maxTokens: 1000 }), (1000 + 3000) * 4 + 1000 * 20);
  assert.equal(actualMicros('claude-opus-5-5', { input_tokens: 1000, output_tokens: 100 }), 1000 * 4 + 100 * 20);
  assert.throws(() => worstCaseMicros({ model: 'unknown-model', promptBytes: 1, maxTokens: 1 }));
  assert.equal(utf8Bytes('é'), 2);
});

function gameCtx(visitorId) {
  const scenario = SCENARIOS[0];
  const game = createGame({ scenario, day: DAY, number: 1, visitorId, sellerName: 'claude' });
  return sellerContext({ ...game, turnsUsed: 1 }, scenario, 'Would you take a bit less?', []);
}

// A Claude seller whose API client is fake: it counts calls and answers after a random delay.
function countingClaude({ usage = { input_tokens: 900, output_tokens: 80 } } = {}) {
  const calls = [];
  const client = {
    messages: {
      create: async (params) => {
        calls.push(params);
        await sleep(Math.random() * 20);
        return { stop_reason: 'end_turn', usage, content: [{ type: 'text', text: JSON.stringify({ reply: 'Fine.', new_ask: 100, accept_offer: 0 }) }] };
      },
    },
    beta: { messages: { create: async () => { throw new Error('the beta fallback path must not be used under the cap'); } } },
  };
  const seller = createClaudeSeller({ model: 'claude-opus-5-5', client, maxTokens: 1024, serverFallback: false, maxRetries: 0 });
  return { seller, calls };
}

test('200 parallel seller turns with a tiny budget: the model is called only as often as the budget allows', async () => {
  const { seller: claude, calls } = countingClaude();
  const ctx = gameCtx('cap-test');
  const params = claude.paramsFor(ctx);
  const worst = worstCaseMicros({ model: claude.model, promptBytes: utf8Bytes(JSON.stringify({ system: params.system, messages: params.messages, format: params.output_config })), maxTokens: claude.maxTokens });
  const h = createBudgetHandler({ capMicros: Math.floor(worst * 2.5), perVisitorCalls: 1000 }); // room for two worst cases, not three
  const budget = durableBudget(fakeStub(h));
  const seller = createBudgetedSeller({ claude, budget, now: () => new Date(`${DAY}T15:00:00Z`) });
  const out = await Promise.all(Array.from({ length: 200 }, (_, i) => seller.respond(gameCtx(`p${i}`))));
  // While two calls are in flight their worst cases fill the budget, so a third is refused; after they
  // settle at their real (smaller) cost, later turns may fit again, but the total never passes the cap.
  const st = await (await h(new Request('https://budget/status'))).json();
  assert.ok(st.spentMicros <= st.capMicros, `spent ${st.spentMicros} > cap ${st.capMicros}`);
  assert.equal(calls.length, out.filter((d) => !d.offline).length, 'every model call had a reservation');
  assert.ok(calls.length >= 2, 'the budget let the calls it had room for through');
  assert.ok(out.filter((d) => d.offline === 'budget_spent').length > 0, 'the rest went to the offline seller');
  for (const d of out) assert.equal(typeof d.reply, 'string');
  const spentByCalls = calls.length * actualMicros(claude.model, { input_tokens: 900, output_tokens: 80 });
  assert.equal(st.spentMicros, spentByCalls, 'the ledger holds exactly the real cost of the calls made');
});

test('with every call costing its full worst case, parallel turns never exceed the cap', async () => {
  // Usage missing: each call keeps its whole reservation, the strictest case.
  const { seller: claude, calls } = countingClaude({ usage: undefined });
  const ctx = gameCtx('x');
  const p = claude.paramsFor(ctx);
  const worst = worstCaseMicros({ model: claude.model, promptBytes: utf8Bytes(JSON.stringify({ system: p.system, messages: p.messages, format: p.output_config })), maxTokens: claude.maxTokens });
  const h = createBudgetHandler({ capMicros: worst * 3 + 1, perVisitorCalls: 1000 });
  const seller = createBudgetedSeller({ claude, budget: durableBudget(fakeStub(h)), now: () => new Date(`${DAY}T15:00:00Z`) });
  await Promise.all(Array.from({ length: 300 }, () => seller.respond(gameCtx('x'))));
  assert.ok(calls.length <= 3, `${calls.length} calls`);
  const st = await (await h(new Request('https://budget/status'))).json();
  assert.ok(st.spentMicros <= st.capMicros);
});

test('one visitor is limited even while the budget has room', async () => {
  const { seller: claude, calls } = countingClaude();
  const h = createBudgetHandler({ capMicros: HARD_MAX_MICROS, perVisitorCalls: 4 });
  const seller = createBudgetedSeller({ claude, budget: durableBudget(fakeStub(h)) });
  const out = await Promise.all(Array.from({ length: 30 }, () => seller.respond(gameCtx('same-visitor'))));
  assert.equal(calls.length, 4);
  assert.equal(out.filter((d) => d.offline === 'visitor_limit').length, 26);
});

test('a budget that cannot be reached means no model call', async () => {
  const { seller: claude, calls } = countingClaude();
  const seller = createBudgetedSeller({ claude, budget: { reserve: async () => { throw new Error('down'); }, settle: async () => {} } });
  const d = await seller.respond(gameCtx('v'));
  assert.equal(calls.length, 0);
  assert.equal(d.offline, 'budget_unreachable');
});

test('under the cap each call is capped in tokens, has no server fallback, and the prompt never holds the visitor id', async () => {
  const { seller: claude, calls } = countingClaude();
  const seller = createBudgetedSeller({ claude, budget: durableBudget(fakeStub(createBudgetHandler({ capMicros: HARD_MAX_MICROS }))) });
  await seller.respond(gameCtx('visitor-abc123'));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].max_tokens, 1024);
  assert.equal('fallbacks' in calls[0], false);
  assert.equal(JSON.stringify(calls[0]).includes('visitor-abc123'), false);
});

test('the budget day is the game day (US Eastern)', () => {
  assert.equal(etDate(new Date('2026-12-16T03:00:00Z')), '2026-12-15');
});

test('a call booked before midnight and settled after it is counted on the new day', () => {
  const s = emptyDay(DAY);
  reserve(s, { day: DAY, visitorId: 'a', micros: 600, capMicros: 1000, perVisitorCalls: 9 });
  // Midnight passes while the call runs; the new day's first booking carries it in.
  assert.equal(reserve(s, { day: '2026-12-16', visitorId: 'b', micros: 500, capMicros: 1000, perVisitorCalls: 9 }).ok, false);
  assert.equal(s.spentMicros, 600);
  settle(s, { reservedMicros: 600, actual: 450 });
  assert.equal(s.spentMicros, 450);
  assert.equal(s.inflightMicros, 0);
  assert.equal(reserve(s, { day: '2026-12-16', visitorId: 'b', micros: 550, capMicros: 1000, perVisitorCalls: 9 }).ok, true);
  assert.equal(reserve(s, { day: '2026-12-16', visitorId: 'c', micros: 1, capMicros: 1000, perVisitorCalls: 9 }).ok, false);
});

function throwingClaude(status) {
  const client = { messages: { create: async () => { const e = new Error(`status ${status}`); e.status = status; throw e; } } };
  return createClaudeSeller({ model: 'claude-opus-5-5', client, maxTokens: 1024, serverFallback: false, maxRetries: 0 });
}

test('a rejection the API did not bill is settled at zero; a server error or timeout keeps the worst case', async () => {
  for (const [status, expectZero] of [[429, true], [400, true], [500, false], [undefined, false]]) {
    const h = createBudgetHandler({ capMicros: HARD_MAX_MICROS });
    const seller = createBudgetedSeller({ claude: throwingClaude(status), budget: durableBudget(fakeStub(h)), now: () => new Date(`${DAY}T15:00:00Z`) });
    const d = await seller.respond(gameCtx('v'));
    assert.equal(d.offline, 'seller_error');
    const st = await (await h(new Request('https://budget/status'))).json();
    assert.equal(st.spentMicros === 0, expectZero, `status ${status}: spent ${st.spentMicros}`);
  }
});

// ---- one network can't take the whole day's budget ----

test('a network past its AI allowance gets the stand-in: no booking, no model call', async () => {
  const { seller: claude, calls } = countingClaude();
  let booked = 0;
  const seller = createBudgetedSeller({ claude, budget: { reserve: async () => { booked += 1; return { ok: true }; }, settle: async () => {} } });
  const d = await seller.respond({ ...gameCtx('v'), network: { takeAi: () => null } });
  assert.equal(d.offline, 'network_limit');
  assert.equal(calls.length, 0);
  assert.equal(booked, 0);
});

test('the network\'s reply is taken before the budget is asked, and given back if the budget says no', async () => {
  const { seller: claude, calls } = countingClaude();
  let held = 0;
  const network = { takeAi: () => { held += 1; return () => { held -= 1; }; } };
  const h = createBudgetHandler({ capMicros: HARD_MAX_MICROS, perVisitorCalls: 2 });
  const seller = createBudgetedSeller({ claude, budget: durableBudget(fakeStub(h)) });
  for (let i = 0; i < 5; i += 1) await seller.respond({ ...gameCtx('same-visitor'), network });
  assert.equal(calls.length, 2);
  assert.equal(held, 2, 'the three replies the visitor limit refused cost the network nothing');
  // No network given (the Node server, the demo): nothing changes.
  assert.equal((await seller.respond(gameCtx('someone-else'))).offline, undefined);
});

// ---- cost per game (stats) ----

test('a reply carries what it cost, worked out from its token counts; a refused call carries none', async () => {
  const usage = { input_tokens: 900, output_tokens: 80 };
  const { seller: claude } = countingClaude({ usage });
  const h = createBudgetHandler({ capMicros: HARD_MAX_MICROS, perVisitorCalls: 1 });
  const seller = createBudgetedSeller({ claude, budget: durableBudget(fakeStub(h)) });
  const first = await seller.respond(gameCtx('one-call'));
  assert.equal(first.costMicros, actualMicros(claude.model, usage));
  assert.ok(first.costMicros > 0);
  const second = await seller.respond(gameCtx('one-call')); // past this visitor's calls: the stand-in, no model call
  assert.equal(second.offline, 'visitor_limit');
  assert.equal(second.costMicros, undefined);
});
