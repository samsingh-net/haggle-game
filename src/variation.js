// Per-player variation on the daily item.
//
// Two things differ a little from player to player, both picked from the
// player's id, the day and the item:
//
// 1. The list price and floor are moved together by the same amount, a few
//    steps up or down. The range between them stays the same, so the most the
//    seller can move in a message and what a score means are the same for
//    everyone. A price in a posted script, or a floor read off someone else's
//    finished game, does not carry over.
// 2. One of the listing's weaknesses is already in the price. It earns
//    nothing, and the listing says so. Every player loses exactly one, and
//    each weakness is worth the same in code, so a well-played game is worth
//    the same for everyone, but a script written around another player's
//    listing wastes a message.

import { hash } from './moods.js';
import { spelledAmounts, tidyStep } from './prices.js';
import { canonical } from './tactics.js';

/** The shifts, in eighths of the range: from half the range down to half the range up. */
const STEPS = [-4, -3, -2, -1, 0, 1, 2, 3, 4];

/** Does the item's own text say its list price? Then the price can't move without the words going wrong. */
function namesItsPrice(scenario) {
  const words = [scenario.blurb, scenario.opening, ...(scenario.facts || []), ...(scenario.details || []).flatMap((d) => [d.text, d.phrase])].filter(Boolean).join(' \n ');
  const digits = (words.replace(/(\d),(?=\d{3})/g, '$1').match(/\d+/g) || []).map(Number);
  return [...digits, ...spelledAmounts(words).map((a) => a.amount)].includes(scenario.list);
}

/** How many dollars this player's list price and floor are moved by, on this day's item. A tidy number; 0 for some players. */
export function priceShift(scenario, visitorId, day) {
  if (namesItsPrice(scenario)) return 0;
  const step = tidyStep(scenario.list);
  const eighths = STEPS[hash(`price|${day}|${scenario.id}|${visitorId}`) % STEPS.length];
  let shift = Math.round((eighths * (scenario.list - scenario.floor)) / 8 / step) * step;
  // Keep the price in its own step band (prices.js tidyStep), so every player's seller moves on the same grid.
  while (shift && tidyStep(scenario.list + shift) !== step) shift -= Math.sign(shift) * step;
  return scenario.floor + shift > 0 ? shift : 0;
}

/** Fewer listed weaknesses than this and none is taken away. */
const MIN_WEAKNESSES = 3;

/**
 * The id of the one listed weakness that is already in the price for this
 * player, or null for an item with too few. It earns nothing for them, and
 * their listing says so.
 */
export function pricedInFor(scenario, visitorId, day) {
  const weak = (scenario.details || []).filter((d) => d.flaw);
  return weak.length >= MIN_WEAKNESSES ? weak[hash(`in-the-price|${day}|${scenario.id}|${visitorId}`) % weak.length].id : null;
}

const PRICED_IN_NOTE = 'Already in the price.';

/**
 * The item as one game plays it: its own list price and floor, and the
 * weakness that is already in the price (a detail id, or null). That detail
 * keeps its place on the listing with a note, stops being a weakness, and
 * every weakness word found in its own text stops counting. The same object
 * when nothing differs.
 */
export function applyVariant(scenario, { list = scenario.list, floor = scenario.floor, pricedIn = null } = {}) {
  const detail = pricedIn ? (scenario.details || []).find((d) => d.id === pricedIn && d.flaw) : null;
  if (list === scenario.list && floor === scenario.floor && !detail) return scenario;
  // A lowball is measured below this player's floor by the item's own gap, so the shift doesn't change what counts as one.
  const lowballGap = Math.round(scenario.floor * 0.3);
  if (!detail) return { ...scenario, list, floor, lowballGap };
  const words = canonical([detail.label, detail.text, detail.phrase].join(' '));
  // Its own keyword, any keyword its words contain, and the synonyms the item lists for it (`covers`).
  const gone = scenario.flaws.filter((f) => f === detail.flaw || (detail.covers || []).includes(f) || words.includes(canonical(f)));
  return {
    ...scenario,
    list,
    floor,
    pricedIn: detail.id,
    pricedInWords: gone,
    lowballGap,
    flaws: scenario.flaws.filter((f) => !gone.includes(f)),
    details: scenario.details.map((d) => {
      if (d !== detail) return d;
      const { flaw, ...rest } = d;
      return { ...rest, text: `${d.text}. ${PRICED_IN_NOTE}`, plain: d.text, pricedIn: true }; // `plain` is the text without the note, for the seller's prompt
    }),
  };
}

/** The daily item as this player gets it. */
export function pricedFor(scenario, visitorId, day) {
  const shift = priceShift(scenario, visitorId, day);
  return applyVariant(scenario, { list: scenario.list + shift, floor: scenario.floor + shift, pricedIn: pricedInFor(scenario, visitorId, day) });
}
