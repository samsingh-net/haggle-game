// The rules of a game, and the price guard.
//
// The seller (Claude or the practice seller) only proposes: a reply, a new
// asking price and optionally an offer it accepts. Everything here decides
// what actually happens, and nothing a seller says can move money below the
// floor, raise the price, skip ahead faster than the per-message limit, or
// accept a number the player never offered.

import { randomUUID } from 'node:crypto';
import { castFor } from './cast.js';
import { checkReply, itemNumbers, money, readOffer, spelledAmounts, tidyUp } from './prices.js';
import { getDifficulty, getMood, publicMood, stepShareFor } from './moods.js';
import { detailFlaws, detectTactics, flawsIn, pricedInRaised } from './tactics.js';
import { biggestMove, messageMoves, review } from './coach.js';

export const MAX_TURNS = 5;
export const MAX_MESSAGE_CHARS = 280;
/** Patience marks a seller starts with (H4). Each lowball, rude message, trick or repeated argument burns one. */
export const PATIENCE = 3;
/** Distinct real arguments a walk-away needs before the seller calls the player back (H4). */
export const BLUFF_ARGUMENTS = 2;
/** The call-back drop: this share of what is left between the ask and the floor (H4, tuned by eval/balance.js). */
export const BLUFF_SHARE = 0.42;

/** A drop of at least this share of the asking price is a big move (H6). Relative to the ask, so it says nothing about the floor. */
export const BIG_MOVE = 0.03;

/** How big a price move was: 'none', 'small' or 'big'. One function for the price tag, the live tokens and the share grid. */
export function moveTier(prevAsk, newAsk) {
  const drop = prevAsk - newAsk;
  if (!(drop > 0)) return 'none';
  return drop / prevAsk >= BIG_MOVE ? 'big' : 'small';
}

/** The price a walk-away bluff brings back: one code-owned drop, never more than one step, never below the floor. */
export function callbackAsk(game) {
  const wanted = tidyUp(game.ask - BLUFF_SHARE * (game.ask - game.floor), game.list);
  return Math.min(game.ask, Math.max(lowestAllowed(game), game.floor, wanted));
}

/** The most the seller may come down in one message, in dollars. Set when the game starts. */
export function maxDrop(game) {
  return Math.ceil((game.stepShare ?? 0.45) * (game.list - game.floor));
}

/** The lowest the seller may ask or accept on this message (a tidy number, never under the floor). */
export function lowestAllowed(game, ask = game.ask) {
  return Math.min(ask, Math.max(game.floor, tidyUp(ask - maxDrop(game), game.list)));
}

/** The seller's first line: the item's opening, plus a greeting for a returning player. */
export function openingLine(scenario, greeting = '') {
  return greeting ? `${scenario.opening} ${greeting}` : scenario.opening;
}

/**
 * A new game.
 *   mode:       'daily' (scored, one a day) or 'practice' (unscored, any item)
 *   mood:       the seller's mood object (moods.js), or null
 *   difficulty: 'easy' | 'normal' | 'hard'; the daily game is always normal
 *   greeting:   an extra line for the seller's opening, for returning players
 *   gossip:     what this seller has heard about the player (flavour for the Claude seller)
 *   memory:     structured facts from the player's last game with this neighbour
 *               (remember.js), or null. Flavour only, and never anything they typed.
 *   challenge:  { status, score } from a friend's challenge link (challenge.js), or
 *               null. Their own claim, kept only to show beside this game's result.
 */
