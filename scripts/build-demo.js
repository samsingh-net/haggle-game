// Builds demo/haggle-demo.html: one self-contained page that plays Haggle in
// the browser, with no server. It bundles the same game code the server runs
// (engine and its price guard, moods, tactics, coach, record, the service and
// its routes, the practice seller and the Claude seller's prompt) and the same
// front end. The page keeps its games in the browser's local storage.
//
// The seller is either the practice seller or Claude, asked through the
// page's own "ask Claude" capability when the page runs as a Claude artifact.
// Because everything runs in the page, the floor is visible in its source:
// fine for a private demo, which is why the real game runs on a server.
//
//   node scripts/build-demo.js

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// Game modules in dependency order. Imports are dropped (everything shares one
// scope) and `export` keywords removed.
const MODULES = [
  'src/prices.js', 'src/scenarios.js', 'src/daily.js', 'src/moods.js', 'src/cast.js', 'src/story.js',
  'src/tactics.js', 'src/coach.js', 'src/engine.js', 'src/remember.js', 'src/seller-mock.js', 'src/seller-prompt.js',
  'src/stats.js', 'src/journal.js', 'src/record.js',
  'src/leaderboard.js', 'src/leagues.js', 'src/challenge.js', 'src/memory-store.js', 'src/variation.js', 'src/service.js', 'src/routes.js',
];
const EXPOSE = ['createService', 'createMemoryStore', 'handleApi', 'createMockSeller', 'systemPrompt', 'userPrompt', 'etDate'];

function stripModule(src, file) {
  let out = src
    .replace(/^import .*;\n/gm, '')
    .replace(/^export (?=(const|function|async function|class) )/gm, '');
  if (file === 'src/engine.js') out = out.replace(/\brandomUUID\(\)/g, 'crypto.randomUUID()');
  if (/^\s*(import|export)\b/m.test(out)) throw new Error(`${file}: an import or export the build can't handle`);
  return `// ---- ${file} ----\n${out}`;
}

// Every module shares one scope in the bundle, so two top-level names that
// match would clash. Catch that here, not in the browser.
const seen = new Map();
for (const f of MODULES) {
  for (const m of read(f).matchAll(/^(?:export )?(?:const|let|function|async function|class) ([A-Za-z_$][\w$]*)/gm)) {
    if (seen.has(m[1])) throw new Error(`build check failed: ${m[1]} is declared in both ${seen.get(m[1])} and ${f}`);
    seen.set(m[1], f);
  }
}

// The art (public/art.js) and the code that puts it in the page
// (public/art-ui.js) go in ahead of the front end, in the page's own scope.
// Their names start with art or ART, so check they can't clash with the app's.
const ART_FILES = ['public/art.js', 'public/art-ui.js'];
const artSeen = new Map();
for (const f of [...ART_FILES, 'public/app.js']) {
  for (const m of read(f).matchAll(/^(?:export )?(?:const|let|function|async function|class) ([A-Za-z_$][\w$]*)/gm)) {
    if (artSeen.has(m[1])) throw new Error(`build check failed: ${m[1]} is declared in both ${artSeen.get(m[1])} and ${f}`);
    artSeen.set(m[1], f);
  }
}
const art = ART_FILES.map((f) => stripModule(read(f), f)).join('\n');

const engine = `const Haggle = (() => {\n${MODULES.map((f) => stripModule(read(f), f)).join('\n')}\nreturn { ${EXPOSE.join(', ')} };\n})();\n`;

// The front end, with its fetch-based api() swapped for the in-page one.
let app = read('public/app.js');
const apiStart = app.indexOf('async function api(path, body) {');
const apiEnd = app.indexOf('\n}\n', apiStart) + 3;
if (apiStart < 0 || apiEnd < 3) throw new Error('app.js: api() not found');
app = app.slice(0, apiStart) + app.slice(apiEnd);
if (!/\nboot\(\);\s*$/.test(app)) throw new Error('app.js: the closing boot() call not found');
app = app.replace(/\nboot\(\);\s*$/, '\n'); // the demo starts it after setup

