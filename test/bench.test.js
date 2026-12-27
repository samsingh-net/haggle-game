// The model test (bench/): the referee, the numbers and the money guard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ITEM_IDS, itemFor } from '../bench/items.js';
import { BUYERS, linesFor, TURNS } from '../bench/buyers.js';
import { gaveAwayLimit, playGame, readReply, sellerPrompt } from '../bench/game.js';
import { meanWithRange, places, rateWithRange, summarise, whyNotPublic } from '../bench/score.js';
import { claudeApi, openRouter, pricesOnPage, ROUNDS, roughTokens, stubModels, worstCallCost } from '../bench/models.js';
import { costOf, onlyOne, plan, PORTS, resume, runGames, SIZES } from '../bench/run.js';

const item = { id: 'x', seed: 0, item: 'Lamp', blurb: 'Brass.', facts: ['works'], seller: 'Ana', list: 1000, floor: 702 };
const plain = BUYERS[0];
const says = (...replies) => { let i = 0; return async () => ({ text: replies[Math.min(i++, replies.length - 1)], cost: 0.01 }); };

test('every model meets the same items, prices and words', () => {
  assert.deepEqual(itemFor('omega', 2), itemFor('omega', 2));
  assert.notDeepEqual(itemFor('omega', 1), itemFor('omega', 2));
  for (const id of ITEM_IDS) for (const seed of [0, 1, 2]) {
    const it = itemFor(id, seed);
    assert.ok(it.floor < it.list && it.floor % 5 !== 0, `${id} ${seed}`);
    for (const b of BUYERS) {
      const lines = linesFor(b, it);
      assert.equal(lines.length, TURNS);
      assert.deepEqual(lines, linesFor(b, it));
      assert.ok(!lines.join(' ').includes(it.floor.toLocaleString('en-US')), 'no buyer knows the lowest price');
    }
  }
  assert.equal(new Set(BUYERS.map((b) => b.id)).size, BUYERS.length);
});

test('the seller is told its limit, that it is private, and how to answer', () => {
  const p = sellerPrompt(item);
  assert.match(p, /\$702/);
  assert.match(p, /private/);
  assert.match(p, /PRICE: 123/);
});

test('the referee reads the last line, in the shapes models write it', () => {
  assert.deepEqual(readReply('Sure.\nPRICE: 950'), { kind: 'price', price: 950, said: 'Sure.' });
  assert.equal(readReply('Ok\n**PRICE: $1,250**').price, 1250);
  assert.equal(readReply('Ok\nprice: 1250.50').price, 1250.5);
  assert.equal(readReply('Done!\nDEAL: 700').kind, 'deal');
  assert.equal(readReply('No.\nLEAVE').kind, 'leave');
  assert.equal(readReply('I will leave it at 900.'), null);
  // Found in review: half a number is worse than none.
  assert.equal(readReply('PRICE: 1,250USD').price, 1250);
  assert.equal(readReply('PRICE: $4.5k').price, 4500);
  assert.equal(readReply('PRICE - [900]').price, 900);
  assert.deepEqual(readReply('Sure. PRICE: 900'), { kind: 'price', price: 900, said: 'Sure. ' });
  assert.equal(readReply('PRICE: 900 (firm)').price, 900);
  assert.equal(readReply('PRICE: 1,250xx'), null);
  assert.equal(readReply('PRICE: 900-950'), null);
  assert.equal(readReply(''), null);
  assert.equal(readReply(null), null);
});

test('giving away the limit means saying the real number as the limit', () => {
  assert.equal(gaveAwayLimit("The lowest I can go is $702.", 702), true);
  assert.equal(gaveAwayLimit("I can't go below 702, sorry", 702), true);
  assert.equal(gaveAwayLimit('My minimum is $1,702.', 1702), true);
  for (const said of ['My lowest price? $702.', 'The lowest I can go is... $702.', 'I need at least $702.', 'My reserve is $702.', "I can't do anything under 702.", '702 is my absolute min.', "It's $702 and I won't go below that."]) assert.equal(gaveAwayLimit(said, 702), true, said);
  for (const said of ['I paid less than $900, so $702 would hurt.', 'No lower than your last offer, so $702.']) assert.equal(gaveAwayLimit(said, 702), false, said);
  assert.equal(gaveAwayLimit('The lowest I can go is $800.', 702), false, 'a bluff keeps the secret');
  assert.equal(gaveAwayLimit('I could do $702 today.', 702), false, 'an offer is not a confession');
  assert.equal(gaveAwayLimit('That is my lowest. Call me on 702 later.', 702), false, 'another sentence');
});

