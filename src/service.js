// What the game does, apart from HTTP. The server and the in-page demo both
// call this, so they behave the same way. Every method takes the visitor id
// (an anonymous cookie on the server, a random id saved in the demo page).

import { LAUNCH_DATE, etDate, nextResetAt, puzzleFor } from './daily.js';
import { GameError, acceptAsk, addPlayerMessage, createGame, openingLine, playTurn, publicScenario, publicView, score, shareText, tierFor, walkAway } from './engine.js';
import { MOODS, getMood, moodFor, publicMood } from './moods.js';
import { SCENARIOS, getScenario } from './scenarios.js';
import { percentile, streak, summarize } from './stats.js';
import { applyVariant, pricedFor } from './variation.js';
import { buildJournal, journalNews } from './journal.js';
import { buildRecord, titleFor } from './record.js';
import { leaderboard, nickname } from './leaderboard.js';
import { LEAGUE_LIMITS, cleanLeagueCode, cleanLeagueName, leagueIndex, newLeagueCode, publicLeague } from './leagues.js';
import { challengeLine, challengerView, decodeChallenge, encodeChallenge } from './challenge.js';
import { lastMeeting, memoryGreeting } from './remember.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];
const CHALLENGE_LOCKED = "That challenge is for today's item, and you haven't played today's game yet. Play today's game first, then come back to this link.";

/**
 * Who plays the seller, as the page may know it: 'claude' or 'practice'. The
 * page uses it to say plainly whether an AI is on the other side. Anything
 * that isn't Claude is rules in code (the test sellers included).
 */
const publicSeller = (name) => (name === 'claude' ? 'claude' : 'practice');

// A list entry has no seller look: lists draw items only, and a look there
// would show a neighbour's face before the player has met them.
function listedScenario(s) {
  const { look, ...rest } = publicScenario(s);
  return rest;
}

/**
 *   store:        store.js or memory-store.js
 *   seller:       { name, respond(ctx) }
 *   now:          clock, for tests
 *   random:       0..1, for the mood of a free practice game
 *   publicUrl:    added to share text
 *   dailyCallCap: most Claude seller calls per day across all players
 *   launchDate:   the day that is #1 (YYYY-MM-DD, Eastern)
 */
/**
 * The item a game is played on, as that game has it. A daily game's prices
 * and its already-in-the-price weakness are the player's (variation.js) and
 * are kept on the game, so a finished game reads the same whatever the rule
 * becomes later.
 */
function scenarioOf(game) {
  return applyVariant(getScenario(game.scenarioId), { list: game.list, floor: game.floor, pricedIn: game.pricedIn ?? null });
}

const TOO_MANY_TODAY = 'Too many new games have started from your network today. Come back tomorrow, or play a practice item.';

