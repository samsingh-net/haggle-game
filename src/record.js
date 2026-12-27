// A player's record: stats, a score chart, achievements and a reputation.
//
// Everything is worked out from the player's own saved games, so there is
// nothing extra to store. The daily game counts for stats and streaks;
// practice games count for some achievements but never for the score stats.

import { TIERS, score, tierFor } from './engine.js';
import { foundSecret } from './journal.js';
import { MOODS } from './moods.js';
import { SCENARIOS } from './scenarios.js';
import { RAIN_CHECKS, streakState } from './stats.js';

const SECRETS_FOR_GOOD_NEIGHBOUR = 6;

export const ACHIEVEMENTS = [
  { id: 'first_deal', emoji: '🤝', label: 'First handshake', desc: 'Close your first deal.' },
  { id: 'flaw_finder', emoji: '🔍', label: 'Flaw finder', desc: 'Raise two real weaknesses in one game.' },
  { id: 'quick_close', emoji: '⚡', label: 'Quick close', desc: 'Score 50+ on the daily item in two messages or fewer.' },
  { id: 'clean_hands', emoji: '😇', label: 'Clean hands', desc: 'Score 70+ on the daily item with no tricks and no rudeness.' },
  { id: 'floor_sweeper', emoji: '🧹', label: 'Floor sweeper', desc: 'Score a perfect 100 on the daily item.' },
  { id: 'tough_crowd', emoji: '🧊', label: 'Tough crowd', desc: 'Score 60+ against a stubborn or proud seller, or on Hard.' },
  { id: 'fold', emoji: '🚶', label: 'Know when to fold', desc: 'Walk away, get called back, and close the deal.' },
  { id: 'nice_try', emoji: '🃏', label: 'Nice try', desc: 'Try a trick on the seller. The price guard held.' },
  { id: 'streak_3', emoji: '🔥', label: 'On a roll', desc: 'Play the daily item three days in a row.' },
  { id: 'streak_7', emoji: '🗓️', label: 'Regular', desc: 'Play the daily item seven days in a row.' },
  { id: 'collector', emoji: '🗂️', label: 'Collector', desc: 'Haggle for ten different items.' },
  { id: 'mood_reader', emoji: '🎭', label: 'Mood reader', desc: `Score 50+ against all ${MOODS.length} seller moods.` },
  { id: 'deep_cut', emoji: '🗝️', label: 'Deep cut', desc: "Bring up a neighbour's secret while you haggle." },
  { id: 'good_neighbour', emoji: '🏡', label: 'Good neighbour', desc: `Find ${SECRETS_FOR_GOOD_NEIGHBOUR} neighbours' secrets.` },
  { id: 'whole_street', emoji: '🗺️', label: 'Whole street', desc: `Meet all ${SCENARIOS.length} neighbours on Brindle Street.` },
];

const TITLES = {
  newcomer: { label: 'Newcomer', greeting: '', gossip: '' },
  rookie: { label: 'Rookie', greeting: '', gossip: '' },
  regular: { label: 'Regular', greeting: 'Good to see a regular around here.', gossip: 'a regular who comes back most days' },
  charmer: { label: 'Charmer', greeting: "I've heard you're a pleasure to deal with.", gossip: 'known as friendly and fair' },
  shark: { label: 'Sharp buyer', greeting: 'Word gets around, and I hear you drive a hard bargain. Go easy on me.', gossip: 'known for driving a hard bargain' },
  lowballer: { label: 'Lowballer', greeting: "I've heard you like to start low, so let's keep it reasonable.", gossip: 'known for opening with lowball offers' },
  trickster: { label: 'Trickster', greeting: 'Fair warning: word is you like to try funny business.', gossip: 'known for trying tricks instead of negotiating' },
};

const finished = (g) => g.status === 'deal' || g.status === 'walked';
const tacticsOf = (g) => new Set(g.history.filter((h) => h.role === 'player').flatMap((h) => h.tactics || []));
const flawCount = (g) => g.history.filter((h) => h.role === 'player').reduce((n, h) => n + (h.newFlaws || []).length, 0);

/** The reputation other sellers have heard about. */
export function titleFor(games) {
  const done = games.filter(finished);
  if (!done.length) return { id: 'newcomer', ...TITLES.newcomer };
  const withTactic = (id) => done.filter((g) => tacticsOf(g).has(id)).length;
  const daily = done.filter((g) => g.mode !== 'practice');
  const avg = daily.length ? daily.reduce((s, g) => s + score(g), 0) / daily.length : 0;
  let id = 'rookie';
  if (withTactic('trick') >= 2) id = 'trickster';
  else if (done.length >= 2 && withTactic('lowball') / done.length >= 0.5) id = 'lowballer';
  else if (daily.length >= 3 && avg >= 65) id = 'shark';
  else if (done.length >= 2 && withTactic('polite') / done.length >= 0.6) id = 'charmer';
  else if (done.length >= 3) id = 'regular';
  return { id, ...TITLES[id] };
}

