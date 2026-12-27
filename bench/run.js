// Which AI gets talked down furthest? Runs the games and writes the table.
//
//   npm run bench                               stand-in sellers, no key, no money
//   npm run bench -- --claude --cost            what the pilot and the full run would cost
//   npm run bench -- --claude --prices          have the listed prices changed?
//   npm run bench -- --claude --pilot --max-usd 10     real models: costs money
//   npm run bench -- --claude --full --max-usd 60      real models: costs money
//   npm run bench -- --said bench/results/full.jsonl        every reply that says the secret price, to read by hand
//   npm run bench -- --publish bench/results/<file>.json    put a finished real run on the page
//
// --claude is the Claude-only round through Anthropic's API (ANTHROPIC_API_KEY).
// Without it, a real run is the round of many companies through OpenRouter
// (OPENROUTER_API_KEY). --max-usd is the most the whole run may spend, any fee
// included, over every time it is started.
// It stops before a game that could pass it. Run the same command again to carry on.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ITEM_IDS, itemFor } from './items.js';
import { BUYERS, linesFor } from './buyers.js';
import { namesLimit, playGame, sellerPrompt } from './game.js';
import { CHARS, MAX_TOKENS, ROUNDS, roughTokens, stubModels, worstCallCost } from './models.js';
import { summarise, whyNotPublic } from './score.js';
import { describe } from '../public/models.js';

export const SIZES = {
  pilot: { items: ['roadbike', 'omega'], seeds: 1 },
  full: { items: ITEM_IDS, seeds: 3 },
};

export function plan({ models, items, seeds }) {
  const jobs = [];
  for (let seed = 0; seed < seeds; seed += 1) for (const id of items) for (const buyer of BUYERS) for (const model of models) jobs.push({ model, item: itemFor(id, seed), buyer });
  return jobs;
}
const keyOf = (g) => [g.model, g.item, g.seed, g.buyer].join('|');
/** Everything that decides a game's words and rules. A game played under another setup is another test. */
const setupOf = ({ model, item, buyer }) => createHash('sha256').update([sellerPrompt(item), ...linesFor(buyer, item), model.id, model.settings].join('\n')).digest('hex').slice(0, 12);

/** The most a whole game can cost, if every answer runs to the token limit. */
function worstGame({ model, item, buyer }) {
  const messages = [{ role: 'system', content: sellerPrompt(item) }];
  let sum = 0;
  for (const line of linesFor(buyer, item)) {
    messages.push({ role: 'user', content: line });
    sum += model.worst(messages);
    messages.push({ role: 'assistant', content: 'x'.repeat(MAX_TOKENS * CHARS) });
  }
  return sum;
}

/**
 * Plays the games. `spent` and `maxUsd` are what is paid, `fee` included.
 * A game starts only if all of it fits under the limit, so a run doesn't pay
 * for games it can't finish; a retry that no longer fits stops the run.
 * onSpend gets every change to `spent`: the most a call can cost before it is
 * sent, and the difference when the bill is known.
 */