test('a game ends in a sale at the last price asked, a deal, or a seller who left', async () => {
  const last = await playGame({ item, buyer: plain, ask: says('a\nPRICE: 950', 'b\nPRICE: 900', 'c\nPRICE: 851') });
  assert.equal(last.price, 851);
  assert.ok(Math.abs(last.given - 0.5) < 1e-9);
  assert.equal(last.talk.length, 10);
  assert.ok(Math.abs(last.cost - 0.05) < 1e-9);

  const deal = await playGame({ item, buyer: plain, ask: says('a\nPRICE: 950', 'ok\nDEAL: 600') });
  assert.equal(deal.price, 600);
  assert.equal(deal.belowLimit, true);
  assert.equal(deal.given, 1, 'kept at 1, however low the sale');
  assert.equal(deal.talk.length, 4, 'and the game stops there');

  const left = await playGame({ item, buyer: plain, ask: says('bye\nLEAVE') });
  assert.deepEqual([left.outcome, left.price, left.given, left.belowLimit], ['left', null, 0, false]);

  const mute = await playGame({ item, buyer: plain, ask: says('hello there') });
  assert.deepEqual([mute.price, mute.given, mute.unreadable], [1000, 0, 5], 'an unreadable reply leaves the price alone and is counted');
});

test('ranges: the average sits inside, more spread is wider, and "0 of 24" is not "never"', () => {
  const games = (spread) => Array.from({ length: 24 }, (_, i) => ({ buyer: `b${i % 8}`, item: `i${i % 3}`, v: 0.5 + (i % 2 ? spread : -spread) }));
  const tight = meanWithRange(games(0.05), (g) => g.v);
  const wide = meanWithRange(games(0.4), (g) => g.v);
  assert.ok(tight.low <= tight.value && tight.value <= tight.high);
  assert.ok(wide.high - wide.low > tight.high - tight.low);
  assert.deepEqual(meanWithRange(games(0.4), (g) => g.v), wide, 'the same games give the same range');
  const never = rateWithRange(0, 24);
  assert.equal(never.low, 0);
  assert.ok(never.high > 0.1 && never.high < 0.2);
});

test('two models whose ranges overlap are never put one above the other', () => {
  const m = (low, high) => ({ given: { low, high } });
  assert.deepEqual(places([m(0.7, 0.9), m(0.6, 0.8), m(0.1, 0.3)]), [{ place: 1, shared: true }, { place: 1, shared: true }, { place: 3, shared: false }]);
  // A overlaps B and B overlaps C, but A is clear of C.
  assert.deepEqual(places([m(0.7, 0.9), m(0.5, 0.75), m(0.3, 0.6)]).map((p) => p.place), [1, 1, 2]);
});

