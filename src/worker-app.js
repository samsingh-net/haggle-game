// The game's /api/ handling for Cloudflare, with fetch Request and Response:
// the same cookie, size limit, per-address limits and error shapes as
// server.js, which stays the Node server for local play.

import { GameError } from './engine.js';
import { createDayLimiter, createLimiter } from './rate-limit.js';
import { etDate } from './daily.js';
import { handleApi } from './routes.js';

export const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

const MAX_BODY = 4096; // bytes of JSON in one request

const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

export function createWorkerApi({
  service,
  now = () => new Date(),
  dev = false,
  statsToken = '',
  ipMessagesPerHour = 150, // one address can be a whole office, school or phone network; the AI spend has its own cap
  ipStartsPerHour = 60,
  ipDailyGamesPerDay = 20, // new daily games from one address in a day: a cleared cookie is a new player, so this is what bounds replays
  ipLeagueChangesPerHour = 30,
  ipAiRepliesPerDay = 30, // AI replies one address can draw in a day, so one network can't take the whole day's budget; past it, the stand-in answers
  dayCounts = {}, // { daily, ai }: each { seed, store } for createDayLimiter, so the day's counts survive the host's memory being dropped
}) {
  const ms = () => now().getTime();
  const limit = { msg: createLimiter({ now: ms }), start: createLimiter({ now: ms }), league: createLimiter({ now: ms }), daily: createDayLimiter({ day: () => etDate(now()), ...dayCounts.daily }), ai: createDayLimiter({ day: () => etDate(now()), ...dayCounts.ai }) };

  function send(status, body, extra = {}) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { ...SECURITY_HEADERS, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Content-Type': 'application/json; charset=utf-8', ...extra },
    });
  }

  // The body is read a piece at a time and dropped at 4 KB: a huge upload is
  // never held in the one Durable Object's memory.
  async function readJson(request) {
    const tooBig = () => new GameError('too_big', 'Message too large.');
    if (Number(request.headers.get('content-length')) > MAX_BODY) throw tooBig();
    const reader = request.body?.getReader();
    const bytes = new Uint8Array(MAX_BODY);
    let size = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > MAX_BODY) {
        reader.cancel().catch(() => {});
        throw tooBig();
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    const text = new TextDecoder().decode(bytes.subarray(0, size));
    if (!text) return {};
    try {
      const parsed = JSON.parse(text);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      throw new GameError('bad_json', 'Bad request.');
    }
  }

  return async function handle(request) {
    const url = new URL(request.url);
    const p = url.pathname;
    const extra = {};
    try {
      if (!p.startsWith('/api/')) return send(404, { error: 'not_found' });
      const m = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)hv=([0-9a-f]{32})/);
      const visitorId = m ? m[1] : hex(16);
      if (!m) extra['Set-Cookie'] = `hv=${visitorId}; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax; Secure`;
      const body = request.method === 'POST' ? await readJson(request) : {};
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      if (request.method === 'POST' && p.endsWith('/message') && !limit.msg(ip, ipMessagesPerHour)) {
        return send(429, { error: 'slow_down', message: 'Too many messages have come from your network in the last hour. Try again in a few minutes.' }, extra);
      }
      if (request.method === 'POST' && (p === '/api/game' || p === '/api/practice') && !limit.start(ip, ipStartsPerHour)) {
        return send(429, { error: 'slow_down', message: 'Too many new games. Try again in a bit.' }, extra);
      }
      if (request.method === 'POST' && (p === '/api/league' || p.startsWith('/api/league/')) && !limit.league(ip, ipLeagueChangesPerHour)) {
        return send(429, { error: 'slow_down', message: 'Too many league changes. Try again in a bit.' }, extra);
      }
      // The owner's numbers are never public here: without a token set, nobody gets them.
      if (p === '/api/stats' && !statsToken && !dev) return send(403, { error: 'forbidden', message: 'Stats are private.' }, extra);
      const out = await handleApi({ service, method: request.method, path: p, query: url.searchParams, body, visitorId, dev, statsToken, mayStartDaily: () => limit.daily(ip, ipDailyGamesPerDay), network: { takeAi: () => (limit.ai(ip, ipAiRepliesPerDay) ? () => limit.ai.undo(ip) : null) } });
      return send(out.status, out.body, extra);
    } catch (err) {
      if (err instanceof GameError) return send(400, { error: err.code, message: err.message }, extra);
      console.error(err);
      return send(500, { error: 'server', message: 'Something broke on our side.' }, extra);
    }
  };
}

/**
 * Run the game host and always answer in JSON. If it throws (a Durable Object
 * restarting after a deploy, for one), try again up to `tries` times in all,
 * then say so in words the page can show, not Cloudflare's error page.
 */
export async function guarded(run, { tries = 2, log = console.error } = {}) {
  for (let i = 1; ; i += 1) {
    try {
      return await run();
    } catch (err) {
      if (i < tries) continue;
      log(err);
      return new Response(JSON.stringify({ error: 'restarting', message: 'Haggle is restarting. Try again in a few seconds.' }), {
        status: 503,
        headers: { ...SECURITY_HEADERS, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Content-Type': 'application/json; charset=utf-8', 'Retry-After': '5' },
      });
    }
  }
}