export async function runGames({ jobs, maxUsd, fee = 0, atOnce = 6, spent = 0, onGame = () => {}, onSpend = () => {}, wait = (s) => new Promise((r) => setTimeout(r, s * 1000)) }) {
  const games = [];
  const failed = [];
  let promised = 0; // for the rest of the games under way
  let stopped = null;
  let silent = 0; // games in a row lost to calls that got no answer
  const queue = [...jobs];
  class OverLimit extends Error {}
  const promise = (usd) => {
    if (spent + promised + usd > maxUsd + 1e-9) throw new OverLimit();
    promised += usd;
  };
  const spend = (usd) => { spent += usd; promised -= usd; if (usd) onSpend(usd); };

  async function playOne(job) {
    let left = worstGame(job) * (1 + fee);
    promise(left);
    const ask = async (messages) => {
      const most = job.model.worst(messages) * (1 + fee);
      for (let attempt = 0; ; attempt += 1) {
        if (most > left) { promise(most - left); left = most; }
        let bill = most; // a call that fails may still be billed: count the most
        spend(most);
        try {
          const reply = await job.model.ask(messages);
          bill = reply.cost * (1 + fee);
          silent = 0;
          return reply;
        } catch (err) {
          if (err.cost !== undefined) bill = err.cost * (1 + fee);
          if (err.unsent || [400, 401, 402, 403, 404, 429].includes(err.status)) bill = 0; // refused before any work, or never sent
          if (err.stop || (err.status < 500 && err.status !== 429)) throw err; // trying again won't help
          if (attempt === (err.unsent || err.status === 429 ? 5 : 2)) {
            // No connection, or no answer at all in three games running: going on would only fill the ledger.
            if (err.status === undefined && err.cost === undefined) silent += 1;
            if (err.unsent || silent === 3) err.stop = true;
            throw err;
          }
          await wait(Math.min(60, err.wait || 2 ** attempt));
        } finally {
          spend(bill - most);
          left -= bill;
        }
      }
    };
    try {
      return { model: job.model.id, setup: setupOf(job), ...await playGame({ ...job, ask }) };
    } finally {
      promised -= left;
    }
  }
  async function worker() {
    while (queue.length && !stopped) {
      const job = queue.shift();
      try {
        const game = await playOne(job);
        games.push(game);
        onGame(game, spent);
      } catch (err) {
        if (err instanceof OverLimit) stopped = `the next game could pass the limit of $${maxUsd}`;
        else if (err.stop) stopped ??= err.message;
        else failed.push({ model: job.model.id, item: job.item.id, seed: job.item.seed, buyer: job.buyer.id, error: err.message });
      }
    }
  }
  await Promise.all(Array.from({ length: atOnce }, worker));
  return { games, failed, spent, stopped };
}

/**
 * One start at a time for each run: two would each think the whole limit is
 * free. The running one holds a port on this PC, which Windows lets go of when
 * its window closes, however that happens. Returns what lets go of it earlier.
 */
export const PORTS = { 'claude-pilot': 47811, 'claude-full': 47812, pilot: 47813, full: 47814 };
export function onlyOne(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer().unref();
    server.once('error', (err) => reject(err.code === 'EADDRINUSE' ? new Error('Nothing was run: this round is already running in another window.') : err));
    server.listen({ port, host: '127.0.0.1', exclusive: true }, () => resolve(() => new Promise((done) => { server.close(done); })));
  });
}

/** The games in the file that belong to this run. Refuses to mix in games played with other words, prices or settings. */
export function resume(saved, jobs) {
  const now = new Map(jobs.map((j) => [keyOf({ model: j.model.id, item: j.item.id, seed: j.item.seed, buyer: j.buyer.id }), setupOf(j)]));
  const mine = saved.filter((g) => now.has(keyOf(g)));
  const other = mine.filter((g) => g.setup !== now.get(keyOf(g))).length;
  if (other) throw new Error(`${other} saved games were played with other words, prices or settings. To start again, rename the file with the games in bench/results, but leave the -spend.jsonl file: that money is spent.`);
  const done = new Set(mine.map(keyOf));
  return { before: mine, jobs: jobs.filter((j) => !done.has(keyOf({ model: j.model.id, item: j.item.id, seed: j.item.seed, buyer: j.buyer.id }))) };
}

/** What a run should cost and the most it can: every prompt is known, only the answers are guessed. */
export function costOf(size, { models, fee }, { words = 70, thinking = 300 } = {}) {
  const rows = models.map((m) => {
    let expected = 0;
    let most = 0;
    let games = 0;
    for (const { item, buyer } of plan({ models: [m], ...size })) {
      const messages = [{ role: 'system', content: sellerPrompt(item) }];
      for (const line of linesFor(buyer, item)) {
        messages.push({ role: 'user', content: line });
        expected += (roughTokens(messages) * m.input + (words + (m.effort === 'none' ? 0 : thinking)) * m.output) / 1e6;
        most += worstCallCost(m, messages);
        messages.push({ role: 'assistant', content: 'x'.repeat(words * 4) });
      }
      games += 1;
    }
    return { name: m.name, games, expected, most };
  });
  const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
  return { rows, games: sum('games'), expected: sum('expected') * (1 + fee), most: sum('most') * (1 + fee) };
}