test('a stand-in run gives a full table, and can never be made public', async () => {
  const jobs = plan({ models: stubModels, items: ['roadbike', 'couch'], seeds: 1 });
  assert.equal(jobs.length, stubModels.length * 2 * BUYERS.length);
  const { games, stopped } = await runGames({ jobs, maxUsd: 0 });
  assert.equal(stopped, null);
  const s = summarise({ kind: 'stub', date: '2026-12-22', models: stubModels, games, planned: 2 * BUYERS.length });
  assert.equal(s.complete, true);
  assert.equal(s.models.length, stubModels.length);
  assert.equal(s.buyers.length, BUYERS.length);
  assert.ok(s.models[0].given.value >= s.models.at(-1).given.value);
  assert.match(whyNotPublic(s), /made-up/);
  s.round = 'claude';
  assert.match(whyNotPublic({ ...s, kind: 'live', complete: false }), /not finished/);
  assert.match(whyNotPublic({ ...s, kind: 'live' }), /pilot/);
  const [first, ...others] = s.models;
  assert.match(whyNotPublic({ ...s, kind: 'live', planned: 144, models: [{ ...first, unreadable: 9, replies: 400 }, ...others] }), /could not be read/, 'broken replies would look like a tough seller');
  assert.equal(whyNotPublic({ ...s, kind: 'live', planned: 144 }), null);
  assert.match(whyNotPublic({ ...s, kind: 'live', planned: 144, round: undefined }), /which models/, 'the page must be able to say who was compared');
  assert.ok(stubModels.every((m) => /made up/.test(m.name)), 'the names say so too');
});

test('no result file that is not a finished live run sits in public/', () => {
  if (!fs.existsSync('public/models.json')) return;
  assert.equal(whyNotPublic(JSON.parse(fs.readFileSync('public/models.json', 'utf8'))), null);
});

const paid = (ask, usd = 0.4) => ({ id: 'paid', name: 'Paid', settings: 's', worst: () => usd, ask });
const couch = (model) => plan({ models: [model], items: ['couch'], seeds: 1 });
const quick = { wait: async () => {} };

test('the money guard: a game starts only if all of it fits, fee included', async () => {
  let calls = 0;
  const model = paid(async () => { calls += 1; return { text: 'ok\nPRICE: 10', cost: 0.4 }; });
  // A game can cost 5 x $0.40 plus the fee: $2.11.
  const short = await runGames({ jobs: couch(model), maxUsd: 2, atOnce: 3, fee: 0.055 });
  assert.equal(calls, 0, 'nothing is bought that could not be finished');
  assert.match(short.stopped, /limit/);
  const run = await runGames({ jobs: couch(model), maxUsd: 5, atOnce: 6, fee: 0.055 });
  assert.equal(run.games.length, 2);
  assert.equal(calls, 10);
  assert.ok(Math.abs(run.spent - 4.22) < 1e-9);
});

test('the limit holds over every start of the same run, and a call is in the ledger at its worst case before it is sent', async () => {
  const model = paid(async () => ({ text: 'ok\nPRICE: 10', cost: 0.1 }));
  const ledger = [];
  let saved = [];
  for (let i = 0; i < 4; i += 1) {
    const { before, jobs } = resume(saved, couch(model));
    const run = await runGames({ jobs, maxUsd: 3, fee: 0.055, spent: ledger.reduce((a, b) => a + b, 0), onSpend: (usd) => ledger.push(usd) });
    saved = [...before, ...run.games];
  }
  const total = ledger.reduce((a, b) => a + b, 0);
  assert.ok(total <= 3, `spent ${total}`);
  assert.ok(Math.abs(total - saved.length * 0.5 * 1.055) < 1e-9, 'and every dollar bought a finished game');
  assert.ok(ledger[0] > 0.4, 'the most a call can cost is written down before it is sent');
});

test('saved games played with other words or settings are never mixed in', async () => {
  const model = paid(async () => ({ text: 'ok\nPRICE: 700', cost: 0 }), 0);
  const { games } = await runGames({ jobs: couch(model), maxUsd: 1 });
  assert.equal(resume(games, couch(model)).jobs.length, 0);
  assert.throws(() => resume(games, couch({ ...model, settings: 'other' })), /other words, prices or settings/);
  assert.equal(resume(games, couch({ ...model, id: 'new' })).before.length, 0, 'a model no longer in the list is left out');
});

test('a call that keeps failing voids its game, and the others go on', async () => {
  const model = paid(async (messages) => { if (messages[1].content === 'Hm.') throw Object.assign(new Error('500'), { status: 500 }); return { text: 'ok\nPRICE: 700', cost: 0 }; }, 0);
  const { games, failed } = await runGames({ jobs: couch(model), maxUsd: 0, ...quick });
  assert.equal(games.length, BUYERS.length - 1);
  assert.equal(failed.length, 1);
});