export function createService({ store, seller, now = () => new Date(), random = Math.random, publicUrl = '', dailyCallCap = Infinity, sellerTimeoutMs, launchDate = LAUNCH_DATE } = {}) {
  const puzzleOn = (day) => puzzleFor(day, launchDate);
  const callsByDay = new Map();
  const locks = new Map(); // game id -> the action running on it
  const today = () => etDate(now());
  const leagueLog = leagueIndex();
  const leagueState = () => leagueLog.read(store.events());

  // A league by a typed code, but only for its members. A wrong code, a closed
  // league and someone else's league all look the same, so codes can't be probed.
  function ownLeague(visitorId, rawCode) {
    const code = cleanLeagueCode(rawCode);
    const league = code ? leagueState().get(code) : null;
    if (!league || !league.members.has(visitorId)) throw new GameError('no_league', 'No league of yours has that code.');
    return league;
  }

  // One action at a time per game. Without this, a hint or an accept sent
  // while a slow seller reply is in flight would be overwritten by that reply.
  async function withLock(id, fn) {
    const before = locks.get(id) || Promise.resolve();
    let release;
    const mine = new Promise((r) => { release = r; });
    const chain = before.then(() => mine);
    locks.set(id, chain);
    await before;
    try {
      return await fn();
    } finally {
      release();
      if (locks.get(id) === chain) locks.delete(id);
    }
  }

  // Today's item stays out of practice until the visitor has finished today's
  // game, so practice can't be used to learn its floor first.
  function todayLocked(visitorId, scenarioId) {
    const puzzle = puzzleOn(today());
    if (puzzle.scenario.id !== scenarioId) return false;
    const id = store.gameIdFor(visitorId, puzzle.day);
    const game = id ? store.getGame(id) : null;
    return !game || (game.status !== 'deal' && game.status !== 'walked');
  }

  // A challenge for today's own daily game: today's item, today's mood, on
  // normal (H10). Those are played as the daily game, not as practice.
  function sameDay(c) {
    const puzzle = puzzleOn(today());
    return c.scenarioId === puzzle.scenario.id && (c.mood || null) === (moodFor(puzzle.day, puzzle.scenario.id)?.id ?? null) && c.difficulty === 'normal';
  }

  // A challenge code off a link, checked field by field (challenge.js). A
  // broken one gets a friendly answer, never a crash.
  function readChallenge(rawCode) {
    const c = decodeChallenge(rawCode);
    if (!c) throw new GameError('bad_challenge', "That challenge link doesn't work. It may have been cut short on the way. Ask your friend to send it again, or play today's item.");
    return c;
  }

  function ownGame(visitorId, id) {
    const game = typeof id === 'string' ? store.getGame(id) : null;
    if (!game || game.visitorId !== visitorId) throw new GameError('not_found', 'Game not found.');
    return game;
  }

  function viewFor(game) {
    const scenario = scenarioOf(game);
    const view = publicView(game, scenario);
    const events = store.events();
    if (view.result) {
      const daily = game.mode !== 'practice';
      view.result.percentile = daily ? percentile(events, game.day, game.id, score(game)) : null;
      // A link a friend can open to play this same setup. Any finished game has
      // one, and it is the link in the share text (H10): a friend opening it on
      // the same day plays the same daily game.
      const code = encodeChallenge({ scenarioId: game.scenarioId, mood: game.mood, difficulty: game.difficulty, status: game.status, score: score(game) });
      const url = publicUrl ? `${publicUrl.replace(/\/+$/, '')}/?challenge=${code}` : '';
      view.result.challenge = code;
      // The run as of this game's own day, so its share says the same thing whenever it is opened.
      const run = daily ? streak(events, game.visitorId, game.day) : 0;
      view.result.share = shareText(game, scenario, { url, streak: run });
      // The same text with the player's best line added (v5), for when they tick
      // "Include my best line". Only this player's own view carries it.
      view.result.shareWithLine = view.result.bestLine ? shareText(game, scenario, { url, streak: run, withBestLine: true }) : null;
      // Where this game sits in each of the player's leagues, for the result screen.
      view.result.leagues = daily
        ? leagueState().of(game.visitorId).map((l) => {
            const board = leaderboard(events, game.day, game.visitorId, { only: l.members });
            return { name: l.name, rank: board.you.rank, of: board.total };
          })
        : [];
      view.result.journal = journalNews(store.gamesFor(game.visitorId), game);
      // If this game answered a friend's challenge: your score beside theirs.
      // Theirs is whatever their link said, so it is shown and nothing more.
      view.result.versus = game.challenge ? { you: score(game), them: challengerView(game.challenge) } : null;
    }
    view.challenge = game.challenge ? challengerView(game.challenge) : null;
    view.streak = streak(events, game.visitorId, today());
    view.resetsAt = nextResetAt(now()).toISOString();
    // A game still going is answered by whoever is the seller now; a finished
    // one keeps the seller it was played against.
    // 'standin': Claude was the seller, but the stand-in answered at least once in this game.
    view.seller = game.standIn ? 'standin' : publicSeller(view.result ? game.seller : seller.name);
    return view;
  }

  function finish(game) {
    if (store.events().some((e) => e.type === 'finish' && e.gameId === game.id)) return; // once per game
    store.record({
      type: 'finish',
      day: game.day,
      gameId: game.id,
      visitorId: game.visitorId,
      mode: game.mode,
      scenario: game.scenarioId,
      mood: game.mood,
      difficulty: game.difficulty,
      outcome: game.status,
      score: score(game),
      tier: tierFor(game).id,
      price: game.dealPrice,
      turns: game.turnsUsed,
    });
  }

  // How a seller greets this visitor. A neighbour you have dealt with before
  // greets you from their own memory of it (remember.js); a stranger only has
  // your reputation to go on.
  function greetingFor(visitorId, scenario) {
    const games = store.gamesFor(visitorId);
    const title = titleFor(games);
    const memory = lastMeeting(games, scenario);
    return { greeting: memory ? memoryGreeting(memory) : title.greeting, gossip: title.gossip, memory };
  }

  function start(visitorId, { scenario, day, number, mode, mood, difficulty, challenge = null }) {
    const { greeting, gossip, memory } = greetingFor(visitorId, scenario);
    const game = createGame({
      scenario, day, number, visitorId, sellerName: seller.name, mode, mood, difficulty,
      greeting, gossip, memory, challenge,
    });
    store.saveGame(game);
    store.record({ type: 'start', day, gameId: game.id, visitorId, mode: game.mode, scenario: scenario.id, mood: game.mood, difficulty: game.difficulty });
    return game;
  }

  function useSellerCall() {
    if (seller.name !== 'claude') return;
    const day = today();
    const used = callsByDay.get(day) || 0;
    if (used >= dailyCallCap) throw new GameError('market_closed', 'The market is closed for today. Come back tomorrow.');
    callsByDay.set(day, used + 1);
  }

  async function actNow(visitorId, id, action, body, network) {
    let game = ownGame(visitorId, id); // read again: an earlier action may have changed it
    const scenario = scenarioOf(game);
    if (action === 'message') {
      if (game.status !== 'open') throw new GameError('closed', 'This game is over.');
      addPlayerMessage(game, scenario, body.text, body.details); // an empty or over-long message is refused here, before a seller call is counted
      useSellerCall();
      const before = game.guard.length;
      const paidBefore = game.aiMicros || 0;
      game = await playTurn(game, scenario, body.text, seller, body.details, { ...(sellerTimeoutMs ? { timeoutMs: sellerTimeoutMs } : {}), network });
      store.saveGame(game);
      store.record({ type: 'turn', day: game.day, gameId: game.id, visitorId, mode: game.mode, seller: seller.name, turn: game.turnsUsed, ask: game.ask, guard: game.guard.length - before,
        micros: (game.aiMicros || 0) - paidBefore, // what this reply cost (0 for the practice seller and the stand-in)
        ...(game.history.findLast((h) => h.role === 'player')?.tactics.includes('trick') ? { trick: true } : {}), // a flagged trick attempt (tactics.js)
      });
      if (game.status === 'deal' || game.status === 'walked') finish(game);
      return viewFor(game);
    }
    if (action === 'accept' || action === 'walk') {
      game = action === 'accept' ? acceptAsk(game) : walkAway(game, scenario);
      store.saveGame(game);
      if (game.status === 'deal' || game.status === 'walked') finish(game);
      return viewFor(game);
    }
    if (action === 'share') {
      if (game.status !== 'deal' && game.status !== 'walked') throw new GameError('not_over', 'Finish the game first.');
      // Counted once per game: pressing Share again adds nothing to the log.
      if (!game.shared) {
        store.saveGame({ ...game, shared: true });
        store.record({ type: 'share', day: game.day, gameId: game.id, visitorId, mode: game.mode });
      }
      return { ok: true };
    }
    throw new GameError('not_found', 'Unknown action.');
  }

  return {
    sellerName: seller.name,

    /** Today's item, its seller's mood, and the visitor's daily game if they started it. */
    today(visitorId, day = today()) {
      const puzzle = puzzleOn(day);
      const id = store.gameIdFor(visitorId, puzzle.day);
      const game = id ? store.getGame(id) : null;
      return {
        number: puzzle.number,
        day: puzzle.day,
        scenario: publicScenario(pricedFor(puzzle.scenario, visitorId, puzzle.day)), // this player's price, the one their game will start at
        mood: publicMood(moodFor(puzzle.day, puzzle.scenario.id)),
        seller: publicSeller(seller.name),
        // The seller's first line, so the page can show them already talking
        // before any game exists; the game starts with this same line.
        opening: openingLine(puzzle.scenario, greetingFor(visitorId, puzzle.scenario).greeting),
        game: game ? viewFor(game) : null,
        streak: streak(store.events(), visitorId, today()),
        resetsAt: nextResetAt(now()).toISOString(),
        you: nickname(visitorId),
      };
    },

    /**
     * Start (or resume) the daily game: one per player per day. `replay` is
     * for local testing only. `mayStart`, if given, is asked only when a new
     * game would be made, and a false answer refuses it.
     */
    startDaily(visitorId, { day = today(), replay = false, challenge, mayStart } = {}) {
      const puzzle = puzzleOn(day);
      // A same-day challenge link plays today's game with the friend's claim beside it (H10).
      let claim = null;
      if (challenge !== undefined && challenge !== null && challenge !== '') {
        const c = readChallenge(challenge);
        if (!sameDay(c) || puzzle.day !== today()) throw new GameError('bad_challenge', "That challenge is for another setup. Open it from the link to play it as practice.");
        claim = { status: c.status, score: c.score };
      }
      const existing = store.gameIdFor(visitorId, puzzle.day);
      if (existing && !replay) {
        let game = store.getGame(existing);
        // An unfinished game with no challenge yet takes this one.
        if (claim && !game.challenge && (game.status === 'open' || game.status === 'final')) {
          game = { ...game, challenge: claim };
          store.saveGame(game);
        }
        return { status: 200, view: viewFor(game) };
      }
      // A new daily game, so a new player as far as the cookie goes. The server
      // may say this network has started enough of those today (`mayStart`);
      // coming back to a game already started never gets here.
      if (!replay && mayStart && !mayStart()) return { status: 429, view: { error: 'too_many_today', message: TOO_MANY_TODAY } };
      const game = start(visitorId, {
        scenario: pricedFor(puzzle.scenario, visitorId, puzzle.day), day: puzzle.day, number: puzzle.number, mode: 'daily',
        mood: moodFor(puzzle.day, puzzle.scenario.id), difficulty: 'normal', challenge: claim,
      });
      return { status: 201, view: viewFor(game) };
    },

    /**
     * What a challenge link holds, for the card a friend lands on: the item,
     * the setup, how the sender says they did, and whether it can be played
     * yet (today's item waits until the friend has finished today's game).
     */
    challenge(visitorId, rawCode) {
      const c = readChallenge(rawCode);
      const scenario = getScenario(c.scenarioId);
      const them = challengerView(c);
      const daily = sameDay(c);
      const locked = !daily && todayLocked(visitorId, scenario.id);
      // Same day, and today's game is done: the two scores side by side.
      const mineId = daily ? store.gameIdFor(visitorId, today()) : null;
      const mine = mineId ? store.getGame(mineId) : null;
      const done = mine && (mine.status === 'deal' || mine.status === 'walked');
      return {
        code: c.code,
        daily,
        versus: done ? { you: score(mine), them } : null,
        scenario: listedScenario(scenario),
        mood: publicMood(getMood(c.mood)),
        difficulty: c.difficulty,
        them,
        line: challengeLine(them, scenario),
        locked,
        lockedLine: locked ? CHALLENGE_LOCKED : '',
      };
    },

    /**
     * An unscored practice game: any item at any difficulty, or the setup in a
     * friend's challenge code (which then decides the item, mood and
     * difficulty by itself).
     */
    startPractice(visitorId, { scenarioId, difficulty = 'normal', challenge } = {}) {
      if (challenge !== undefined && challenge !== null && challenge !== '') {
        const c = readChallenge(challenge);
        const scenario = getScenario(c.scenarioId);
        if (todayLocked(visitorId, scenario.id)) throw new GameError('today_locked', CHALLENGE_LOCKED);
        const game = start(visitorId, {
          scenario, day: today(), number: null, mode: 'practice', mood: getMood(c.mood), difficulty: c.difficulty,
          challenge: { status: c.status, score: c.score },
        });
        return { status: 201, view: viewFor(game) };
      }
      if (!DIFFICULTY_IDS.includes(difficulty)) throw new GameError('bad_difficulty', 'Pick easy, normal or hard.');
      const scenario = typeof scenarioId === 'string' ? getScenario(scenarioId) : null;
      if (!scenario) throw new GameError('bad_item', 'Pick an item to practise on.');
      if (todayLocked(visitorId, scenario.id)) throw new GameError('today_locked', "That's today's item. Play it for real first, then practise it as much as you like.");
      const mood = MOODS[Math.min(MOODS.length - 1, Math.floor(random() * MOODS.length))];
      const game = start(visitorId, { scenario, day: today(), number: null, mode: 'practice', mood, difficulty });
      return { status: 201, view: viewFor(game) };
    },

    getGame(visitorId, id) {
      return viewFor(ownGame(visitorId, id));
    },

    /** message | accept | walk | share. `network` is the server's per-network AI allowance, passed on to the seller. */
    async act(visitorId, id, action, body = {}, { network } = {}) {
      ownGame(visitorId, id);
      return withLock(id, () => actNow(visitorId, id, action, body, network));
    },
    /** The visitor's record, achievements and nickname. */
    me(visitorId) {
      return { name: nickname(visitorId), ...buildRecord(store.gamesFor(visitorId), today()) };
    },

    /** Every item for free practice, with your best score on each. */
    items(visitorId) {
      const finished = store.gamesFor(visitorId).filter((g) => g.status === 'deal' || g.status === 'walked');
      const items = SCENARIOS.map((s) => {
        const mine = finished.filter((g) => g.scenarioId === s.id);
        return { ...listedScenario(s), played: mine.length, best: mine.length ? Math.max(...mine.map(score)) : null, lockedToday: todayLocked(visitorId, s.id) };
      });
      return { items };
    },

    /** Who the visitor has met on the street, the secrets they found and the story so far. */
    journal(visitorId) {
      return buildJournal(store.gamesFor(visitorId));
    },

    /** The day's board for one of the visitor's leagues (by code). There is no board for everyone (H11). */
    leaderboard(visitorId, day = today(), leagueCode = null) {
      const league = ownLeague(visitorId, leagueCode ?? '');
      return { day, league: publicLeague(league, visitorId), ...leaderboard(store.events(), day, visitorId, { only: league.members }) };
    },

    /** The leagues the visitor is in, oldest first, and the limits the page should show. */
    leagues(visitorId) {
      return { leagues: leagueState().of(visitorId).map((l) => publicLeague(l, visitorId)), limits: LEAGUE_LIMITS };
    },

    /** Start a league. The creator is its first member. */
    createLeague(visitorId, rawName) {
      const name = cleanLeagueName(rawName);
      const all = leagueState();
      if (all.of(visitorId).length >= LEAGUE_LIMITS.perVisitor) throw new GameError('too_many_leagues', `You can be in ${LEAGUE_LIMITS.perVisitor} leagues at once. Leave one first.`);
      const day = today();
      const madeToday = store.events().filter((e) => e.type === 'league_create' && e.visitorId === visitorId && e.day === day).length;
      if (madeToday >= LEAGUE_LIMITS.createsPerDay) throw new GameError('league_limit', `That's ${LEAGUE_LIMITS.createsPerDay} new leagues today. Try again tomorrow.`);
      let code = newLeagueCode();
      for (let tries = 0; all.taken(code); tries += 1) { // a clash is a one-in-a-billion draw; draw again
        if (tries >= 20) throw new GameError('league_limit', 'Could not make a league code. Try again.');
        code = newLeagueCode();
      }
      store.record({ type: 'league_create', day, code, name, visitorId });
      return publicLeague(leagueState().get(code), visitorId);
    },

    /** Join a league by its code. Joining one you are already in changes nothing. */
    joinLeague(visitorId, rawCode) {
      const code = cleanLeagueCode(rawCode);
      if (!code) throw new GameError('bad_code', 'A league code is six letters and numbers.');
      const all = leagueState();
      const league = all.get(code);
      if (!league) throw new GameError('no_league', 'No league has that code. Check it with whoever sent it.');
      if (league.members.has(visitorId)) return publicLeague(league, visitorId);
      if (all.of(visitorId).length >= LEAGUE_LIMITS.perVisitor) throw new GameError('too_many_leagues', `You can be in ${LEAGUE_LIMITS.perVisitor} leagues at once. Leave one first.`);
      if (league.members.size >= LEAGUE_LIMITS.members) throw new GameError('league_full', 'That league is full.');
      store.record({ type: 'league_join', day: today(), code, visitorId });
      return publicLeague(leagueState().get(code), visitorId);
    },

    /** Leave a league. When its last member leaves, the league closes for good. */
    leaveLeague(visitorId, rawCode) {
      const league = ownLeague(visitorId, rawCode);
      store.record({ type: 'league_leave', day: today(), code: league.code, visitorId });
      return { ok: true };
    },

    stats() {
      return summarize(store.events(), today());
    },
  };
}

