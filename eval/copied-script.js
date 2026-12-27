// SIMULATED. How does one player's script do when other players send it word
// for word? Free and offline: the practice seller only, never Claude. It
// checks the per-player variation (src/variation.js) two ways:
//   copied: the author plays the sharp house buyer on their own listing; 200
//           other players send the same five messages, then take the price.
//   even:   every player plays the sharp buyer on their own listing. The
//           scores should match, or the variation made the game uneven.
// Run: node eval/copied-script.js

import { createService } from '../src/service.js';
import { createMemoryStore } from '../src/memory-store.js';
import { createMockSeller } from '../src/seller-mock.js';
import { BUYERS } from '../src/house-buyers.js';
import { getScenario } from '../src/scenarios.js';
import { pricedFor } from '../src/variation.js';

const DAYS = ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'];
const COPIERS = Array.from({ length: 200 }, (_, i) => `copier-${i}`);
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

async function play(service, visitor, lines) {
  let view = service.startDaily(visitor).view;
  const sent = [];
  for (let i = 0; i < 5 && view.status === 'open'; i += 1) {
    const text = typeof lines === 'function' ? lines(view, i) : lines[i];
    if (!text) break;
    sent.push(text);
    view = await service.act(visitor, view.id, 'message', { text });
  }
  if (view.status === 'open' || view.status === 'final') view = await service.act(visitor, view.id, 'accept');
  return { score: view.result?.score ?? 0, sent };
}

const rows = [];
for (const day of DAYS) {
  const fresh = () => createService({ store: createMemoryStore(), seller: createMockSeller(), now: () => new Date(`${day}T15:00:00Z`) });
  const item = getScenario(fresh().today('anyone').scenario.id);
  const sharpOn = (visitor) => { const mine = pricedFor(item, visitor, day); return (view, i) => BUYERS.sharp(mine, { ask: view.ask }, i); };

  const copied = fresh();
  const author = await play(copied, 'author', sharpOn('author'));
  const scores = [];
  for (const c of COPIERS) scores.push((await play(copied, c, author.sent)).score);

  const even = fresh();
  const own = [];
  for (const c of COPIERS) own.push((await play(even, c, sharpOn(c))).score);

  rows.push({
    day, item: item.id, author: author.score,
    'copied: median': median(scores), 'copied: lowest': Math.min(...scores),
    'copied: % at or above author': Math.round((100 * scores.filter((s) => s >= author.score).length) / scores.length),
    'own listing: lowest': Math.min(...own), 'own listing: highest': Math.max(...own),
  });
}
console.log('SIMULATED: practice seller, 200 players a day. Not real players, not Claude.');
console.table(rows);
