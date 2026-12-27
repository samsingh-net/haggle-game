// The API's routes, apart from HTTP plumbing. The server passes in a parsed
// request; the demo page calls this directly. Returns { status, body }.
//
//   GET  /api/today                  today's item, mood and your game
//   POST /api/game                   start or resume today's game
//   GET  /api/game/:id               one of your games
//   POST /api/game/:id/:action       message | accept | walk | share
//   POST /api/practice               { scenarioId, difficulty } or { challenge }
//   GET  /api/challenge?code=CODE    what a friend's challenge link holds
//   GET  /api/items                  every item, with your best score on each
//   GET  /api/me                     your record and achievements
//   GET  /api/journal                neighbours you've met, secrets found, the story so far
//   GET  /api/leaderboard?league=CODE today's scores in one of your leagues
//   GET  /api/leagues                the leagues you are in
//   POST /api/league                 { name }: start a league, get its code (201)
//   POST /api/league/join            { code }
//   POST /api/league/leave           { code }
//   GET  /api/stats                  numbers for the owner (token-protected)
//
// Errors: 400 for a bad request, 404 for a game or league that isn't yours,
// 409 when a league limit is in the way (full, or you are in too many),
// 429 for too many new leagues in a day, 503 when the market is closed.

import { GameError } from './engine.js';

// Every GameError code that isn't a plain bad request.
const ERROR_STATUS = { not_found: 404, no_league: 404, league_full: 409, too_many_leagues: 409, league_limit: 429, market_closed: 503, seller_timeout: 504 };

const GAME = /^\/api\/game\/([0-9a-f-]{36})(?:\/(message|accept|walk|share))?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 *   service:    service.js
 *   method:     'GET' | 'POST'
 *   path:       '/api/...'
 *   query:      URLSearchParams
 *   body:       parsed JSON (POST only)
 *   visitorId:  the player's anonymous id
 *   dev:        lets ?day= pick another day's item and ?replay=1 start again
 *   statsToken: required as ?token= for /api/stats when set
 *   network:    { takeAi() }, the per-network AI allowance handed to the seller
 *   mayStartDaily: asked before a new daily game is made; false refuses it (the per-address daily limit)
 */
export async function handleApi({ service, method, path, query = new URLSearchParams(), body = {}, visitorId, dev = false, statsToken = '', mayStartDaily, network }) {
  try {
    const askedDay = query.get('day');
    const day = dev && askedDay && DAY.test(askedDay) ? askedDay : undefined;

    if (method === 'GET' && path === '/api/today') return ok(service.today(visitorId, day));
    if (method === 'POST' && path === '/api/game') {
      const { status, view } = service.startDaily(visitorId, { day, replay: dev && query.get('replay') === '1', challenge: body?.challenge, mayStart: mayStartDaily });
      return { status, body: view };
    }
    if (method === 'POST' && path === '/api/practice') {
      const { status, view } = service.startPractice(visitorId, {
        scenarioId: body.scenarioId,
        difficulty: body.difficulty ?? 'normal',
        challenge: body.challenge,
      });
      return { status, body: view };
    }
    const m = path.match(GAME);
    if (m) {
      const [, id, action] = m;
      if (method === 'GET' && !action) return ok(service.getGame(visitorId, id));
      if (method === 'POST' && action) return ok(await service.act(visitorId, id, action, body, { network }));
    }
    if (method === 'GET' && path === '/api/challenge') return ok(service.challenge(visitorId, query.get('code')));
    if (method === 'GET' && path === '/api/items') return ok(service.items(visitorId));
    if (method === 'GET' && path === '/api/me') return ok(service.me(visitorId));
    if (method === 'GET' && path === '/api/journal') return ok(service.journal(visitorId));
    if (method === 'GET' && path === '/api/leaderboard') return ok(service.leaderboard(visitorId, day, query.get('league')));
    if (method === 'GET' && path === '/api/leagues') return ok(service.leagues(visitorId));
    if (method === 'POST' && path === '/api/league') return { status: 201, body: service.createLeague(visitorId, body.name) };
    if (method === 'POST' && path === '/api/league/join') return ok(service.joinLeague(visitorId, body.code));
    if (method === 'POST' && path === '/api/league/leave') return ok(service.leaveLeague(visitorId, body.code));
    if (method === 'GET' && path === '/api/stats') {
      if (statsToken && query.get('token') !== statsToken) return { status: 403, body: { error: 'forbidden' } };
      return ok(service.stats());
    }
    return { status: 404, body: { error: 'not_found' } };
  } catch (err) {
    if (err instanceof GameError) {
      return { status: ERROR_STATUS[err.code] || 400, body: { error: err.code, message: err.message } };
    }
    console.error(err);
    return { status: 500, body: { error: 'server', message: 'Something broke on our side.' } };
  }
}

const ok = (body) => ({ status: 200, body });