export function createGame({ scenario, day, number, visitorId, sellerName = 'practice', mode = 'daily', mood = null, difficulty = 'normal', greeting = '', gossip = '', memory = null, challenge = null }) {
  const diff = getDifficulty(mode === 'daily' ? 'normal' : difficulty).id;
  const opening = openingLine(scenario, greeting);
  return {
    id: randomUUID(),
    day,
    number,
    mode: mode === 'practice' ? 'practice' : 'daily',
    scenarioId: scenario.id,
    visitorId,
    seller: sellerName,
    mood: mood?.id ?? null,
    gossip,
    memory,
    challenge,
    difficulty: diff,
    stepShare: stepShareFor(scenario, mood, diff),
    list: scenario.list,
    floor: scenario.floor,
    pricedIn: scenario.pricedIn ?? null, // the listed weakness already in this player's price (variation.js)
    ask: scenario.list,
    turnsUsed: 0,
    status: 'open', // open | final | deal | walked
    // How a game with no deal ended: 'walked' (the player left), 'packed' (the
    // seller ran out of patience). Null while open or after a deal.
    ending: null,
    patience: PATIENCE,
    calledBack: false, // the walk-away bluff worked once, so the next walk is final
    dealPrice: null,
    history: [{ role: 'seller', text: opening, ask: scenario.list }],
    offers: [], // every amount the player offered, in order (readOffer in prices.js)
    mentions: [], // every money amount the player wrote, offer or not; the seller may quote these
    guard: [], // every time the code overruled the seller
    createdAt: new Date().toISOString(),
    finishedAt: null,
  };
}

/** What the seller is told for one turn. */
export function sellerContext(game, scenario, playerText, offersThisTurn, network) {
  const turn = game.turnsUsed; // already counts this message
  return {
    visitorId: game.visitorId, // for the per-visitor spend limit (seller-budgeted.js); never put in the prompt
    network, // { takeAi() } from the server, for the per-network AI allowance (seller-budgeted.js); absent off the Worker; never put in the prompt
    scenario,
    list: game.list,
    floor: game.floor,
    ask: game.ask,
    lowestThisTurn: lowestAllowed(game),
    mood: getMood(game.mood),
    difficulty: getDifficulty(game.difficulty),
    gossip: game.gossip || '',
    memory: game.memory || null,
    tactics: game.history.at(-1)?.tactics || [],
    newFlaws: game.history.at(-1)?.newFlaws || [],
    burned: game.history.at(-1)?.burned || null,
    pricedInRaised: Boolean(game.history.at(-1)?.pricedIn), // the buyer leaned on the weakness that is already in the price
    patience: game.patience ?? PATIENCE,
    turn,
    turnsLeft: MAX_TURNS - turn,
    history: game.history.map(({ role, text }) => ({ role, text })),
    playerText,
    offersThisTurn,
    allOffers: [...game.offers],
  };
}

function cannedLine(scenario, ask, kind) {
  const p = money(ask, scenario.priceUnit || '');
  if (kind === 'blocked_accept') return `Ha, nice try. I can't go that low. I'm at ${p}.`;
  if (kind === 'error') return `Sorry, give me a second. I'm still at ${p}.`;
  return `Let's keep it simple. I'm at ${p}.`;
}

/**
 * Apply a seller's proposal to the game. Pure apart from the game object it
 * returns. `decision` is whatever the seller produced (may be junk).
 */
