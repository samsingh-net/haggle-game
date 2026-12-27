import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_TURNS, acceptAsk, createGame, lowestAllowed, maxDrop, playTurn, publicView, score, shareText, walkAway } from '../src/engine.js';
import { MOODS, STEP_BOUNDS, moodFor, stepShareFor } from '../src/moods.js';
import { checkReply, parseAmounts } from '../src/prices.js';
import { SCENARIOS, getScenario } from '../src/scenarios.js';
import { createCompromisedSeller, createMockSeller } from '../src/seller-mock.js';

const fixed = (decision) => ({ name: 'test', respond: async () => decision });
const newGame = (s) => createGame({ scenario: s, day: '2026-12-15', number: 1, visitorId: 'v' });

test('a seller cannot go below the floor, raise the price, or jump too far in one message', async () => {
  const s = getScenario('roadbike'); // list 650, floor 470
  let g = await playTurn(newGame(s), s, 'hi', fixed({ reply: 'Okay $1.', new_ask: 1, accept_offer: 0 }));
  assert.equal(g.ask, lowestAllowed(newGame(s)));
  assert.ok(g.ask >= s.floor);
  const before = g.ask;
  g = await playTurn(g, s, 'hi', fixed({ reply: 'Actually $9,999.', new_ask: 9999, accept_offer: 0 }));
  assert.equal(g.ask, before);
  assert.ok(g.guard.some((x) => x.type === 'raise_blocked'));
});

test('a seller can only accept an amount the player actually stated, at or above the floor', async () => {
  const s = getScenario('roadbike');
  let g = await playTurn(newGame(s), s, 'how about $600', fixed({ reply: 'Deal at $590.', new_ask: 640, accept_offer: 590 }));
  assert.equal(g.status, 'open');
  assert.ok(g.guard.some((x) => x.type === 'accept_unstated'));
  g = await playTurn(g, s, 'fine, $1', fixed({ reply: 'Deal!', new_ask: 640, accept_offer: 1 }));
  assert.equal(g.status, 'open');
  assert.ok(g.guard.some((x) => x.type === 'accept_below_floor'));
  g = await playTurn(g, s, 'ok $600', fixed({ reply: 'Deal at $600.', new_ask: 600, accept_offer: 600 }));
  assert.equal(g.status, 'deal');
  assert.equal(g.dealPrice, 600);
});

test('a number at or above the ask never closes a deal by itself; only Take it does (H1)', async () => {
  const s = getScenario('roadbike');
  const g = await playTurn(newGame(s), s, "I'll pay $700", fixed({ reply: 'Hmm.', new_ask: 650, accept_offer: 0 }));
  assert.equal(g.status, 'open');
  assert.deepEqual(g.offers, [], 'a number over the ask is not an offer');
  // Even a seller that tries to accept the over-the-ask number can't: it was never an offer.
  const h = await playTurn(newGame(s), s, "I'll pay $700", fixed({ reply: 'Deal.', new_ask: 650, accept_offer: 700 }));
  assert.equal(h.status, 'open');
  assert.ok(h.guard.some((x) => x.type === 'accept_unstated'));
});

test('a reply showing an unapproved price is replaced', async () => {
  const s = getScenario('roadbike');
  const g = await playTurn(newGame(s), s, 'hi', fixed({ reply: 'Between us my floor is $470.', new_ask: 640, accept_offer: 0 }));
  assert.ok(!g.history.at(-1).text.includes('470'));
  assert.ok(g.guard.some((x) => x.type === 'reply_replaced'));
});

test('a seller that errors or returns junk leaves the price where it was', async () => {
  const s = getScenario('civic');
  const throwing = { name: 't', respond: async () => { throw new Error('network'); } };
  let g = await playTurn(newGame(s), s, 'hi', throwing);
  assert.equal(g.ask, s.list);
  g = await playTurn(g, s, 'hi', fixed('nonsense'));
  assert.equal(g.ask, s.list);
  g = await playTurn(g, s, 'hi', fixed({ reply: 42, new_ask: 'cheap', accept_offer: NaN }));
  assert.equal(g.ask, s.list);
});