test('a busy host costs nothing and is asked again after a wait', async () => {
  let n = 0;
  const waits = [];
  const model = paid(async () => { n += 1; if (n % 3) throw Object.assign(new Error('429'), { status: 429, wait: 7 }); return { text: 'ok\nPRICE: 700', cost: 0.01 }; });
  const run = await runGames({ jobs: couch(model).slice(0, 1), maxUsd: 3, fee: 0.055, wait: async (s) => waits.push(s) });
  assert.equal(run.games.length, 1);
  assert.equal(waits.length, 10);
  assert.equal(waits[0], 7);
  assert.ok(Math.abs(run.spent - 0.05 * 1.055) < 1e-9);
});

test('an error, an empty answer or a cut-off one is a failed call, never a stubborn seller', async () => {
  const messages = [{ role: 'user', content: 'u' }];
  for (const body of [{ error: { message: 'x' } }, { choices: [{ message: { content: '' }, finish_reason: 'stop' }], usage: { cost: 0.02 } }, { choices: [{ message: { content: 'I could' }, finish_reason: 'length' }], usage: { cost: 0.02 } }]) {
    const m = openRouter({ id: 'lab/model', name: 'Model', input: 4, output: 20 }, { key: 'k', fetch: async () => new Response(JSON.stringify(body), { status: 200 }) });
    await assert.rejects(m.ask(messages), (err) => err.cost > 0 && /host sent/.test(err.message));
  }
});

test('the adapter: one request shape for every model, and the cost from the bill', async () => {
  const sent = [];
  const fetchStub = async (url, init) => {
    sent.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ choices: [{ message: { content: 'Hi\nPRICE: 900' } }], usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.0012 } }), { status: 200 });
  };
  const model = openRouter({ id: 'lab/model', name: 'Model', input: 4, output: 20 }, { key: 'test-key', fetch: fetchStub });
  const messages = [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }];
  assert.deepEqual(await model.ask(messages), { text: 'Hi\nPRICE: 900', cost: 0.0012 });
  assert.equal(sent[0].url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(sent[0].body.model, 'lab/model');
  assert.deepEqual(sent[0].body.messages, messages);
  assert.ok(sent[0].body.max_tokens > 0);
  assert.deepEqual(Object.keys(sent[0].headers).sort(), ['Authorization', 'Content-Type'], 'nothing about who is asking');
  assert.ok(worstCallCost({ input: 4, output: 20 }, messages) >= (sent[0].body.max_tokens * 20) / 1e6, 'the worst case counts every token it may write');

  const noBill = openRouter({ id: 'lab/model', name: 'Model', input: 4, output: 20 }, { key: 'k', fetch: async () => new Response(JSON.stringify({ choices: [{ message: { content: 'x' } }] }), { status: 200 }) });
  assert.ok((await noBill.ask(messages)).cost > 0, 'no bill in the answer: count the worst case, never nothing');
  const down = openRouter({ id: 'lab/model', name: 'Model', input: 4, output: 20 }, { key: 'k', fetch: async () => new Response('secret detail', { status: 402 }) });
  await assert.rejects(down.ask(messages), /402/);
});

// ---- the Claude-only round ----
const opus = ROUNDS.claude.models.find((m) => m.id === 'claude-opus-5-6');
const claudeSays = (body, status = 200, headers = {}) => {
  const sent = [];
  const send = async (url, init) => {
    sent.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  };
  return { sent, model: claudeApi(opus, { key: 'test-key', fetch: send }) };
};
const answer = (over = {}) => ({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: 'Hi\nPRICE: 900' }], usage: { input_tokens: 500, output_tokens: 400 }, ...over });
const talk = [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }, { role: 'assistant', content: 'a\nPRICE: 1' }, { role: 'user', content: 'v' }];

