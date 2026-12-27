// Challenge links: "I scored this on that item. Your turn."
//
// A finished game can be turned into a five-character code for a link like
// /?challenge=K7QM2. The code holds the setup (item, seller mood, difficulty)
// and how the sender did (deal or walk, and the score), and nothing else: no
// visitor id, no name, no price. Two players with the same result get the
// same code.
//
// The score in a code is whatever the link says. Anyone can type a code, so
// it is only ever shown back as "their score", next to the friend's own, and
// it never reaches a leaderboard, a record or the stats.
//
// Four characters carry twenty bits, and a fifth is a check character so a
// mistyped code is turned away instead of quietly becoming another challenge:
//
//   bit 19      0 (a later format can set it)
//   bits 13-18  item, by its place in SCENARIOS (room for 64)
//   bits 10-12  seller mood: 0 for none, otherwise its place in MOODS plus one
//   bits 8-9    difficulty: easy, normal, hard
//   bit 7       1 if the sender walked away
//   bits 0-6    score, 0 to 100
//
// The daily rotation already depends on the order of SCENARIOS and MOODS, so
// a code leans on nothing new. Items added at the end keep old links working.

import { tierOf } from './engine.js';
import { CODE_ALPHABET } from './leagues.js';
import { DIFFICULTIES, MOODS } from './moods.js';
import { SCENARIOS } from './scenarios.js';

const CHALLENGE_LENGTH = 5;
const CHALLENGE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CHALLENGE_LENGTH}}$`);
const CHALLENGE_DIFFICULTIES = Object.keys(DIFFICULTIES);
// Odd weights, so changing any one character always changes the check.
const CHECK_WEIGHTS = [1, 3, 5, 7];

function checkCharFor(digits) {
  const sum = digits.reduce((s, d, i) => s + d * CHECK_WEIGHTS[i], 0);
  return CODE_ALPHABET[(sum + 13) % CODE_ALPHABET.length];
}

/**
 * The code for a result, or null if it can't be one (an unknown item, a game
 * that isn't over). A walk always carries a score of 0.
 *   { scenarioId, mood: mood id or null, difficulty, status: 'deal' | 'walked', score }
 */
export function encodeChallenge({ scenarioId, mood = null, difficulty = 'normal', status, score = 0 }) {
  const item = SCENARIOS.findIndex((s) => s.id === scenarioId);
  const moodAt = mood ? MOODS.findIndex((m) => m.id === mood) + 1 : 0;
  const diffAt = CHALLENGE_DIFFICULTIES.indexOf(difficulty);
  if (item < 0 || item > 63 || (mood && moodAt === 0) || diffAt < 0) return null;
  if (status !== 'deal' && status !== 'walked') return null;
  const walked = status === 'walked' ? 1 : 0;
  const points = walked ? 0 : Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  const bits = (item << 13) | (moodAt << 10) | (diffAt << 8) | (walked << 7) | points;
  const digits = [15, 10, 5, 0].map((shift) => (bits >> shift) & 31);
  return digits.map((d) => CODE_ALPHABET[d]).join('') + checkCharFor(digits);
}

/**
 * A typed or pasted code, read back. Returns the same fields encodeChallenge
 * takes, or null for anything that isn't a real code: the wrong length or
 * letters, a failed check character, an item, mood or difficulty that doesn't
 * exist, a score over 100, or a walk that claims points. Never throws.
 */
export function decodeChallenge(raw) {
  if (typeof raw !== 'string' || raw.length > 64) return null;
  const code = raw.toUpperCase().replace(/[\s-]/g, '');
  if (!CHALLENGE_RE.test(code)) return null;
  const digits = [...code.slice(0, 4)].map((ch) => CODE_ALPHABET.indexOf(ch));
  if (checkCharFor(digits) !== code[4]) return null;
  const bits = digits.reduce((n, d) => (n << 5) | d, 0);
  if (bits >> 19) return null; // a format this version doesn't know
  const scenario = SCENARIOS[(bits >> 13) & 63];
  const moodAt = (bits >> 10) & 7;
  const difficulty = CHALLENGE_DIFFICULTIES[(bits >> 8) & 3];
  const walked = (bits >> 7) & 1;
  const points = bits & 127;
  if (!scenario || moodAt > MOODS.length || !difficulty) return null;
  if (points > 100 || (walked && points !== 0)) return null;
  return {
    code,
    scenarioId: scenario.id,
    mood: moodAt ? MOODS[moodAt - 1].id : null,
    difficulty,
    status: walked ? 'walked' : 'deal',
    score: points,
  };
}

/**
 * How the sender did, as a player may see it: their outcome, score and tier.
 * Works from a decoded code or from the two fields a challenge game keeps.
 */
export function challengerView({ status, score }) {
  const walked = status === 'walked';
  const points = walked ? 0 : Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  return { status: walked ? 'walked' : 'deal', score: points, tier: tierOf(walked ? 'walked' : 'deal', points) };
}

/** The line on a challenge card. The score is the sender's own claim, and the card says so beside it. */
export function challengeLine(them, scenario) {
  return them.status === 'walked'
    ? `A neighbour on your street walked away from the ${scenario.item}. Can you get a deal?`
    : `A neighbour on your street scored ${them.score} on the ${scenario.item}. Your turn.`;
}