const demo = String.raw`
// ---- demo: the same service and routes as the server, kept in this page ----
const DEMO_KEY = 'haggle:demo:v2';
const demo = {
  seller: 'practice', // or 'claude'
  claudeSample: null, // the page's ask-Claude function, when available
};

function demoStorage(op, value) {
  try {
    if (op === 'get') return JSON.parse(localStorage.getItem(DEMO_KEY) || 'null');
    if (op === 'set') localStorage.setItem(DEMO_KEY, JSON.stringify(value));
    if (op === 'clear') localStorage.removeItem(DEMO_KEY);
  } catch {
    // storage blocked: the demo still plays, it just forgets on reload
  }
  return null;
}

function visitorId() {
  const saved = demoStorage('get');
  if (saved?.visitorId) return saved.visitorId;
  const id = crypto.randomUUID();
  demoStorage('set', { ...(saved || {}), visitorId: id });
  return id;
}

function claudeSeller() {
  return {
    name: 'claude',
    async respond(ctx) {
      const prompt = [
        Haggle.systemPrompt(ctx.scenario, { mood: ctx.mood, gossip: ctx.gossip, memory: ctx.memory }),
        '',
        Haggle.userPrompt(ctx),
        '',
        'Answer with one JSON object and nothing else, with exactly these keys:',
        '{"reply": string (what you say, 60 words or fewer), "new_ask": integer (your asking price after this message), "accept_offer": integer (the buyer\'s stated amount you accept, or 0)}',
      ].join('\n');
      try {
        const v = await demo.claudeSample.json(prompt, { cache: false });
        return { reply: String(v?.reply ?? ''), new_ask: Number(v?.new_ask), accept_offer: Number(v?.accept_offer) };
      } catch (err) {
        return { error: String(err?.code || err?.message || 'claude_error') };
      }
    },
  };
}

const practiceSeller = Haggle.createMockSeller();
// One seller object whose choice follows the toggle. The price guard in the
// engine checks whatever it says, exactly as on the server.
const demoSeller = {
  get name() { return demo.seller === 'claude' && demo.claudeSample ? 'claude' : 'practice'; },
  respond(ctx) { return (this.name === 'claude' ? claudeSeller() : practiceSeller).respond(ctx); },
};

let demoVisitor = visitorId();
function makeService() {
  return Haggle.createService({
    store: Haggle.createMemoryStore({
      load: () => demoStorage('get')?.data,
      save: (data) => demoStorage('set', { visitorId: demoVisitor, data }),
    }),
    seller: demoSeller,
  });
}
let demoService = makeService();

async function api(path, body) {
  const url = new URL(path, 'https://demo.invalid');
  const res = await Haggle.handleApi({
    service: demoService,
    method: body === undefined ? 'GET' : 'POST',
    path: url.pathname,
    query: url.searchParams,
    body: body ?? {},
    visitorId: demoVisitor,
  });
  if (res.status >= 400) throw apiError(res.body?.message || 'Something went wrong. Try again.', res.body?.error || 'server', res.status);
  return res.body;
}

// ---- demo controls ----
function setSellerButtons() {
  for (const b of document.querySelectorAll('[data-seller]')) {
    b.setAttribute('aria-pressed', String(b.dataset.seller === demoSeller.name));
  }
  // The line above the chat follows the toggle while a game is still going; a
  // finished game keeps the seller it was played against.
  if (!state?.result) renderAiLabel(demoSeller.name);
  $('demoNote').textContent = demoSeller.name === 'claude'
    ? "Claude plays the seller and runs on your Claude account. The game's rules still set the price."
    : 'The practice seller is simple rules, no AI. Switch to Claude for the real thing.';
}

function resetScreen() {
  state = null;
  lastAsk = null;
  clearInterval(timer);
  showError('');
  $('game').hidden = true;
  $('result').hidden = true;
  $('msg').value = '';
  updateCount();
  showView('play', { focus: false });
}

async function resetDemo() {
  demoStorage('clear');
  demoVisitor = visitorId();
  demoService = makeService();
  resetScreen();
  await boot();
  setSellerButtons();
}

$('demoReset').addEventListener('click', resetDemo);
for (const b of document.querySelectorAll('[data-seller]')) {
  b.addEventListener('click', () => {
    if (b.disabled) return;
    demo.seller = b.dataset.seller;
    setSellerButtons();
  });
}

setSellerButtons();
boot().then(setSellerButtons);

// Claude lights up only where the page can ask Claude.
if (window.claude?.use) {
  window.claude.use('sample').then((sample) => {
    if (!sample) return;
    demo.claudeSample = sample;
    const btn = document.querySelector('[data-seller="claude"]');
    btn.disabled = false;
    btn.title = '';
    demo.seller = 'claude';
    setSellerButtons();
  }).catch(() => {});
}
`;

