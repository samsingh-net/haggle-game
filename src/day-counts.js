/**
 * The day's per-address counts, kept in the host's storage under a salted hash
 * (rate-limit.js), so a count outlives the host being dropped from memory. A
 * new day clears the old day's counts and salt.
 */
export async function dayCountsFor(storage, name) {
  const prefix = `limit:${name}:`;
  const saved = await storage.list({ prefix });
  const seed = { day: null, salt: null, counts: {} };
  for (const [key, value] of saved) {
    if (key === `${prefix}day`) Object.assign(seed, value);
    else seed.counts[key.slice(prefix.length + 2)] = value;
  }
  const quiet = (p) => p.catch(() => {}); // a failed write loses one count, never a request
  return {
    seed,
    store: {
      put: (hash, count) => quiet(storage.put(`${prefix}c:${hash}`, count)),
      reset: (day, salt) => quiet((async () => {
        const old = [...(await storage.list({ prefix })).keys()];
        for (let i = 0; i < old.length; i += 128) await storage.delete(old.slice(i, i + 128));
        await storage.put(`${prefix}day`, { day, salt });
      })()),
    },
  };
}