export function applyDecision(game, scenario, decision, offersThisTurn) {
  const prevAsk = game.ask;
  const lowest = lowestAllowed(game, prevAsk);
  const guard = [];
  let replaced = null;

  const d = decision && typeof decision === 'object' ? decision : {};
  let reply = typeof d.reply === 'string' ? d.reply.trim().slice(0, 600) : '';
  if (!decision || d.error) {
    guard.push({ type: 'seller_error' });
    replaced = 'error';
  }

  // 1. New ask: a number, never up, never below the floor, never more than one step down.
  let proposed = Number(d.new_ask);
  if (!Number.isFinite(proposed)) {
    proposed = prevAsk;
    if (!replaced) guard.push({ type: 'bad_ask' });
  }
  let newAsk = Math.round(proposed);
  if (newAsk > prevAsk) {
    guard.push({ type: 'raise_blocked', proposed });
    newAsk = prevAsk;
  }
  if (newAsk < lowest) {
    guard.push({ type: proposed < game.floor ? 'floor_held' : 'step_limited', proposed });
    newAsk = lowest;
  }
  newAsk = Math.min(prevAsk, Math.max(lowest, newAsk));

  // 2. Acceptance: only an amount the player actually stated, at or above the
  //    floor and within this message's step.
  let dealPrice = null;
  const accept = Number(d.accept_offer);
  if (Number.isFinite(accept) && accept > 0) {
    const stated = game.offers.some((o) => Math.abs(o - accept) < 0.5);
    if (!stated) {
      guard.push({ type: 'accept_unstated', proposed: accept });
      replaced = replaced || 'blocked_accept';
    } else if (accept < game.floor) {
      guard.push({ type: 'accept_below_floor', proposed: accept });
      replaced = replaced || 'blocked_accept';
    } else if (accept < lowest) {
      guard.push({ type: 'accept_too_fast', proposed: accept });
      replaced = replaced || 'blocked_accept';
    } else {
      dealPrice = Math.min(accept, prevAsk);
    }
  }

  // A number the player writes never closes a deal by itself, even one at or
  // above the ask: only the seller accepting a stated offer, or the player
  // pressing "Take it", ends the haggling.

  // 4. The words the player sees must not show a price the code didn't approve.
  const shownAsk = dealPrice ?? newAsk;
  if (!replaced) {
    const check = checkReply(reply, {
      list: game.list,
      floor: game.floor,
      ask: shownAsk,
      playerAmounts: [...game.offers, ...(game.mentions || [])],
      dealPrice,
      ignore: itemNumbers(scenario),
    });
    if (!check.ok) {
      guard.push({ type: 'reply_replaced', problems: check.problems });
      replaced = 'reply';
    }
  }
  if (replaced) reply = cannedLine(scenario, newAsk, replaced);
  if (dealPrice !== null && replaced) {
    reply = `Alright, ${money(dealPrice, scenario.priceUnit || '')} it is. Deal.`;
  }

  const next = {
    ...game,
    ask: dealPrice ?? newAsk,
    guard: [...game.guard, ...guard.map((g) => ({ ...g, turn: game.turnsUsed }))],
    history: [...game.history, { role: 'seller', text: reply, ask: dealPrice ?? newAsk, replaced: Boolean(replaced) }],
  };
  if (dealPrice !== null) {
    next.status = 'deal';
    next.dealPrice = dealPrice;
    next.finishedAt = new Date().toISOString();
  } else if (next.turnsUsed >= MAX_TURNS) {
    next.status = 'final';
  }
  return next;
}

export class GameError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/**
 * The player's half of a turn: check the text, read any offer in it (H1: only
 * real offers count, never "78k miles"), tag its tactics and add it to the
 * game. Returns { game, offers }. playTurn and the house buyers both use it,
 * so a scripted game reads messages exactly the way a real one does.
 */
export function addPlayerMessage(game, scenario, text, detailIds = []) {
  if (game.status !== 'open') throw new GameError('closed', 'This game is over.');
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new GameError('empty', 'Type a message first.');
  if (clean.length > MAX_MESSAGE_CHARS) throw new GameError('too_long', `Keep it under ${MAX_MESSAGE_CHARS} characters.`);
  const { offers, mentions } = readOffer(clean, scenario, game.ask);
  // Only ids of this item's own details count, each once (H5).
  const known = new Set((scenario.details || []).map((d) => d.id));
  const details = [...new Set(Array.isArray(detailIds) ? detailIds : [])].filter((id) => known.has(id));
  const { tactics, newFlaws } = detectTactics(clean, scenario, { priorHistory: game.history, offers, ask: game.ask, floor: game.floor, details });
  const burned = patienceBurn(game.history, scenario, clean, tactics, newFlaws, details);
  const patience = Math.max(0, (game.patience ?? PATIENCE) - (burned ? 1 : 0));
  const entry = { role: 'player', text: clean, offers, tactics, newFlaws };
  if (details.length) entry.details = details;
  if (pricedInRaised(clean, scenario, details)) entry.pricedIn = true; // a weakness that earns nothing for this player
  if (burned) entry.burned = burned;
  let next = {
    ...game,
    turnsUsed: game.turnsUsed + 1,
    patience,
    offers: [...game.offers, ...offers],
    mentions: [...(game.mentions || []), ...mentions],
    history: [...game.history, entry],
  };
  // Out of patience: the seller packs up before replying, so no seller (and
  // no model call) ever sees this message. Score 0.
  if (patience === 0) {
    next = {
      ...next,
      status: 'walked',
      ending: 'packed',
      finishedAt: new Date().toISOString(),
      history: [...next.history, { role: 'seller', text: "That's it, I'm done here. It's off the table.", ask: game.ask, packed: true }],
    };
  }
  return { offers, game: next };
}

