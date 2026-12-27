// Tests for the Brindle Street cast and the season story: every item has a
// neighbour and a chapter, the art values are drawable, the text fits a phone
// and carries no numbers, and a secret cue can never be said by accident.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAST, LOOK, castFor, secretCuesIn } from '../src/cast.js';
import { NARRATOR, SEASON, milestoneProgress, unlockedChapters } from '../src/story.js';
import { SCENARIOS } from '../src/scenarios.js';
import { detectTactics, flawsIn } from '../src/tactics.js';

const IDS = SCENARIOS.map((s) => s.id);
const HEX = /^#[0-9a-f]{6}$/i;
const LIMITS = { bio: 220, tell: 120, reveal: 200, catch: 80, walkLine: 80, premise: 300, title: 40, line: 160 };

function assertLook(look, label) {
  assert.deepEqual(Object.keys(look).sort(), ['accessory', 'age', 'facialHair', 'hair', 'hairColor', 'skin', 'top', 'topColor'], `${label}: look keys`);
  for (const key of ['skin', 'hair', 'accessory', 'facialHair', 'top', 'age']) {
    assert.ok(LOOK[key].includes(look[key]), `${label}: look.${key} "${look[key]}" is not in LOOK`);
  }
  assert.match(look.hairColor, HEX, `${label}: hairColor`);
  assert.match(look.topColor, HEX, `${label}: topColor`);
}

/** Every piece of player-facing text, with a label for error messages. */
function allText() {
  const out = [];
  for (const [id, c] of Object.entries(CAST)) {
    for (const key of ['bio', 'tell', 'catch', 'walkLine']) out.push([`cast.${id}.${key}`, c[key]]);
    out.push([`cast.${id}.secret.reveal`, c.secret.reveal]);
    c.secret.cues.forEach((cue, i) => out.push([`cast.${id}.secret.cues[${i}]`, cue]));
  }
  out.push(['narrator.name', NARRATOR.name], ['narrator.bio', NARRATOR.bio]);
  out.push(['season.title', SEASON.title], ['season.premise', SEASON.premise]);
  for (const [id, ch] of Object.entries(SEASON.chapters)) {
    out.push([`chapter.${id}.title`, ch.title]);
    ch.lines.forEach((l, i) => out.push([`chapter.${id}.lines[${i}]`, l.text]));
  }
  for (const m of SEASON.milestones) {
    out.push([`milestone.${m.at}.title`, m.title]);
    m.lines.forEach((l, i) => out.push([`milestone.${m.at}.lines[${i}]`, l.text]));
  }
  return out;
}

test('cast: every scenario has exactly one neighbour, with every field filled in', () => {
  assert.deepEqual(Object.keys(CAST).sort(), [...IDS].sort());
  for (const id of IDS) {
    const c = castFor(id);
    assert.ok(c, `${id}: no cast entry`);
    for (const key of ['bio', 'tell', 'catch', 'walkLine']) {
      assert.equal(typeof c[key], 'string', `${id}.${key}`);
      assert.ok(c[key].trim().length > 10, `${id}.${key} is too short to be real`);
    }
    assert.equal(typeof c.secret.reveal, 'string');
    assert.ok(c.secret.reveal.trim().length > 10, `${id}.secret.reveal`);
  }
  assert.equal(castFor('nope'), null);
});

test('cast: looks use only values the art can draw, and no two neighbours look alike', () => {
  const seen = new Map();
  for (const id of IDS) {
    const look = CAST[id].look;
    assertLook(look, id);
    const key = JSON.stringify([look.skin, look.hair, look.accessory, look.facialHair, look.top]);
    assert.ok(!seen.has(key), `${id} has the same face and outfit as ${seen.get(key)}`);
    seen.set(key, id);
  }
  // A spread, not a monoculture: every skin tone appears, and no single hair
  // style or accessory covers more than a quarter of the street.
  const count = (key) => IDS.reduce((acc, id) => ({ ...acc, [CAST[id].look[key]]: (acc[CAST[id].look[key]] || 0) + 1 }), {});
  assert.equal(Object.keys(count('skin')).length, LOOK.skin.length);
  for (const key of ['hair', 'accessory']) {
    for (const [value, n] of Object.entries(count(key))) assert.ok(n <= IDS.length / 4, `${n} neighbours share ${key} "${value}"`);
  }
  assert.equal(new Set(IDS.map((id) => CAST[id].look.topColor.toLowerCase())).size, IDS.length, 'top colours repeat');
});

