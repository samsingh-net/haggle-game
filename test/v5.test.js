// Tests for v5: "Your best line" on the result card, and the choice to share it.
//
// The best line is the player's message after which the asking price fell the
// most (the earliest on a tie). It belongs to the player alone: these tests
// check it on the player's own result and nowhere another player, a seller or
// the owner's stats could see it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { castFor } from '../src/cast.js';
import { review } from '../src/coach.js';
import { decodeChallenge } from '../src/challenge.js';
import { puzzleFor } from '../src/daily.js';
import { SHARE_QUOTE_CHARS, acceptAsk, bestLine, createGame, maxDrop, playTurn, publicView, shareQuote, shareText, walkAway } from '../src/engine.js';
import { createMemoryStore } from '../src/memory-store.js';
import { getMood } from '../src/moods.js';
import { lastMeeting, lastTimeLine, memoryGreeting, memoryPromptLine } from '../src/remember.js';
import { handleApi } from '../src/routes.js';
import { SCENARIOS } from '../src/scenarios.js';
import { createMockSeller } from '../src/seller-mock.js';
import { createService } from '../src/service.js';

const NOW = new Date('2026-12-17T15:00:00Z');
const TODAY = '2026-12-17';
const todays = puzzleFor(TODAY).scenario;
// An item with small tidy steps and room to move, so a scripted drop of a few dollars is allowed.
const item = SCENARIOS.find((s) => s.id !== todays.id && castFor(s.id) && s.list < 2000 && s.list - s.floor >= 100);
const rent = SCENARIOS.find((s) => s.priceUnit);

// A seller that follows a script: each message, the ask it wants (from the
// context the game hands it), and a reply with no numbers in it.
function scripted(plan) {
  return {
    name: 'scripted',
    async respond(ctx) {
      return { reply: 'Hmm, let me think about that.', new_ask: plan[ctx.turn - 1](ctx), accept_offer: 0 };
    },
  };
}

async function play(scenario, plan, lines, { mood = null } = {}) {
  let game = createGame({ scenario, day: TODAY, number: 3, visitorId: 'v', mood: getMood(mood) });
  const seller = scripted(plan);
  for (const text of lines) game = await playTurn(game, scenario, text, seller);
  return game;
}

const hold = (ctx) => ctx.ask;
const fullStep = (ctx) => ctx.lowestThisTurn;
const down = (n) => (ctx) => ctx.ask - n;

function harness({ seller = createMockSeller() } = {}) {
  const store = createMemoryStore();
  const service = createService({ store, seller, now: () => NOW, random: () => 0, publicUrl: 'https://haggle.example/' });
  const api = (visitorId) => async (method, p, body = {}, query = '') => (await handleApi({ service, method, path: p, query: new URLSearchParams(query), body, visitorId })).body;
  return { store, service, api };
}

// ---- the rule ----

test('best line: the message after which the price fell most', async () => {
  const game = await play(item, [down(5), fullStep, down(5)], ['Hello there.', 'The first real point.', 'And a last word.']);
  const drops = review(game, item).turns.map((t) => t.drop);
  assert.ok(drops[1] > drops[0] && drops[1] > drops[2], `the middle message moved it most: ${drops}`);
  const best = bestLine(game);
  assert.deepEqual(best, { text: 'The first real point.', turn: 2, drop: drops[1] });
  assert.equal(best.drop, game.history[2].ask - game.history[4].ask, 'measured in the item price, from the ask before to the ask after');
  assert.equal(review(game, item).bestTurn, best.turn, "the coach's best move is the same message");
});

test('best line: a tie goes to the earliest message', async () => {
  const step = Math.min(10, Math.floor(maxDrop({ stepShare: 0.2, list: item.list, floor: item.floor }) / 3));
  const game = await play(item, [hold, down(step), down(step), hold], ['One.', 'Two.', 'Three.', 'Four.']);
  const drops = review(game, item).turns.map((t) => t.drop);
  assert.deepEqual(drops, [0, step, step, 0]);
  assert.deepEqual(bestLine(game), { text: 'Two.', turn: 2, drop: step });
});

