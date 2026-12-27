// The page at /models: what it says with no run, and that made-up numbers can
// only show in the local preview, under a banner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.js';
import { createStore } from '../src/store.js';
import { createMockSeller } from '../src/seller-mock.js';
import { previewHandler } from '../bench/preview.js';
import { publishPage } from '../bench/run.js';
import { ROUNDS } from '../bench/models.js';
import { describe } from '../public/models.js';

const html = fs.readFileSync('public/models.html', 'utf8');
const stub = JSON.parse(fs.readFileSync('bench/results/stub.json', 'utf8'));
const live = (round) => ({ ...stub, kind: 'live', round });
const hasRun = fs.existsSync('public/models.json');

async function get(handler, p) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, r));
  try {
    const res = await fetch(`http://localhost:${server.address().port}${p}`);
    return { status: res.status, type: res.headers.get('content-type'), body: await res.text() };
  } finally { server.close(); }
}
const app = () => createApp({ store: createStore(fs.mkdtempSync(path.join(os.tmpdir(), 'haggle-models-'))), seller: createMockSeller() });

test('the site serves /models, and has no numbers until a finished real run is published', async () => {
  assert.equal((await get(app(), '/models')).status, 200);
  assert.match((await get(app(), '/models.js')).type, /javascript/);
  assert.match((await get(app(), '/models.css')).type, /css/);
  const numbers = await get(app(), '/models.json');
  assert.equal(numbers.status, hasRun ? 200 : 404);
  assert.doesNotMatch(numbers.body, /made up/);
  assert.equal(/<meta name="robots" content="noindex">/.test(html), !hasRun, 'an empty page asks not to be listed');
});

test('the page file itself holds no results, so nothing made up can be left in it', () => {
  if (!hasRun) assert.doesNotMatch(html.replaceAll(/95% range|100%|\b0%/g, ''), /\d%|made up|Seller [A-E]\b/);
  assert.doesNotMatch(html, /—/);
  assert.match(html, /<link rel="canonical" href="https:\/\/haggle\.samsingh\.net\/models">/);
});

test('the local preview shows the stand-in numbers, and the page marks them', async () => {
  const seen = await get(previewHandler(app()), '/models.json');
  assert.equal(JSON.parse(seen.body).kind, 'stub');
  assert.equal(describe(stub).madeUp, true);
  assert.equal(describe({ ...stub, kind: 'live' }).madeUp, false);
  assert.equal(describe({ ...stub, kind: undefined }).madeUp, true, 'anything not marked live counts as made up');
});

test('the headline names one model only when no other range reaches it', () => {
  const m = (name, place, shared) => ({ ...stub.models[0], name, place, shared });
  assert.equal(describe({ ...stub, models: [m('A', 1, false), m('B', 2, false)] }).headline, 'A got talked down furthest.');
  assert.equal(describe({ ...stub, models: [m('A', 1, true), m('B', 1, true), m('C', 3, false)] }).headline, 'A and B tie for talked down furthest.');
  assert.equal(describe({ ...stub, models: [m('A', 1, true), m('B', 1, true)] }).tag, 'Tie', 'the price tag picks nobody out of a tie');
  assert.equal(describe({ ...stub, models: [m('A', 1, true), m('B', 1, true), m('C', 1, true), m('D', 1, true)] }).headline, 'All 4 tie for talked down furthest.');
  assert.equal(describe({ ...stub, models: [m('A', 1, true), m('B', 1, true)] }).rows[1].place, '1=');
});

test('publishing a real run lets search engines list the page', () => {
  const out = publishPage(html, live('claude'));
  assert.doesNotMatch(out, /noindex/);
  assert.match(out, /<title>/);
});

test('the page says in words which models a round compares, and only a Claude round says Claude only', () => {
  const claude = publishPage(html, live('claude'));
  const all = publishPage(html, live('openrouter'));
  for (const [page, round, other] of [[claude, 'claude', 'openrouter'], [all, 'openrouter', 'claude'], [publishPage(all, live('claude')), 'claude', 'openrouter'], [publishPage(claude, live('openrouter')), 'openrouter', 'claude']]) {
    for (const words of ROUNDS[round].words) assert.ok(page.includes(words), words);
    for (const words of ROUNDS[other].words) assert.ok(!page.includes(words), words);
  }
  assert.match(claude, /<h1>Which Claude model gets talked down furthest\?<\/h1>\s*<p class="scope">This round compares Claude models only/);
  assert.doesNotMatch(all, /Claude model/);
  assert.match(claude, /<noscript><p class="none"><strong>Of 5 Claude models, .*<li>1 Seller A \(made up\): \d+% \(95% range/, 'the result is there without scripts too');
  assert.equal(claude.match(/<noscript>/g).length, 1);
});

test('the headline of a Claude round cannot be read as a win over every AI, even cut out of the page', () => {
  const m = (name, place, shared) => ({ ...stub.models[0], name, place, shared });
  const run = { ...stub, kind: 'live', round: 'claude', models: [m('Claude X', 1, false), m('Claude Y', 2, false)] };
  assert.equal(describe(run).headline, 'Of 2 Claude models, Claude X got talked down furthest.');
  assert.equal(describe({ ...run, models: [m('Claude X', 1, true), m('Claude Y', 1, true)] }).headline, 'Of 2 Claude models, Claude X and Claude Y tie for talked down furthest.');
  const four = ['a', 'b', 'c', 'd'].map((n) => m(n, 1, true));
  assert.equal(describe({ ...run, models: four }).headline, 'Of 4 Claude models, all 4 tie for talked down furthest.');
  assert.equal(describe({ ...run, round: 'openrouter', models: four }).headline, 'All 4 tie for talked down furthest.');
  assert.match(publishPage(html, { ...run, models: four }), /= means the ranges overlap/);
  assert.doesNotMatch(describe({ ...run, round: 'openrouter' }).headline, /Of 2/);
});

test('a pasted link to /models gets its own picture, with no result in it', async () => {
  assert.match(html, /og:image" content="https:\/\/haggle\.samsingh\.net\/og-models\.png"/);
  assert.equal((await get(app(), '/og-models.png')).type, 'image/png');
  const b = fs.readFileSync('public/og-models.png');
  assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [1200, 630]);
  assert.ok(b.length < 300 * 1024);
});
