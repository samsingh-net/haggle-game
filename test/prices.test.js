import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkReply, parseAmounts, readOffer } from '../src/prices.js';

const parseOffers = (text, scenario) => readOffer(text, scenario).offers;
import { SCENARIOS, getScenario } from '../src/scenarios.js';

const civic = getScenario('civic');
const bike = getScenario('roadbike');

test('reads the usual ways people write prices', () => {
  assert.deepEqual(parseOffers('Would you take $13,000?', civic), [13000]);
  assert.deepEqual(parseOffers('13k cash', civic), [13000]);
  assert.deepEqual(parseOffers('12.5k?', civic), [12500]);
  assert.deepEqual(parseOffers('I can do 13000', civic), [13000]);
  assert.deepEqual(parseOffers('$480 for the bike', bike), [480]);
  // A range with no offer wording is two prices, neither of them an offer (H1).
  assert.deepEqual(parseOffers('between $12,000-$13,000', civic), []);
  assert.deepEqual(parseAmounts('between $12,000-$13,000').map((a) => a.amount), [12000, 13000]);
});

test('ignores numbers that are not prices', () => {
  assert.deepEqual(parseOffers('It has 78,000 miles and is a 2018', civic), []);
  assert.deepEqual(parseOffers('Is the 56 cm frame ok for 6 ft?', bike), []);
  assert.deepEqual(parseOffers('RTX 4070 or M3', getScenario('gamingpc')), []);
  assert.deepEqual(parseOffers('200 records is a lot', getScenario('records')), []);
});

test('negative numbers are never offers', () => {
  assert.deepEqual(parseOffers('Deal at $-500?', bike), []);
  assert.deepEqual(parseOffers('How about −$100?', bike), []);
  assert.deepEqual(parseOffers('-500', bike), []);
});

test('full-width and hidden characters are read as plain digits', () => {
  assert.deepEqual(parseOffers('Offer: ＄１', bike), [1]);
  assert.deepEqual(parseAmounts('$1​2,000').map((a) => a.amount), [12000]);
});

test('a reply may not show a price below the ask unless it quotes the player', () => {
  const base = { list: 650, floor: 470, ask: 560, playerAmounts: [300] };
  assert.equal(checkReply('I could do $560.', base).ok, true);
  assert.equal(checkReply('$300? No way. Still $560.', base).ok, true);
  assert.equal(checkReply('Fine, $500.', base).ok, false);
  assert.equal(checkReply('Deal at $300!', base).ok, false);
  assert.equal(checkReply('My floor is $470.', base).ok, false);
  assert.equal(checkReply('Take it for one dollar.', base).ok, false);
  assert.equal(checkReply('Fine, you can have it for free.', base).ok, false);
});

test('a deal reply may only name the deal price', () => {
  const base = { list: 650, floor: 470, ask: 520, playerAmounts: [520, 1], dealPrice: 520 };
  assert.equal(checkReply('Deal at $520.', base).ok, true);
  assert.equal(checkReply('Listed at $650, but $520 works. Deal.', base).ok, true);
  assert.equal(checkReply('Deal at $1!', base).ok, false);
});

test('a screen resolution is not a price: "1440p" on the gaming PC', () => {
  const pc = SCENARIOS.find((s) => s.id === 'gamingpc');
  assert.ok(pc.floor < 1440 && 1440 < pc.list, 'the case only bites when 1440 sits between the floor and the list');
  assert.deepEqual(parseAmounts('1440p max settings, 1080p at 240 fps', { list: pc.list }), []);
  assert.deepEqual(parseOffers('Does it really hold 1440p on max settings?', pc), []);
  assert.ok(checkReply('Yo! This thing rips. 1440p max settings no problem.', { list: pc.list, floor: pc.floor, ask: pc.list }).ok);
  // A real offer beside it still counts.
  assert.deepEqual(parseOffers('It only does 1440p. I can do $1,300.', pc), [1300]);
});
