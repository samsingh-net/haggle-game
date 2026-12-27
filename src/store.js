// Saving games and events on disk. (The numbers made from them are in stats.js.)
//
// v1 keeps everything in plain files: one JSON file per game and one
// append-only events log. That's enough for a launch week on one server and
// easy to inspect. A hosted version would move this to a small database.

import fs from 'node:fs';
import path from 'node:path';

export function createStore(dir) {
  const gamesDir = path.join(dir, 'games');
  const eventsFile = path.join(dir, 'events.jsonl');
  fs.mkdirSync(gamesDir, { recursive: true });

  // visitor|day -> daily game id, visitor -> every game id, and every event,
  // kept in memory for fast stats.
  const byVisitorDay = new Map();
  const byVisitor = new Map();
  const events = [];
  const index = (e) => {
    if (e.type !== 'start') return;
    if (e.mode !== 'practice') byVisitorDay.set(`${e.visitorId}|${e.day}`, e.gameId);
    if (!byVisitor.has(e.visitorId)) byVisitor.set(e.visitorId, []);
    byVisitor.get(e.visitorId).push(e.gameId);
  };
  if (fs.existsSync(eventsFile)) {
    for (const line of fs.readFileSync(eventsFile, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const e = JSON.parse(line);
        events.push(e);
        index(e);
      } catch {
        // skip a torn line rather than refuse to start
      }
    }
  }

  const safeId = (id) => /^[0-9a-f-]{36}$/.test(id);

  return {
    saveGame(game) {
      const file = path.join(gamesDir, `${game.id}.json`);
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(game));
      fs.renameSync(`${file}.tmp`, file);
    },
    getGame(id) {
      if (!safeId(id)) return null;
      const file = path.join(gamesDir, `${id}.json`);
      if (!fs.existsSync(file)) return null;
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    },
    gameIdFor(visitorId, day) {
      return byVisitorDay.get(`${visitorId}|${day}`) || null;
    },
    /** Every game this visitor started, oldest first (daily and practice). */
    gamesFor(visitorId) {
      return (byVisitor.get(visitorId) || []).map((id) => this.getGame(id)).filter(Boolean);
    },
    record(event) {
      const e = { t: new Date().toISOString(), ...event };
      events.push(e);
      index(e);
      fs.appendFileSync(eventsFile, `${JSON.stringify(e)}\n`);
      return e;
    },
    events() {
      return events;
    },
  };
}
