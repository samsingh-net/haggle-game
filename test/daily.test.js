import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LAUNCH_DATE, addDays, etDate, launchDateFrom, nextResetAt, puzzleFor } from '../src/daily.js';
import { SCENARIOS } from '../src/scenarios.js';

test('launch day is #1 and items rotate through every item before repeating', () => {
  const n = SCENARIOS.length;
  assert.equal(n, 24);
  assert.equal(puzzleFor('2026-12-15').number, 1);
  assert.equal(puzzleFor('2026-12-15').scenario.id, SCENARIOS[0].id);
  const seen = new Set();
  for (let i = 0; i < n; i += 1) seen.add(puzzleFor(addDays('2026-12-15', i)).scenario.id);
  assert.equal(seen.size, n);
  assert.equal(puzzleFor(addDays('2026-12-15', n)).scenario.id, SCENARIOS[0].id);
  assert.equal(puzzleFor(addDays('2026-12-15', n)).number, n + 1);
});

test('days before launch play item 1', () => {
  assert.equal(puzzleFor('2026-12-10').number, 1);
  assert.equal(puzzleFor('2026-12-10').scenario.id, SCENARIOS[0].id);
});

test('days roll over at midnight Eastern, including daylight saving changes', () => {
  assert.equal(etDate(new Date('2026-12-15T04:59:00Z')), '2026-12-14');
  assert.equal(etDate(new Date('2026-12-15T05:00:00Z')), '2026-12-15');
  assert.equal(nextResetAt(new Date('2026-12-15T12:00:00Z')).toISOString(), '2026-12-16T05:00:00.000Z');
  // Clocks go forward on March 14, 2027: midnight on the 15th is 04:00 UTC.
  assert.equal(nextResetAt(new Date('2027-03-14T15:00:00Z')).toISOString(), '2027-03-15T04:00:00.000Z');
  // Clocks go back on November 7, 2027: midnight on the 8th is 05:00 UTC.
  assert.equal(nextResetAt(new Date('2027-11-07T15:00:00Z')).toISOString(), '2027-11-08T05:00:00.000Z');
});

test('every item is well formed', () => {
  for (const s of SCENARIOS) {
    assert.ok(s.floor < s.list, s.id);
    assert.ok(s.flaws.length >= 3 && s.details.length >= 3, s.id);
    assert.ok(s.opening && s.seller.name && s.emoji, s.id);
    assert.equal(new Set(SCENARIOS.map((x) => x.id)).size, SCENARIOS.length, 'ids are unique');
    assert.ok(!/\$\d/.test(s.opening) || s.opening.includes(`$${s.list.toLocaleString('en-US')}`), `${s.id} opening may only name the list price`);
  }
});

test('the launch date can be set, so day #1 is the day the game goes public', () => {
  assert.equal(puzzleFor('2027-01-04', '2027-01-04').number, 1);
  assert.equal(puzzleFor('2027-01-04', '2027-01-04').scenario.id, SCENARIOS[0].id);
  assert.equal(puzzleFor('2027-01-06', '2027-01-04').number, 3);
  assert.equal(puzzleFor('2027-01-06', '2027-01-04').scenario.id, SCENARIOS[2].id);
  // Before launch it is still item 1, numbered 1.
  assert.equal(puzzleFor('2027-01-01', '2027-01-04').number, 1);
});

test('a launch date setting is used only when it is a real day', () => {
  assert.equal(launchDateFrom('2027-01-04'), '2027-01-04');
  for (const bad of [undefined, '', 'soon', '2027-1-4', '2027-02-30', '2027-13-01', 20270104]) {
    assert.equal(launchDateFrom(bad, { warn() {} }), LAUNCH_DATE, String(bad));
  }
  const warnings = [];
  launchDateFrom('2027-02-30', { warn: (m) => warnings.push(m) });
  assert.equal(warnings.length, 1);
  launchDateFrom(undefined, { warn: (m) => warnings.push(m) });
  assert.equal(warnings.length, 1, 'an unset date is not worth a warning');
});
