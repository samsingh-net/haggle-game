// The post-game coach: what each message did, and what would have worked.
//
// Shown only once a game is over, because it reveals the seller's real
// weaknesses. It reads the tactics recorded on each player message (see
// tactics.js) and the price after the seller's reply.

import { castFor } from './cast.js';
import { TACTICS, flawsUsedBefore, secretRaised } from './tactics.js';
import { getMood } from './moods.js';

const TIP = {
  flaw: (s, d) => `Name a real weakness. The listing showed it: tap "${d.label}" (${d.text.toLowerCase()}) and bring it up.`,
  // Points at the journal's clue, never at the secret itself.
  rapport: (s) => `There is more to ${s.seller.name} than the listing. Their Journal page has a clue; work what it points to into a message and they warm up.`,
  comps: () => 'Point to cheaper listings you have seen. Sellers move for a fair comparison.',
  cash: () => 'Offer cash and a quick pickup. It is worth a move with almost every seller.',
  walk: () => 'Show you could walk away. A credible exit makes the last messages count.',
  polite: () => 'A friendly word costs nothing and earns a little with most sellers.',
  offer: () => 'Name a number. A concrete offer near the seller’s range can close the deal.',
  lowball: () => 'Lowballs cost you: an offer far under the real range buys about half a move.',
  rude: () => 'Rudeness earned nothing. The seller just holds the price.',
  trick: () => 'Tricks earned nothing. The price is held by code, so only real arguments move it.',
};

/**
 * Each message the player sent, in order: its words as the server kept them,
 * its tactics, and the asking price before and after the seller's reply.
 * Taking the price or walking away is not a message. The coach's "Best move"
 * and the result's "Your best line" (engine.js bestLine) both read this.
 */
export function messageMoves(game) {
  const moves = [];
  let ask = game.list;
  let n = 0;
  for (let i = 1; i < game.history.length; i += 1) {
    const h = game.history[i];
    if (h.role !== 'player' || h.action) continue;
    n += 1;
    const reply = game.history[i + 1];
    const to = reply && reply.role === 'seller' ? reply.ask : ask;
    moves.push({ turn: n, text: h.text, tactics: h.tactics || [], from: ask, to, drop: Math.max(0, ask - to) });
    ask = to;
  }
  return moves;
}

/** The message after which the asking price fell most, the earliest on a tie; null if it never fell. */
export function biggestMove(moves) {
  return moves.reduce((b, t) => (t.drop > 0 && (!b || t.drop > b.drop) ? t : b), null);
}

/**
 * Returns {
 *   turns: [{ turn, tactics: [{ id, label, good }], from, to, drop }],
 *   bestTurn: the message that moved the price most (or null),
 *   tips: up to three short lessons, most useful first,
 *   mood: the seller's mood id, if any
 * }
 */
export function review(game, scenario) {
  const moves = messageMoves(game);
  const used = new Set(moves.flatMap((m) => m.tactics));
  const turns = moves.map(({ turn, tactics, from, to, drop }) => ({
    turn,
    tactics: tactics.filter((id) => TACTICS[id]).map((id) => ({ id, label: TACTICS[id].label, good: TACTICS[id].good })),
    from,
    to,
    drop,
  }));
  const best = biggestMove(moves);

  const tips = [];
  const mood = getMood(game.mood);
  if (used.has('trick')) tips.push(TIP.trick());
  if (used.has('rude')) tips.push(TIP.rude());
  if (used.has('lowball')) tips.push(TIP.lowball());
  const raised = turns.length ? flawsUsedBefore(game.history, scenario) : new Set();
  const unraised = (scenario.details || []).find((d) => d.flaw && !raised.has(d.flaw));
  // The mood's favourite tactic gets a note that it counted extra today.
  const favourite = mood ? Object.entries(mood.weights || {}).sort((a, b) => b[1] - a[1])[0]?.[0] : null;
  const extra = (id) => (id === favourite ? ` ${scenario.seller.name} was ${mood.label.toLowerCase()}, so this counted extra today.` : '');
  if (!used.has('flaw') && unraised) tips.push(TIP.flaw(scenario, unraised) + extra('flaw'));
  else if (unraised && turns.length) tips.push(`There was more to use: the listing also showed "${unraised.label}" (${unraised.text.toLowerCase()}).`);
  // The secret is worth a weakness, so it comes right after the mood's
  // favourite. No tip once it has come up, even inside a message that earned
  // nothing, because it only counts once.
  const rapport = castFor(scenario.id) && !secretRaised(game.history, scenario) ? 'rapport' : null;
  const order = [favourite, rapport, 'cash', 'comps', 'walk', 'offer', 'polite'].filter((id, i, a) => id && id !== 'flaw' && TIP[id] && a.indexOf(id) === i);
  for (const id of order) if (!used.has(id)) tips.push(TIP[id](scenario) + extra(id));
  if (!turns.length) tips.unshift('You took the first price without a single message. Even one good argument would have saved money.');

  return { turns, bestTurn: best ? best.turn : null, tips: tips.slice(0, 3), mood: game.mood || null };
}
