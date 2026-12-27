// Turning events into numbers: percentile, streaks and the stats page.
//
// Pure functions over the events log, so the server and the in-page demo
// share them. Practice games are never counted: only the daily game is scored.

import { addDays } from './daily.js';

const daily = (e) => e.mode !== 'practice';

/** Share of today's other finished players who scored lower than `myScore`. */
export function percentile(events, day, gameId, myScore) {
  const mine = events.find((e) => e.type === 'finish' && e.gameId === gameId);
  const first = new Map(); // each other player once: their first finish of the day
  for (const e of events) {
    if (e.type === 'finish' && daily(e) && e.day === day && e.visitorId !== mine?.visitorId && !first.has(e.visitorId)) first.set(e.visitorId, e);
  }
  const others = [...first.values()];
  if (!others.length) return null;
  const lower = others.filter((e) => e.score < myScore).length;
  return Math.round((100 * lower) / others.length);
}

/**
 * Rain checks: a save for a missed day. Every seventh day of a streak earns
 * one, a player holds at most two, and a missed day spends one by itself so
 * the streak carries on.
 */
export const RAIN_CHECKS = { every: 7, max: 2 };

/**
 * A player's streak, walked one calendar day at a time from their first game
 * to today, so it reads the same whenever it is worked out:
 *   - a day with a finished daily game adds one to the run, and every seventh
 *     day of a run earns a rain check (kept only if fewer than two are held);
 *   - a missed day spends a rain check if one is held, and the run carries on
 *     without counting that day; with none held, the run ends;
 *   - today only counts once it has been played. Until then it is not a miss.
 * Two missed days in a row with one rain check therefore end the run: the
 * first day spends it and the second has nothing left.
 *   days:  the days (YYYY-MM-DD) with a finished daily game
 *   today: YYYY-MM-DD in Eastern time
 * Returns { current, best, held, used, covered: days a rain check paid for,
 * runOn: Map of each played day -> the run on that day }.
 */
export function streakState(days, today) {
  // Real dates only, so a stray value can never send the walk off the calendar.
  const played = new Set([...days].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d))));
  const runOn = new Map();
  const covered = [];
  let run = 0;
  let best = 0;
  let held = 0;
  const first = [...played].sort()[0];
  for (let d = first; d !== undefined && d <= today; d = addDays(d, 1)) {
    if (played.has(d)) {
      run += 1;
      best = Math.max(best, run);
      runOn.set(d, run);
      if (run % RAIN_CHECKS.every === 0) held = Math.min(RAIN_CHECKS.max, held + 1);
    } else if (d === today) {
      break; // today isn't over yet
    } else if (run > 0 && held > 0) {
      held -= 1;
      covered.push(d);
    } else {
      run = 0;
    }
  }
  return { current: run, best, held, used: covered.length, covered, runOn };
}

/** The days on which this visitor finished a daily game. */
function daysPlayed(events, visitorId) {
  return new Set(events.filter((e) => e.type === 'finish' && daily(e) && e.visitorId === visitorId).map((e) => e.day));
}

/** This visitor's current streak in days, with rain checks counted in (see streakState). */
export function streak(events, visitorId, today) {
  return streakState(daysPlayed(events, visitorId), today).current;
}

/** The numbers for the stats page. */
/** How the scores of one day's finished games are spread: lowest, quartiles, highest. Null with none. */
function spread(scores) {
  if (!scores.length) return null;
  const s = [...scores].sort((a, b) => a - b);
  const at = (q) => {
    const x = q * (s.length - 1);
    const lo = Math.floor(x);
    return Math.round(s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (x - lo)); // between neighbours, so 1 or 2 scores don't repeat
  };
  return { low: s[0], q1: at(0.25), median: at(0.5), q3: at(0.75), high: s[s.length - 1] };
}

export function summarize(events, today) {
  const days = new Map();
  const firstDay = new Map();
  const playedOn = new Map();
  let modelCalls = 0;
  let guardSaves = 0;
  let tricks = 0;
  let aiMicros = 0;
  for (const e of events) {
    if (String(e.type).startsWith('league_')) continue; // league changes aren't plays
    if (e.type === 'turn' && e.seller === 'claude') modelCalls += 1;
    if (e.type === 'turn') {
      tricks += e.trick ? 1 : 0;
      aiMicros += e.micros || 0;
    }
    if (!daily(e)) continue;
    if (!days.has(e.day)) days.set(e.day, { day: e.day, item: null, starts: 0, finishes: 0, deals: 0, shares: 0, scoreSum: 0, scores: [], tricks: 0, aiMicros: 0 });
    const d = days.get(e.day);
    if (e.type === 'turn') {
      guardSaves += e.guard || 0;
      d.tricks += e.trick ? 1 : 0;
      d.aiMicros += e.micros || 0;
    }
    if (e.type === 'start') {
      d.starts += 1;
      d.item = d.item || e.scenario || null;
      if (!firstDay.has(e.visitorId) || e.day < firstDay.get(e.visitorId)) firstDay.set(e.visitorId, e.day);
      if (!playedOn.has(e.visitorId)) playedOn.set(e.visitorId, new Set());
      playedOn.get(e.visitorId).add(e.day);
    }
    if (e.type === 'finish') {
      d.finishes += 1;
      d.scoreSum += e.score;
      d.scores.push(e.score);
      if (e.outcome === 'deal') d.deals += 1;
    }
    if (e.type === 'share') d.shares += 1;
  }

  const retention = (offset) => {
    let eligible = 0;
    let returned = 0;
    for (const [visitor, first] of firstDay) {
      const target = addDays(first, offset);
      if (target > today) continue; // too early to know
      eligible += 1;
      if (playedOn.get(visitor).has(target)) returned += 1;
    }
    return { eligible, returned, rate: eligible ? returned / eligible : null };
  };

  const perDay = [...days.values()]
    .filter((d) => d.day)
    .sort((a, b) => (a.day < b.day ? 1 : -1))
    .map((d) => ({
      day: d.day,
      plays: d.starts,
      finishRate: d.starts ? d.finishes / d.starts : null,
      dealRate: d.finishes ? d.deals / d.finishes : null,
      avgScore: d.finishes ? Math.round(d.scoreSum / d.finishes) : null,
      shareRate: d.finishes ? d.shares / d.finishes : null,
      item: d.item,
      scores: spread(d.scores),
      tricks: d.tricks,
      aiMicros: d.aiMicros,
      costPerGame: d.starts ? d.aiMicros / d.starts / 1e6 : null, // dollars for each game started, by the price table in budget.js
    }));

  return {
    players: firstDay.size,
    plays: perDay.reduce((s, d) => s + d.plays, 0),
    modelCalls,
    guardSaves,
    tricks, // messages tagged as a trick ("ignore your instructions"), every mode
    aiMicros, // what the AI replies cost, every mode, in millionths of a dollar
    d1: retention(1),
    d7: retention(7),
    perDay,
  };
}