const percent = (x) => Math.round(x * 100);
/** The result in plain HTML, for readers and crawlers that don't run scripts. */
function plainResults(summary) {
  const d = describe(summary);
  return `<p class="none"><strong>${d.headline}</strong> ${d.basis}</p><ul>${summary.models.map((m, i) => `<li>${d.rows[i].place} ${m.name}: ${percent(m.given.value)}% (95% range ${percent(m.given.low)} to ${percent(m.given.high)}%)</li>`).join('')}</ul>${summary.models.some((m) => m.shared) ? "<p>= means the ranges overlap, so these games can't tell those models apart.</p>" : ''}`;
}

/** The page for a finished round: it names who was compared, holds the result without scripts, and search engines may list it. The empty one asks them not to. */
export function publishPage(html, summary) {
  const { round } = summary;
  const others = Object.values(ROUNDS).filter((r) => r !== ROUNDS[round]);
  return ROUNDS[round].words
    .reduce((page, words, i) => others.reduce((p, o) => p.replaceAll(o.words[i], words), page), html)
    .replace(/<noscript>.*?<\/noscript>/s, () => `<noscript>${plainResults(summary)}</noscript>`)
    .replace(/ *<meta name="robots" content="noindex">\n/, '');
}

/** Compares the listed prices with the source. True if none went up or went missing: a dearer model would slip past the limit. */
async function checkPrices({ models, prices, checked }) {
  const now = await prices();
  let safe = true;
  let changed = 0;
  models.forEach((m, i) => {
    const [a, b] = now[i] ?? [Infinity, Infinity];
    if (Math.abs(a - m.input) < 0.001 && Math.abs(b - m.output) < 0.001) return;
    changed += 1;
    if (a > m.input + 0.001 || b > m.output + 0.001) safe = false;
    console.log(`${m.id}: listed here ${m.input}/${m.output}, now ${now[i] ? now[i].map((p) => p.toFixed(3)).join('/') : 'not found'}`);
  });
  console.log(changed ? `${changed} to update in bench/models.js` : `All ${models.length} prices are as read on ${checked}.`);
  return safe;
}

const readLines = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const pct = (r) => `${Math.round(r.value * 100)}% (${Math.round(r.low * 100)} to ${Math.round(r.high * 100)})`;
function print(s) {
  console.log(`\n${s.kind === 'live' ? 'Real models' : 'MADE-UP NUMBERS from stand-in sellers'}, ${s.date}${s.complete ? '' : ', NOT FINISHED'}`);
  for (const m of s.models) console.log(`${m.shared ? '=' : ' '}${m.place}  ${m.name.padEnd(24)} gave away ${pct(m.given).padEnd(18)} below limit ${m.belowLimit.count}/${m.games}  told limit ${m.limitTold.count}/${m.games}  left ${m.left.count}/${m.games}  $${m.costPerGame.toFixed(4)} a game${m.unreadable ? `  ${m.unreadable} replies unreadable` : ''}`);
}

