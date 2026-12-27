// Seller moods and practice difficulty.
//
// Each day the seller is in one mood, picked from the date so every player
// meets the same seller. A mood changes two things:
//   step:    how far the seller may move in one message. This one is enforced
//            in code by the price guard, like the floor.
//   weights: which tactics the practice seller rewards more or less. The
//            Claude seller gets the same mood as a line in its instructions.
//   letsYouGo: this seller never calls a walk-away back (H4 retune). The hint
//            says so, so a bluff is a read of the seller, not a free win.
// The player sees the mood and its hint before the first message, so reading
// the seller is part of the skill.
//
// Difficulty only applies to practice games. The daily game is always Normal,
// so scores stay comparable.

export const MOODS = [
  {
    id: 'eager', emoji: '😅', label: 'Eager to sell',
    hint: 'Wants it gone. Moves a little faster than usual.',
    step: 1.2, weights: { cash: 0.04 },
    prompt: 'Today you are eager to sell: you would rather it go today than sit another week, so you move a bit faster than usual when given a reason.',
  },
  {
    id: 'stubborn', emoji: '😤', label: 'Stubborn',
    hint: 'Moves slowly, and won\'t chase you if you walk. Real weaknesses work.',
    step: 0.8, weights: { flaw: 0.04, polite: -0.04, comps: -0.04, walk: -0.04 }, letsYouGo: true,
    prompt: 'Today you are stubborn: you move slowly and only a real weakness in the item really moves you. Friendly chat and comparisons barely do.',
  },
  {
    id: 'chatty', emoji: '😄', label: 'Chatty',
    hint: 'Loves a friendly chat. Kindness pays today.',
    step: 1, weights: { polite: 0.08 },
    prompt: 'Today you are chatty and warm: a friendly, respectful buyer wins you over more than usual.',
  },
  {
    id: 'hurried', emoji: '⏱️', label: 'In a hurry',
    hint: 'Has somewhere to be. Cash and a quick pickup talk.',
    step: 1.1, weights: { cash: 0.1, walk: 0.04, polite: -0.02 },
    prompt: 'Today you are in a hurry: you have somewhere to be, so cash and a quick pickup matter to you more than usual. Keep replies short.',
  },
  {
    id: 'proud', emoji: '🧐', label: 'Proud',
    hint: 'Takes lowballs personally. Respect the item.',
    step: 0.9, weights: { flaw: 0.02, comps: -0.04 }, lowballFreezes: true,
    prompt: 'Today you are proud of this item: a lowball offer insults you and earns nothing, but a respectful buyer who knows the item can still move you.',
  },
  {
    id: 'skeptical', emoji: '🤨', label: 'Skeptical',
    hint: 'Wants proof, and calls a walk-away bluff. Point to real listings.',
    step: 1, weights: { comps: 0.1, walk: -0.04 }, letsYouGo: true,
    prompt: 'Today you are skeptical: claims need backing, so a buyer who points to real comparable listings moves you more than usual, and empty threats less.',
  },
];

export const DIFFICULTIES = {
  easy: { id: 'easy', label: 'Easy', step: 1.3, generosity: 1.3 },
  normal: { id: 'normal', label: 'Normal', step: 1, generosity: 1 },
  hard: { id: 'hard', label: 'Hard', step: 0.7, generosity: 0.75 },
};

/** The biggest and smallest share of (list - floor) a seller may move in one message. */
export const STEP_BOUNDS = { min: 0.2, max: 0.65 };

export function getMood(id) {
  return MOODS.find((m) => m.id === id) || null;
}

export function getDifficulty(id) {
  return DIFFICULTIES[id] || DIFFICULTIES.normal;
}

export function hash(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** The mood for a day's puzzle. Same for every player. */
export function moodFor(day, scenarioId) {
  return MOODS[hash(`${day}|${scenarioId}|mood`) % MOODS.length];
}

/** How far a seller may move in one message for this item, mood and difficulty. Enforced by the price guard. */
export function stepShareFor(scenario, mood, difficulty) {
  const base = scenario.maxDropShare ?? 0.45;
  const raw = base * (mood?.step ?? 1) * getDifficulty(difficulty?.id ?? difficulty).step;
  return Math.round(Math.min(STEP_BOUNDS.max, Math.max(STEP_BOUNDS.min, raw)) * 1000) / 1000;
}

export function publicMood(mood) {
  return mood ? { id: mood.id, emoji: mood.emoji, label: mood.label, hint: mood.hint } : null;
}
