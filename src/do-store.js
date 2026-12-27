// The store interface of store.js / memory-store.js, kept in a Durable Object's
// storage: one key per game ("g:<id>") and one per event ("e:<seq>"), so no
// single value grows without bound. Everything is loaded once when the object
// starts; reads come from memory and every change is written straight through.

export async function loadDoStore(storage) {
  const games = new Map();
  const events = [];
  for (const [k, v] of await storage.list({ prefix: 'g:' })) games.set(k.slice(2), v);
  for (const [, v] of await storage.list({ prefix: 'e:' })) events.push(v); // keys sort by the zero-padded sequence
  let seq = events.length;
  const clone = (x) => JSON.parse(JSON.stringify(x));
  return {
    saveGame(game) {
      const g = clone(game);
      games.set(g.id, g);
      storage.put(`g:${g.id}`, g);
    },
    getGame(id) {
      const g = games.get(id);
      return g ? clone(g) : null;
    },
    gameIdFor(visitorId, day) {
      const e = events.findLast((x) => x.type === 'start' && x.mode !== 'practice' && x.visitorId === visitorId && x.day === day);
      return e ? e.gameId : null;
    },
    gamesFor(visitorId) {
      return events.filter((x) => x.type === 'start' && x.visitorId === visitorId).map((x) => this.getGame(x.gameId)).filter(Boolean);
    },
    record(event) {
      const e = { t: new Date().toISOString(), ...event };
      events.push(e);
      storage.put(`e:${String(seq++).padStart(12, '0')}`, e);
      return e;
    },
    events() {
      return events;
    },
  };
}