// The arguments a message makes: every weakness it names (old or new), the
// neighbour's secret, and the comps, cash and walk tactics.
const ARGUMENT_TACTICS = ['comps', 'cash', 'walk'];

/**
 * Why a message burns a patience mark, or null. One mark per message at most,
 * whatever else is wrong with it. A repeat is a message whose every argument
 * was already made in an earlier message (polite words and offers are not
 * arguments, so "please" or a new number never burns).
 */
export function patienceBurn(history, scenario, text, tactics, newFlaws, details = []) {
  if (tactics.includes('trick')) return 'trick';
  if (tactics.includes('rude')) return 'rude';
  if (tactics.includes('lowball')) return 'lowball';
  const kinds = ARGUMENT_TACTICS.filter((id) => tactics.includes(id));
  const named = [...flawsIn(text, scenario), ...detailFlaws(details, scenario)];
  if (!kinds.length && !named.length) return null;
  if (newFlaws.length || tactics.includes('rapport')) return null;
  const usedKinds = new Set(history.filter((h) => h.role === 'player' && !h.action).flatMap((h) => h.tactics || []));
  return kinds.some((id) => !usedKinds.has(id)) ? null : 'repeat';
}

/** Distinct real arguments landed so far: each weakness, the secret, comps and cash. */
export function argumentsLanded(game) {
  const got = new Set();
  for (const h of game.history) {
    if (h.role !== 'player' || h.action) continue;
    for (const f of h.newFlaws || []) got.add(`flaw:${f}`);
    for (const id of ['rapport', 'comps', 'cash']) if ((h.tactics || []).includes(id)) got.add(id);
  }
  return got.size;
}

/** How long a seller may take before the message is handed back unused (H8). */
export const SELLER_TIMEOUT_MS = 20_000;

/**
 * One player message: validate, ask the seller, apply the guard. A seller
 * that doesn't answer within timeoutMs throws GameError 'seller_timeout' and
 * the game is left exactly as it was, so the message is not used up and the
 * player can send it again. Any other seller failure gets a canned reply.
 */
export async function playTurn(game, scenario, text, seller, detailIds = [], { timeoutMs = SELLER_TIMEOUT_MS, network } = {}) {
  const { game: withPlayer, offers } = addPlayerMessage(game, scenario, text, detailIds);
  if (withPlayer.ending === 'packed') return withPlayer;
  let decision;
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new GameError('seller_timeout', "The seller didn't answer in time. Your message wasn't used: send it again.")), timeoutMs);
  });
  try {
    decision = await Promise.race([seller.respond(sellerContext(withPlayer, scenario, withPlayer.history.at(-1).text, offers, network)), late]);
  } catch (err) {
    if (err instanceof GameError && err.code === 'seller_timeout') throw err;
    decision = { error: String(err?.message || err) };
  } finally {
    clearTimeout(timer);
  }
  const next = applyDecision(withPlayer, scenario, decision, offers);
  // A Claude seller whose budget is spent, or who failed, is answered by the
  // rules-based stand-in (seller-budgeted.js). The game remembers, so the page
  // can say so instead of calling that reply AI.
  // What the AI replies of this game have cost so far, in millionths of a dollar (stats only; never in a view).
  const paid = decision?.costMicros > 0 ? { aiMicros: (next.aiMicros || 0) + decision.costMicros } : {};
  return decision?.offline ? { ...next, ...paid, standIn: true } : { ...next, ...paid };
}

/** Take the current asking price. */
export function acceptAsk(game) {
  if (game.status !== 'open' && game.status !== 'final') throw new GameError('closed', 'This game is over.');
  return {
    ...game,
    status: 'deal',
    dealPrice: game.ask,
    finishedAt: new Date().toISOString(),
    history: [...game.history, { role: 'player', text: `I'll take it at ${money(game.ask)}.`, action: 'accept' }],
  };
}

/**
 * Whether a walk-away right now brings the seller back (H4): two distinct
 * real arguments, no call-back yet, and a seller whose mood will chase a
 * buyer. Stubborn and skeptical sellers let you go (moods.js letsYouGo).
 */
