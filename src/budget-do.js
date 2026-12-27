// One Durable Object instance (named "global") holds the day's AI spend.
// Every Worker request asks it before a model call, so there is a single
// ledger for the whole site. The ledger is loaded once, then each request
// checks and books in memory with no await in between (budget.js), and the
// write to storage follows. A Durable Object handles one event at a time while
// its storage write is pending, so the stored copy matches what was booked.
//
//   POST /reserve { day, visitorId, micros }  -> { ok, micros } or { ok: false, reason }
//   POST /settle  { day, reservedMicros, actual }
//   GET  /status                              -> today's books

import { DurableObject } from 'cloudflare:workers';
import { createBudgetHandler } from './budget-handler.js';

export class AiBudget extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.handler = null;
    ctx.blockConcurrencyWhile(async () => {
      const saved = (await ctx.storage.get('books')) || null;
      this.handler = createBudgetHandler({
        saved,
        save: (books) => ctx.storage.put('books', books),
        capMicros: Math.round(Number(env.HAGGLE_DAILY_BUDGET_USD || 1) * 1e6),
        perVisitorCalls: Number(env.HAGGLE_VISITOR_CALLS_PER_DAY || 10),
      });
    });
  }

  async fetch(request) {
    return this.handler(request);
  }
}
