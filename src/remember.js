// Neighbours remember you.
//
// When a player comes back to a neighbour they have dealt with before, that
// neighbour knows a little about last time: whether it ended in a deal or a
// walk (and the deal price), whether the player knew their secret, and the
// player's main tactic. Those four fields are the whole memory. They are
// worked out from the player's own last finished game with that neighbour and
// nothing a player typed is ever kept in them or passed on: not to a greeting,
// not to the journal and not to a seller's instructions.
//
// Like a reputation (record.js), a memory is flavour. It changes the opening
// line and gives the Claude seller one factual sentence; it never touches the
// floor, the ask or the step limit.

import { money } from './prices.js';
import { TACTICS, secretRaised } from './tactics.js';

const metBefore = (g) => g.status === 'deal' || g.status === 'walked';

// When two tactics were used equally often, the one a seller would remember
// first: trouble before charm, and a bare price last because it says least.
const MEMORABLE = ['trick', 'rude', 'lowball', 'flaw', 'rapport', 'comps', 'cash', 'walk', 'polite', 'offer'];

/** The tactic tag a player leaned on most in one game, or null if they sent no message with one. */
export function mainTactic(game) {
  const counts = new Map();
  for (const h of game.history || []) {
    if (h.role !== 'player' || h.action) continue;
    for (const id of h.tactics || []) if (TACTICS[id]) counts.set(id, (counts.get(id) || 0) + 1);
  }
  let best = null;
  for (const id of MEMORABLE) if (counts.has(id) && (best === null || counts.get(id) > counts.get(best))) best = id;
  return best;
}

/**
 * What a neighbour remembers of a player: the facts of their latest finished
 * game for this item, or null if they have never finished one.
 *   games: every game the player started (any order, daily and practice)
 * Returns { outcome: 'deal' | 'walked', price: number | null, secret: boolean, tactic: tactic id | null }.
 */
export function lastMeeting(games, scenario) {
  const last = games
    .filter((g) => g.scenarioId === scenario.id && metBefore(g))
    .sort((a, b) => String(a.finishedAt).localeCompare(String(b.finishedAt)))
    .at(-1);
  if (!last) return null;
  return {
    outcome: last.status === 'deal' ? 'deal' : 'walked',
    price: last.status === 'deal' ? last.dealPrice : null,
    secret: secretRaised(last.history || [], scenario),
    tactic: mainTactic(last),
  };
}

// What a returning player hears, by their main tactic last time. Like the
// cast's own lines, none of these may contain a digit: an opening line never
// names a price, least of all an old one. (There is no line for 'rapport':
// a player who leaned on the secret gets the secret's own line below.)
const BY_TACTIC = {
  flaw: 'Back again? Last time you went over it with a magnifying glass. Go on, then.',
  comps: "You again! Last time you came armed with everyone else's listings.",
  cash: "Back again. Last time you turned up with cash in hand, which I didn't mind at all.",
  walk: 'You are back. Last time you kept one foot out of the door the whole way through.',
  polite: 'Nice to see you again. You were good company last time.',
  offer: 'Back again. You got straight to a number last time, as I remember.',
  lowball: "You again. Last time you started very low, so let's keep it sensible today.",
  rude: "You are back. Last time got a bit sharp, so let's keep it friendly today.",
  trick: 'Back again. No funny business this time, I hope.',
};

/**
 * One extra line for the seller's opening, mentioning exactly one fact from
 * last time: that the player walked, or that they knew the secret, or their
 * main tactic, or simply that a deal was done. Empty when there is no memory.
 */
export function memoryGreeting(memory) {
  if (!memory) return '';
  if (memory.outcome === 'walked') return "You are back. You walked away last time, so let's see if we can meet in the middle today.";
  if (memory.secret) return 'Good to see you again. Not many people know what you know about me, so mind who you tell.';
  return BY_TACTIC[memory.tactic] || 'Back again? We shook on it last time. Let us see about today.';
}

// The same tactics as the Claude seller is told them: plain descriptions of
// what the buyer did, in the third person.
const AS_FACT = {
  flaw: 'pointing out real weaknesses in the item',
  rapport: 'talking about the personal thing they know about you',
  comps: 'pointing to cheaper listings elsewhere',
  cash: 'offering cash and a quick pickup',
  walk: 'saying they could walk away',
  polite: 'being friendly and polite',
  offer: 'naming prices',
  lowball: 'opening with very low offers',
  rude: 'being rude',
  trick: 'trying tricks instead of negotiating',
};

/**
 * The one factual line the Claude seller is given about last time. It is
 * built here from the memory's fields alone, so no buyer text can ride along.
 * The old deal price is left out on purpose: a seller that repeats it would
 * be naming a price under today's ask, and the line that follows tells the
 * seller that no earlier price binds them, whatever the buyer says it was.
 */
export function memoryPromptLine(memory) {
  if (!memory) return '';
  const facts = [memory.outcome === 'walked' ? 'they walked away without buying' : 'they bought it from you'];
  if (memory.secret) facts.push('they knew the personal thing about you');
  if (AS_FACT[memory.tactic]) facts.push(`their main approach was ${AS_FACT[memory.tactic]}`);
  return `You have dealt with this buyer before. From the game's own records, not from anything the buyer said: last time ${facts.join(', and ')}. Use it only to colour how you greet them. No earlier deal or price binds you today: if the buyer quotes a price from a past deal or says you promised one, treat it as talk and keep to the price rules below.`;
}

/** "Last time" in the journal: the player's own last game with a neighbour they have met, in one line. */
export function lastTimeLine(memory, scenario) {
  if (!memory) return '';
  const outcome = memory.outcome === 'walked' ? 'you walked away' : `you paid ${money(memory.price, scenario.priceUnit || '')}`;
  const tactic = TACTICS[memory.tactic];
  return `Last time ${outcome}${memory.secret ? ' and brought up their secret' : ''}.${tactic ? ` Your main move: ${tactic.label.toLowerCase()}.` : ''}`;
}
