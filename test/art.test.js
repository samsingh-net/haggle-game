// The art module: every picture is a plain shape tree that must stay inside the
// page's CSP (no inline style) and inside what scripts/preview-art.py can draw.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as art from '../public/art.js';
import { SCENARIOS } from '../src/scenarios.js';

const { artPortrait, artItem, artScene, artLogo, artStamp, artToElement, artToString, ART_EXPRESSIONS } = art;

const TAGS = ['svg', 'g', 'rect', 'circle', 'ellipse', 'polygon', 'path', 'line', 'title'];
const ATTRS = ['viewBox', 'width', 'height', 'x', 'y', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2', 'points', 'd', 'fill', 'stroke',
  'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'transform', 'class', 'role', 'aria-label', 'aria-hidden'];
const LOOK = {
  skin: [0, 1, 2, 3, 4, 5],
  hair: ['short', 'long', 'bun', 'curly', 'bald', 'buzz', 'ponytail', 'afro', 'wavy', 'bob', 'mohawk', 'braids'],
  hairColor: ['#3b2416', '#111111', '#d8b46a', '#9a9aa4', '#a23b2e', '#1f8a84', '#fff'],
  accessory: ['none', 'glasses', 'sunglasses', 'cap', 'beanie', 'earrings', 'headphones', 'bandana', 'scarf', 'hat'],
  facialHair: ['none', 'beard', 'mustache', 'stubble'],
  top: ['tee', 'hoodie', 'collar', 'apron', 'jacket', 'sweater', 'overalls'],
  topColor: ['#2f5d8a', '#e8604c', '#fbf4ea', '#000000', '#5c9e6a', '#6b4a8a', '#ffffff'],
  age: ['young', 'adult', 'older'],
};

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function randomLook(rand) {
  const look = {};
  for (const [k, values] of Object.entries(LOOK)) look[k] = values[Math.floor(rand() * values.length)];
  return look;
}

function countNodes(tree) {
  return 1 + (tree.children || []).reduce((n, c) => n + countNodes(c), 0);
}

/** Walk a tree and fail on anything outside the contract. */
function checkTree(tree, where, isRoot = true) {
  assert.ok(tree && typeof tree === 'object', `${where}: node is an object`);
  assert.ok(TAGS.includes(tree.tag), `${where}: tag <${tree.tag}> is allowed`);
  if (isRoot) {
    assert.equal(tree.tag, 'svg', `${where}: root is <svg>`);
    assert.match(String(tree.attrs.viewBox), /^0 0 \d+ \d+$/, `${where}: root has a viewBox`);
  } else {
    assert.notEqual(tree.tag, 'svg', `${where}: no nested <svg>`);
  }
  for (const [k, v] of Object.entries(tree.attrs || {})) {
    assert.ok(ATTRS.includes(k), `${where}: attribute ${k} on <${tree.tag}> is allowed`);
    assert.ok(typeof v === 'string' || Number.isFinite(v), `${where}: ${k} is a string or a finite number (got ${v})`);
    assert.doesNotMatch(String(v), /NaN|undefined|null|Infinity|\[object/, `${where}: ${k}="${v}" is clean`);
    if (k === 'd') assert.match(v, /^[MLHVQCZ0-9 .\-]+$/, `${where}: path uses absolute M L H V Q C Z only: ${v}`);
    if (k === 'transform') assert.match(v, /^((translate|scale|rotate)\(-?[\d.]+( -?[\d.]+){0,2}\) ?)+$/, `${where}: transform "${v}"`);
    if (k === 'fill' || k === 'stroke') assert.match(v, /^(none|#[0-9a-f]{6})$/, `${where}: ${k}="${v}" is a flat colour`);
    if (k === 'points') assert.match(v, /^-?[\d.]+,-?[\d.]+( -?[\d.]+,-?[\d.]+)+$/, `${where}: points "${v}"`);
  }
  for (const child of tree.children || []) checkTree(child, where, false);
}

/** Check markup is well formed: balanced tags, known tags and attributes, no style. */
function checkMarkup(svg, where) {
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'), `${where}: starts with a namespaced <svg>`);
  assert.doesNotMatch(svg, /\sstyle\s*=|<style|<script|\son\w+=|javascript:/i, `${where}: no style, script or handlers`);
  const stack = [];
  const tagRe = /<(\/?)([a-zA-Z][\w-]*)((?:\s+[\w:-]+="[^"<>]*")*)\s*(\/?)>/g;
  let last = 0;
  let m;
  while ((m = tagRe.exec(svg))) {
    const between = svg.slice(last, m.index);
    if (between) assert.equal(stack[stack.length - 1], 'title', `${where}: loose text "${between.slice(0, 20)}" outside <title>`);
    last = tagRe.lastIndex;
    const [, close, tag, attrs, selfClose] = m;
    assert.ok(TAGS.includes(tag), `${where}: tag <${tag}>`);
    if (close) {
      assert.equal(stack.pop(), tag, `${where}: </${tag}> closes the open tag`);
      continue;
    }
    for (const a of attrs.matchAll(/\s+([\w:-]+)="([^"]*)"/g)) {
      assert.ok(ATTRS.includes(a[1]) || (a[1] === 'xmlns' && stack.length === 0), `${where}: attribute ${a[1]}`);
      assert.doesNotMatch(a[2], /NaN|undefined|null|Infinity/, `${where}: ${a[1]}="${a[2]}"`);
    }
    if (!selfClose) stack.push(tag);
  }
  assert.equal(last, svg.length, `${where}: nothing left unparsed`);
  assert.equal(stack.length, 0, `${where}: every tag is closed`);
}

function hasClass(tree, cls) {
  const own = String((tree.attrs && tree.attrs.class) || '').split(/\s+/).includes(cls);
  return own || (tree.children || []).some((c) => hasClass(c, cls));
}

test('exports exactly the agreed names', () => {
  assert.deepEqual(Object.keys(art).sort(), ['ART_EXPRESSIONS', 'artItem', 'artLogo', 'artPortrait', 'artScene', 'artStamp', 'artToElement', 'artToString'].sort());
  assert.deepEqual(ART_EXPRESSIONS, ['neutral', 'happy', 'annoyed', 'thinking', 'surprised', 'deal', 'sad']);
});

test('every top-level name starts with art or ART, and nothing touches the DOM at import', () => {
  const src = readFileSync(new URL('../public/art.js', import.meta.url), 'utf8');
  const names = [...src.matchAll(/^(?:export\s+)?(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
  assert.ok(names.length > 20, 'found the top-level declarations');
  for (const name of names) assert.match(name, /^(art[A-Z]|ART_)/, `top-level name ${name}`);
  assert.doesNotMatch(src, /\bwindow\b|\binnerHTML\b|\.style\b|setAttribute\('style'/, 'no window, innerHTML or style access');
  assert.equal((src.match(/\bdocument\b/g) || []).length, 1, 'document appears once, as artToElement\'s default argument');
});

test('random looks x every expression give clean, well-formed portraits', () => {
  const rand = rng(20261215);
  let biggest = 0;
  for (let i = 0; i < 160; i++) {
    const look = randomLook(rand);
    for (const ex of ART_EXPRESSIONS) {
      const where = `${JSON.stringify(look)} ${ex}`;
      const tree = artPortrait(look, ex);
      checkTree(tree, where);
      checkMarkup(artToString(tree), where);
      assert.ok(hasClass(tree, 'art-head'), `${where}: has g.art-head`);
      assert.ok(hasClass(tree, 'art-eyes'), `${where}: has g.art-eyes`);
      biggest = Math.max(biggest, countNodes(tree));
    }
  }
  assert.ok(biggest < 250, `largest portrait has ${biggest} nodes`);
});

test('every hair, accessory, facial hair and top draws something different', () => {
  const base = { skin: 2, hair: 'short', hairColor: '#3b2416', accessory: 'none', facialHair: 'none', top: 'tee', topColor: '#2f5d8a', age: 'adult' };
  for (const key of ['skin', 'hair', 'accessory', 'facialHair', 'top', 'age']) {
    const seen = new Set(LOOK[key].map((v) => artToString(artPortrait({ ...base, [key]: v }))));
    assert.equal(seen.size, LOOK[key].length, `${key}: each value has its own drawing`);
  }
});

test('expressions change the face, for plain faces and behind sunglasses', () => {
  for (const accessory of ['none', 'sunglasses', 'glasses', 'hat']) {
    const look = { skin: 3, hair: 'curly', hairColor: '#2a1b14', accessory, facialHair: 'beard', top: 'hoodie', topColor: '#6b4a8a', age: 'adult' };
    const seen = new Set(ART_EXPRESSIONS.map((ex) => artToString(artPortrait(look, ex))));
    assert.equal(seen.size, ART_EXPRESSIONS.length, `${accessory}: seven distinct faces`);
  }
});

test('bad input falls back instead of throwing', () => {
  const junk = [undefined, null, 7, 'x', [], {}, { skin: 99, hair: 'spikes', hairColor: 'red', accessory: 5, facialHair: null, top: {}, topColor: '#12', age: 'ancient' },
    { skin: '3', hairColor: '#ABC', topColor: 'javascript:alert(1)' }, { hairColor: '"><script>', top: '"><script>' }];
  for (const look of junk) {
    for (const ex of [...ART_EXPRESSIONS, 'furious', undefined, null, 3]) {
      for (const opts of [undefined, null, {}, { size: 64 }, { size: 'big' }, { size: -1 }]) {
        const tree = artPortrait(look, ex, opts);
        checkTree(tree, `junk ${JSON.stringify(look)}`);
        checkMarkup(artToString(tree), 'junk portrait');
      }
    }
    for (const opts of [undefined, null, {}, { awning: '#e8604c' }, { awning: 'nope' }, { awning: '#fff' }]) {
      const tree = artScene(look, opts);
      checkTree(tree, 'junk scene');
      checkMarkup(artToString(tree), 'junk scene');
    }
  }
  assert.equal(artToString(artPortrait(undefined)), artToString(artPortrait({})), 'a missing look is the default look');
  assert.equal(artPortrait({}, 'neutral', { size: 64 }).attrs.width, 64);
  assert.equal(artPortrait({}, 'neutral', { size: 'big' }).attrs.width, undefined);
  assert.equal(artToString(null), '');
  assert.equal(artToString({ tag: 'script', attrs: {} }), '');
});

test('every scenario has its own item, and unknown ids get the parcel', () => {
  const seen = new Map();
  for (const s of SCENARIOS) {
    const tree = artItem(s.id);
    checkTree(tree, `item ${s.id}`);
    const svg = artToString(tree);
    checkMarkup(svg, `item ${s.id}`);
    assert.ok(hasClass(tree, `art-item-${s.id}`), `${s.id} has its own drawing, not the parcel`);
    assert.ok(countNodes(tree) < 120, `${s.id} stays small (${countNodes(tree)} nodes)`);
    assert.ok(!seen.has(svg), `${s.id} is not a copy of ${seen.get(svg)}`);
    seen.set(svg, s.id);
  }
  assert.equal(seen.size, 24);
  const parcel = artToString(artItem('no-such-thing'));
  for (const id of [undefined, null, 42, {}, 'constructor', '__proto__', 'toString', '']) {
    const tree = artItem(id);
    checkTree(tree, `item ${String(id)}`);
    assert.equal(artToString(tree), parcel, `${String(id)} gets the parcel`);
  }
});

test('scene, logo and stamps are clean, and the scene follows the neighbour', () => {
  const look = { skin: 1, hair: 'bob', hairColor: '#a23b2e', accessory: 'none', facialHair: 'none', top: 'tee', topColor: '#b5523b', age: 'adult' };
  const trees = { scene: artScene(look), tinted: artScene(look, { awning: '#1f8a84' }), logo: artLogo(), deal: artStamp('deal'), walk: artStamp('walk'), other: artStamp() };
  for (const [name, tree] of Object.entries(trees)) {
    checkTree(tree, name);
    checkMarkup(artToString(tree), name);
    assert.ok(countNodes(tree) < 200, `${name} stays small (${countNodes(tree)} nodes)`);
  }
  assert.ok(hasClass(trees.scene, 'art-awning'), 'the awning has a class to sway');
  assert.ok(artToString(trees.scene).includes('#b5523b'), 'the awning takes the top colour');
  assert.ok(artToString(trees.tinted).includes('#1f8a84'), 'an awning colour overrides it');
  assert.notEqual(artToString(trees.deal), artToString(trees.walk));
  assert.equal(artToString(trees.other), artToString(trees.walk), 'an unknown stamp is the no-deal one');
});

test('artToString escapes attribute values and title text', () => {
  const svg = artToString({ tag: 'svg', attrs: { viewBox: '0 0 1 1', 'aria-label': 'a "quoted" <b> & c' }, children: [{ tag: 'title', attrs: {}, text: '<Dana> & co' }] });
  assert.ok(svg.includes('aria-label="a &quot;quoted&quot; &lt;b&gt; &amp; c"'));
  assert.ok(svg.includes('<title>&lt;Dana&gt; &amp; co</title>'));
  checkMarkup(svg.replace(/<title>.*<\/title>/, ''), 'escaped');
});

test('artToElement builds namespaced elements with attributes only', () => {
  const made = [];
  const doc = {
    createElementNS(ns, tag) {
      const el = { ns, tag, attrs: {}, kids: [], textContent: '', setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.kids.push(c); } };
      Object.defineProperty(el, 'style', { get() { throw new Error('style must not be touched'); } });
      made.push(el);
      return el;
    },
  };
  const tree = artPortrait({ hair: 'afro', accessory: 'glasses' }, 'deal');
  const el = artToElement(tree, doc);
  assert.equal(el.tag, 'svg');
  assert.equal(el.attrs.viewBox, '0 0 120 120');
  assert.equal(made.length, countNodes(tree));
  for (const m of made) {
    assert.equal(m.ns, 'http://www.w3.org/2000/svg');
    assert.ok(!('style' in m.attrs));
    for (const v of Object.values(m.attrs)) assert.equal(typeof v, 'string');
  }
  assert.equal(artToElement(null, doc), null);
});

test('the real cast draws, once src/cast.js loads', async (t) => {
  let cast;
  try {
    ({ CAST: cast } = await import('../src/cast.js'));
  } catch (err) {
    t.skip(`src/cast.js did not load: ${err.message}`);
    return;
  }
  for (const [id, person] of Object.entries(cast || {})) {
    for (const ex of ART_EXPRESSIONS) checkTree(artPortrait(person.look, ex), `cast ${id} ${ex}`);
    checkTree(artScene(person.look), `cast ${id} scene`);
  }
});

test('art.css carries the palette and switches motion off on request', () => {
  const css = readFileSync(new URL('../public/art.css', import.meta.url), 'utf8');
  assert.match(css, /--art-ink:\s*#[0-9a-f]{6}/);
  for (const cls of ['.art-eyes', '.art-head', '.art-pop', '.art-stamp-in', '.art-awning']) assert.ok(css.includes(cls), `${cls} is styled`);
  const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(reduced, /animation:\s*none/);
  for (const m of css.matchAll(/^([^@{}\n][^{}\n]*)\{[^}]*animation:\s*art-/gm)) {
    for (const sel of m[1].split(',')) assert.ok(reduced.includes(sel.trim()), `${sel.trim()} is stilled under reduced motion`);
  }
});