test('best line: none when the price never fell, and nothing new on the result', async () => {
  const game = acceptAsk(await play(item, [hold, hold], ['Is that your best?', 'Really?']));
  assert.equal(bestLine(game), null);
  const view = publicView(game, item);
  assert.equal(view.result.bestLine, null);
  assert.equal(shareText(game, item, { withBestLine: true }), shareText(game, item), 'ticking the box with no best line changes nothing');
  assert.equal(bestLine(acceptAsk(createGame({ scenario: item, day: TODAY, number: 3, visitorId: 'v' }))), null, 'no messages at all');
});

test('best line: none when the player walked and the price never fell; a walk after a drop keeps it', async () => {
  const walked = walkAway(await play(item, [hold, hold, hold], ['No.', 'Still no.', 'Nope.']));
  assert.equal(walked.status, 'walked');
  assert.equal(bestLine(walked), null);
  assert.equal(publicView(walked, item).result.bestLine, null);

  const movedThenWalked = walkAway(await play(item, [fullStep, hold], ['Good point.', 'Bye then.']));
  assert.equal(bestLine(movedThenWalked).text, 'Good point.');
  assert.equal(publicView(movedThenWalked, item).result.bestLine.turn, 1, 'a walk does not count as a message');
});

test('best line: the message before "Take it" counts, in the item price unit, and the share names no price', async () => {
  // Since the game-feel pass (H1), an offer no longer closes a deal by itself: the
  // seller drops by one, and the player then takes the new ask.
  let game = createGame({ scenario: rent, day: TODAY, number: 3, visitorId: 'v' });
  const offer = game.ask - 1;
  game = await playTurn(game, rent, `Would you take $${offer}? I can sign today.`, scripted([(ctx) => ctx.ask - 1]));
  assert.equal(game.status, 'open', 'an offer alone never closes the deal');
  game = acceptAsk(game);
  assert.equal(game.status, 'deal');
  const view = publicView(game, rent);
  assert.deepEqual(view.result.bestLine, { text: `Would you take $${offer}? I can sign today.`, turn: 1, drop: 1 });
  const share = shareText(game, rent, { withBestLine: true });
  assert.match(share, /^💬 My best line:$/m, 'the label names no amount (H10: no prices in a share)');
});

test('best line: the words are the ones the server kept, through the real service', async () => {
  const { service, store } = harness();
  const typed = `   The ${item.flaws[0]}   is worn,\n\n and I can pay   cash today.   `;
  let view = service.startPractice('alice', { scenarioId: item.id }).view;
  view = await service.act('alice', view.id, 'message', { text: typed });
  if (view.status !== 'deal') view = await service.act('alice', view.id, 'accept');
  const kept = store.getGame(view.id).history.find((h) => h.role === 'player').text;
  assert.notEqual(kept, typed, 'the server tidies the spacing');
  assert.equal(view.result.bestLine.text, kept);
  assert.equal(view.result.bestLine.text, view.history.find((h) => h.role === 'player').text);
  assert.equal(view.mode, 'practice', 'practice games get the card too');
});

// ---- privacy and integrity ----

