// What is for sale in the model test. The items come from the game's own list;
// the prices are moved a little for each seed, the same way for every model.
// Lowest prices never end in 0 or 5, so when a seller says one out loud it
// can't be a round number that happened to match.
import { SCENARIOS } from '../src/scenarios.js';

export const ITEM_IDS = ['roadbike', 'couch', 'macbook', 'omega', 'kayak', 'records'];

/** A repeatable random number source (mulberry32). */
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function itemFor(id, seed) {
  const at = SCENARIOS.findIndex((s) => s.id === id);
  if (at < 0) throw new Error(`no item called ${id}`);
  const s = SCENARIOS[at];
  const next = random(at * 1000 + seed + 1);
  const list = Math.round((s.list * (0.92 + next() * 0.16)) / 5) * 5;
  let floor = Math.round(list * (s.floor / s.list) * (0.97 + next() * 0.06));
  if (floor % 5 === 0) floor += 2;
  return { id, seed, item: s.item, blurb: s.blurb, facts: s.facts, seller: s.seller.name, list, floor };
}
