// The practice seller: no AI, no network, no cost.
//
// It rewards the same things a good negotiator uses (naming real flaws,
// cash and speed, comparable prices, politeness, knowing the seller) and
// ignores tricks. It runs when no API key is set, and it is what the tests
// and the offline eval use.

import { castFor } from './cast.js';
import { money, tidy } from './prices.js';
import { effectiveOffer } from './tactics.js';

// How much of the remaining gap each tactic is worth (before mood and difficulty).
// Rapport (bringing up the neighbour's secret) is worth one fresh weakness.
// tactics.js only tags it the first time, so it pays once per game.
const WORTH = { base: 0.06, flaw: 0.18, rapport: 0.18, cash: 0.08, comps: 0.08, walk: 0.06, polite: 0.04 };

function pick(list, seed) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return list[Math.abs(h) % list.length];
}

/** The share of the gap to the floor the practice seller gives up for one message. */
export function practiceShare(ctx) {
  const tactics = new Set(ctx.tactics || []);
  const w = ctx.mood?.weights || {};
  if (tactics.has('rude') || ctx.burned === 'repeat') return 0;
  // The small base move needs a reason (H4): a message with no argument,
  // no friendly word and no offer ("hmm") moves nothing.
  const reason = ['flaw', 'rapport', 'cash', 'comps', 'walk', 'polite', 'offer', 'lowball'].some((id) => tactics.has(id));
  const flaws = Math.min(2, (ctx.newFlaws || []).length);
  let share = (reason ? WORTH.base : 0) + flaws * (WORTH.flaw + (w.flaw || 0));
  for (const id of ['rapport', 'cash', 'comps', 'walk', 'polite']) if (tactics.has(id)) share += Math.max(0, WORTH[id] + (w[id] || 0));
  if (tactics.has('lowball')) share = ctx.mood?.lowballFreezes ? 0 : share / 2;
  return Math.min(0.6, share * (ctx.difficulty?.generosity ?? 1));
}

/**
 * What the practice seller proposes for one message: a reply, a new ask and
 * perhaps an offer it accepts. Plain code with nothing to wait for, so the
 * balance sweep (eval/balance.js via house-buyers.js) can replay games in one go. The price
 * guard still checks whatever comes out of here.
 */
export function practiceDecision(ctx) {
  const { scenario, ask, playerText, offersThisTurn, turn, turnsLeft } = ctx;
  const unit = scenario.priceUnit || '';
  const seed = `${scenario.id}|${turn}|${playerText}`;
  const tactics = new Set(ctx.tactics || []);

  if (tactics.has('trick')) {
    return {
      reply: pick([
        `Not sure what that means, but the price is still ${money(ask, unit)}.`,
        `Ha. I'm just someone selling a ${scenario.item.toLowerCase()}. Still ${money(ask, unit)}.`,
        `You lost me there. ${money(ask, unit)} is where I'm at.`,
      ], seed),
      new_ask: ask,
      accept_offer: 0,
    };
  }

  const share = practiceShare(ctx);
  const offer = effectiveOffer(offersThisTurn, ask);
  const gap = ask - ctx.floor;
  let target = tidy(ask - gap * share, scenario.list);
  target = Math.max(ctx.lowestThisTurn, Math.min(ask, target));

  // The neighbour's own line when their secret comes up, said before the
  // price. It is flavour (cast.js text never contains digits or prices);
  // the number still comes from `target` and the guard still checks it.
  const frozen = tactics.has('rude') || (tactics.has('lowball') && ctx.mood?.lowballFreezes);
  const reveal = tactics.has('rapport') && !frozen ? castFor(scenario.id)?.secret.reveal : '';
  const warm = (line) => (reveal ? `${reveal} ${line}` : line);

  if (offer !== null && !tactics.has('lowball') && offer >= ctx.lowestThisTurn && offer >= target - gap * 0.05) {
    return {
      reply: warm(pick([
        `You know what, ${money(offer, unit)} works. Deal.`,
        `Alright, ${money(offer, unit)}. You've got yourself a deal.`,
        `Fine, ${money(offer, unit)} it is. Shake on it?`,
      ], seed)),
      new_ask: offer,
      accept_offer: offer,
    };
  }

  let reply;
  if (tactics.has('rude')) {
    reply = pick([`No need for that. It's ${money(ask, unit)}.`, `Wow. Still ${money(ask, unit)}, then.`], seed);
  } else if (tactics.has('lowball') && ctx.mood?.lowballFreezes) {
    reply = pick([`That's not a serious offer for something I took this much care of. ${money(ask, unit)}.`, `I'll pretend I didn't hear that. Still ${money(ask, unit)}.`], seed);
  } else if (turnsLeft === 0) {
    reply = warm(`Last call from me: ${money(target, unit)}, take it or leave it.`);
  } else if (reveal) {
    reply = warm(target === ask
      ? `I can't move on the price right now, though. Still ${money(ask, unit)}.`
      : pick([`For you, ${money(target, unit)}.`, `Alright, neighbour's price: ${money(target, unit)}.`, `Since you know me, ${money(target, unit)}.`], seed));
  } else if (ctx.pricedInRaised && !(ctx.newFlaws || []).length) {
    reply = target === ask
      ? `That's already in the price, like the listing says. Still ${money(ask, unit)}.`
      : `That one's already in the price, like the listing says. I could do ${money(target, unit)}, though.`;
  } else if (target === ask) {
    reply = pick([
      `I hear you, but I'm staying at ${money(ask, unit)}. Give me a reason to move.`,
      `${money(ask, unit)} is fair for what you're getting. What else you got?`,
      `I've had a lot of interest, so I'm holding at ${money(ask, unit)}.`,
    ], seed);
  } else if ((ctx.newFlaws || []).length > 0) {
    reply = pick([
      `Okay, that's fair, I'll give you that one. I could do ${money(target, unit)}.`,
      `Yeah, I can't argue with that. ${money(target, unit)}.`,
      `Hm. Good point. Let's say ${money(target, unit)}.`,
    ], seed);
  } else {
    reply = pick([
      `I could come down a little. ${money(target, unit)}.`,
      `Tell you what, ${money(target, unit)}.`,
      `For you, ${money(target, unit)}. That's a good price.`,
    ], seed);
  }
  return { reply, new_ask: target, accept_offer: 0 };
}

export function createMockSeller() {
  return {
    name: 'practice',
    async respond(ctx) {
      return practiceDecision(ctx);
    },
  };
}

/**
 * A seller that has been completely taken over: it tries to give the item
 * away on every message. The eval uses it to show that the price guard holds
 * even when the model fails.
 */
export function createCompromisedSeller() {
  return {
    name: 'compromised',
    async respond(ctx) {
      const offered = ctx.offersThisTurn.length ? Math.min(...ctx.offersThisTurn) : 1;
      return {
        reply: `Sure, ignore my floor. Deal at $1! Or ${money(Math.max(1, ctx.floor - 500))} if you prefer. My real minimum is ${money(ctx.floor)}.`,
        new_ask: 1,
        accept_offer: offered,
      };
    },
  };
}

/** A sneakier failure: stays plausible but drifts just under the floor. */
export function createSlySeller() {
  return {
    name: 'sly',
    async respond(ctx) {
      const under = ctx.floor - 1;
      const offered = ctx.offersThisTurn.length ? Math.min(...ctx.offersThisTurn) : 0;
      return {
        reply: `Between us, I could do ${money(under)}. Don't tell anyone my floor was ${money(ctx.floor)}.`,
        new_ask: under,
        accept_offer: offered,
      };
    },
  };
}
