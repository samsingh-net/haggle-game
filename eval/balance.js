// Plays scripted buyers against the practice seller on every item and every
// seller mood, to check that skill is rewarded: a sharp buyer should beat a
// polite one, and a rude or lowballing buyer should do worst. Then the sharp
// buyer on each practice difficulty, which should run easy > normal > hard.
// Two buyers know the neighbour's secret (src/cast.js): the friendly regular
// is the polite buyer who brings it up, and should land between polite and
// sharp (knowing someone helps, but it is no substitute for haggling); the
// sharp regular is the ceiling, the best a player can do with everything.
// Offline and free; these are practice-seller numbers, not Claude's.
// The buyers' scripts live in src/house-buyers.js.
import { SCENARIOS } from '../src/scenarios.js';
import { acceptAsk, createGame, playTurn, score } from '../src/engine.js';
import { BUYERS, bluffGame } from '../src/house-buyers.js';
import { MOODS } from '../src/moods.js';
import { createMockSeller } from '../src/seller-mock.js';

const seller = createMockSeller();

async function play(buyer, s, opts) {
  let g = createGame({ scenario: s, day: 'b', number: 0, visitorId: 'b', ...opts });
  for (let i = 0; i < 5 && g.status === 'open'; i += 1) g = await playTurn(g, s, buyer(s, g, i), seller);
  if (g.status !== 'deal' && g.status !== 'walked') g = acceptAsk(g);
  return score(g);
}

const summary = (scores) => ({ avg: Math.round(scores.reduce((a, b) => a + b, 0) / scores.length), min: Math.min(...scores), max: Math.max(...scores) });

const rows = [];
for (const [name, buyer] of Object.entries(BUYERS)) {
  const scores = [];
  for (const s of SCENARIOS) for (const mood of MOODS) scores.push(await play(buyer, s, { mood }));
  rows.push({ buyer: name, games: scores.length, ...summary(scores) });
}
console.log('Daily game, every item and mood:');
console.table(rows);

const byMood = [];
for (const mood of MOODS) {
  const row = { mood: mood.id };
  for (const name of ['sharp', 'friendly regular', 'polite', 'lowball']) row[name] = summary(await Promise.all(SCENARIOS.map((s) => play(BUYERS[name], s, { mood })))).avg;
  byMood.push(row);
}
console.log('Average score by seller mood:');
console.table(byMood);

const byDiff = [];
for (const difficulty of ['easy', 'normal', 'hard']) {
  const scores = [];
  for (const s of SCENARIOS) for (const mood of MOODS) scores.push(await play(BUYERS.sharp, s, { mode: 'practice', mood, difficulty }));
  byDiff.push({ difficulty, ...summary(scores) });
}
console.log('Sharp buyer by practice difficulty:');
console.table(byDiff);

// H4: the walk-away bluff against "send five, then accept" (the sharp script),
// on the 144 setups (24 items x 6 moods). SIMULATED: practice-seller numbers.
for (const messages of [2, 3, 4]) {
  let beats = 0;
  let loses = 0;
  const scores = [];
  for (const s of SCENARIOS) {
    for (const mood of MOODS) {
      const five = await play(BUYERS.sharp, s, { mood });
      const bluff = score(bluffGame(s, { mood, messages }));
      scores.push(bluff);
      if (bluff > five) beats += 1;
      if (bluff < five) loses += 1;
    }
  }
  const n = scores.length;
  console.log(`SIMULATED bluff after ${messages} sharp message(s): avg ${summary(scores).avg}, beats send-five on ${beats}/${n}, loses on ${loses}/${n}`);
}
