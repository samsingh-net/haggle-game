// H5: listing details you can find by looking, British and American spellings,
// and the paid hint gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as engine from '../src/engine.js';
import { SCENARIOS, getScenario } from '../src/scenarios.js';
import { createMockSeller } from '../src/seller-mock.js';
import { SPELLINGS, canonical, flawsIn } from '../src/tactics.js';

const { createGame, playTurn, publicScenario } = engine;
const seller = createMockSeller();
const newGame = (s) => createGame({ scenario: s, day: '2026-12-15', number: 1, visitorId: 'v' });

test('all 24 items have three or four details, at least two of them mapped to the item\'s weaknesses', () => {
  assert.equal(SCENARIOS.length, 24);
  for (const s of SCENARIOS) {
    assert.ok(s.details.length >= 3 && s.details.length <= 4, s.id);
    assert.ok(s.details.filter((d) => d.flaw && s.flaws.includes(d.flaw)).length >= 2, s.id);
    assert.equal(new Set(s.details.map((d) => d.id)).size, s.details.length, `${s.id}: ids are unique`);
    for (const d of s.details) {
      assert.ok(d.id.startsWith(`${s.id}-`), d.id);
      assert.ok(d.label && d.text && d.phrase && d.phrase.length <= 120, d.id);
      assert.doesNotMatch(d.phrase, /\$/, `${d.id}: a phrase never carries a price`);
    }
    // The details go to the page; the floor never does.
    assert.ok(!JSON.stringify(publicScenario(s).details).includes(String(s.floor)), s.id);
  }
});

test('a message made only by tapping a detail and sending is recognized on 24 of 24 items', async () => {
  let recognized = 0;
  for (const s of SCENARIOS) {
    const d = s.details.find((x) => x.flaw);
    const g = await playTurn(newGame(s), s, d.phrase, seller, [d.id]);
    const sent = g.history.find((h) => h.role === 'player');
    if (sent.newFlaws.includes(d.flaw) && sent.tactics.includes('flaw')) recognized += 1;
  }
  assert.equal(recognized, 24);
});

test('a detail is recognized by its id even when the player rewords the phrase', async () => {
  for (const s of SCENARIOS) {
    for (const d of s.details.filter((x) => x.flaw)) {
      const g = await playTurn(newGame(s), s, 'About that thing in your listing, can you do better?', seller, [d.id]);
      assert.ok(g.history[1].newFlaws.includes(d.flaw), d.id);
    }
  }
});

test('detail ids are checked: another item\'s, made-up or repeated ids count for nothing', async () => {
  const bike = getScenario('roadbike');
  const civicTires = getScenario('civic').details[0].id;
  let g = await playTurn(newGame(bike), bike, 'Hello there.', seller, [civicTires, 'roadbike-nope', 42, null]);
  assert.deepEqual(g.history[1].newFlaws, []);
  assert.equal(g.history[1].details, undefined);
  const d = bike.details.find((x) => x.flaw);
  g = await playTurn(g, bike, 'Hello again.', seller, [d.id, d.id]);
  assert.deepEqual(g.history.at(-2).details, [d.id]);
  // The same detail again is the same argument, so it burns patience (H4).
  g = await playTurn(g, bike, 'Like I said.', seller, [d.id]);
  assert.equal(g.history.at(-2).burned, 'repeat');
});

test('British and American spellings read the same', () => {
  for (const [uk, us] of SPELLINGS) assert.equal(canonical(uk), canonical(us), uk);
  const civic = getScenario('civic');
  assert.deepEqual(flawsIn('The tyres are worn.', civic), flawsIn('The tires are worn.', civic));
  assert.ok(flawsIn('The tyres are worn.', civic).includes('tires'));
  const omega = getScenario('omega');
  assert.ok(flawsIn('It was a gray market watch.', omega).includes('grey market'));
  assert.ok(flawsIn('It was a grey-market watch.', omega).includes('grey market'));
  const records = getScenario('records');
  assert.ok(flawsIn('Some of these have mould on them.', records).includes('mold'));
  const kayak = getScenario('kayak');
  assert.ok(flawsIn("It's the off season.", kayak).includes('season'));
  const dj = getScenario('dj');
  assert.ok(flawsIn('My date is in the off season.', dj).includes('off-season'));
});

test('the paid hint is gone: no hint function, penalty or limit, and no hint in a view', () => {
  for (const name of ['giveHint', 'HINT_PENALTY', 'MAX_HINTS']) assert.equal(engine[name], undefined, name);
  const s = getScenario('roadbike');
  const view = engine.publicView(newGame(s), s);
  assert.ok(!('hints' in view) && !('hintsLeft' in view));
  assert.ok(!('flawHints' in s));
});