test('cast: no top is yellow-dominant', () => {
  for (const [label, look] of [...IDS.map((id) => [id, CAST[id].look]), ['narrator', NARRATOR.look]]) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(look.topColor.slice(i, i + 2), 16));
    const yellow = r > 170 && g > 150 && b < 0.6 * Math.min(r, g);
    assert.ok(!yellow, `${label}: topColor ${look.topColor} reads as yellow`);
  }
});

test('cast: text stays within its length limits', () => {
  for (const id of IDS) {
    const c = CAST[id];
    for (const key of ['bio', 'tell', 'catch', 'walkLine']) {
      assert.ok(c[key].length <= LIMITS[key], `${id}.${key} is ${c[key].length} chars (limit ${LIMITS[key]})`);
    }
    assert.ok(c.secret.reveal.length <= LIMITS.reveal, `${id}.secret.reveal is ${c.secret.reveal.length} chars (limit ${LIMITS.reveal})`);
  }
});

test('cast and story: no digits and no dollar signs anywhere in the text', () => {
  for (const [label, text] of allText()) {
    assert.equal(typeof text, 'string', label);
    assert.ok(!/[0-9]/.test(text), `${label} contains a digit: "${text}"`);
    assert.ok(!text.includes('$'), `${label} contains a dollar sign: "${text}"`);
    assert.ok(!/placeholder/i.test(text), `${label} is still a placeholder`);
    assert.equal(text, text.trim(), `${label} has stray whitespace`);
  }
});

test('cast: neighbours are real, are never themselves, and every friendship runs both ways', () => {
  for (const id of IDS) {
    const { neighbors } = CAST[id];
    assert.ok(neighbors.length >= 1 && neighbors.length <= 3, `${id}: ${neighbors.length} neighbours`);
    assert.equal(new Set(neighbors).size, neighbors.length, `${id}: repeated neighbour`);
    for (const n of neighbors) {
      assert.ok(IDS.includes(n), `${id}: unknown neighbour "${n}"`);
      assert.notEqual(n, id, `${id} lists itself as a neighbour`);
      assert.ok(CAST[n].neighbors.includes(id), `${id} knows ${n}, but ${n} does not know ${id}`);
    }
  }
});

test('secrets: cues are lowercase, few, and unique across the whole street', () => {
  const owner = new Map();
  for (const id of IDS) {
    const { cues } = CAST[id].secret;
    assert.ok(cues.length >= 2 && cues.length <= 5, `${id}: ${cues.length} cues`);
    for (const cue of cues) {
      assert.match(cue, /^[a-z]+(?:[ -][a-z]+)*$/, `${id}: cue "${cue}" must be lowercase words`);
      assert.ok(cue.length >= 3, `${id}: cue "${cue}" is too short to be specific`);
      assert.ok(!owner.has(cue), `cue "${cue}" belongs to both ${owner.get(cue)} and ${id}`);
      owner.set(cue, id);
    }
  }
});

test('secrets: no cue is a weakness keyword or trips any other haggling tactic', () => {
  const allFlaws = new Set(SCENARIOS.flatMap((s) => s.flaws));
  // Words an ordinary haggling message would contain, which must never be cues.
  const common = ['price', 'cash', 'today', 'tonight', 'car', 'deal', 'please', 'thanks', 'thank', 'nice', 'offer', 'budget', 'money', 'buy', 'sell', 'pay', 'cheap', 'cheaper', 'used', 'new', 'old', 'good', 'great', 'best', 'lower', 'less'];
  for (const scenario of SCENARIOS) {
    const itemWords = new Set(`${scenario.item} ${scenario.blurb}`.toLowerCase().match(/[a-z]+/g));
    for (const cue of CAST[scenario.id].secret.cues) {
      assert.ok(!allFlaws.has(cue), `${scenario.id}: cue "${cue}" is a weakness keyword`);
      assert.ok(!common.includes(cue), `${scenario.id}: cue "${cue}" is a common haggling word`);
      assert.ok(!itemWords.has(cue), `${scenario.id}: cue "${cue}" is a word from the item itself`);
      for (const text of [cue, `How is ${cue} doing?`, `I heard about the ${cue}, tell me more.`]) {
        assert.deepEqual(flawsIn(text, scenario), [], `${scenario.id}: "${text}" names a weakness`);
        // Bringing up a secret may count as rapport; it must never count as
        // anything else (cash, comps, a walk-away, politeness, rudeness, a trick).
        const found = detectTactics(text, scenario, { priorHistory: [], offers: [], ask: scenario.list, floor: scenario.floor });
        assert.deepEqual(found.tactics.filter((t) => t !== 'rapport'), [], `${scenario.id}: "${text}" trips a tactic`);
        assert.deepEqual(found.newFlaws, [], `${scenario.id}: "${text}" names a weakness`);
      }
    }
  }
});