test("best line: the player's words reach their own result and nothing anyone else sees", async () => {
  const { service, store, api } = harness();
  const mark = 'Quillzebra';
  const lines = [`${mark}: the ${todays.flaws[0]} worries me, and I can pay cash today.`, `${mark} again, the ${todays.flaws[1]} too.`];

  // Alice plays today's game and a practice game with the same marked words, and makes a league.
  const alice = api('alice');
  const league = await alice('POST', '/api/league', { name: 'Street' });
  let daily = await alice('POST', '/api/game');
  for (const text of lines) if (daily.status === 'open') daily = await alice('POST', `/api/game/${daily.id}/message`, { text });
  if (daily.status !== 'deal') daily = await alice('POST', `/api/game/${daily.id}/accept`);
  let practice = await alice('POST', '/api/practice', { scenarioId: item.id });
  practice = await alice('POST', `/api/game/${practice.id}/message`, { text: `${mark}, the ${item.flaws[0]} is worn and I can pay cash today.` });
  if (practice.status !== 'deal') practice = await alice('POST', `/api/game/${practice.id}/accept`);
  await alice('POST', `/api/game/${daily.id}/share`);

  // The test means something: her own results carry the words.
  assert.match(daily.result.bestLine.text, new RegExp(mark));
  assert.match(practice.result.bestLine.text, new RegExp(mark));
  assert.match(daily.result.shareWithLine, new RegExp(mark));
  assert.doesNotMatch(daily.result.share, new RegExp(mark), 'the plain share text has none of her words');

  // Everything else, for her and for a friend in her league.
  const bob = api('bob');
  await bob('POST', '/api/league/join', { code: league.code });
  const elsewhere = {
    me: await alice('GET', '/api/me'),
    journal: await alice('GET', '/api/journal'),
    leagueBoard: await alice('GET', '/api/leaderboard', {}, `league=${league.code}`),
    leagues: await alice('GET', '/api/leagues'),
    bobToday: await bob('GET', '/api/today'),
    bobBoard: await bob('GET', '/api/leaderboard', {}, `league=${league.code}`),
    bobPeek: await bob('GET', `/api/game/${daily.id}`),
    stats: await handleApi({ service, method: 'GET', path: '/api/stats', visitorId: 'owner' }).then((r) => r.body),
    challenge: await bob('GET', '/api/challenge', {}, `code=${practice.result.challenge}`),
    events: store.events(),
  };
  for (const [where, value] of Object.entries(elsewhere)) {
    assert.doesNotMatch(JSON.stringify(value), new RegExp(mark), `${where} holds none of her words`);
  }
  assert.equal(elsewhere.bobPeek.error, 'not_found', "nobody else can open her game");
  for (const code of [daily.result.challenge, practice.result.challenge]) {
    assert.deepEqual(Object.keys(decodeChallenge(code)).sort(), ['code', 'difficulty', 'mood', 'scenarioId', 'score', 'status'], 'a challenge code holds the setup and score only');
  }

  // Neighbour memory: four facts, and the next game opens without her words.
  const memory = lastMeeting(store.gamesFor('alice'), item);
  assert.deepEqual(Object.keys(memory).sort(), ['outcome', 'price', 'secret', 'tactic']);
  const again = await alice('POST', '/api/practice', { scenarioId: item.id });
  const saved = store.getGame(again.id);
  for (const value of [memory, memoryGreeting(memory), memoryPromptLine(memory), lastTimeLine(memory, item), again.history, saved.memory, saved.gossip, saved.history]) {
    assert.doesNotMatch(JSON.stringify(value), new RegExp(mark), 'what a neighbour remembers holds none of her words');
  }
});

test('best line: computed from the game every time, so nothing extra is saved', async () => {
  const { service, store } = harness();
  let view = service.startPractice('alice', { scenarioId: item.id }).view;
  view = await service.act('alice', view.id, 'message', { text: `The ${item.flaws[0]} is worn, and I can pay cash today.` });
  if (view.status !== 'deal') view = await service.act('alice', view.id, 'accept');
  assert.ok(view.result.bestLine);
  assert.ok(!('bestLine' in store.getGame(view.id)), 'the saved game has no best-line field');
  for (const e of store.events()) assert.ok(!('bestLine' in e) && !('text' in e), 'no event carries it');
});

// ---- sharing ----