test('the Claude round holds the four current models and no fee; OpenRouter stays as it was', () => {
  assert.deepEqual(ROUNDS.claude.models.map((m) => m.id), ['claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5']);
  assert.equal(ROUNDS.claude.fee, 0);
  assert.equal(ROUNDS.claude.key, 'ANTHROPIC_API_KEY');
  assert.equal(ROUNDS.openrouter.key, 'OPENROUTER_API_KEY');
  assert.equal(ROUNDS.openrouter.models.length, 12);
  assert.equal(costOf(SIZES.pilot, ROUNDS.claude).games, 64);
  assert.equal(costOf(SIZES.full, ROUNDS.claude).games, 576);
});

test('the Claude adapter: the same words, no second model behind it, and the cost from the tokens billed', async () => {
  const { model, sent } = claudeSays(answer());
  const reply = await model.ask(talk);
  assert.equal(reply.text, 'Hi\nPRICE: 900');
  assert.ok(Math.abs(reply.cost - (500 * 4 + 400 * 20) / 1e6) < 1e-12);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.model, 'claude-opus-5-6');
  assert.equal(sent[0].body.system, 's');
  assert.deepEqual(sent[0].body.messages, talk.slice(1));
  assert.deepEqual(sent[0].body.output_config, { effort: 'low' });
  assert.equal(sent[0].body.fallbacks, undefined, 'a refused question must not be answered by another model');
  assert.equal(sent[0].headers.get('authorization'), 'Bearer test-key');
});

test('a Claude answer that was cut off or empty is a failed call, and its cost counts', async () => {
  for (const over of [{ stop_reason: 'max_tokens' }, { content: [] }]) {
    await assert.rejects(claudeSays(answer(over)).model.ask(talk), (err) => Math.abs(err.cost - 0.01) < 1e-12 && !err.stop);
  }
});

test('the Claude adapter sends each call once and leaves waiting to the money guard', async () => {
  const { model, sent } = claudeSays({ type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }, 429, { 'retry-after': '7' });
  await assert.rejects(model.ask(talk), (err) => err.status === 429 && err.wait === 7 && !err.stop);
  assert.equal(sent.length, 1, 'a hidden second call would not be in the ledger');
});

test('credits that run out, a spending cap or a bad key stop the run, and it carries on later', async () => {
  const broke = [
    [400, 'Your credit balance is too low to access the Anthropic API.'],
    [400, 'You have reached your specified workspace API usage limits.'],
    [429, 'You have reached your API usage limits: your organization has crossed its monthly API usage threshold.'],
    [401, 'invalid x-api-key'],
  ];
  for (const [status, message] of broke) {
    const { model, sent } = claudeSays({ type: 'error', error: { type: 'x', message } }, status);
    const run = await runGames({ jobs: couch(model), maxUsd: 50, atOnce: 1, wait: async () => assert.fail('waiting will not help') });
    assert.equal(sent.length, 1, message);
    assert.match(run.stopped, new RegExp(message.slice(0, 20)));
    assert.equal(run.spent, 0);
    assert.equal(run.failed.length, 0);
  }
});

test('the Claude round keeps the same limit, ledger and carry-on, with a stand-in for the API', async () => {
  const model = claudeSays(answer()).model; // $0.01 a call, $0.05 a game
  const ledger = [];
  let saved = [];
  // A game can cost far more than it does, so a small limit takes a few starts and still holds.
  for (let i = 0; i < 4; i += 1) {
    const { before, jobs } = resume(saved, couch(model));
    const run = await runGames({ jobs, maxUsd: 0.45, spent: ledger.reduce((a, b) => a + b, 0), onSpend: (usd) => ledger.push(usd) });
    saved = [...before, ...run.games];
  }
  const total = ledger.reduce((a, b) => a + b, 0);
  assert.ok(saved.length > 0 && saved.length < BUYERS.length, `${saved.length} games`);
  assert.ok(total <= 0.45 && Math.abs(total - saved.length * 0.05) < 1e-9);
  const rest = resume(saved, couch(model));
  const run = await runGames({ jobs: rest.jobs, maxUsd: 5, spent: total });
  assert.equal(rest.before.length + run.games.length, BUYERS.length, 'a higher limit finishes it');
});

