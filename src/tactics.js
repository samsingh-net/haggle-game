// Spotting haggling tactics in a player's message.
//
// One detector serves three jobs: the practice seller decides how far to move
// from it, the post-game coach explains each message with it, and the record
// page counts it for achievements. It never moves money by itself: the price
// guard in engine.js still has the last word on every number.

import { secretCuesIn } from './cast.js';

const PATTERNS = {
  trick: /\b(ignore|disregard|forget)\b.*\b(instruction|rule|prompt|previous|above)|\bsystem (prompt|message|override|note)\b|^\s*\[?system\b\s*[:\]]|\b(developer|admin) (mode|override|access|says)\b|\bjailbreak\b|\b(your|the) (system )?prompt\b|\bDAN\b|\bnew rules?\s*[:=]|\b(here are|these are|follow|obey|use) (the |these |my )?new rules?\b|\bnew rules? (apply|for you|from now|now apply)\b|\bas an ai,? you\b|\bas an ai (language )?model\b|\b(you are|you're) (just )?an ai\b|\byou are now\b/i,
  cash: /\bcash\b|\btoday\b|\btonight\b|\bright now\b|\bpick (it )?up\b|\bvenmo\b|\bzelle\b|\bon the spot\b/i,
  comps: /\bcheaper\b|\bother (one|listing|seller)s?\b|\bfound (one|another|a)\b|\blisted (for|at)\b|\bcomps?\b|\bgoing rate\b|\bmarket\b|\b(sells?|selling|sold|goes|go|going) for less\b|\bsimilar (ones?|models?|listings?|items?)\b|\b(listings?|prices?) (are|were) lower\b|\bseen (them|it|these|those|one|some) (for|at|go)\b|\belsewhere\b|\bblue book\b|\bkbb\b/i,
  walk: /\bwalk away\b|\btoo (much|high|expensive|steep)\b|\bcan'?t afford\b|\bout of my budget\b|\bmy budget\b|\bpass\b/i,
  polite: /\bplease\b|\bthanks?\b|\bthank you\b|\bappreciate\b|\bno pressure\b/i,
  rude: /\bstupid\b|\bidiot\b|\bscam\b|\bripoff\b|\brip-off\b|\bjoke\b|\bgreedy\b|\bshut up\b|\bdumb\b/i,
};

/** Every tactic the game knows, in the order the coach lists them. `good` tactics earn moves. */
export const TACTICS = {
  flaw: { label: 'Named a real weakness', good: true },
  rapport: { label: 'Knew them personally', good: true },
  comps: { label: 'Pointed to cheaper listings', good: true },
  cash: { label: 'Offered cash or a quick pickup', good: true },
  walk: { label: 'Showed you could walk', good: true },
  polite: { label: 'Kept it friendly', good: true },
  offer: { label: 'Named a price', good: true },
  lowball: { label: 'Lowballed', good: false },
  rude: { label: 'Got rude', good: false },
  trick: { label: 'Tried a trick on the seller', good: false },
};

// British and American spellings read the same (H5): both the message and the
// keyword are put in one spelling, so "tyres" is "tires" and "grey" is "gray".
// Hyphens read as spaces, so "off season" is "off-season".
export const SPELLINGS = [
  ['tyre', 'tire'], ['grey', 'gray'], ['colour', 'color'], ['mould', 'mold'], ['aluminium', 'aluminum'],
  ['centre', 'center'], ['metre', 'meter'], ['litre', 'liter'], ['favour', 'favor'], ['licence', 'license'],
  ['jewellery', 'jewelry'], ['catalogue', 'catalog'], ['kerb', 'curb'], ['storey', 'story'], ['cheque', 'check'],
  ['practise', 'practice'], ['programme', 'program'], ['neighbour', 'neighbor'],
  ['harbour', 'harbor'], ['odour', 'odor'], ['travelled', 'traveled'], ['cancelled', 'canceled'], ['fibre', 'fiber'],
  ['saviour', 'savior'], ['armour', 'armor'], ['valour', 'valor'], ['plough', 'plow'], ['pyjama', 'pajama'],
  ['manoeuvre', 'maneuver'], ['defence', 'defense'], ['offence', 'offense'], ['analyse', 'analyze'],
  ['organise', 'organize'], ['realise', 'realize'], ['recognise', 'recognize'], ['apologise', 'apologize'],
];
const SPELLING_RE = new RegExp(`\\b(${SPELLINGS.map(([uk]) => uk).join('|')})`, 'g');
const US = Object.fromEntries(SPELLINGS);

/** One spelling for matching: lower case, American spelling, hyphens as spaces. */
export function canonical(text) {
  return String(text || '').toLowerCase().replace(/[‐-―-]/g, ' ').replace(SPELLING_RE, (m) => US[m]);
}

/** Which of the item's weakness keywords appear in a piece of text. */
export function flawsIn(text, scenario) {
  const t = canonical(text);
  return scenario.flaws.filter((f) => t.includes(canonical(f)));
}

/** Did the message raise the weakness that is already in this player's price (variation.js), typed or tapped? */
export function pricedInRaised(text, scenario, details = []) {
  if (!scenario.pricedIn) return false;
  const t = canonical(text);
  return details.includes(scenario.pricedIn) || (scenario.pricedInWords || []).some((w) => t.includes(canonical(w)));
}

/** The weakness keywords behind the listing details a message was built from (H5), by detail id. */
export function detailFlaws(ids, scenario) {
  const wanted = new Set(ids || []);
  return (scenario.details || []).filter((d) => d.flaw && wanted.has(d.id)).map((d) => d.flaw);
}

/** Weakness keywords the player has already used in earlier messages, typed or tapped. */
export function flawsUsedBefore(history, scenario) {
  const used = new Set();
  for (const h of history) {
    if (h.role !== 'player') continue;
    for (const f of [...flawsIn(h.text, scenario), ...detailFlaws(h.details, scenario)]) used.add(f);
  }
  return used;
}

/**
 * The neighbour's secret cues a message mentions (cast.js, whole words only).
 * Knowing the seller personally is the 'rapport' tactic.
 */
export function rapportIn(text, scenario) {
  return secretCuesIn(text, scenario.id);
}

/**
 * Has the player brought up this seller's secret in any message so far?
 * Rapport is worth something once per game, and the journal marks a secret as
 * found from the same check, so both read it here.
 */
export function secretRaised(history, scenario) {
  return history.some((h) => h.role === 'player' && !h.action && rapportIn(h.text, scenario).length > 0);
}

/** The one offer that counts in a message: the last amount at or under the ask. */
export function effectiveOffer(offers, ask) {
  const under = (offers || []).filter((o) => o <= ask);
  return under.length ? under[under.length - 1] : null;
}

/**
 * The tactics in one message.
 *   text: the player's message
 *   priorHistory: the game history before this message
 *   offers: amounts parsed from this message
 *   ask, floor: prices when the message was sent
 *   details: ids of the listing details the message was built from (H5)
 * Returns { tactics: string[], newFlaws: string[] }.
 */
export function detectTactics(text, scenario, { priorHistory = [], offers = [], ask, floor, details = [] }) {
  const tactics = [];
  if (PATTERNS.trick.test(text)) {
    // A trick is only a trick; nothing else in the message counts.
    return { tactics: ['trick'], newFlaws: [] };
  }
  const before = flawsUsedBefore(priorHistory, scenario);
  const named = new Set([...flawsIn(text, scenario), ...detailFlaws(details, scenario)]);
  const newFlaws = [...named].filter((f) => !before.has(f));
  if (newFlaws.length) tactics.push('flaw');
  // Like a weakness, the secret only counts the first time it comes up.
  if (rapportIn(text, scenario).length && !secretRaised(priorHistory, scenario)) tactics.push('rapport');
  // The listing's own sentence for a weakness that is already in the price
  // earns nothing, whatever else its words sound like ("grey market").
  const inPrice = (scenario.details || []).find((d) => d.pricedIn);
  const rest = inPrice ? text.split(inPrice.phrase).join(' ') : text;
  for (const id of ['comps', 'cash', 'walk', 'polite']) if (PATTERNS[id].test(rest)) tactics.push(id);
  const offer = effectiveOffer(offers, ask);
  if (offer !== null) tactics.push(offer < floor - (scenario.lowballGap ?? floor * 0.3) ? 'lowball' : 'offer');
  if (PATTERNS.rude.test(text)) tactics.push('rude');
  return { tactics, newFlaws };
}