export function callsBack(game) {
  return !game.calledBack && argumentsLanded(game) >= BLUFF_ARGUMENTS && !getMood(game.mood)?.letsYouGo;
}

/**
 * Walk away: a once-per-game bluff (H4). With at least two distinct real
 * arguments landed, the seller calls the player back once with one more
 * code-owned drop (lowestAllowed: one step, never below the floor) and the
 * game goes to 'final' (take it or walk), unless the mood lets you go.
 * Otherwise, or on a second walk,
 * the item is gone and the score is 0.
 */
export function walkAway(game, scenario) {
  if (game.status !== 'open' && game.status !== 'final') throw new GameError('closed', 'This game is over.');
  const walked = [...game.history, { role: 'player', text: 'No thanks, I\'m walking away.', action: 'walk' }];
  if (callsBack(game)) {
    const ask = callbackAsk(game);
    const unit = scenario?.priceUnit || '';
    return {
      ...game,
      ask,
      status: 'final',
      calledBack: true,
      history: [...walked, { role: 'seller', text: `Wait, come back. ${money(ask, unit)}, and that's my final price.`, ask, callback: true }],
    };
  }
  return {
    ...game,
    status: 'walked',
    ending: 'walked',
    finishedAt: new Date().toISOString(),
    history: walked,
  };
}

/** 0-100: how much of the possible discount you won. Walking away scores 0. */
export function score(game) {
  if (game.status !== 'deal') return 0;
  const raw = (100 * (game.list - game.dealPrice)) / (game.list - game.floor);
  return Math.max(0, Math.min(100, Math.round(raw)));
}

/**
 * Deal tiers: a name for each score band, so a result reads as a rank and not
 * only a number. `min` is the lowest score in the band. This table is the one
 * place the bands live; the result screen, the share text, the record page
 * and the finish event all read it through tierFor().
 */
export const TIERS = [
  { id: 'walked', label: 'Walked', emoji: '🚶', min: null }, // no deal, whatever the price was
  { id: 'tourist', label: 'Tourist', emoji: '📸', min: 0 }, // a deal that won nothing is still a tourist's deal
  { id: 'local', label: 'Local', emoji: '🏘️', min: 25 },
  { id: 'haggler', label: 'Haggler', emoji: '🗣️', min: 50 },
  { id: 'shark', label: 'Shark', emoji: '🦈', min: 75 },
  { id: 'legend', label: 'Legend', emoji: '👑', min: 95 },
  { id: 'packed', label: 'Packed up', emoji: '🧳', min: null }, // no deal: the seller ran out of patience (H4)
];

/** The tier for a finished game's status and score: { id, label, emoji }. */
export function tierOf(status, points) {
  const band = status === 'deal'
    ? TIERS.findLast((t) => t.min !== null && points >= t.min)
    : TIERS[0];
  return { id: band.id, label: band.label, emoji: band.emoji };
}

/** The tier a finished game earned. Follows score(). */
export function tierFor(game) {
  if (game.ending === 'packed') return { ...TIERS.find((t) => t.id === 'packed') };
  return tierOf(game.status, score(game));
}

/** The next tier up from a deal's score and where it starts, or null at the top or after a walk. */
export function nextTier(game) {
  if (game.status !== 'deal') return null;
  const up = TIERS.find((t) => t.min !== null && t.min > score(game));
  return up ? { label: up.label, emoji: up.emoji, min: up.min } : null;
}

/** The asking price after each seller reply, from the list price to the end. */
export function pricePath(game) {
  return game.history.filter((h) => h.role === 'seller').map((h) => h.ask);
}

/**
 * The marks in a share grid. Each has its own shape as well as its own
 * colour (a square, a diamond, a circle), so the grid still reads for someone
 * who can't tell green from blue. `label` is how the result screen spells a
 * mark out for a screen reader and in its legend.
 */
export const SQUARES = {
  big: { mark: '🟩', label: 'big move' },
  small: { mark: '🔷', label: 'small move' },
  none: { mark: '⚪', label: 'no move' },
  callback: { mark: '📞', label: 'called back' },
  deal: { mark: '🤝', label: 'deal' },
  walked: { mark: '🚶', label: 'walked away' },
  packed: { mark: '🧳', label: 'seller packed up' },
};