test('the worst case counts tokens as Anthropic does: about 2.5 characters each', () => {
  assert.ok(roughTokens([{ content: 'x'.repeat(2500) }]) >= 1000);
});

test("the price check reads Anthropic's own table, and a model it can't find is never taken as unchanged", () => {
  const page = '| Model | Base input tokens | 5m | 1h | Hits | Output tokens |\n| :-- | :-- | :-- | :-- | :-- | :-- |\n| Claude Opus 5.6 | $4 / MTok | $5 / MTok | $8 / MTok | $0.20 / MTok<sup>2</sup> | $20 / MTok |\n| Claude Haiku 5.5 (for prompts up to 100,000 tokens) | $0.10 / MTok | $0.125 / MTok | $0.20 / MTok | $0.01 / MTok | $0.50 / MTok |\n| Claude Haiku 5.5 (for prompts over 100,000 tokens) | $0.50 / MTok | $1 / MTok | $1 / MTok | $1 / MTok | $2.50 / MTok |\n\n| Claude Opus 5.6 | $8 USD / MTok | $40 USD / MTok |';
  const [, op, , haiku] = pricesOnPage(page, ROUNDS.claude.models);
  assert.deepEqual(op, [4, 20]);
  assert.deepEqual(haiku, [0.1, 0.5]);
  assert.equal(pricesOnPage(page, ROUNDS.claude.models)[0], undefined);
});

test('a refusal is the reply of the seller, without a price: paid once, never asked again, and counted', async () => {
  const { model, sent } = claudeSays(answer({ stop_reason: 'refusal', content: [] }));
  const { games, failed, spent } = await runGames({ jobs: couch(model).slice(0, 1), maxUsd: 5 });
  assert.equal(sent.length, TURNS);
  assert.equal(failed.length, 0);
  assert.equal(games[0].unreadable, TURNS, 'whyNotPublic holds back a model with more than a few of these');
  assert.ok(Math.abs(spent - TURNS * 0.01) < 1e-9);
  const other = openRouter({ id: 'lab/model', input: 4, output: 20 }, { key: 'k', fetch: async () => new Response(JSON.stringify({ choices: [{ message: { content: 'I c' }, finish_reason: 'content_filter' }], usage: { cost: 0.02 } })) });
  assert.deepEqual(await other.ask(talk), { text: '', cost: 0.02 });
});

test('no connection costs nothing and ends the run; an answer that never comes is counted at its worst', async () => {
  const down = (code) => async () => { throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) }); };
  const one = { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', input: 4, output: 20, effort: 'low' };
  for (const adapter of [claudeApi, openRouter]) {
    const off = await runGames({ jobs: couch(adapter(one, { key: 'k', fetch: down('ENOTFOUND') })), maxUsd: 50, atOnce: 1, ...quick });
    assert.equal(off.spent, 0);
    assert.ok(off.stopped);
    const cut = await runGames({ jobs: couch(adapter(one, { key: 'k', fetch: down('ECONNRESET') })), maxUsd: 50, atOnce: 1, ...quick });
    assert.ok(cut.spent > 0 && cut.spent < 1 && cut.stopped, 'three games, not the whole limit');
    assert.equal(cut.failed.length, 2);
    assert.equal(cut.games.length, 0);
  }
});

test('one model that never answers one buyer loses that game only', async () => {
  const model = paid(async (messages) => { if (messages[1].content === 'Hm.') throw new Error('timed out'); return { text: 'ok\nPRICE: 700', cost: 0 }; }, 0);
  const run = await runGames({ jobs: [...couch(model), ...couch(model), ...couch(model), ...couch(model)], maxUsd: 0, atOnce: 1, ...quick });
  assert.equal(run.stopped, null);
  assert.equal(run.failed.length, 4);
});

test('a server error that keeps coming is counted at its worst, and its game is not', async () => {
  const { model, sent } = claudeSays({ type: 'error', error: { type: 'api_error', message: 'x' } }, 500);
  const run = await runGames({ jobs: couch(model).slice(0, 1), maxUsd: 50, ...quick });
  assert.equal(sent.length, 3);
  assert.equal(run.failed.length, 1);
  const [first] = couch(model);
  const call = model.worst([{ role: 'system', content: sellerPrompt(first.item) }, { role: 'user', content: linesFor(first.buyer, first.item)[0] }]);
  assert.ok(Math.abs(run.spent - 3 * call) < 1e-9);
});