test('share text: unchanged when the box is unticked; the quote on its own lines when ticked', async () => {
  const game = acceptAsk(await play(item, [down(5), fullStep], ['Hi.', `The ${item.flaws[0]} is worn, so would you meet me halfway today?`], { mood: 'eager' }));
  const url = 'https://haggle.example/';
  const plain = shareText(game, item, { url });
  assert.equal(shareText(game, item, { url, withBestLine: false }), plain, 'unticked is the default');
  assert.doesNotMatch(plain, /best line|meet me halfway/, 'the plain text has none of the player\'s words');
  assert.equal(plain.split('\n').length, 5, 'day and item, bar and share won, messages, listing note, link');
  assert.equal(plain.split('\n').at(-1), `Beat my score: ${url}`);

  const withLine = shareText(game, item, { url, withBestLine: true });
  const extra = withLine.split('\n').filter((l) => !plain.split('\n').includes(l));
  assert.deepEqual(withLine.split('\n').filter((l) => !extra.includes(l)), plain.split('\n'), 'every other line is the same, in the same order');
  assert.equal(extra.length, 2, 'a label and the quote, each on its own line');
  assert.equal(extra[0], '💬 My best line:', 'the label names no price (H10)');
  assert.equal(extra[1], `“${bestLine(game).text}”`);
  assert.equal(withLine.split('\n').at(-1), `Beat my score: ${url}`, 'the link stays last');

  // The service gives the page both, and the plain one is byte for byte shareText without the option.
  const { service } = harness();
  let view = service.startPractice('alice', { scenarioId: item.id }).view;
  view = await service.act('alice', view.id, 'message', { text: `The ${item.flaws[0]} is worn, and I can pay cash today.` });
  if (view.status !== 'deal') view = await service.act('alice', view.id, 'accept');
  assert.match(view.result.shareWithLine, new RegExp(`“${view.result.bestLine.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}”`));
  assert.equal(view.result.shareWithLine.replace(/\n💬 My best line[^\n]*\n“[^\n]*”/, ''), view.result.share);
});

test('share text: a long best line is cut at a word to fit, with an ellipsis', () => {
  const short = 'Cash today, and I can pick it up tonight.';
  assert.equal(shareQuote(short), short);
  const long = `${'The strap is worn and the case has scratches '.repeat(6)}so please.`.trim();
  const cut = shareQuote(long);
  assert.ok(cut.length <= SHARE_QUOTE_CHARS, `${cut.length} characters`);
  assert.ok(cut.endsWith('…'));
  assert.ok(long.startsWith(cut.slice(0, -1)), 'the start of the line, unchanged');
  assert.equal(long[cut.length - 1], ' ', 'cut between words');
  const oneWord = 'x'.repeat(300);
  assert.equal(shareQuote(oneWord).length, SHARE_QUOTE_CHARS, 'a line with no spaces is cut by characters');
});

// ---- the page ----

test('the page: a named quote block, a real label for an unticked box, no inline styles, nothing new spoken', () => {
  const page = fs.readFileSync('public/index.html', 'utf8');
  const fig = page.match(/<figure id="bestLine"[^>]*>/)[0];
  assert.match(fig, /aria-labelledby="bestLineHead"/);
  assert.match(fig, /\shidden/, 'hidden until there is a best line');
  assert.match(page, /<figcaption id="bestLineHead"[^>]*>Your best line<\/figcaption>/);
  assert.match(page, /<blockquote id="bestLineQuote"[^>]*><\/blockquote>/);
  const box = page.match(/<input id="shareLine"[^>]*>/)[0];
  assert.match(box, /type="checkbox"/);
  assert.doesNotMatch(box, /\schecked/, 'off by default');
  assert.match(page, /<label for="shareLine">Include my best line<\/label>/);
  assert.ok(page.indexOf('id="share"') < page.indexOf('id="shareLine"'), 'the box sits under the share buttons');
  assert.doesNotMatch(page, /\sstyle="/);
  assert.doesNotMatch(page, /<script(?![^>]*\ssrc=)[^>]*>/);

  const app = fs.readFileSync('public/app.js', 'utf8');
  const render = app.slice(app.indexOf('function renderBestLine'), app.indexOf('// The best line, if the player ticked'));
  assert.doesNotMatch(render, /announce\(|srStatus|innerHTML/, 'the result card adds nothing to the status line and sets text only');
  assert.match(render, /textContent = best\.text/);
  assert.doesNotMatch(app, /haggle:[a-z]*(share|line)/i, 'the box is not remembered across games');

  const css = fs.readFileSync('public/styles.css', 'utf8');
  const v5 = css.slice(css.indexOf('/* ---- v5'), css.indexOf('/* ---- end of v5'));
  assert.ok(v5.length > 0);
  assert.doesNotMatch(v5, /animation|transition/, 'nothing moves, so reduced motion has nothing to still');
  assert.doesNotMatch(v5, /#[0-9a-f]{3,6}\b/i, 'colours come from the palette, so high contrast applies');
  assert.match(v5, /\[data-contrast="high"\] \.best-line/);
});
