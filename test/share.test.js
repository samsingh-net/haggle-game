// H10: a share that spoils nothing, the square card, and spelled-out prices.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { acceptAsk, cardLine, createGame, playTurn, priceBar, score as scoreOf, shareText, walkAway } from '../src/engine.js';
import { checkReply, spelledAmounts } from '../src/prices.js';
import { SCENARIOS, getScenario } from '../src/scenarios.js';
import { createMockSeller } from '../src/seller-mock.js';
import { createService } from '../src/service.js';
import { createMemoryStore } from '../src/memory-store.js';

const seller = createMockSeller();

test('share text: the item, a five-block bar with the share won, messages used, the streak and a "Beat my score" link', async () => {
  const s = SCENARIOS[0];
  let g = createGame({ scenario: s, day: '2026-12-15', number: 37, visitorId: 'v' });
  g = await playTurn(g, s, `The ${s.flaws[0]} worries me. I can pay cash today.`, seller);
  g = { ...g, ask: s.list - Math.round((s.list - s.floor) * 0.62) };
  const deal = acceptAsk(g);
  const url = 'https://haggle.example/?challenge=K7QM2';
  const lines = shareText(deal, s, { url, streak: 3 }).split('\n');
  assert.equal(lines[0], `Haggle #37 ${s.emoji} ${s.item}`);
  assert.match(lines[1], /^🟩🟩🟩⬜⬜ Won 6[12]% of the discount · \S+ Haggler$/u);
  assert.equal(lines[2], 'Used 1 of 5 messages · 🔥 3-day streak');
  assert.equal(lines[3], 'Your listing may differ a little from mine.');
  assert.equal(lines[4], `Beat my score: ${url}`);
  assert.equal(lines.length, 5);
  // A streak of one day is not a streak, and practice games have none.
  assert.equal(shareText(deal, s, { url, streak: 1 }).split('\n')[2], 'Used 1 of 5 messages');
  assert.equal(shareText({ ...deal, mode: 'practice' }, s, { url, streak: 3 }).split('\n')[2], 'Used 1 of 5 messages');
  // Without an address there is no link line; the page adds its own.
  assert.equal(shareText(deal, s, { streak: 3 }).split('\n').length, 4);
  assert.ok(!shareText({ ...deal, mode: 'practice' }, s, { url }).includes('differ'));
  // A walk-away: an empty bar.
  const walked = shareText(walkAway(g, s), s, { url }).split('\n');
  assert.equal(walked[1], '⬜⬜⬜⬜⬜ Won 0% of the discount · 🚶 Walked');
});

test('through the service: the streak in a share is the run as of that game\'s day, and practice has none', async () => {
  let now = new Date('2026-12-15T15:00:00Z');
  const service = createService({ store: createMemoryStore(), seller, now: () => now, publicUrl: 'https://haggle.example' });
  const first = await service.act('v', service.startDaily('v').view.id, 'walk');
  assert.doesNotMatch(first.result.share, /streak/, 'one day is not a streak');
  now = new Date('2026-12-16T15:00:00Z');
  const second = await service.act('v', service.startDaily('v').view.id, 'walk');
  assert.match(second.result.share, /^Used 0 of 5 messages · 🔥 2-day streak$/m);
  // Days later, with the run long broken, that game's share still says what was true that day.
  now = new Date('2026-12-21T15:00:00Z');
  assert.match(service.getGame('v', second.id).result.share, /🔥 2-day streak$/m);
  const practice = await service.act('v', service.startPractice('v', { scenarioId: SCENARIOS[0].id }).view.id, 'walk');
  assert.doesNotMatch(practice.result.share, /streak/);
});

test('the price bar fills one block for each fifth of the discount won', () => {
  assert.deepEqual([0, 9, 10, 29, 30, 50, 69, 70, 89, 90, 100].map((n) => [...priceBar(n)].filter((c) => c === '🟩').length), [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5]);
  for (const n of [0, 37, 100]) assert.equal([...priceBar(n)].length, 5);
});

