// The daily AI spend cap: pure, synchronous bookkeeping.
//
// Money is counted in micro-dollars (1e-6 USD) as integers, so sums are exact.
// reserve() checks and books a call's worst-case cost in one synchronous step:
// nothing can run between the check and the booking, so parallel callers can
// never both pass a check the budget only has room for once. The Durable Object
// in budget-do.js is the only place that holds the ledger in production, so
// there is exactly one copy of it.
//
// After the call, settle() replaces the reservation with the real cost from the
// API's usage numbers (never less than zero). If the API reports more than was
// reserved, the real cost still counts, so later calls are refused sooner.

// USD per million tokens, from the Claude API skill's model table (cached
// 2026-11-03). Check against the Anthropic pricing page before going live.
// Haiku 5.5 is $0.50 / $2.50 above 100K input tokens; the higher rate is used
// for every call, so its worst case is never under-counted.
export const PRICES = {
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.5, output: 2.5 },
};

// Tokens the API adds around the prompt (message framing and the structured
// output format). Not measured: a deliberately generous allowance.
export const FRAMING_TOKENS = 3000;

export function priceFor(model) {
  const p = PRICES[model];
  if (!p) throw new Error(`No price for model ${model}: refusing to call it under a budget.`);
  return p;
}

// A token is at least one UTF-8 byte, so the prompt's byte length bounds its
// token count from above.
export function utf8Bytes(text) {
  return new TextEncoder().encode(String(text ?? '')).length;
}

/** Worst-case cost of one call, in micro-dollars, rounded up. */
export function worstCaseMicros({ model, promptBytes, maxTokens }) {
  const p = priceFor(model);
  const inTok = promptBytes + FRAMING_TOKENS;
  return Math.ceil(inTok * p.input + maxTokens * p.output); // tokens x $/M = micro-dollars
}

/** Real cost of one call from the API's usage block, in micro-dollars, rounded up. */
export function actualMicros(model, usage) {
  const p = priceFor(model);
  const u = usage || {};
  // Cache writes cost up to 2x input; reads 0.1x. Counted at 2x and 1x so the
  // ledger never under-counts.
  const inTok = (u.input_tokens || 0) + 2 * (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
  return Math.ceil(inTok * p.input + (u.output_tokens || 0) * p.output);
}

export function emptyDay(day, inflightMicros = 0) {
  // Calls booked yesterday and still running are carried in, so a new day starts with them already spent.
  return { day, spentMicros: inflightMicros, inflightMicros, reservations: 0, refused: 0, visitors: {} };
}

/**
 * Check and book one call. Mutates `state` only when it allows the call.
 * Returns { ok: true, micros } or { ok: false, reason }.
 */
export function reserve(state, { day, visitorId, micros, capMicros, perVisitorCalls }) {
  if (state.day !== day) Object.assign(state, emptyDay(day, state.inflightMicros || 0));
  if (!Number.isInteger(micros) || micros <= 0) return { ok: false, reason: 'bad_amount' };
  const used = state.visitors[visitorId] || 0;
  if (used >= perVisitorCalls) {
    state.refused += 1;
    return { ok: false, reason: 'visitor_limit' };
  }
  if (state.spentMicros + micros > capMicros) {
    state.refused += 1;
    return { ok: false, reason: 'budget_spent' };
  }
  state.spentMicros += micros;
  state.inflightMicros = (state.inflightMicros || 0) + micros;
  state.reservations += 1;
  state.visitors[visitorId] = used + 1;
  return { ok: true, micros };
}

/**
 * Swap a reservation for the real cost. A call the API rejected without billing passes actual = 0.
 * A call booked before midnight and settled after it was carried into the new day, so its real
 * cost lands on whichever day holds the books now: neither day can lose sight of it.
 */
export function settle(state, { reservedMicros, actual }) {
  state.inflightMicros = Math.max(0, (state.inflightMicros || 0) - reservedMicros);
  state.spentMicros = Math.max(0, state.spentMicros - reservedMicros + Math.max(0, actual));
}
