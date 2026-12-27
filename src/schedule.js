// The daily item pipeline: what plays on which day, and a check that every
// item is fit to play. `npm run schedule` prints both (scripts/schedule.js).
import { addDays, puzzleFor } from './daily.js';
import { moodFor, STEP_BOUNDS } from './moods.js';
import { checkReply } from './prices.js';
import { SCENARIOS } from './scenarios.js';

// The seller's room to move, as a share of the list price. Outside this a
// price is almost surely a typo (a dropped digit, or a floor a dollar under).
const ROOM = { min: 0.05, max: 0.6 };

const filled = (v) => typeof v === 'string' && v.trim() !== '';
const wholeDollars = (v) => Number.isInteger(v) && v > 0;

/** What is wrong with these items: [{ id, problem }], empty when all is well. */
export function checkItems(items = SCENARIOS) {
  const found = [];
  const seen = new Set();
  for (const s of items) {
    const say = (problem) => found.push({ id: String(s?.id ?? '?'), problem });
    if (!filled(s.id) || !/^[a-z0-9]+$/.test(s.id)) say('id must be lowercase letters and digits');
    else if (seen.has(s.id)) { say('id is used by another item'); continue; }
    seen.add(s.id);
    for (const field of ['item', 'blurb', 'opening']) if (!filled(s[field])) say(`${field} is empty`);
    if (!filled(s.seller?.name) || !filled(s.seller?.style)) say('seller needs a name and a style');
    if (!Array.isArray(s.flaws) || s.flaws.length === 0 || !s.flaws.every(filled)) say('flaws needs at least one weakness');
    if (!wholeDollars(s.list)) say('list must be a whole number of dollars');
    if (!wholeDollars(s.floor)) say('floor must be a whole number of dollars');
    if (wholeDollars(s.list) && wholeDollars(s.floor)) {
      const room = (s.list - s.floor) / s.list;
      if (s.floor >= s.list) say('floor must be under the list price');
      else if (room < ROOM.min || room > ROOM.max) say(`room to haggle is ${Math.round(room * 100)}% of the list price; expected ${ROOM.min * 100}% to ${ROOM.max * 100}%`);
      // The opening line goes through the same check as any seller reply.
      if (filled(s.opening) && !checkReply(s.opening, { list: s.list, floor: s.floor, ask: s.list }).ok) say('opening names a price under the list price');
    }
    if (!(s.maxDropShare >= STEP_BOUNDS.min && s.maxDropShare <= STEP_BOUNDS.max)) say(`maxDropShare must be ${STEP_BOUNDS.min} to ${STEP_BOUNDS.max}`);
  }
  return found;
}

/** The days from `from`, each with its number, item, seller, mood and which round of the items it is. */
export function scheduleFor({ from, days = 30, launchDate, items = SCENARIOS } = {}) {
  return Array.from({ length: days }, (_, i) => {
    const { day, number, scenario } = puzzleFor(addDays(from, i), launchDate);
    return {
      day, number,
      id: scenario.id, item: scenario.item, seller: scenario.seller.name,
      mood: moodFor(day, scenario.id)?.label ?? '',
      round: Math.floor((number - 1) / items.length) + 1,
    };
  });
}
