// The Claude seller behind the daily spend cap.
//
// Before every model call it books the call's worst-case cost with the budget
// (budget.js, held by the AiBudget Durable Object in production). If the day's
// budget, this visitor's call limit or this network's allowance (ctx.network,
// from the server) is used up, or the budget can't be reached, the offline practice seller answers instead. No path calls the API
// without a granted reservation. After the call, the reservation is swapped for
// the real cost from the API's usage numbers; if those are missing, the full
// reservation stays booked.

import { etDate } from './daily.js';
import { utf8Bytes, worstCaseMicros, actualMicros } from './budget.js';
import { createMockSeller } from './seller-mock.js';

/**
 * claude: a seller from createClaudeSeller (needs .model, .maxTokens, .paramsFor)
 * budget: { reserve({ day, visitorId, micros }) -> { ok, reason }, settle({ day, reservedMicros, actual }) }
 */
export function createBudgetedSeller({ claude, budget, offline = createMockSeller(), now = () => new Date(), onEvent = () => {} }) {
  return {
    name: 'claude',
    model: claude.model,
    async respond(ctx) {
      const day = etDate(now());
      const params = claude.paramsFor(ctx);
      const promptBytes = utf8Bytes(JSON.stringify({ system: params.system, messages: params.messages, format: params.output_config }));
      const micros = worstCaseMicros({ model: claude.model, promptBytes, maxTokens: claude.maxTokens });
      let granted;
      // The network's reply is taken before anything is awaited, so messages
      // sent at the same moment can't all slip under the allowance. takeAi()
      // returns a way to give the reply back, or null when none is left.
      const giveBack = ctx.network ? ctx.network.takeAi() : undefined;
      if (ctx.network && !giveBack) {
        granted = { ok: false, reason: 'network_limit' }; // this network has had its AI replies for the day
      } else {
        try {
          granted = await budget.reserve({ day, visitorId: String(ctx.visitorId || 'unknown'), micros });
        } catch {
          granted = { ok: false, reason: 'budget_unreachable' };
        }
        if (!granted?.ok) giveBack?.();
      }
      if (!granted?.ok) {
        onEvent({ type: 'offline', reason: granted?.reason || 'refused' });
        return { ...(await offline.respond(ctx)), offline: granted?.reason || 'refused' };
      }
      let decision;
      let notBilled = false;
      try {
        decision = await claude.respond(ctx);
      } catch (err) {
        // The API answered with a rejection (bad request, auth, too large, rate limit): nothing was billed.
        // Anything else (5xx, timeout, network) keeps the worst case booked.
        notBilled = [400, 401, 403, 404, 413, 429].includes(err?.status);
        decision = { error: String(err?.message || err) };
      }
      const actual = decision?.usage ? actualMicros(claude.model, decision.usage) : notBilled ? 0 : micros; // unknown usage: keep the worst case
      try {
        await budget.settle({ day, reservedMicros: micros, actual });
      } catch {
        // the reservation stays booked, which only over-counts
      }
      onEvent({ type: 'call', reservedMicros: micros, actual, error: decision?.error || null });
      // What the call cost, for the stats (cost per game). A failed call that was billed still counts.
      if (decision?.error) return { ...(await offline.respond(ctx)), offline: 'seller_error', costMicros: actual };
      return { ...decision, costMicros: actual };
    },
  };
}

/** A budget client that talks to the AiBudget Durable Object stub. */
export function durableBudget(stub) {
  const post = async (path, body) => {
    const res = await stub.fetch(`https://budget${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
    return res.json();
  };
  return {
    reserve: (b) => post('/reserve', b),
    settle: (b) => post('/settle', b),
  };
}
