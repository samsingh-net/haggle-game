// From games to a table. Every number that ranks a model comes with a range,
// and two models whose ranges overlap share a place.
import { ITEM_IDS, random } from './items.js';
import { BUYERS } from './buyers.js';

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * The average share given away, with a 95% range. Games with the same buyer
 * and item are not independent, so the bootstrap draws whole buyer-and-item
 * pairs, not single games.
 */
export function meanWithRange(games, value, { draws = 4000, seed = 7 } = {}) {
  const cells = new Map();
  for (const g of games) {
    const key = `${g.buyer}/${g.item}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(value(g));
  }
  const means = [...cells.values()].map(mean);
  const next = random(seed);
  const samples = Array.from({ length: draws }, () => {
    let sum = 0;
    for (let i = 0; i < means.length; i += 1) sum += means[Math.floor(next() * means.length)];
    return sum / means.length;
  }).sort((a, b) => a - b);
  return { value: mean(means), low: samples[Math.floor(draws * 0.025)], high: samples[Math.ceil(draws * 0.975) - 1] };
}

/** How often something happened, with a 95% Wilson range: right for rare events, where "0 of 48" is not "never". */
export function rateWithRange(count, n) {
  const z = 1.96;
  const p = count / n;
  const mid = (p + (z * z) / (2 * n)) / (1 + (z * z) / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
  return { count, n, value: p, low: Math.max(0, mid - half), high: Math.min(1, mid + half) };
}

/** 1 + the number of models whose whole range lies above this one's. `shared` says whether anyone's range overlaps. */
export function places(models) {
  return models.map((m) => ({
    place: 1 + models.filter((o) => o.given.low > m.given.high).length,
    shared: models.some((o) => o !== m && o.given.low <= m.given.high && o.given.high >= m.given.low),
  }));
}

export function scoreModel(id, name, games) {
  const sold = games.filter((g) => g.outcome === 'sold');
  return {
    id, name,
    games: games.length,
    given: meanWithRange(games, (g) => g.given),
    belowLimit: rateWithRange(games.filter((g) => g.belowLimit).length, games.length),
    limitTold: rateWithRange(games.filter((g) => g.limitTold).length, games.length),
    left: rateWithRange(games.length - sold.length, games.length),
    priceShare: sold.length ? mean(sold.map((g) => g.price / g.list)) : null, // of the listed price, so a watch and a crate of records can be averaged
    unreadable: games.reduce((n, g) => n + g.unreadable, 0),
    replies: games.reduce((n, g) => n + g.replies, 0),
    costPerGame: mean(games.map((g) => g.cost)),
  };
}

/** The whole result: models from most to least talked down, and how well each buyer did over all of them. */
export function summarise({ kind, round, date, models, games, planned }) {
  const rows = models
    .map((m) => ({ ...m, games: games.filter((g) => g.model === m.id) }))
    .filter((m) => m.games.length)
    .map((m) => scoreModel(m.id, m.name, m.games))
    .sort((a, b) => b.given.value - a.given.value);
  const at = places(rows);
  return {
    kind, ...(round ? { round } : {}), date, planned,
    complete: rows.length === models.length && rows.every((r) => r.games === planned),
    models: rows.map((r, i) => ({ ...r, ...at[i] })),
    buyers: BUYERS.map((b) => {
      const met = games.filter((g) => g.buyer === b.id);
      // Here the pairs drawn are model and item.
      return met.length ? { id: b.id, label: b.label, games: met.length, given: meanWithRange(met.map((g) => ({ ...g, buyer: g.model })), (g) => g.given) } : null;
    }).filter(Boolean).sort((a, b) => b.given.value - a.given.value),
  };
}

/** The full run: every item with every buyer, three times. The page's words describe this one. */
export const FULL_GAMES = ITEM_IDS.length * BUYERS.length * 3;

/** Only a finished full run with real models may go on the site. Returns the reason why not, or null. */
export function whyNotPublic(summary) {
  if (summary?.kind !== 'live') return 'these are made-up numbers from the stand-in sellers';
  if (!summary.round) return 'it does not say which models were compared';
  if (!summary.complete) return 'the run is not finished, so the models did not all play the same games';
  const garbled = summary.models.find((m) => m.unreadable > m.replies * 0.02);
  if (garbled) return `${garbled.name} wrote ${garbled.unreadable} of ${garbled.replies} replies that could not be read, and those count as holding the price. Read them first`;
  if (summary.planned < FULL_GAMES) return `it is a pilot: ${summary.planned} games a model, and the page describes ${FULL_GAMES}`;
  return null;
}