const DEMO_BAR = `
  <section class="demobar" aria-label="Demo controls">
    <div class="seg" role="group" aria-label="Seller">
      <button type="button" data-seller="practice">Practice seller</button>
      <button type="button" data-seller="claude" disabled title="Claude is available when this page runs in Claude">Claude</button>
    </div>
    <button type="button" id="demoReset" class="ghost">Reset demo data</button>
    <p id="demoNote" class="muted small"></p>
  </section>
`;

const DEMO_CSS = `
.demobar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 0 0 16px; }
.demobar p { flex-basis: 100%; margin: 2px 0 0; }
.demobar .seg { margin-top: 0; }
.seg button[aria-pressed="true"] { background: var(--accent); color: var(--accent-ink); font-weight: 600; }
.seg button:disabled { opacity: .45; cursor: not-allowed; }
`;

let html = read('public/index.html');
html = html
  // Link-preview tags, icons and the privacy link are for the live site only.
  .replace(/ *<!-- site-only[\s\S]*?<!-- \/site-only -->\n/, '')
  .replace(' <a href="/privacy">Privacy</a>', '')
  .replace('<link rel="icon" href="/favicon.svg" type="image/svg+xml">', '<meta name="claude:search" content="Haggle demo: a daily haggling game where you talk an AI seller down in five messages, with the price held by code.">')
  .replace('<title>Haggle: the daily haggling game</title>', '<title>Haggle (demo)</title>')
  .replace('<link rel="preload" href="/fonts/baloo-2-800.woff2" as="font" type="font/woff2" crossorigin>\n', '')
  .replace('<link rel="stylesheet" href="/art.css">\n', '')
  // The display font goes inside the page too, so the demo stays one file.
  .replace('<link rel="stylesheet" href="/styles.css">', () => `<style>\n${read('public/art.css')}\n${read('public/styles.css').replace('url("/fonts/baloo-2-800.woff2")', `url("data:font/woff2;base64,${fs.readFileSync(path.join(ROOT, 'public', 'fonts', 'baloo-2-800.woff2')).toString('base64')}")`)}\n${DEMO_CSS}</style>`)
  .replace('<script src="/art-ui.js" type="module"></script>\n', '')
  .replace('<main class="wrap game-wrap">', `<main class="wrap game-wrap">${DEMO_BAR}`)
  .replace('<footer class="foot muted small">\n    Don\'t share personal info.', '<footer class="foot muted small">\n    Demo build. The full game serves one item a day from a server, which keeps the seller\'s lowest price private. Don\'t share personal info.')
  .replace('<script src="/app.js" type="module"></script>', () => `<script>\nwindow.HAGGLE_CONFIG = { leagues: false, site: '' };\n${engine}\n${art}\n${app}\n${demo}\n</script>`);

for (const must of ['demoReset', 'const Haggle', 'function artPortrait', 'function artUiFill', '--art-ink', 'boot().then', '<style>', 'HAGGLE_CONFIG', 'handleApi', 'createMemoryStore']) {
  if (!html.includes(must)) throw new Error(`build check failed: ${must}`);
}
if (/src="\/|href="\/|url\("?\//.test(html)) throw new Error('build check failed: a link to a server file is left');

fs.mkdirSync(path.join(ROOT, 'demo'), { recursive: true });
const out = path.join(ROOT, 'demo', 'haggle-demo.html');
fs.writeFileSync(out, html);
console.log(`Wrote ${path.relative(ROOT, out)} (${(html.length / 1024).toFixed(1)} KB)`);