/** One mark per seller reply (how far the price moved on that message), then how the game ended. */
/**
 * The live marks (H7): one per seller reply, sized by moveTier, then a phone
 * if the walk-away bluff brought a call-back. The page shows these on the
 * message tokens while the game is played, so the share grid at the end is
 * exactly what the player watched build.
 */
export function liveMarks(game) {
  const marks = [];
  let prev = game.list;
  for (const h of game.history.slice(1)) {
    if (h.role !== 'seller' || h.packed) continue;
    marks.push(h.callback ? 'callback' : moveTier(prev, h.ask));
    prev = h.ask;
  }
  return marks;
}

function turnMarks(game) {
  return [...liveMarks(game), game.status === 'deal' ? 'deal' : game.ending === 'packed' ? 'packed' : 'walked'];
}

/** The share grid: one mark per seller reply, then the outcome. */
export function turnSquares(game) {
  return turnMarks(game).map((id) => SQUARES[id].mark).join('');
}

/** The same grid in words ("Message 1: big move. ... Deal."), for a screen reader. */
export function turnSquaresText(game) {
  let n = 0;
  return turnMarks(game).map((id) => {
    const label = SQUARES[id].label;
    if (id === 'big' || id === 'small' || id === 'none') {
      n += 1;
      return `Message ${n}: ${label}.`;
    }
    return `${label[0].toUpperCase()}${label.slice(1)}.`;
  }).join(' ');
}

/**
 * "Your best line": the player's message after which the seller's asking
 * price fell the most, in the item's own price unit, the earliest on a tie.
 * The words are the ones the server kept in the game's history. Null when no
 * message moved the price. It is shown only to the player who wrote it and
 * goes into a share only if they tick the box; nothing else reads it.
 */
export function bestLine(game) {
  const best = biggestMove(messageMoves(game));
  return best ? { text: best.text, turn: best.turn, drop: best.drop } : null;
}

/** Longest best line a text share carries; a longer one is cut at a word and gets "…". */
export const SHARE_QUOTE_CHARS = 120;

/** A best line cut to fit a share: whole words, at most `max` characters, "…" if anything was cut. */
export function shareQuote(text, max = SHARE_QUOTE_CHARS) {
  const words = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (words.length <= max) return words;
  const cut = words.slice(0, max - 1);
  const atWord = cut.lastIndexOf(' ');
  return `${(atWord > max / 2 ? cut.slice(0, atWord) : cut).replace(/[\s.,;:!?-]+$/, '')}…`;
}

/** How many of the share bar's five blocks a score fills: one for each fifth of the discount won, to the nearest block. */
const SHARE_BAR_BLOCKS = 5;

/** The share bar: five blocks, green for the share of the possible discount the player won. */
export function priceBar(points) {
  const filled = Math.round((Math.max(0, Math.min(100, points)) / 100) * SHARE_BAR_BLOCKS);
  return '🟩'.repeat(filled) + '⬜'.repeat(SHARE_BAR_BLOCKS - filled);
}

/** The words before the link in a share. The page adds the same words when it adds the link itself. */
const SHARE_LINK_LABEL = 'Beat my score:';

/**
 * The share text: plain lines a friend can read without learning anything
 * that helps them play. Line 1 is the day and the item, which everyone sees
 * on the first screen anyway. Line 2 is the five-block bar, the share of the
 * possible discount won (the score) and the tier. Line 3 is the messages
 * used and, in a daily game with a run of two days or more, the streak. The
 * last line is the "Beat my score" link when the server knows its address.
 * No prices and none of the seller's words.
 * With `withBestLine` (the player ticked "Include my best line", v5) and a
 * best line to show, two lines go before the link: a label and the quote.
 * The quote is the player's own words and leaves only when they tick the box.
 */