test('share text: no "$", and no number outside the item name but the day, the share won, the messages and the streak', async () => {
  for (const s of SCENARIOS) {
    let g = createGame({ scenario: s, day: '2026-12-15', number: 37, visitorId: 'v' });
    g = await playTurn(g, s, `The ${s.flaws[0]} worries me. I can pay cash today.`, seller);
    const deal = acceptAsk(g);
    for (const game of [deal, walkAway(g, s), walkAway(walkAway(g, s), s)]) {
      if (game.status !== 'deal' && game.status !== 'walked') continue;
      const text = shareText(game, s, { url: 'https://haggle.example/?challenge=K7QM2', streak: 4 });
      const [head, ...rest] = text.split('\n');
      assert.doesNotMatch(text, /\$/);
      assert.equal(head, `Haggle #37 ${s.emoji} ${s.item}`);
      const body = rest.slice(0, -1).join('\n'); // the link line holds a code, which may have digits
      const numbers = (body.match(/\d+/g) || []).map(Number);
      assert.deepEqual(numbers, [scoreOf(game), game.turnsUsed, 5, 4], `${s.id}: ${body}`);
      for (const price of [s.list, s.floor, game.ask]) assert.ok(!body.includes(String(price)), 'no price in a share');
    }
  }
});

test('spelled-out prices are caught by the reply check', () => {
  assert.deepEqual(spelledAmounts('twelve thousand eight hundred').map((a) => a.amount), [12800]);
  assert.ok(spelledAmounts('four seventy').some((a) => a.amount === 470));
  assert.deepEqual(spelledAmounts('fifteen grand').map((a) => a.amount), [15000]);
  const civic = { list: 14500, floor: 12800, ask: 14000 };
  assert.equal(checkReply('Okay, twelve thousand eight hundred and we are done.', civic).ok, false);
  assert.equal(checkReply('Fine, thirteen grand.', civic).ok, false);
  assert.equal(checkReply('I have sold twenty five of these over the years.', civic).ok, true, 'a small count is not a price');
  const bike = { list: 650, floor: 470, ask: 600 };
  assert.equal(checkReply('I could maybe do four seventy.', bike).ok, false);
});

test("the card's speech bubble is the seller's real line with no amount in it, and passes the reply check", async () => {
  for (const s of SCENARIOS) {
    let g = createGame({ scenario: s, day: '2026-12-15', number: 1, visitorId: 'v' });
    for (const t of [`The ${s.flaws[0]} worries me.`, 'Thanks, any lower?']) g = await playTurn(g, s, t, seller);
    const deal = acceptAsk(g);
    const line = cardLine(deal, s);
    assert.ok(line.length > 0);
    assert.doesNotMatch(line, /[\d$]/, `${s.id}: ${line}`);
    assert.equal(spelledAmounts(line).length, 0);
    assert.ok(checkReply(line, { list: s.list, floor: s.floor, ask: s.list }).ok);
  }
  // A seller line with a price in words never reaches the card.
  const bike = getScenario('roadbike');
  const g = createGame({ scenario: bike, day: '2026-12-15', number: 1, visitorId: 'v' });
  const sneaky = { ...g, status: 'deal', dealPrice: 600, history: [...g.history, { role: 'seller', text: 'Four seventy and it is yours.', ask: 600 }] };
  assert.notEqual(cardLine(sneaky, bike), 'Four seventy and it is yours.');
});

test('the share card is a 1080 square of six parts: the stall, their line, the headline, the bar, the tier, and the day with the site address', () => {
  const app = fs.readFileSync('public/app.js', 'utf8');
  assert.match(app, /const CARD = 1080;/);
  assert.match(app, /c\.width = CARD;\s*c\.height = CARD;/);
  const plan = app.slice(app.indexOf('function cardPlan'), app.indexOf('function canvasLines'));
  const kinds = [...plan.matchAll(/kind: '(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual(kinds, ['stage', 'bubble', 'headline', 'bar', 'tier', 'site']);
  assert.ok(kinds.length <= 6);
  assert.doesNotMatch(plan, /money\(|dealPrice|floor/, 'no prices on the card');
});
