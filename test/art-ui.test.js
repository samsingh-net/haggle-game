// public/art-ui.js in a small fake DOM: which marked places get a picture,
// when a picture is redrawn, and that a bad mark keeps its emoji.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAST } from '../src/cast.js';
import { NARRATOR } from '../src/story.js';
import { SCENARIOS } from '../src/scenarios.js';
import { artPortrait } from '../public/art.js';

class Node {
  constructor(tag) {
    this.tag = tag; this.attrs = {}; this.children = []; this._text = '';
    const set = new Set();
    this.classList = { add: (...c) => c.forEach((x) => set.add(x)), contains: (c) => set.has(c), remove: (c) => set.delete(c), set };
  }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') String(v).split(' ').forEach((c) => this.classList.add(c)); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  appendChild(c) { this.children.push(c); return c; }
  replaceChildren(...c) { this.children = c; this._text = ''; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text; }
  // Only the selector art-ui uses.
  matches() { return (this.classList.contains('portrait') && 'data-scenario' in this.attrs) || 'data-art' in this.attrs; }
  querySelectorAll() {
    const out = [];
    const walk = (n) => n.children.forEach((c) => { if (c instanceof Node) { if (c.matches()) out.push(c); walk(c); } });
    walk(this);
    return out;
  }
}

const body = new Node('body');
globalThis.document = {
  readyState: 'complete',
  body,
  createElementNS: (_ns, tag) => new Node(tag),
  querySelectorAll: () => body.querySelectorAll(),
};
const { artUiScan, artUiDataUrl } = await import('../public/art-ui.js');

function host(attrs, cls = '') {
  const n = new Node('span');
  for (const c of cls.split(' ').filter(Boolean)) n.classList.add(c);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.textContent = '🙂';
  body.appendChild(n);
  return n;
}

const id = SCENARIOS[0].id;
const look = JSON.stringify(CAST[id].look);
const svgClass = (n, i = 0) => n.children[i]?.attrs.class || '';

test('a portrait with a look gets a drawn face, and the face follows data-expression', () => {
  const p = host({ 'data-scenario': id, 'data-look': look, 'data-expression': 'neutral' }, 'portrait');
  artUiScan();
  assert.equal(p.children.length, 1);
  assert.equal(p.children[0].tag, 'svg');
  assert.match(svgClass(p), /art-portrait/);
  assert.match(svgClass(p), /art-is-neutral/);
  assert.ok(p.classList.contains('has-art'));
  assert.ok(!p.children[0].classList.contains('art-pop'), 'a first draw does not pop');

  const first = p.children[0];
  artUiScan();
  assert.equal(p.children[0], first, 'nothing changed, so nothing is redrawn');

  p.setAttribute('data-expression', 'deal');
  artUiScan();
  assert.match(svgClass(p), /art-is-deal/);
  assert.ok(p.children[0].classList.contains('art-pop'), 'a new face on the same neighbour pops');
});

test('a stall is the scene with the neighbour in front; an item and the logo draw on their own', () => {
  const stall = host({ 'data-art': 'stall', 'data-scenario': id, 'data-look': look, 'data-expression': 'thinking' });
  const item = host({ 'data-art': 'item', 'data-scenario': id });
  const logo = host({ 'data-art': 'logo' });
  artUiScan();
  assert.equal(stall.children.length, 2);
  assert.match(svgClass(stall, 0), /art-scene/);
  assert.match(svgClass(stall, 1), /art-is-thinking/);
  assert.ok(stall.children[1].classList.contains('art-front'));
  assert.match(svgClass(item), /art-item/);
  assert.match(svgClass(logo), /art-logo/);
});

test('a stamp waits for the result, then lands as SOLD or NO DEAL', () => {
  const s = host({ 'data-art': 'stamp' });
  artUiScan();
  assert.equal(s.textContent, '🙂', 'no result yet, no stamp');
  s.setAttribute('data-kind', 'deal');
  artUiScan();
  assert.match(svgClass(s), /art-stamp-deal/);
  assert.ok(s.children[0].classList.contains('art-stamp-in'));
  s.setAttribute('data-kind', 'walk');
  artUiScan();
  assert.match(svgClass(s), /art-stamp-walk/);
});

test('a missing or broken look keeps the emoji', () => {
  const none = host({ 'data-scenario': id, 'data-look': '' }, 'portrait');
  const broken = host({ 'data-scenario': id, 'data-look': '{not json' }, 'portrait');
  const noScenario = host({ 'data-art': 'item' });
  artUiScan();
  for (const n of [none, broken, noScenario]) {
    assert.equal(n.children.length, 0);
    assert.equal(n.textContent, '🙂');
  }
});

test('every neighbour and the narrator can be drawn in every face the game uses', () => {
  for (const look of [...Object.values(CAST).map((c) => c.look), NARRATOR.look]) {
    for (const face of ['neutral', 'thinking', 'annoyed', 'happy', 'deal', 'sad']) assert.equal(artPortrait(look, face).tag, 'svg');
  }
});

test('the share card gets each picture as an SVG data URL with a size', () => {
  const scenario = { id, look: CAST[id].look };
  for (const [kind, w, h] of [['scene', 200, 150], ['portrait', 120, 120], ['item', 96, 96]]) {
    const url = artUiDataUrl(kind, scenario, 'deal');
    assert.ok(url.startsWith('data:image/svg+xml;charset=utf-8,'), kind);
    const svg = decodeURIComponent(url.split(',')[1]);
    assert.match(svg, new RegExp(`^<svg xmlns="http://www.w3.org/2000/svg"`));
    assert.match(svg, new RegExp(`width="${w}"`));
    assert.match(svg, new RegExp(`height="${h}"`));
  }
  assert.equal(artUiDataUrl('portrait', { id, look: null }), null, 'no look, no picture');
});
