// The journal: who on Brindle Street a player has met, which secrets they
// have found, and how much of the season story that has unlocked.
//
// Like the record, it is worked out from the player's own saved games, so
// there is nothing extra to store. You meet a neighbour by finishing any game
// for their item (daily or practice, deal or walk). You find their secret by
// bringing it up in a message in such a game.
//
// What leaves this module is what the player has earned and nothing else: a
// secret's cues are never sent, its reveal only once it is found, and the
// only price here is the player's own last deal with a neighbour they have
// met ("Last time", from remember.js).

import { castFor } from './cast.js';
import { lastMeeting, lastTimeLine } from './remember.js';
import { SCENARIOS, getScenario } from './scenarios.js';
import { NARRATOR, SEASON, milestoneProgress, unlockedChapters } from './story.js';
import { secretRaised } from './tactics.js';

const gameOver = (g) => g.status === 'deal' || g.status === 'walked';

/** The display name for a story line's `who`: a neighbour, the narrator or the player. */
function speakerName(who) {
  if (who === 'you') return 'You';
  if (who === NARRATOR.id) return NARRATOR.name;
  return getScenario(who)?.seller.name || '';
}

const spoken = (lines) => (lines || []).map(({ who, text }) => ({ who, name: speakerName(who), text }));

/**
 * Did the player bring up the neighbour's secret in this game? record.js uses
 * the same check for achievements, so the two pages can't disagree.
 */
export function foundSecret(game) {
  const scenario = getScenario(game.scenarioId);
  return Boolean(scenario && castFor(scenario.id) && secretRaised(game.history || [], scenario));
}

/**
 * Which neighbours these games have met and whose secrets they found.
 * Returns { met: scenario ids in the order first met, found: Set of scenario ids }.
 */
export function neighboursMet(games) {
  const done = games.filter(gameOver).sort((a, b) => String(a.finishedAt).localeCompare(String(b.finishedAt)));
  const met = [];
  const found = new Set();
  for (const g of done) {
    if (!getScenario(g.scenarioId)) continue; // an item that has since been retired
    if (!met.includes(g.scenarioId)) met.push(g.scenarioId);
    if (foundSecret(g)) found.add(g.scenarioId);
  }
  return { met, found };
}

/**
 * The journal for one player.
 *   games: every game they started (any order)
 * Returns {
 *   met, total, secretsFound,
 *   neighbours: [{ id, name, item, emoji, met, lastTime?, look?, bio?, neighbors?, secretFound?, reveal? | tell? }],
 *   story: { title, premise, narrator, chapters: [{ id, name, title, lines }], milestones: { reached, next } },
 * }
 */
export function buildJournal(games) {
  const { met, found } = neighboursMet(games);
  const neighbours = SCENARIOS.map((s) => {
    const entry = { id: s.id, name: s.seller.name, item: s.item, emoji: s.emoji, met: met.includes(s.id) };
    const cast = castFor(s.id);
    // What the neighbour remembers of your last game, for neighbours you have met only.
    if (entry.met) entry.lastTime = lastTimeLine(lastMeeting(games, s), s);
    if (!entry.met || !cast) return entry;
    entry.look = cast.look; // how the art draws them, once met
    entry.bio = cast.bio;
    entry.neighbors = (cast.neighbors || []).map((id) => getScenario(id)?.seller.name).filter(Boolean);
    entry.secretFound = found.has(s.id);
    if (entry.secretFound) entry.reveal = cast.secret.reveal;
    else entry.tell = cast.tell;
    return entry;
  });
  const progress = milestoneProgress(met.length);
  return {
    met: met.length,
    total: SCENARIOS.length,
    secretsFound: found.size,
    neighbours,
    story: {
      title: SEASON.title,
      premise: SEASON.premise,
      narrator: { name: NARRATOR.name, bio: NARRATOR.bio, look: NARRATOR.look },
      chapters: unlockedChapters(met).map((c) => ({ id: c.id, name: speakerName(c.id), title: c.title, lines: spoken(c.lines) })),
      milestones: {
        reached: progress.reached.map((m) => ({ at: m.at, title: m.title, lines: spoken(m.lines) })),
        next: progress.next,
      },
    },
  };
}

/**
 * What one finished game added to the journal, for its result screen:
 * { neighbour, chapter, secret, milestone }. `neighbour` is true when this was
 * the first finished game with this seller, `secret` when it was the first to
 * bring up their secret; `chapter` and `milestone` are the titles of story
 * chapters it unlocked, or null. Like achievements, this stays true however
 * often the result is shown again.
 */
export function journalNews(games, game) {
  const quiet = { neighbour: false, chapter: null, secret: false, milestone: null };
  if (!gameOver(game) || !getScenario(game.scenarioId)) return quiet;
  const earlier = games.filter((g) => g.id !== game.id && gameOver(g) && String(g.finishedAt) <= String(game.finishedAt));
  const before = neighboursMet(earlier);
  const after = neighboursMet([...earlier, game]);
  const id = game.scenarioId;
  const neighbour = !before.met.includes(id);
  const reached = SEASON.milestones.find((m) => before.met.length < m.at && after.met.length >= m.at);
  return {
    neighbour,
    chapter: neighbour ? SEASON.chapters[id]?.title ?? null : null,
    secret: after.found.has(id) && !before.found.has(id),
    milestone: reached ? reached.title : null,
  };
}