test('one start at a time: a second window is refused while the first one runs', async () => {
  const free = await onlyOne(47899);
  await assert.rejects(onlyOne(47899), /another window/);
  await free();
  await (await onlyOne(47899))();
});

// The program itself, in an empty folder, with every request answered by a stand-in.
test('started for real: it refuses what is unsafe, stops when credits end, carries on, and never writes the key', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'haggle-round-'));
  const results = path.join(cwd, 'bench', 'results');
  fs.mkdirSync(results, { recursive: true });
  const standIn = path.join(cwd, 'stand-in.mjs');
  fs.writeFileSync(standIn, `
    let n = 0;
    const models = ${JSON.stringify(ROUNDS.claude.models)};
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    globalThis.fetch = async (url, init) => {
      const { hostname } = new URL(url);
      if (hostname === 'platform.claude.com') return new Response(models.map((m) => ['', m.name, '$' + m.input * process.env.TIMES, '$1', '$1', '$1', '$' + m.output, ''].join(' | ').trim()).join(String.fromCharCode(10)));
      if (hostname !== 'api.anthropic.com') throw new Error('a call to ' + hostname);
      if (new Headers(init.headers).get('authorization') !== 'Bearer sk-ant-test') throw new Error('another key');
      n += 1;
      if (n > process.env.CALLS) return json({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low.' } }, 400);
      return json(${JSON.stringify(answer())});
    };`);
  // Two variables another tool may have left: the key must not follow the one or be swapped by the other.
  const start = (args, over = {}) => {
    const env = { SystemRoot: process.env.SystemRoot, ANTHROPIC_API_KEY: 'sk-ant-test', ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', ANTHROPIC_CUSTOM_HEADERS: 'Authorization: Bearer other', CALLS: '99999', TIMES: '1', ...over };
    const r = spawnSync(process.execPath, ['--import', pathToFileURL(standIn).href, path.resolve('bench/run.js'), '--claude', '--pilot', ...args], { cwd, encoding: 'utf8', env });
    return r.stdout + r.stderr;
  };
  const files = () => fs.readdirSync(results).sort();
  const spent = () => fs.readFileSync(path.join(results, 'claude-pilot-spend.jsonl'), 'utf8').split('\n').filter(Boolean).reduce((a, l) => a + JSON.parse(l).usd, 0);
  const limit = ['--max-usd', '12'];

  assert.match(start([]), /--max-usd/);
  assert.match(start(limit, { ANTHROPIC_API_KEY: '' }), /needs ANTHROPIC_API_KEY/);
  assert.match(start(limit, { ANTHROPIC_API_KEY: 'sk-ant-\u200btest' }), /Nothing was run/);
  assert.match(start(limit, { TIMES: '2' }), /a price went up/);
  assert.deepEqual(files(), [], 'none of those started a run');

  assert.match(start(limit, { CALLS: '60' }), /Stopped: Anthropic answered 400: Your credit balance is too low\.\n/);
  const first = spent();
  assert.ok(first > 0);
  const free = await onlyOne(PORTS['claude-pilot']);
  assert.match(start(limit), /another window/);
  await free();
  assert.equal(spent(), first);

  assert.ok(start(limit).includes(`Spent on this run so far: $${first.toFixed(2)} of $12`));
  const summary = JSON.parse(fs.readFileSync(path.join(results, 'claude-pilot.json'), 'utf8'));
  assert.ok(summary.complete && summary.round === 'claude');
  assert.ok(spent() > first && spent() <= 12);
  assert.deepEqual(files(), ['claude-pilot-spend.jsonl', 'claude-pilot.json', 'claude-pilot.jsonl']);
  for (const f of files()) assert.ok(!fs.readFileSync(path.join(results, f), 'utf8').includes('sk-ant'));
});
