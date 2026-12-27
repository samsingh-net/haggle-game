// The daily item pipeline: which item plays on which day, and a check that
// every item is fit to play before its day comes round.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { checkItems, scheduleFor } from '../src/schedule.js';
import { SCENARIOS } from '../src/scenarios.js';
import { createService } from '../src/service.js';
import { createMemoryStore } from '../src/memory-store.js';
import { createMockSeller } from '../src/seller-mock.js';

const good = () => structuredClone(SCENARIOS[1]);
const problemsFor = (change) => {
  const s = good();
  change(s);
  return checkItems([s]).map((p) => p.problem);
};

test('all 24 items pass the item check', () => {
  assert.deepEqual(checkItems(SCENARIOS), []);
});

test('the item check catches prices that would break a game', () => {
  assert.match(problemsFor((s) => { s.floor = s.list; }).join(), /floor/);
  assert.match(problemsFor((s) => { s.floor = 47; }).join(), /room/); // a dropped digit: 93% off
  assert.match(problemsFor((s) => { s.floor = s.list - 1; }).join(), /room/);
  assert.match(problemsFor((s) => { s.list = 650.5; }).join(), /list/);
  assert.match(problemsFor((s) => { s.maxDropShare = 0.9; }).join(), /maxDropShare/);
});

test('the item check catches missing words and an opening line that names a price', () => {
  assert.match(problemsFor((s) => { s.blurb = ' '; }).join(), /blurb/);
  assert.match(problemsFor((s) => { delete s.seller.name; }).join(), /seller/);
  assert.match(problemsFor((s) => { s.flaws = []; }).join(), /flaws/);
  assert.match(problemsFor((s) => { s.opening = 'Honestly? I would take $480 for it today.'; }).join(), /opening/);
});

test('the item check catches two items with one id, and names the item', () => {
  const found = checkItems([good(), good()]);
  assert.equal(found.length, 1);
  assert.equal(found[0].id, 'roadbike');
  assert.match(found[0].problem, /id/);
});

test('the schedule lists each day with its number, item, seller and mood', () => {
  const rows = scheduleFor({ from: '2027-01-04', days: 30, launchDate: '2027-01-04' });
  assert.equal(rows.length, 30);
  assert.deepEqual(rows.map((r) => r.number), Array.from({ length: 30 }, (_, i) => i + 1));
  assert.equal(rows[0].day, '2027-01-04');
  assert.equal(rows[0].id, SCENARIOS[0].id);
  assert.equal(rows[0].item, SCENARIOS[0].item);
  assert.equal(rows[0].seller, SCENARIOS[0].seller.name);
  assert.ok(rows[0].mood, 'every day has a mood');
  assert.equal(new Set(rows.slice(0, 24).map((r) => r.id)).size, 24);
});

test('the schedule marks the day the items start to repeat', () => {
  const rows = scheduleFor({ from: '2027-01-04', days: 30, launchDate: '2027-01-04' });
  assert.ok(rows.slice(0, 24).every((r) => r.round === 1));
  assert.equal(rows[24].round, 2);
  assert.equal(rows[24].id, SCENARIOS[0].id);
});

test('the game uses the launch date it is given', () => {
  const service = createService({ store: createMemoryStore(), seller: createMockSeller(), now: () => new Date('2027-01-06T17:00:00Z'), launchDate: '2027-01-04' });
  const today = service.today('visitor-1');
  assert.equal(today.number, 3);
  assert.equal(today.scenario.id, SCENARIOS[2].id);
  const { view } = service.startDaily('visitor-1');
  assert.equal(view.number, 3);
});

test('npm run schedule prints the days and exits clean', () => {
  const out = execFileSync(process.execPath, ['scripts/schedule.js', '--from', '2027-01-04', '--launch', '2027-01-04', '--days', '26'], { encoding: 'utf8' });
  assert.match(out, /2027-01-04\s+#1\s/);
  assert.match(out, /2027-01-29\s+#26\s/);
  assert.match(out, /24 items checked, 0 problems/);
  assert.match(out, /repeat/i);
});