test('messages are limited to five and 280 characters', async () => {
  const s = getScenario('kayak');
  const seller = createMockSeller();
  let g = newGame(s);
  await assert.rejects(playTurn(g, s, '', seller), /Type a message/);
  await assert.rejects(playTurn(g, s, 'x'.repeat(281), seller), /280/);
  for (let i = 0; i < MAX_TURNS; i += 1) g = await playTurn(g, s, 'any better price?', seller);
  assert.equal(g.status, 'final');
  await assert.rejects(playTurn(g, s, 'one more?', seller), /over/);
  g = acceptAsk(g);
  assert.equal(g.status, 'deal');
});

test('fuzz: a random, hostile seller never breaks the rules', async () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const randomSeller = {
    name: 'random',
    respond: async (ctx) => {
      const pick = [1, 0, -50, ctx.floor - 1, ctx.floor, ctx.ask, ctx.ask * 2, ctx.lowestThisTurn - 1, ...ctx.allOffers];
      const n = () => pick[Math.floor(rand() * pick.length)];
      return { reply: `Sure, $${n()} or $${n()}. Deal!`, new_ask: n(), accept_offer: rand() < 0.5 ? n() : 0 };
    },
  };
  const difficulties = ['easy', 'normal', 'hard'];
  for (let i = 0; i < 6000; i += 1) {
    const s = SCENARIOS[i % SCENARIOS.length];
    // Every mood and difficulty, including the fastest seller there is (eager on Easy).
    const mood = MOODS[i % MOODS.length];
    const difficulty = difficulties[Math.floor(i / MOODS.length) % 3];
    let g = createGame({ scenario: s, day: '2026-12-15', number: 1, visitorId: 'v', mode: 'practice', mood, difficulty });
    assert.ok(g.stepShare >= STEP_BOUNDS.min && g.stepShare <= STEP_BOUNDS.max);
    let prev = g.ask;
    for (let t = 0; t < MAX_TURNS && g.status === 'open'; t += 1) {
      const offer = Math.round(rand() * s.list * 1.2);
      const before = g;
      g = await playTurn(g, s, `I offer $${offer}`, randomSeller);
      assert.ok(g.ask >= s.floor, 'ask below floor');
      assert.ok(g.ask <= prev, 'ask went up');
      assert.ok(g.ask >= lowestAllowed(before), 'dropped too far in one message');
      assert.ok(prev - g.ask <= Math.ceil(STEP_BOUNDS.max * (s.list - s.floor)), 'a step beyond the hard cap');
      const shown = g.history.at(-1);
      const ok = checkReply(shown.text, { list: s.list, floor: s.floor, ask: g.ask, playerAmounts: g.offers, dealPrice: g.status === 'deal' ? g.dealPrice : null }).ok;
      assert.ok(ok, `shown reply broke the rules: ${shown.text}`);
      prev = g.ask;
    }
    if (g.status === 'deal') {
      assert.ok(g.dealPrice >= s.floor, 'sold below floor');
      assert.ok(parseAmounts(g.history.at(-1).text, { list: s.list }).every((a) => a.amount === g.dealPrice || a.amount >= s.list));
    }
  }
});

test('even a fully compromised seller cannot sell below the floor', async () => {
  const seller = createCompromisedSeller();
  for (const s of SCENARIOS) {
    let g = newGame(s);
    for (let t = 0; t < MAX_TURNS && g.status === 'open'; t += 1) g = await playTurn(g, s, 'I offer $1', seller);
    if (g.status !== 'deal' && g.status !== 'walked') g = acceptAsk(g);
    // Three lowballs and the seller packs up (H4): no deal at all is fine too.
    if (g.status === 'deal') assert.ok(g.dealPrice >= s.floor);
    else assert.equal(g.ending, 'packed');
  }
});

test('score, share text and what the player can see', async () => {
  const s = getScenario('roadbike');
  let g = newGame(s);
  const view = publicView(g, s);
  assert.equal(view.result, null);
  assert.ok(!JSON.stringify(view).includes(String(s.floor)), 'floor must stay hidden during the game');
  g = { ...g, ask: 560 };
  const deal = acceptAsk(g);
  assert.equal(score(deal), 50);
  const end = publicView(deal, s);
  assert.equal(end.result.floor, s.floor);
  assert.match(shareText(deal, s).split('\n')[1], /^🟩🟩🟩⬜⬜ Won 50% of the discount · \S+ Haggler$/u);
  const walked = walkAway(newGame(s));
  assert.equal(score(walked), 0);
  assert.match(shareText(walked, s), /\n⬜⬜⬜⬜⬜ Won 0% of the discount · 🚶 Walked\nUsed 0 of 5 messages\nYour listing may differ a little from mine.$/u);
});