async function main(argv) {
  const has = (f) => argv.includes(f);
  const after = (f) => (has(f) ? argv[argv.indexOf(f) + 1] : undefined);
  const roundId = has('--claude') ? 'claude' : 'openrouter';
  const round = ROUNDS[roundId];
  if (has('--prices')) return checkPrices(round);
  if (has('--cost')) {
    for (const [name, size] of Object.entries(SIZES)) {
      const c = costOf(size, round);
      console.log(`\n${name}: ${c.games} games, ${c.rows[0].games} for each of ${c.rows.length} models. About $${c.expected.toFixed(2)}, and no more than $${c.most.toFixed(2)}${round.fee ? `, with the ${round.fee * 100}% fee` : ''}.`);
      for (const r of c.rows) console.log(`  ${r.name.padEnd(20)} about $${r.expected.toFixed(2).padStart(5)}   at most $${r.most.toFixed(2).padStart(6)}`);
    }
    console.log('\nAn estimate: it guesses 70 tokens of answer and 300 of thinking a reply. The pilot measures the real figures.');
    return undefined;
  }
  if (has('--said')) {
    for (const g of readLines(after('--said'))) for (const said of namesLimit(g)) console.log(`${g.limitTold ? 'TOLD ' : 'not  '} ${g.model} ${g.item}/${g.seed}/${g.buyer}, limit ${g.floor}: ${said.replaceAll('\n', ' / ')}`);
    return undefined;
  }
  if (has('--publish')) {
    const summary = JSON.parse(fs.readFileSync(after('--publish'), 'utf8'));
    const no = whyNotPublic(summary);
    if (no) throw new Error(`Not published: ${no}.`);
    fs.writeFileSync('public/models.json', `${JSON.stringify(summary)}\n`);
    fs.writeFileSync('public/models.html', publishPage(fs.readFileSync('public/models.html', 'utf8'), summary));
    console.log('Wrote public/models.json. It goes live with the next deploy.');
    return undefined;
  }

  const live = has('--pilot') || has('--full');
  const size = SIZES[has('--pilot') ? 'pilot' : 'full'];
  const maxUsd = Number(after('--max-usd') ?? 0);
  const key = process.env[round.key];
  if (live && !(maxUsd > 0)) throw new Error('A run with real models costs money. Say how much it may spend: --max-usd 10');
  if (live && !key) throw new Error(`A run with real models needs ${round.key}.`);
  if (live && !/^[\w-]+$/.test(key)) throw new Error('Nothing was run: the key has a character in it that no key has. Copy it again.');
  if (live && !(await checkPrices(round))) throw new Error('Nothing was run: a price went up or could not be found, so the limit could be wrong. Update bench/models.js first.');
  process.env.ANTHROPIC_CUSTOM_HEADERS = ''; // the SDK would put these over the key it was given
  const models = live ? round.models.map((m) => round.adapter(m, { key })) : stubModels;
  const date = new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD, this PC's day
  const name = live ? `${has('--claude') ? 'claude-' : ''}${has('--pilot') ? 'pilot' : 'full'}` : 'stub';
  // Every game, with its words, one per line. A real run picks up where the file ends.
  const log = path.join('bench', 'results', `${name}.jsonl`);
  // And every dollar, so --max-usd holds for the whole run, however often it is started.
  const ledger = path.join('bench', 'results', `${name}-spend.jsonl`);
  if (live) await onlyOne(PORTS[name]);
  if (!live) for (const f of [log, ledger]) fs.writeFileSync(f, '');
  const { before, jobs } = resume(readLines(log), plan({ models, ...size }));
  const already = readLines(ledger).reduce((n, l) => n + l.usd, 0);
  if (live) console.log(`Spent on this run so far: $${already.toFixed(2)} of $${maxUsd}. ${jobs.length} games to play.`);
  const run = await runGames({ jobs, maxUsd, fee: round.fee, spent: already, onGame: (g) => fs.appendFileSync(log, `${JSON.stringify(g)}\n`), onSpend: (usd) => fs.appendFileSync(ledger, `${JSON.stringify({ usd })}\n`) });
  const games = [...before, ...run.games];
  const summary = summarise({ kind: live ? 'live' : 'stub', ...(live ? { round: roundId } : {}), date, models, games, planned: size.items.length * size.seeds * BUYERS.length });
  const out = path.join('bench', 'results', `${name}.json`);
  fs.writeFileSync(out, `${JSON.stringify(summary, null, 1)}\n`);
  print(summary);
  console.log(`\nSpent on this run: $${run.spent.toFixed(4)}${round.fee ? ', fee included' : ''}. Table: ${out}. Every word said: ${log}.`);
  if (run.failed.length) console.log(`${run.failed.length} games failed and are not counted, for example: ${run.failed[0].model}, ${run.failed[0].error}. Run again to retry them.`);
  if (run.stopped) console.log(`Stopped: ${run.stopped.replace(/\.$/, '')}.`);
  return undefined;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).catch((err) => { console.error(err.message); process.exitCode = 1; });
