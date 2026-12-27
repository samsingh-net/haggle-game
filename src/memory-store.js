// The same store interface as store.js, kept in memory. The in-page demo uses
// it (saving to the browser's local storage when it can), and so do tests.
//
//   load(): returns { games, events } saved earlier, or nothing
//   save({ games, events }): called after every change

export function createMemoryStore({ load, save } = {}) {
  let saved = null;
  try {
    saved = load ? load() : null;
  } catch {
    saved = null;
  }
  const games = new Map(Object.entries(saved?.games || {}));
  const events = Array.isArray(saved?.events) ? saved.events : [];
  const persist = () => {
    if (!save) return;
    try {
      save({ games: Object.fromEntries(games), events });
    } catch {
      // storage full or blocked: keep playing from memory
    }
  };
  return {
    saveGame(game) {
      games.set(game.id, JSON.parse(JSON.stringify(game)));
      persist();
    },
    getGame(id) {
      const g = games.get(id);
      return g ? JSON.parse(JSON.stringify(g)) : null;
    },
    gameIdFor(visitorId, day) {
      const e = events.findLast((x) => x.type === 'start' && x.mode !== 'practice' && x.visitorId === visitorId && x.day === day); // the latest, as store.js does
      return e ? e.gameId : null;
    },
    gamesFor(visitorId) {
      return events.filter((x) => x.type === 'start' && x.visitorId === visitorId).map((x) => this.getGame(x.gameId)).filter(Boolean);
    },
    record(event) {
      const e = { t: new Date().toISOString(), ...event };
      events.push(e);
      persist();
      return e;
    },
    events() {
      return events;
    },
  };
}