test('secrets: a cue is found as a whole word, in any case, and never by accident', () => {
  for (const scenario of SCENARIOS) {
    const { id } = scenario;
    for (const cue of CAST[id].secret.cues) {
      assert.ok(secretCuesIn(`How is ${cue} doing?`, id).includes(cue), `${id}: "${cue}" not found in a plain sentence`);
      assert.ok(secretCuesIn(`So, ${cue.toUpperCase()}!`, id).includes(cue), `${id}: "${cue}" not found in capitals`);
      assert.ok(!secretCuesIn(`xx${cue}xx`, id).includes(cue), `${id}: "${cue}" matched inside another word`);
    }
    // The seller's own listing never gives the secret away...
    for (const text of [scenario.item, scenario.blurb, scenario.opening, scenario.seller.style, ...scenario.facts, ...scenario.details.flatMap((d) => [d.label, d.text, d.phrase])]) {
      assert.deepEqual(secretCuesIn(text, id), [], `${id}: the listing text "${text}" contains a cue`);
    }
    // ...and neither does an ordinary haggling message.
    for (const text of [
      'Hi! Is this still available? Would you take a bit less if I pay cash and pick it up today?',
      "That's too much for me. I found a similar one listed for less elsewhere. What's your best price, please?",
      'Thanks, it looks great and I appreciate the photos. Any wiggle room? I could come by tonight.',
    ]) {
      assert.deepEqual(secretCuesIn(text, id), [], `${id}: an ordinary message contains a cue`);
    }
  }
  assert.deepEqual(secretCuesIn('anything', 'nope'), []);
  assert.deepEqual(secretCuesIn(undefined, IDS[0]), []);
});

test("secrets: each tell hints at one of its neighbour's cues", () => {
  // A player can only guess a cue the tell points at, so at least one cue (or
  // its singular) has to appear in the tell itself.
  for (const id of IDS) {
    const { tell, secret } = CAST[id];
    const lower = tell.toLowerCase();
    assert.ok(secret.cues.some((cue) => lower.includes(cue) || lower.includes(cue.replace(/s$/, ''))), `${id}: the tell never mentions a cue`);
    assert.ok(secretCuesIn(tell, id).length >= 1 || secret.cues.some((cue) => lower.includes(cue.replace(/s$/, ''))), `${id}: tell and cues disagree`);
  }
});

test('story: the narrator is a new face with a drawable look', () => {
  assert.equal(typeof NARRATOR.id, 'string');
  assert.ok(!IDS.includes(NARRATOR.id), 'the narrator must not be one of the sellers');
  assert.notEqual(NARRATOR.id, 'you');
  assert.ok(NARRATOR.name.length > 2);
  assert.ok(!SCENARIOS.some((s) => s.seller.name === NARRATOR.name), 'the narrator shares a name with a seller');
  assert.ok(NARRATOR.bio.length > 20 && NARRATOR.bio.length <= LIMITS.bio, `narrator bio is ${NARRATOR.bio.length} chars`);
  assertLook(NARRATOR.look, 'narrator');
});

