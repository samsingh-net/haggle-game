// The request handler inside the AiBudget Durable Object, kept free of
// Cloudflare imports so Node tests can drive it directly.

import { emptyDay, reserve, settle } from './budget.js';

// A hard $1 a day. A setting can lower the cap, never raise it.
export const HARD_MAX_MICROS = 1_000_000;

export function createBudgetHandler({ saved = null, save = () => {}, capMicros = HARD_MAX_MICROS, perVisitorCalls = 10 } = {}) {
  const cap = Number.isFinite(capMicros) && capMicros >= 0 ? Math.min(Math.floor(capMicros), HARD_MAX_MICROS) : 0;
  const perVisitor = Number.isFinite(perVisitorCalls) && perVisitorCalls >= 0 ? Math.floor(perVisitorCalls) : 0;
  const books = saved && typeof saved === 'object' && saved.day ? saved : emptyDay('');

  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  return async function handle(request) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/status') {
      return json(200, { day: books.day, spentMicros: books.spentMicros, capMicros: cap, reservations: books.reservations, refused: books.refused });
    }
    if (request.method !== 'POST') return json(405, { ok: false, reason: 'method' });
    let body;
    try {
      body = await request.json();
    } catch {
      return json(400, { ok: false, reason: 'bad_json' });
    }
    // From here to save() there is no await: the check and the booking are one step.
    if (url.pathname === '/reserve') {
      const out = reserve(books, {
        day: String(body.day || ''),
        visitorId: String(body.visitorId || 'unknown'),
        micros: body.micros,
        capMicros: cap,
        perVisitorCalls: perVisitor,
      });
      save(books);
      return json(200, out);
    }
    if (url.pathname === '/settle') {
      const reservedMicros = Number.isInteger(body.reservedMicros) ? body.reservedMicros : 0;
      const actual = Number.isInteger(body.actual) ? body.actual : reservedMicros;
      settle(books, { reservedMicros, actual });
      save(books);
      return json(200, { ok: true });
    }
    return json(404, { ok: false, reason: 'not_found' });
  };
}