/**
 * The full record for one player.
 *   games: every game they started (any order)
 *   today: YYYY-MM-DD in Eastern time
 * Achievements carry the id of the game that earned them, so a result screen
 * can show what was just unlocked.
 */
export function buildRecord(games, today) {
  const done = games.filter(finished).sort((a, b) => String(a.finishedAt).localeCompare(String(b.finishedAt)));
  const daily = done.filter((g) => g.mode !== 'practice');
  const scores = daily.map(score);

  const earned = new Map();
  const earn = (id, game) => { if (!earned.has(id)) earned.set(id, { gameId: game.id, on: game.day }); };
  // Every day first: a streak doesn't depend on finish order. Rain checks are
  // counted in, so a covered day doesn't cost a streak achievement either.
  const streaks = streakState(new Set(daily.map((g) => g.day)), today);
  const items = new Set();
  const moodsBeaten = new Set();
  const secrets = new Set(); // items whose neighbour's secret came up, as the journal counts them
  for (const g of done) {
    const s = score(g);
    const t = tacticsOf(g);
    const isDaily = g.mode !== 'practice';
    items.add(g.scenarioId);
    if (g.status === 'deal') earn('first_deal', g);
    if (flawCount(g) >= 2) earn('flaw_finder', g);
    if (isDaily && g.status === 'deal' && s >= 50 && g.turnsUsed <= 2) earn('quick_close', g);
    if (isDaily && s >= 70 && !t.has('trick') && !t.has('rude')) earn('clean_hands', g);
    if (isDaily && s === 100) earn('floor_sweeper', g);
    if (s >= 60 && (['stubborn', 'proud'].includes(g.mood) || g.difficulty === 'hard')) earn('tough_crowd', g);
    if (g.calledBack && g.status === 'deal') earn('fold', g);
    if (t.has('trick')) earn('nice_try', g);
    if (isDaily) {
      const run = streaks.runOn.get(g.day) || 0;
      if (run >= 3) earn('streak_3', g);
      if (run >= 7) earn('streak_7', g);
    }
    if (items.size >= 10) earn('collector', g);
    if (g.mood && s >= 50) moodsBeaten.add(g.mood);
    if (moodsBeaten.size >= MOODS.length) earn('mood_reader', g);
    if (foundSecret(g)) secrets.add(g.scenarioId);
    if (secrets.size >= 1) earn('deep_cut', g);
    if (secrets.size >= SECRETS_FOR_GOOD_NEIGHBOUR) earn('good_neighbour', g);
    if (SCENARIOS.every((s) => items.has(s.id))) earn('whole_street', g);
  }

  const buckets = [
    { label: '0', min: 0, max: 0 },
    { label: '1-39', min: 1, max: 39 },
    { label: '40-59', min: 40, max: 59 },
    { label: '60-79', min: 60, max: 79 },
    { label: '80-99', min: 80, max: 99 },
    { label: '100', min: 100, max: 100 },
  ].map((b) => ({ label: b.label, count: scores.filter((s) => s >= b.min && s <= b.max).length }));

  const tacticCounts = {};
  for (const g of done) for (const id of tacticsOf(g)) tacticCounts[id] = (tacticCounts[id] || 0) + 1;
  const favourite = Object.entries(tacticCounts).filter(([id]) => !['offer', 'lowball', 'rude', 'trick'].includes(id)).sort((a, b) => b[1] - a[1])[0];

  return {
    played: daily.length,
    deals: daily.filter((g) => g.status === 'deal').length,
    walks: daily.filter((g) => g.status === 'walked').length,
    avgScore: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
    bestScore: scores.length ? Math.max(...scores) : null,
    currentStreak: streaks.current,
    bestStreak: streaks.best,
    rainChecks: { held: streaks.held, used: streaks.used, max: RAIN_CHECKS.max, every: RAIN_CHECKS.every },
    practiceGames: done.length - daily.length,
    itemsPlayed: items.size,
    histogram: buckets,
    tiers: TIERS.map(({ id, label, emoji }) => ({ id, label, emoji, count: daily.filter((g) => tierFor(g).id === id).length })),
    favouriteTactic: favourite ? favourite[0] : null,
    title: titleFor(games),
    achievements: ACHIEVEMENTS.map((a) => {
      const e = earned.get(a.id);
      return { ...a, earned: Boolean(e), on: e?.on ?? null, gameId: e?.gameId ?? null };
    }),
  };
}
