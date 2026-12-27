// Cloudflare Worker entry for haggle.samsingh.net.
//
//   /api/*   -> the GameHost Durable Object (one instance holds every game, as the Node server does)
//   others   -> the files in public/, with the same security headers
//
// The Claude seller runs only when the ANTHROPIC_API_KEY secret is set, and
// only behind the AiBudget Durable Object's daily cap (budget.js): a hard $1 a
// day, worst case booked before each call, offline seller once it is spent.

import { DurableObject } from 'cloudflare:workers';
import { launchDateFrom } from './daily.js';
import { createService } from './service.js';
import { createClaudeSeller } from './seller-claude.js';
import { createMockSeller } from './seller-mock.js';
import { createBudgetedSeller, durableBudget } from './seller-budgeted.js';
import { loadDoStore } from './do-store.js';
import { dayCountsFor } from './day-counts.js';
import { createWorkerApi, guarded, SECURITY_HEADERS } from './worker-app.js';

export { AiBudget } from './budget-do.js';

const clampInt = (v, lo, hi, dflt) => {
  const n = v === undefined || v === null || v === '' ? NaN : Math.floor(Number(v)); // an empty setting is no setting
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

export function sellerFor(env) {
  if (!env.ANTHROPIC_API_KEY || env.HAGGLE_SELLER === 'practice') return createMockSeller();
  const claude = createClaudeSeller({
    model: env.HAGGLE_MODEL || 'claude-opus-5-5',
    apiKey: env.ANTHROPIC_API_KEY,
    maxTokens: clampInt(env.HAGGLE_MAX_TOKENS, 256, 2000, 1024),
    serverFallback: false, // a fallback re-run is billed on another model; under the cap a refusal goes offline instead
    maxRetries: 0, // a retried timeout can be billed twice
    // Local tests only: a fake API on this machine. Any other address is ignored, so the key can't be sent elsewhere.
    // Otherwise the real API, named outright, so a stray ANTHROPIC_BASE_URL can't redirect the key.
    baseURL: /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(env.HAGGLE_TEST_API_BASE || '') ? env.HAGGLE_TEST_API_BASE : 'https://api.anthropic.com',
  });
  const budget = durableBudget(env.AI_BUDGET.get(env.AI_BUDGET.idFromName('global')));
  return createBudgetedSeller({ claude, budget });
}

export class GameHost extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.api = null;
    ctx.blockConcurrencyWhile(async () => {
      const store = await loadDoStore(ctx.storage);
      const dayCounts = { daily: await dayCountsFor(ctx.storage, 'daily'), ai: await dayCountsFor(ctx.storage, 'ai') };
      const service = createService({
        store,
        seller: sellerFor(env),
        publicUrl: env.HAGGLE_PUBLIC_URL || '',
        // No call cap by default: the dollar budget is the cap (seller-budgeted.js), and past it the free stand-in answers.
        dailyCallCap: clampInt(env.HAGGLE_DAILY_CALL_CAP, 0, 1000000, Infinity),
        launchDate: launchDateFrom(env.HAGGLE_LAUNCH_DATE),
      });
      this.api = createWorkerApi({ service, statsToken: env.HAGGLE_STATS_TOKEN || '', ipAiRepliesPerDay: clampInt(env.HAGGLE_NETWORK_CALLS_PER_DAY, 1, 100000, 30), dayCounts });
    });
  }

  async fetch(request) {
    return this.api(request);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      // A read is safe to try twice; a move is not, so the page asks where the game stands instead (app.js, resync).
      const host = env.GAME_HOST.get(env.GAME_HOST.idFromName('global'));
      // Only a read is sent as a copy (it may be sent twice). A move goes as it is, so its body is read once, in the host, and cut off there at 4 KB.
      const read = request.method === 'GET';
      return guarded(() => host.fetch(read ? request.clone() : request), { tries: read ? 2 : 1 });
    }
    // Cloudflare serves public/<name>.html at /<name> (so /stats and /privacy
    // need nothing here) and public/404.html for a wrong address (wrangler.jsonc).
    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
    return out;
  },
};
