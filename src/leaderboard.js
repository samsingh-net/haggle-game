// The daily leaderboard. Players never type a name: each one gets a made-up
// nickname from a hash of their anonymous id, so there is nothing to moderate
// and nothing personal on the board.

const ADJECTIVES = ['Thrifty', 'Shrewd', 'Savvy', 'Frugal', 'Crafty', 'Plucky', 'Canny', 'Nimble', 'Bold', 'Sly', 'Brisk', 'Steady', 'Clever', 'Wily', 'Keen', 'Cool'];
const ANIMALS = ['Otter', 'Fox', 'Heron', 'Badger', 'Lynx', 'Magpie', 'Panda', 'Gecko', 'Falcon', 'Walrus', 'Koala', 'Raven', 'Bison', 'Ferret', 'Puffin', 'Marten'];

function nickHash(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** A stable nickname like "Shrewd Otter 42". */
export function nickname(visitorId) {
  const h = nickHash(`nick|${visitorId}`);
  return `${ADJECTIVES[h % ADJECTIVES.length]} ${ANIMALS[(h >>> 4) % ANIMALS.length]} ${10 + ((h >>> 8) % 90)}`;
}

/**
 * Today's top scores from the events log. Ties go to the player who used
 * fewer messages, then to whoever finished first.
 *   only: a Set of visitor ids to narrow the board to (a league's members);
 *         ranks and the total then count those players alone.
 * Returns { entries: [{ rank, name, score, turns, you }], you: { rank, name, score } | null, total }.
 */
export function leaderboard(events, day, visitorId, { size = 10, only = null } = {}) {
  const first = new Map(); // one row per player: their first finish of the day
  for (const e of events) {
    if (e.type !== 'finish' || e.mode === 'practice' || e.day !== day || first.has(e.visitorId)) continue;
    if (only && !only.has(e.visitorId)) continue;
    first.set(e.visitorId, e);
  }
  const rows = [...first.values()]
    .map((e) => ({ visitorId: e.visitorId, score: e.score, turns: e.turns ?? 5, t: e.t || '' }))
    .sort((a, b) => b.score - a.score || a.turns - b.turns || a.t.localeCompare(b.t));
  const ranked = rows.map((r, i) => ({ rank: i + 1, name: nickname(r.visitorId), score: r.score, turns: r.turns, you: r.visitorId === visitorId }));
  const mine = ranked.find((r) => r.you) || null;
  return {
    entries: ranked.slice(0, size),
    you: mine ? { rank: mine.rank, name: mine.name, score: mine.score } : { rank: null, name: nickname(visitorId), score: null },
    total: ranked.length,
  };
}