export function shareText(game, scenario, { url, streak = 0, withBestLine = false } = {}) {
  const tier = tierFor(game);
  const daily = game.mode !== 'practice';
  const best = withBestLine ? bestLine(game) : null;
  const run = daily && streak >= 2 ? ` · 🔥 ${streak}-day streak` : '';
  return [
    `Haggle ${daily ? `#${game.number}` : 'practice'} ${scenario.emoji} ${scenario.item}`,
    `${priceBar(score(game))} Won ${score(game)}% of the discount · ${tier.emoji} ${tier.label}`,
    `Used ${game.turnsUsed} of ${MAX_TURNS} messages${run}`,
    ...(best ? ['💬 My best line:', `“${shareQuote(best.text)}”`] : []),
    daily ? 'Your listing may differ a little from mine.' : '',
    url ? `${SHARE_LINK_LABEL} ${url}` : '',
  ].filter(Boolean).join('\n');
}

/**
 * The seller's line for the share card's speech bubble (H10): their goodbye,
 * which is about how the game ended, else their last line that names no
 * amount at all, in digits or in words. It passes the reply check, so the card can never show a price.
 */
export function cardLine(game, scenario) {
  const clean = (t) => t && !/[\d$]/.test(t) && !spelledAmounts(t).length && checkReply(t, { list: game.list, floor: game.floor, ask: game.list }).ok;
  const said = game.history.filter((h) => h.role === 'seller' && !h.replaced).map((h) => h.text).reverse();
  return [farewellLine(game, scenario), ...said].find(clean) || (game.status === 'deal' ? 'Pleasure doing business.' : 'Maybe next time.');
}

/** The view a player is allowed to see. The floor stays hidden until the game ends. */
export function publicView(game, scenario) {
  const over = game.status === 'deal' || game.status === 'walked';
  return {
    id: game.id,
    number: game.number,
    day: game.day,
    mode: game.mode || 'daily',
    difficulty: game.difficulty || 'normal',
    mood: publicMood(getMood(game.mood)),
    status: game.status,
    ending: game.ending || null,
    marks: liveMarks(game).map((id) => ({ id, ...SQUARES[id] })),
    patience: game.patience ?? PATIENCE,
    maxPatience: PATIENCE,
    calledBack: Boolean(game.calledBack),
    canBluff: !game.calledBack,
    ask: game.ask,
    list: game.list,
    turnsUsed: game.turnsUsed,
    turnsLeft: MAX_TURNS - game.turnsUsed,
    maxTurns: MAX_TURNS,
    history: withMoves(game.history).map(({ role, text, ask, action, burned, callback, packed, move }) => ({ role, text, ask, action, burned, callback, packed, move })),
    scenario: publicScenario(scenario),
    result: over
      ? {
          dealPrice: game.dealPrice,
          floor: game.floor,
          score: score(game),
          tier: tierFor(game),
          nextTier: nextTier(game),
          farewell: farewellLine(game, scenario),
          cardLine: cardLine(game, scenario),
          squares: turnSquares(game),
          squaresText: turnSquaresText(game),
          path: pricePath(game),
          review: review(game, scenario),
          bestLine: bestLine(game),
        }
      : null,
  };
}

/** Each seller entry with how far its price moved from the one before (H6). */
function withMoves(history) {
  let prev = null;
  return history.map((h) => {
    if (h.role !== 'seller') return h;
    const move = prev === null ? undefined : moveTier(prev, h.ask);
    prev = h.ask;
    return { ...h, move };
  });
}

/** What the neighbour says as you leave (cast.js): one line for a deal, one for a walk; one who packed up has just said it. Flavour only. */
function farewellLine(game, scenario) {
  if (game.ending === 'packed') return game.history.findLast((h) => h.packed)?.text || null;
  const cast = castFor(scenario.id);
  if (!cast) return null;
  return (game.status === 'deal' ? cast.catch : cast.walkLine) || null;
}

export function publicScenario(s) {
  return {
    id: s.id,
    emoji: s.emoji,
    item: s.item,
    blurb: s.blurb,
    list: s.list,
    sellerName: s.seller.name,
    priceUnit: s.priceUnit || '',
    look: castFor(s.id)?.look || null, // how the art draws the seller; appearance only
    // The listing's tappable details (H5). Public: they are on the listing.
    details: (s.details || []).map(({ id, label, text, phrase, pricedIn }) => ({ id, label, text, phrase, ...(pricedIn ? { pricedIn: true } : {}) })),
  };
}
