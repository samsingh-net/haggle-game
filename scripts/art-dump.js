// Dump every Haggle illustration as JSON shape trees, for scripts/preview-art.py.
//
//   node scripts/art-dump.js /tmp/art.json
//   python3 scripts/preview-art.py /tmp/art.json /tmp/art-preview
//
// The dump holds the real cast (src/cast.js) plus 24 built-in sample looks, so
// the range can be judged even while the cast is still being written.

import { writeFileSync } from 'node:fs';
import { artPortrait, artItem, artScene, artLogo, artStamp, artToString, ART_EXPRESSIONS } from '../public/art.js';
import { CAST } from '../src/cast.js';
import { SCENARIOS } from '../src/scenarios.js';

const look = (skin, hair, hairColor, accessory, facialHair, top, topColor, age) => ({ skin, hair, hairColor, accessory, facialHair, top, topColor, age });

/** 24 looks that between them use every hair, accessory, facial hair, top, age and skin value. */
const SAMPLE_LOOKS = [
  look(2, 'ponytail', '#3b2416', 'sunglasses', 'none', 'jacket', '#2f5d8a', 'adult'),
  look(0, 'short', '#c98a3c', 'none', 'none', 'tee', '#1f8a84', 'young'),
  look(4, 'afro', '#1f1611', 'earrings', 'none', 'sweater', '#e8604c', 'adult'),
  look(1, 'bald', '#6b5a4c', 'glasses', 'beard', 'collar', '#5b9fd4', 'older'),
  look(3, 'curly', '#2a1b14', 'none', 'stubble', 'hoodie', '#6b4a8a', 'young'),
  look(5, 'buzz', '#15100d', 'cap', 'beard', 'tee', '#5c9e6a', 'adult'),
  look(1, 'long', '#7a4a2a', 'none', 'none', 'apron', '#b5523b', 'adult'),
  look(2, 'bun', '#9a9aa4', 'glasses', 'none', 'sweater', '#1f8a84', 'older'),
  look(0, 'bob', '#a23b2e', 'earrings', 'none', 'collar', '#2b2440', 'adult'),
  look(3, 'mohawk', '#1f8a84', 'headphones', 'none', 'jacket', '#2b2440', 'young'),
  look(4, 'braids', '#20140f', 'none', 'none', 'overalls', '#5b9fd4', 'young'),
  look(1, 'wavy', '#d8b46a', 'scarf', 'none', 'jacket', '#6b4a8a', 'adult'),
  look(2, 'short', '#2a1e18', 'beanie', 'stubble', 'hoodie', '#77728d', 'adult'),
  look(5, 'bald', '#15100d', 'none', 'mustache', 'collar', '#fbf4ea', 'older'),
  look(0, 'long', '#e2c58f', 'hat', 'none', 'tee', '#f4b3a8', 'young'),
  look(3, 'bun', '#3b2416', 'cap', 'none', 'overalls', '#b5523b', 'adult'),
  look(4, 'short', '#6f6f78', 'none', 'beard', 'apron', '#1f8a84', 'older'),
  look(1, 'curly', '#8a3b22', 'bandana', 'none', 'tee', '#5c9e6a', 'adult'),
  look(2, 'buzz', '#2a1e18', 'sunglasses', 'mustache', 'jacket', '#b5523b', 'adult'),
  look(5, 'afro', '#15100d', 'headphones', 'stubble', 'hoodie', '#e8604c', 'young'),
  look(0, 'ponytail', '#4a2f1c', 'cap', 'none', 'hoodie', '#5b9fd4', 'young'),
  look(3, 'wavy', '#1f1611', 'hat', 'mustache', 'collar', '#6b4a8a', 'older'),
  look(4, 'bob', '#2a1b14', 'beanie', 'none', 'sweater', '#c9b8e0', 'adult'),
  look(2, 'braids', '#5a3420', 'scarf', 'none', 'apron', '#5b9fd4', 'older'),
];

function sheetFor(lk) {
  const portraits = {};
  for (const ex of ART_EXPRESSIONS) portraits[ex] = artPortrait(lk, ex);
  return { look: lk, portraits, scene: artScene(lk) };
}

const dump = {
  expressions: ART_EXPRESSIONS,
  cast: Object.fromEntries(Object.entries(CAST).map(([id, c]) => [id, sheetFor(c.look)])),
  samples: SAMPLE_LOOKS.map(sheetFor),
  items: Object.fromEntries([...SCENARIOS.map((s) => s.id), 'unknown-thing'].map((id) => [id, artItem(id)])),
  logo: artLogo(),
  logoSvg: artToString(artLogo()), // the favicon, as a file (scripts/site-images.py)
  stamps: { deal: artStamp('deal'), walk: artStamp('walk') },
};

const out = process.argv[2];
if (!out) {
  console.error('usage: node scripts/art-dump.js <out.json>');
  process.exit(1);
}
writeFileSync(out, JSON.stringify(dump));
console.log(`wrote ${out}: ${Object.keys(dump.cast).length} cast, ${dump.samples.length} samples, ${Object.keys(dump.items).length} items`);
