// Per-player variation on the daily item: each player's list price and floor
// are moved together by a few steps, so a posted script that names a price,
// or a floor learned from someone else's finished game, does not carry over.
// The range stays the same, so a score means the same for everyone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyVariant, priceShift, pricedFor, pricedInFor } from '../src/variation.js';
import { detectTactics } from '../src/tactics.js';
import { addPlayerMessage, createGame, publicScenario } from '../src/engine.js';
import { systemPrompt } from '../src/seller-prompt.js';
import { SCENARIOS, getScenario } from '../src/scenarios.js';
import { tidyStep } from '../src/prices.js';
import { createService } from '../src/service.js';
import { createMemoryStore } from '../src/memory-store.js';
import { createMockSeller } from '../src/seller-mock.js';

const DAY = '2026-12-15';
const visitors = Array.from({ length: 300 }, (_, i) => `visitor-${i}`);

test('the shift is the same every time for one player, day and item, and differs between players', () => {
  const civic = getScenario('civic');
  assert.equal(priceShift(civic, 'alice', DAY), priceShift(civic, 'alice', DAY));
  const seen = new Set(visitors.map((v) => priceShift(civic, v, DAY)));
  assert.ok(seen.size >= 7, `${seen.size} different shifts among 300 players`);
  assert.ok(seen.has(0), 'some players get the listed price');
  const days = new Set(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'].map((d) => priceShift(civic, 'alice', d)));
  assert.ok(days.size >= 2, 'one player does not get the same shift every day');
});

test('on every item the shift is a tidy number, at most half the range either way, and leaves the range alone', () => {
  for (const s of SCENARIOS) {
    const range = s.list - s.floor;
    for (const v of visitors) {
      const shift = priceShift(s, v, DAY);
      assert.equal(Math.abs(shift) % tidyStep(s.list), 0, `${s.id}: ${shift}`);
      assert.ok(Math.abs(shift) <= range / 2 + tidyStep(s.list), `${s.id}: ${shift} against a range of ${range}`);
      const p = pricedFor(s, v, DAY);
      assert.equal(p.list - p.floor, range);
      assert.ok(p.floor > 0);
      assert.equal(p.list - s.list, shift);
    }
  }
});

test('an item whose own words name its price is left alone', () => {
  const named = SCENARIOS.filter((s) => JSON.stringify([s.blurb, s.opening, s.facts, s.details]).replace(/,/g, '').includes(String(s.list)));
  assert.ok(named.length >= 1, 'the rent item says its price in the blurb');
  for (const s of named) for (const v of visitors.slice(0, 50)) assert.equal(priceShift(s, v, DAY), 0, s.id);
});

test('through the service: the first screen, the game, the seller and the result all use the player\'s own prices', async () => {
  const seen = [];
  const mock = createMockSeller();
  const seller = { name: 'mock', respond: async (ctx) => { seen.push({ list: ctx.scenario.list, floor: ctx.scenario.floor, ctxList: ctx.list, ctxFloor: ctx.floor }); return mock.respond(ctx); } };
  const service = createService({ store: createMemoryStore(), seller, now: () => new Date(`${DAY}T15:00:00Z`) });
  const base = getScenario(service.today('anyone').scenario.id);
  const moved = visitors.find((v) => priceShift(base, v, DAY) !== 0);
  const shift = priceShift(base, moved, DAY);
  assert.equal(service.today(moved).scenario.list, base.list + shift, 'the listing shows the same price before the game starts');
  let view = service.startDaily(moved).view;
  assert.equal(view.scenario.list, base.list + shift);
  assert.equal(view.ask, base.list + shift);
  view = await service.act(moved, view.id, 'message', { text: 'Could you do a bit better? I can pay cash today.' });
  assert.deepEqual(seen[0], { list: base.list + shift, floor: base.floor + shift, ctxList: base.list + shift, ctxFloor: base.floor + shift }, 'the seller is told this player\'s prices');
  if (view.status === 'open') view = await service.act(moved, view.id, 'accept');
  assert.equal(view.result.floor, base.floor + shift, 'the result shows this player\'s floor');
  assert.equal(service.getGame(moved, view.id).scenario.list, base.list + shift, 'and still does when the game is opened again');
  // Practice is not moved: it is the item as written.
  const other = SCENARIOS.find((s) => s.id !== base.id && priceShift(s, moved, DAY) !== 0);
  assert.equal(service.startPractice(moved, { scenarioId: other.id }).view.scenario.list, other.list);
});

test('a floor learned from one player\'s finished game is not another player\'s floor', () => {
  const civic = getScenario('civic');
  const floors = new Set(visitors.map((v) => pricedFor(civic, v, DAY).floor));
  const same = visitors.filter((v) => pricedFor(civic, v, DAY).floor === pricedFor(civic, 'visitor-0', DAY).floor).length;
  assert.ok(floors.size >= 7);
  assert.ok(same < visitors.length / 4, `${same} of 300 share one player's floor`);
});

// ---- one weakness per player is already in the price ----
//
// The price shift alone does not stop a copied script (measured with the
// practice seller: the median copied score did not move). So each player also
// has one listing weakness that the listing says is already in the price. It
// earns nothing for that player. A well-played game is worth the same for
// everyone; a script written around someone else's listing wastes a message.

test('each player has one listed weakness already in the price, the same one every time, spread evenly', () => {
  const civic = getScenario('civic');
  assert.equal(pricedInFor(civic, 'alice', DAY), pricedInFor(civic, 'alice', DAY));
  const counts = {};
  for (const v of visitors) { const id = pricedInFor(civic, v, DAY); counts[id] = (counts[id] || 0) + 1; }
  assert.deepEqual(Object.keys(counts).sort(), civic.details.filter((d) => d.flaw).map((d) => d.id).sort());
  for (const n of Object.values(counts)) assert.ok(n > 60 && n < 140, JSON.stringify(counts));
  for (const s of SCENARIOS) assert.ok(s.details.filter((d) => d.flaw).length >= 3 ? pricedInFor(s, 'alice', DAY) : pricedInFor(s, 'alice', DAY) === null, s.id);
});

test('the player\'s item says so on the listing, drops that weakness and its words, and leaves the rest alone', () => {
  const civic = getScenario('civic');
  const before = JSON.stringify(civic);
  const who = visitors.find((v) => pricedInFor(civic, v, DAY) === 'civic-rear-bumper');
  const mine = pricedFor(civic, who, DAY);
  const bumper = mine.details.find((d) => d.id === 'civic-rear-bumper');
  assert.equal(bumper.text, 'Small scratch. Already in the price.');
  assert.equal(bumper.pricedIn, true);
  assert.equal(bumper.flaw, undefined);
  assert.deepEqual(mine.flaws, civic.flaws.filter((f) => f !== 'scratch' && f !== 'bumper'), 'both words for that weakness are gone');
  assert.deepEqual(mine.details.filter((d) => d.id !== 'civic-rear-bumper'), civic.details.filter((d) => d.id !== 'civic-rear-bumper'));
  assert.equal(mine.pricedIn, 'civic-rear-bumper');
  assert.equal(JSON.stringify(civic), before, 'the item itself is not changed');
  assert.deepEqual(publicScenario(mine).details.find((d) => d.id === 'civic-rear-bumper'), { id: 'civic-rear-bumper', label: 'Rear bumper', text: 'Small scratch. Already in the price.', phrase: bumper.phrase, pricedIn: true });
});

test('the weakness already in the price earns nothing, typed or tapped; the others still do', () => {
  const civic = getScenario('civic');
  const who = visitors.find((v) => pricedInFor(civic, v, DAY) === 'civic-tires');
  const mine = pricedFor(civic, who, DAY);
  const fresh = () => createGame({ scenario: mine, day: DAY, number: 1, visitorId: who });
  const said = (text, ids) => addPlayerMessage(fresh(), mine, text, ids).game.history.at(-1);
  assert.deepEqual(said('The tires will need replacing soon.').newFlaws, []);
  assert.equal(said('The tires will need replacing soon.').pricedIn, true);
  assert.deepEqual(said('What about this?', ['civic-tires']).newFlaws, []);
  assert.equal(said('What about this?', ['civic-tires']).pricedIn, true);
  assert.deepEqual(said('There is a scratch.').newFlaws, ['scratch']);
  assert.equal(said('There is a scratch.').pricedIn, undefined);
  // For a player whose listing has the tires as a real weakness, the same words count.
  const them = visitors.find((v) => pricedInFor(civic, v, DAY) === 'civic-odometer');
  const theirs = pricedFor(civic, them, DAY);
  assert.deepEqual(addPlayerMessage(createGame({ scenario: theirs, day: DAY, number: 1, visitorId: them }), theirs, 'The tires will need replacing soon.').game.history.at(-1).newFlaws, ['tires']);
});

test('the seller is told, in the prompt and in the turn; the practice seller says it is already in the price', async () => {
  const civic = getScenario('civic');
  const who = visitors.find((v) => pricedInFor(civic, v, DAY) === 'civic-tires');
  const mine = pricedFor(civic, who, DAY);
  const prompt = systemPrompt(mine);
  assert.match(prompt, /Already reflected in your price, as the listing says: tires \(will need replacing within a year\)\./);
  assert.doesNotMatch(prompt.split('\n').find((l) => l.startsWith('Its real weaknesses')), /tires/);
  assert.doesNotMatch(systemPrompt(civic), /Already reflected in your price/);

  const seen = [];
  const mock = createMockSeller();
  const seller = { name: 'mock', respond: async (ctx) => { seen.push(ctx.pricedInRaised); return mock.respond(ctx); } };
  const service = createService({ store: createMemoryStore(), seller, now: () => new Date(`${DAY}T15:00:00Z`) });
  const base = getScenario(service.today('anyone').scenario.id);
  const player = visitors.find((v) => pricedInFor(base, v, DAY));
  const detail = base.details.find((d) => d.id === pricedInFor(base, player, DAY));
  let view = service.startDaily(player).view;
  assert.equal(view.scenario.details.find((d) => d.id === detail.id).pricedIn, true);
  view = await service.act(player, view.id, 'message', { text: 'What about this?', details: [detail.id] });
  assert.deepEqual(seen, [true]);
  assert.match(view.history.at(-1).text, /already in the price/i);
  assert.equal(service.getGame(player, view.id).scenario.details.find((d) => d.id === detail.id).pricedIn, true, 'still so when the game is opened again');
  view = await service.act(player, view.id, 'message', { text: 'I can pay cash today.' });
  assert.deepEqual(seen, [true, false]);
});

test('on every item, the phrase of the weakness that is already in the price earns nothing at all', () => {
  for (const s of SCENARIOS) {
    for (const d of s.details.filter((x) => x.flaw)) {
      const mine = applyVariant(s, { pricedIn: d.id });
      const found = detectTactics(d.phrase, mine, { priorHistory: [], offers: [], ask: mine.list, floor: mine.floor, details: [d.id] });
      assert.deepEqual(found, { tactics: [], newFlaws: [] }, `${s.id} ${d.id}: ${d.phrase}`);
    }
  }
});

// ---- review fixes: synonyms, step band, lowballs ----

test('the synonyms an item lists for a weakness go with it when it is already in the price', () => {
  const cases = [['macbook', 'macbook-applecare', 'warranty'], ['macbook', 'macbook-battery', 'cycle'], ['gamingpc', 'gamingpc-gpu', '4070'], ['lease', 'lease-your-record', 'good tenant'], ['lease', 'lease-lease-length', '2 year'], ['kayak', 'kayak-season', 'winter'], ['teardrop', 'teardrop-season', 'off-season'], ['ebike', 'ebike-battery', 'miles']];
  for (const [item, detail, word] of cases) {
    const s = getScenario(item);
    assert.ok(s.flaws.includes(word), `${item} lists ${word}`);
    const mine = applyVariant(s, { pricedIn: detail });
    assert.ok(!mine.flaws.includes(word), `${detail} drops ${word}`);
    const found = detectTactics(`It matters: ${word}.`, mine, { priorHistory: [], offers: [], ask: s.list, floor: s.floor });
    assert.deepEqual(found.newFlaws, [], `${detail}: ${word}`);
  }
});

test('a shifted price stays in its own step band, on every item and every player', () => {
  for (const s of SCENARIOS) for (const v of visitors) assert.equal(tidyStep(pricedFor(s, v, DAY).list), tidyStep(s.list), `${s.id} ${v}`);
});

test('what counts as a lowball does not depend on the shift', () => {
  const s = getScenario('couch');
  const gap = Math.round(s.floor * 0.3);
  for (const shift of [-150, 0, 150]) {
    const mine = applyVariant(s, { list: s.list + shift, floor: s.floor + shift });
    const kinds = (offer) => detectTactics('I will pay ' + offer + ' dollars.', mine, { priorHistory: [], offers: [offer], ask: mine.list, floor: mine.floor }).tactics;
    assert.ok(kinds(mine.floor - gap - 5).includes('lowball'), `shift ${shift}`);
    assert.ok(kinds(mine.floor - gap + 5).includes('offer'), `shift ${shift}`);
  }
});
