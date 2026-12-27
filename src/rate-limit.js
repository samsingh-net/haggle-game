// Per-address limits, shared by the Node server and the Worker.

/**
 * What an address is counted under. An IPv6 address is counted as its /64:
 * a home or a phone is handed a whole /64, so counting single addresses would
 * let one device pick a new one for every request.
 */
export function addressKey(ip) {
  const s = String(ip ?? '').trim().toLowerCase();
  if (!s) return 'unknown';
  const v4 = s.match(/(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4) return v4[1];
  if (!s.includes(':')) return s;
  const [head, tail] = s.split('::');
  const front = head ? head.split(':') : [];
  const back = tail ? tail.split(':') : [];
  const groups = tail === undefined ? front : [...front, ...Array(Math.max(0, 8 - front.length - back.length)).fill('0'), ...back];
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

/**
 * A counter of hits per address over the last `windowMs`. `allowed(ip, limit)`
 * records a hit and says whether the address is still under `limit`;
 * `allowed.undo(ip)` gives the latest hit back. Addresses
 * with no hit in the window are dropped once a window, so the memory in use
 * follows who was here lately, not everyone who ever was.
 */
export function createLimiter({ now = () => Date.now(), windowMs = 3600_000 } = {}) {
  const hits = new Map();
  let swept = now();
  function allowed(ip, limit) {
    const t = now();
    const since = t - windowMs;
    if (t - swept > windowMs) {
      for (const [k, times] of hits) if (times[times.length - 1] <= since) hits.delete(k);
      swept = t;
    }
    const key = addressKey(ip);
    const recent = (hits.get(key) || []).filter((x) => x > since);
    const ok = recent.length < limit;
    if (ok) recent.push(t);
    hits.set(key, recent);
    return ok;
  }
  /** Give back the address's latest hit: the thing it was taken for did not happen. */
  allowed.undo = (ip) => { hits.get(addressKey(ip))?.pop(); };
  allowed.size = () => hits.size;
  return allowed;
}

/** A 53-bit string hash (cyrb53): enough that two addresses never share a count by accident. */
function hash53(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

const newSalt = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * A limiter whose counts start again when `day()` changes: the game's day,
 * so a network that used up its share late in the evening can play the new
 * item after midnight. Same calls as createLimiter.
 *
 * Counts are held under a salted hash of the address, never the address. The
 * salt is random, new each day, and kept only beside the counts, so what is
 * stored cannot be read back to an address and goes with the day. With a
 * `store` ({ put(hash, count), reset(day, salt) }) the counts are written as
 * they change, and `seed` ({ day, salt, counts }) loads them again after the
 * host's memory was dropped. Without one they live in memory only.
 */
export function createDayLimiter({ day, seed = null, store = null }) {
  let current = null;
  let salt = null;
  let counts = new Map();
  const roll = () => {
    const d = day();
    if (d === current) return;
    if (current === null && seed && seed.day === d && seed.salt) {
      current = d;
      salt = seed.salt;
      counts = new Map(Object.entries(seed.counts || {}));
      return;
    }
    current = d;
    salt = newSalt();
    counts = new Map();
    store?.reset(d, salt);
  };
  const keyOf = (ip) => hash53(`${salt}|${addressKey(ip)}`);
  const allowed = (ip, limit) => {
    roll();
    const k = keyOf(ip);
    const n = counts.get(k) || 0;
    if (n >= limit) return false;
    counts.set(k, n + 1);
    store?.put(k, n + 1);
    return true;
  };
  allowed.undo = (ip) => {
    roll();
    const k = keyOf(ip);
    const n = counts.get(k) || 0;
    if (n > 0) { counts.set(k, n - 1); store?.put(k, n - 1); }
  };
  allowed.size = () => counts.size;
  return allowed;
}