test('story: one chapter per neighbour, centred on them, within its limits', () => {
  assert.ok(SEASON.title.length > 2 && SEASON.title.length <= LIMITS.title);
  assert.ok(SEASON.premise.length > 40 && SEASON.premise.length <= LIMITS.premise, `premise is ${SEASON.premise.length} chars`);
  assert.deepEqual(Object.keys(SEASON.chapters).sort(), [...IDS].sort());
  const speakers = new Set([...IDS, NARRATOR.id, 'you']);
  const titles = new Set();
  for (const id of IDS) {
    const ch = SEASON.chapters[id];
    assert.ok(ch.title.length > 2 && ch.title.length <= LIMITS.title, `${id}: title is ${ch.title.length} chars`);
    assert.ok(!titles.has(ch.title), `chapter title "${ch.title}" is used twice`);
    titles.add(ch.title);
    assert.ok(ch.lines.length >= 3 && ch.lines.length <= 6, `${id}: ${ch.lines.length} lines`);
    assert.ok(ch.lines.some((l) => l.who === id), `${id}: the chapter's own neighbour never speaks`);
    assert.ok(ch.lines.filter((l) => l.who === 'you').length <= 1, `${id}: the player speaks more than once`);
    for (const [i, l] of ch.lines.entries()) {
      assert.deepEqual(Object.keys(l).sort(), ['text', 'who'], `${id} line ${i}: keys`);
      assert.ok(speakers.has(l.who), `${id} line ${i}: unknown speaker "${l.who}"`);
      assert.ok(l.text.length > 0 && l.text.length <= LIMITS.line, `${id} line ${i} is ${l.text.length} chars`);
    }
  }
});

test('story: four milestones at 6, 12, 18 and 24 carry the thread to a finale', () => {
  assert.deepEqual(SEASON.milestones.map((m) => m.at), [6, 12, 18, 24]);
  const speakers = new Set([...IDS, NARRATOR.id, 'you']);
  const titles = new Set(Object.values(SEASON.chapters).map((c) => c.title));
  for (const m of SEASON.milestones) {
    assert.ok(m.title.length > 2 && m.title.length <= LIMITS.title, `milestone ${m.at}: title length`);
    assert.ok(!titles.has(m.title), `milestone title "${m.title}" is used twice`);
    titles.add(m.title);
    assert.ok(m.lines.length >= 4 && m.lines.length <= 8, `milestone ${m.at}: ${m.lines.length} lines`);
    assert.ok(m.lines.filter((l) => l.who === 'you').length <= 1, `milestone ${m.at}: the player speaks more than once`);
    for (const [i, l] of m.lines.entries()) {
      assert.deepEqual(Object.keys(l).sort(), ['text', 'who'], `milestone ${m.at} line ${i}: keys`);
      assert.ok(speakers.has(l.who), `milestone ${m.at} line ${i}: unknown speaker "${l.who}"`);
      assert.ok(l.text.length > 0 && l.text.length <= LIMITS.line, `milestone ${m.at} line ${i} is ${l.text.length} chars`);
    }
  }
  // The finale belongs to the narrator, and everyone on the street gets a
  // speaking part somewhere in the season.
  const finale = SEASON.milestones.at(-1);
  assert.equal(finale.lines.at(-1).who, NARRATOR.id);
  const heard = new Set([...Object.values(SEASON.chapters), ...SEASON.milestones].flatMap((part) => part.lines.map((l) => l.who)));
  for (const id of IDS) assert.ok(heard.has(id), `${id} never speaks`);
});

test('story: chapters unlock in the order neighbours are met, milestones by count', () => {
  const met = ['pinball', 'nope', 'civic'];
  const unlocked = unlockedChapters(met);
  assert.deepEqual(unlocked.map((c) => c.id), ['pinball', 'civic']);
  assert.equal(unlocked[0].title, SEASON.chapters.pinball.title);
  assert.deepEqual(unlockedChapters([]), []);

  assert.deepEqual(milestoneProgress(0), { reached: [], next: { at: 6, title: SEASON.milestones[0].title } });
  assert.deepEqual(milestoneProgress(5).reached, []);
  assert.deepEqual(milestoneProgress(6).reached.map((m) => m.at), [6]);
  assert.equal(milestoneProgress(6).next.at, 12);
  assert.deepEqual(milestoneProgress(17).reached.map((m) => m.at), [6, 12]);
  assert.deepEqual(milestoneProgress(24), { reached: SEASON.milestones, next: null });
});
