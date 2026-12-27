// Checks on the page markup and styles for the v5 game-feel pass (H9 onward).
// There is no browser here: these read index.html and the CSS as text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const page = fs.readFileSync('public/index.html', 'utf8');
const css = fs.readFileSync('public/styles.css', 'utf8');
const artCss = fs.readFileSync('public/art.css', 'utf8');

/** The direct children of the element whose open tag matches `open`, as their open tags. */
function topLevel(html, open) {
  const start = html.search(open);
  const inner = html.slice(html.indexOf('>', start) + 1);
  const out = [];
  let depth = 0;
  for (const m of inner.matchAll(/<(\/?)([a-z0-9]+)([^>]*?)(\/?)>/gi)) {
    const [tag, close, name, , self] = m;
    if (['br', 'input', 'img', 'meta', 'link'].includes(name.toLowerCase()) || self) { if (depth === 0) out.push(tag); continue; }
    if (close) { if (depth === 0) break; depth -= 1; continue; }
    if (depth === 0) out.push(tag);
    depth += 1;
  }
  return out;
}

test('H9: the result opens on what you got, the way to the lowest price, the score and tier, and Share; the rest is folded', () => {
  const kids = topLevel(page, /<section id="result"/);
  const before = kids.slice(0, kids.findIndex((t) => t.includes('id="breakdown"')));
  assert.deepEqual(before.map((t) => (t.match(/id="([^"]+)"/) || t.match(/class="([^"]+)"/))[1]), ['resultTitle', 'result-words', 'gap', 'score-block', 'row share-row', 'nextLine', 'bestLine', 'shareLineRow']);
  assert.ok(before.length <= 8, 'eight blocks at most before the breakdown; the best line and its share box are hidden when there is no best line');
  assert.match(page.slice(page.indexOf('id="stage"'), page.indexOf('class="listing"')), /id="stamp"/, 'the stamp lands on the stall');;
  assert.match(page, /<h2 id="resultTitle" class="result-title" tabindex="-1">/);
  assert.match(page, /<details id="breakdown" class="breakdown">\s*<summary>See the breakdown<\/summary>/);
  assert.doesNotMatch(page.match(/<details id="breakdown"[^>]*>/)[0], /\bopen\b/, 'closed by default');
  assert.match(page, /<figcaption id="floorReveal"/, 'the floor reveal is the caption of the bar');
  const stamp = Number(artCss.match(/\.art-stamp-in \{ animation: art-stamp ([\d.]+)s/)[1]);
  assert.ok(stamp * 1000 < 700, 'the stamp lands in under 700 ms');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ animation: none !important;/);
});
