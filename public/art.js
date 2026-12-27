// Haggle art: every picture in the game, drawn in code.
//
// Each art* function returns a plain "shape tree" ({ tag, attrs, children }),
// which artToElement turns into live SVG and artToString into markup. Nothing
// here touches the DOM at import, so Node can load it for tests and dumps.
//
// Rules the trees keep (the page CSP blocks inline styles, and the Python
// preview in scripts/preview-art.py only knows these):
//   tags   svg g rect circle ellipse polygon path line title
//   paths  absolute M L H V Q C Z only
//   no gradients, filters, text or images; transform is translate/scale/rotate
//
// Every top-level name starts with art/ART because this file is bundled into
// one shared scope with the rest of the app.
//
// Sizes: portrait 120 x 120 (transparent ground), item 96 x 96 (on its own
// round tile), scene 200 x 150, logo 64 x 64, stamp 160 x 100. To stage a
// neighbour, lay the portrait over the scene, bottom-centred, at 80% of the
// scene's height. Hooks for public/art.css: svg.art, .art-portrait,
// .art-is-<expression>, g.art-head, g.art-eyes, g.art-body, g.art-awning,
// g.art-item-body; add .art-pop or .art-stamp-in yourself for the one-shots.

export const ART_EXPRESSIONS = ['neutral', 'happy', 'annoyed', 'thinking', 'surprised', 'deal', 'sad'];

// ---------------------------------------------------------------- palette --

const ART_C = {
  ink: '#2b2440',
  inkSoft: '#4a4263',
  cream: '#fbf4ea',
  paper: '#fffaf3',
  sand: '#eadfce',
  teal: '#1f8a84',
  mint: '#8fd0c4',
  coral: '#e8604c',
  rose: '#f4b3a8',
  plum: '#6b4a8a',
  lilac: '#c9b8e0',
  sky: '#5b9fd4',
  mist: '#bcdcf0',
  leaf: '#5c9e6a',
  brick: '#b5523b',
  slate: '#77728d',
  steel: '#b9bccb',
  brass: '#c99a4b',
  white: '#ffffff',
};

const ART_SKIN = ['#f8dcc8', '#efc4a2', '#dca578', '#bf8157', '#96623f', '#6f4731'];
const ART_ACCENTS = [ART_C.coral, ART_C.teal, ART_C.plum, ART_C.sky, ART_C.leaf, ART_C.brick];

const ART_LOOK = {
  hair: ['short', 'long', 'bun', 'curly', 'bald', 'buzz', 'ponytail', 'afro', 'wavy', 'bob', 'mohawk', 'braids'],
  accessory: ['none', 'glasses', 'sunglasses', 'cap', 'beanie', 'earrings', 'headphones', 'bandana', 'scarf', 'hat'],
  facialHair: ['none', 'beard', 'mustache', 'stubble'],
  top: ['tee', 'hoodie', 'collar', 'apron', 'jacket', 'sweater', 'overalls'],
  age: ['young', 'adult', 'older'],
};

// ----------------------------------------------------------- tiny helpers --

function artHex(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!m) return fallback;
  const h = m[1].toLowerCase();
  return '#' + (h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h);
}

function artRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function artMix(a, b, t) {
  const x = artRgb(a);
  const y = artRgb(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

function artLum(hex) {
  const [r, g, b] = artRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function artHue(hex) {
  const [r, g, b] = artRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d < 0.08) return -1;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}

/** The accent that sits furthest from a colour on the wheel, so a cap never matches the shirt. */
function artAccent(hex) {
  const h = artHue(hex);
  let best = ART_ACCENTS[0];
  let bestD = -1;
  for (const a of ART_ACCENTS) {
    const d = h < 0 ? (a === ART_C.coral ? 999 : 0) : Math.min(Math.abs(artHue(a) - h), 360 - Math.abs(artHue(a) - h));
    if (d > bestD) { best = a; bestD = d; }
  }
  return best;
}

function artHash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function artNum(n) {
  return Math.round(n * 10) / 10;
}

/** Template tag for path data: rounds every interpolated number to one decimal. */
function artD(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += artNum(values[i]) + strings[i + 1];
  return out;
}

function artNode(tag, attrs, children) {
  return children ? { tag, attrs, children } : { tag, attrs };
}
function artG(children, attrs = {}) {
  return artNode('g', attrs, children.filter(Boolean));
}
function artPath(d, fill, extra) {
  return artNode('path', { d, fill, ...extra });
}
function artStroke(d, stroke, width, extra) {
  return artNode('path', { d, fill: 'none', stroke, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...extra });
}
function artCircle(cx, cy, r, fill, extra) {
  return artNode('circle', { cx, cy, r, fill, ...extra });
}
function artEllipse(cx, cy, rx, ry, fill, extra) {
  return artNode('ellipse', { cx, cy, rx, ry, fill, ...extra });
}
function artRect(x, y, width, height, rx, fill, extra) {
  return artNode('rect', { x, y, width, height, rx, fill, ...extra });
}
function artPoly(points, fill, extra) {
  return artNode('polygon', { points, fill, ...extra });
}
function artLine(x1, y1, x2, y2, stroke, width, extra) {
  return artNode('line', { x1, y1, x2, y2, stroke, 'stroke-width': width, 'stroke-linecap': 'round', ...extra });
}
/** Mirror shapes left-to-right across a square of the given width. */
function artFlip(children, width = 120) {
  return artG(children, { transform: `translate(${width} 0) scale(-1 1)` });
}
function artSvg(width, height, cls, label, children) {
  return artNode('svg', { viewBox: `0 0 ${width} ${height}`, class: cls, role: 'img', 'aria-label': label }, children.filter(Boolean));
}

// --------------------------------------------------------------- portrait --

function artCleanLook(look) {
  const o = look && typeof look === 'object' ? look : {};
  const pick = (v, list) => (list.includes(v) ? v : list[0]);
  const n = typeof o.skin === 'string' && o.skin.trim() !== '' ? Number(o.skin) : o.skin;
  const skin = Number.isInteger(n) && n >= 0 && n <= 5 ? n : 2;
  return {
    skin,
    hair: pick(o.hair, ART_LOOK.hair),
    hairColor: artHex(o.hairColor, '#3b2a20'),
    accessory: pick(o.accessory, ART_LOOK.accessory),
    facialHair: pick(o.facialHair, ART_LOOK.facialHair),
    top: pick(o.top, ART_LOOK.top),
    topColor: artHex(o.topColor, ART_C.teal),
    age: ART_LOOK.age.includes(o.age) ? o.age : 'adult',
  };
}

function artTones(L) {
  const skin = ART_SKIN[L.skin];
  const older = L.age === 'older';
  const hair = older ? artMix(L.hairColor, '#cfccd6', 0.62) : L.hairColor;
  const ink = L.skin >= 4 ? '#1d1730' : ART_C.ink;
  let brow = artMix(hair, ink, older ? 0.35 : 0.55);
  if (Math.abs(artLum(brow) - artLum(skin)) < 0.2) brow = artLum(skin) > 0.5 ? artMix(brow, ink, 0.6) : ink;
  const top = artLum(L.topColor) > 0.9 ? artMix(L.topColor, '#cfc4d6', 0.45) : L.topColor;
  const accent = artAccent(L.topColor);
  return {
    skin,
    shade: artMix(skin, '#6b2a2a', 0.17),
    nose: artMix(skin, '#6b2a2a', 0.36),
    hair,
    hairDark: artMix(hair, ART_C.ink, 0.22),
    hairLight: artMix(hair, '#ffffff', 0.2),
    brow,
    ink,
    top,
    topDark: artMix(top, ART_C.ink, 0.24),
    topLight: artMix(top, '#ffffff', 0.3),
    accent,
    accentDark: artMix(accent, ART_C.ink, 0.24),
    accentLight: artMix(accent, '#ffffff', 0.3),
  };
}

const ART_HEAD = 'M 33 52 C 33 34 45 25 60 25 C 75 25 87 34 87 52 C 87 72 76 87 60 87 C 44 87 33 72 33 52 Z';
// The head is drawn at 1x around (60, 88) and enlarged so the face fills the frame.
const ART_HEAD_FIT = 'translate(-9 -9.2) scale(1.15)';
const ART_HAIR_PULLED = 'M 31 55 C 28 32 42 17 60 17 C 78 17 92 32 89 55 L 86 53 C 85 42 76 34 60 34 C 44 34 35 42 34 53 Z';
const ART_HAIR_PARTED = 'M 30 60 C 26 34 42 16 60 16 C 78 16 94 34 90 60 L 86 57 C 86 46 76 36 61 31 C 46 36 34 46 34 57 Z';
const ART_HAIR_SHELL = 'M 32 54 C 30 34 43 22 60 22 C 77 22 90 34 88 54 L 86 53 C 86 44 80 36 72 34 L 48 34 C 40 36 34 44 34 53 Z';
const ART_TEMPLES = 'M 33 52 C 32.8 48 33.6 45 35 41 L 38 41 C 36.4 44.5 35.6 48 35.4 52 Z';

/** Hair as { back, under, front }: behind the body, behind the head, and over the forehead. */
function artHair(L, T, covered) {
  const h = T.hair;
  const temples = covered ? [artPath(ART_TEMPLES, h), artFlip([artPath(ART_TEMPLES, h)])] : [];
  const out = { back: [], under: [], front: [] };
  switch (L.hair) {
    case 'bald':
      if (!covered) out.front.push(artStroke('M 46 32 Q 52 28 59 28', '#ffffff', 2.4, { opacity: 0.35 }));
      break;
    case 'buzz':
      out.front = covered ? temples : [artPath(ART_HAIR_SHELL, h, { opacity: 0.88 })];
      break;
    case 'short':
      out.front = covered ? temples : [
        artPath('M 32.6 51 C 31 33 44 18.5 60 18.5 C 76 18.5 89 33 87.4 51 L 85.4 50 C 85.4 45 83 40.5 78.5 37 C 71 32.5 57 31 46.5 36 C 40 39 35.6 44 34.6 50 Z', h),
        artStroke('M 47 25 Q 58 20 70 24', T.hairLight, 2.2, { opacity: 0.55 }),
      ];
      break;
    case 'long':
      out.back = [artPath(covered ? 'M 29 40 L 91 40 C 93 60 99 80 97 100 C 92 108 80 110 72 108 L 48 108 C 40 110 28 108 23 100 C 21 80 27 60 29 40 Z' : 'M 28 50 C 26 28 42 14 60 14 C 78 14 94 28 92 50 C 93 66 99 82 97 100 C 92 108 80 110 72 108 L 48 108 C 40 110 28 108 23 100 C 21 82 27 66 28 50 Z', T.hairDark)];
      out.front = [
        artPath('M 30.5 40 C 27 60 25 86 28.5 103 C 30 108.5 36.5 109 38 103.5 C 39.5 92 36.5 76 38.5 56 L 38 40 Z', h),
        artFlip([artPath('M 30.5 40 C 27 60 25 86 28.5 103 C 30 108.5 36.5 109 38 103.5 C 39.5 92 36.5 76 38.5 56 L 38 40 Z', h)]),
        covered ? null : artPath(ART_HAIR_PARTED, h),
      ];
      break;
    case 'bun':
      if (covered) {
        out.back = [artCircle(89, 72, 8.5, T.hairDark)];
        out.front = temples;
      } else {
        out.front = [
          artCircle(60, 17, 9.4, h),
          artStroke('M 52.5 22 Q 60 25.5 67.5 22', T.hairDark, 2.2),
          artPath(ART_HAIR_PULLED, h),
        ];
      }
      break;
    case 'ponytail':
      out.back = [artPath('M 78 26 C 97 20 106 40 102 62 C 100 75 94 84 88 87 C 93 72 92 52 84 40 Z', T.hairDark)];
      out.front = covered ? temples : [artPath(ART_HAIR_PULLED, h), artEllipse(87.5, 31, 3, 4.6, T.accent, { transform: 'rotate(-35 87.5 31)' })];
      break;
    case 'curly':
      if (covered) {
        out.back = [[30, 47, 8], [28, 58, 8.5], [31, 69, 7.5], [90, 47, 8], [92, 58, 8.5], [89, 69, 7.5]].map(([x, y, r]) => artCircle(x, y, r, h));
      } else {
        out.front = [
          artPath(ART_HAIR_SHELL, h),
          ...[[34, 47, 8.5], [37, 35, 10.5], [48, 25, 11.5], [61, 21, 11.5], [74, 25, 11.5], [84, 35, 10.5], [86.5, 47, 8.5], [60, 30, 9]].map(([x, y, r]) => artCircle(x, y, r, h)),
          artStroke('M 44 24 Q 48 19 53 22', T.hairLight, 2, { opacity: 0.6 }),
          artStroke('M 66 19 Q 71 16 75 21', T.hairLight, 2, { opacity: 0.6 }),
          artStroke('M 33 40 Q 35 34 40 33', T.hairLight, 2, { opacity: 0.6 }),
        ];
      }
      break;
    case 'afro':
      if (covered) {
        out.back = [[29, 50, 12], [27, 63, 9], [91, 50, 12], [93, 63, 9]].map(([x, y, r]) => artCircle(x, y, r, h));
      } else {
        const puffs = [];
        for (let i = 0; i < 11; i++) {
          const a = Math.PI * (0.92 + (1.16 * i) / 10);
          puffs.push(artCircle(artNum(60 + 26 * Math.cos(a)), artNum(44 + 26 * Math.sin(a)), 10.5, h));
        }
        out.back = [artCircle(60, 44, 28, h), ...puffs];
        out.front = [artPath('M 32.5 54 C 34 40 46 34.5 60 34.5 C 74 34.5 86 40 87.5 54 C 92 40 84 22 60 22 C 36 22 28 40 32.5 54 Z', h)];
      }
      break;
    case 'wavy':
      out.back = [artPath(covered ? 'M 29 40 L 91 40 L 91 50 C 97 58 90 65 94 73 C 98 81 91 87 94 95 L 76 98 L 44 98 L 26 95 C 29 87 22 81 26 73 C 30 65 23 58 29 50 Z' : 'M 29 50 C 27 28 42 14 60 14 C 78 14 93 28 91 50 C 97 58 90 65 94 73 C 98 81 91 87 94 95 L 76 98 L 44 98 L 26 95 C 29 87 22 81 26 73 C 30 65 23 58 29 50 Z', T.hairDark)];
      out.front = covered ? temples : [
        artPath('M 30 58 C 26 34 42 15 60 15 C 78 15 94 34 90 58 L 86 56 C 86 47 83 41 77 36 C 66 44 49 43 39 49 C 36 51 35 54 34 58 Z', h),
        artStroke('M 50 24 Q 62 19 73 26', T.hairLight, 2.2, { opacity: 0.55 }),
      ];
      break;
    case 'bob':
      out.back = [artPath(covered ? 'M 28 40 L 92 40 L 94 77 C 94 83 90 85 86 85 L 34 85 C 30 85 26 83 26 77 Z' : 'M 27 50 C 25 28 42 14 60 14 C 78 14 95 28 93 50 L 94 77 C 94 83 90 85 86 85 L 34 85 C 30 85 26 83 26 77 Z', T.hairDark)];
      out.front = [
        artPath('M 30.5 48 C 29 62 29.6 74 31 81 C 34 84.4 38.8 82.6 40.4 78 C 37.6 70 37 60 37.6 50 Z', h),
        artFlip([artPath('M 30.5 48 C 29 62 29.6 74 31 81 C 34 84.4 38.8 82.6 40.4 78 C 37.6 70 37 60 37.6 50 Z', h)]),
        covered ? null : artPath('M 30 58 C 27 32 42 15 60 15 C 78 15 93 32 90 58 L 86 56 L 86 43 C 78 40 42 40 34 43 L 34 56 Z', h),
        covered ? null : artStroke('M 46 25 Q 60 19 74 25', T.hairLight, 2.2, { opacity: 0.55 }),
      ];
      break;
    case 'mohawk':
      out.front = covered ? temples : [
        artPath(ART_HAIR_SHELL, h, { opacity: 0.4 }),
        artPath('M 51 37 L 48.5 22 L 53.5 25.5 L 54.5 9 L 60 16 L 65.5 9 L 66.5 25.5 L 71.5 22 L 69 37 C 64 34.5 56 34.5 51 37 Z', h),
        artStroke('M 57 30 L 57.5 20', T.hairLight, 2, { opacity: 0.55 }),
      ];
      break;
    case 'braids': {
      const braid = [];
      for (let i = 0; i < 5; i++) braid.push(artEllipse(artNum(32.5 - i * 0.6), 61 + i * 9, 5, 6.2, i % 2 ? h : T.hairDark));
      braid.push(artCircle(30, 106.5, 3.6, T.accent));
      out.under = [artG(braid), artFlip(braid)];
      out.front = covered ? temples : [artPath(ART_HAIR_PARTED, h)];
      break;
    }
    default:
      break;
  }
  out.back = out.back.filter(Boolean);
  out.front = out.front.filter(Boolean);
  return out;
}

function artHeadwear(L, T) {
  const a = T.accent;
  switch (L.accessory) {
    case 'cap':
      return [
        artPath('M 31 41 C 29 22 44 11 60 11 C 76 11 91 22 89 41 Z', a),
        artPath('M 60 11 C 52 20 50 30 50 41 L 70 41 C 70 30 68 20 60 11 Z', T.accentLight, { opacity: 0.5 }),
        artPath('M 27 41 C 40 35.5 80 35.5 93 41 C 90 47.5 30 47.5 27 41 Z', T.accentDark),
        artCircle(60, 11.5, 2.4, T.accentDark),
      ];
    case 'beanie':
      return [
        artCircle(60, 12.5, 5.2, T.accentLight),
        artPath('M 30.5 38 C 30 20 45 11 60 11 C 75 11 90 20 89.5 38 Z', a),
        artRect(28.5, 32, 63, 10.5, 5, T.accentDark),
        ...[40, 50, 60, 70, 80].map((x) => artLine(x, 34.5, x, 40, a, 1.8)),
      ];
    case 'hat':
      return [
        artEllipse(60, 37, 43, 7, T.accentDark),
        artPath('M 38 36 C 37 20 45 12 60 12 C 75 12 83 20 82 36 C 74 39 46 39 38 36 Z', a),
        artPath('M 38 36 C 38 34 38 32.5 38.2 31 C 46 34 74 34 81.8 31 C 82 32.5 82 34 82 36 C 74 39 46 39 38 36 Z', ART_C.cream),
      ];
    case 'bandana':
      return [
        artPoly('88,37 99,31 97,41', T.accentDark),
        artPoly('88,39 100,46 92,48', a),
        artPath('M 31.5 43 C 35 33.5 46 29.5 60 29.5 C 74 29.5 85 33.5 88.5 43 L 90 35.5 C 86 26 74 20.5 60 20.5 C 46 20.5 34 26 30 35.5 Z', a),
        artCircle(47, 26.5, 1.5, ART_C.cream), artCircle(60, 24.8, 1.5, ART_C.cream), artCircle(73, 26.5, 1.5, ART_C.cream),
      ];
    case 'headphones':
      return [
        artStroke('M 29.5 56 C 26 4 94 4 90.5 56', T.accentDark, 4.6),
        artRect(23, 47, 12, 22, 5.5, a),
        artRect(85, 47, 12, 22, 5.5, a),
        artRect(23, 53, 4.5, 10, 2.2, T.accentDark),
        artRect(92.5, 53, 4.5, 10, 2.2, T.accentDark),
      ];
    default:
      return [];
  }
}

// Brows: [outer dy, inner dy, arch] for the viewer's left and right.
// Eyes: per side 'open' | 'arc' | 'wide' | [inner lid dy, outer lid dy]; look = pupil shift.
const ART_FACES = {
  neutral: { browL: [0, 0, 1.2], browR: [0, 0, 1.2], eyeL: 'open', eyeR: 'open', look: [0, 0], mouth: 'smile' },
  happy: { browL: [-2.5, -3, 2.4], browR: [-2.5, -3, 2.4], eyeL: 'arc', eyeR: 'arc', look: [0, 0], mouth: 'open', blush: true },
  annoyed: { browL: [-3, 3.6, -0.6], browR: [-3, 3.6, -0.6], eyeL: [-0.6, -3.4], eyeR: [-0.6, -3.4], look: [0, 0.6], mouth: 'grumpy' },
  thinking: { browL: [-4, -4.5, 2.4], browR: [0.5, 2.6, 0], eyeL: 'open', eyeR: 'open', look: [1.9, -2], mouth: 'hmm', tilt: 5 },
  surprised: { browL: [-4, -4, 3], browR: [-4, -4, 3], eyeL: 'wide', eyeR: 'wide', look: [0, 0], mouth: 'oh' },
  deal: { browL: [-2.5, -3, 2.4], browR: [-1, -0.5, 2], eyeL: 'open', eyeR: 'arc', look: [0, 0], mouth: 'grin', blush: true },
  sad: { browL: [2, -3.4, 0.4], browR: [2, -3.4, 0.4], eyeL: [-4.6, -0.8], eyeR: [-4.6, -0.8], look: [0, 1.7], mouth: 'frown' },
};

/** One eye, drawn for the viewer's left side; the right side is flipped by the caller. */
function artEye(kind, T, look, young, flipped) {
  const x = 49;
  const y = 57;
  if (kind === 'arc') return [artStroke('M 43.6 58.6 Q 49 51.4 54.4 58.6', T.ink, 3)];
  const wide = kind === 'wide';
  const dx = flipped ? -look[0] : look[0];
  const parts = [
    artEllipse(x, y, wide ? 6.1 : 5.3, wide ? 7 : 5.9, ART_C.paper),
    artCircle(x + dx, y + look[1], wide ? 2.7 : young ? 3.5 : 3.2, T.ink),
    artCircle(x + dx + (flipped ? -1.1 : 1.1), y + look[1] - 1.2, 1, ART_C.white),
  ];
  if (Array.isArray(kind)) {
    const yi = y + kind[0];
    const yo = y + kind[1];
    parts.push(artPoly(`${x - 6.6},${artNum(yo)} ${x + 6.6},${artNum(yi)} ${x + 6.6},${y - 6.8} ${x - 6.6},${y - 6.8}`, T.skin));
    parts.push(artLine(x - 5.8, artNum(yo), x + 5.8, artNum(yi), T.ink, 2.2));
  }
  return parts;
}

function artBrow(spec, T) {
  const [outer, inner, arch] = spec;
  return artStroke(artD`M 43.4 ${46.6 + outer} Q 48.6 ${46 + (outer + inner) / 2 - arch} 54.2 ${45.8 + inner}`, T.brow, 2.9);
}

function artMouth(kind, T, dy) {
  const g = (children) => (dy ? [artG(children, { transform: `translate(0 ${dy})` })] : children);
  const dark = '#4a1b2c';
  switch (kind) {
    case 'open':
      return g([
        artPath('M 50 70.5 Q 60 73 70 70.5 Q 69.5 82.5 60 82.5 Q 50.5 82.5 50 70.5 Z', dark),
        artEllipse(60, 79.6, 5, 2.6, '#f08a7a'),
        artPath('M 51 71 Q 60 73.4 69 71 L 68.6 73.6 Q 60 75.6 51.4 73.6 Z', ART_C.paper),
      ]);
    case 'grin':
      return g([
        artPath('M 48 69.5 Q 60 72.5 72 69.5 Q 71 83 60 83 Q 49 83 48 69.5 Z', dark),
        artPath('M 49.4 70.4 Q 60 73.2 70.6 70.4 L 69.8 75.4 Q 60 77.6 50.2 75.4 Z', ART_C.paper),
        artEllipse(60, 80.4, 4.6, 2.2, '#f08a7a'),
      ]);
    case 'oh':
      return g([artEllipse(60, 76, 4.6, 5.6, dark), artEllipse(60, 78.6, 2.6, 1.8, '#f08a7a')]);
    case 'grumpy':
      return g([artStroke('M 52.5 77 Q 59 72.6 67.5 74.6', T.ink, 2.9)]);
    case 'hmm':
      return g([artStroke('M 56.5 75.8 Q 62 72.8 68.5 75.4', T.ink, 2.9)]);
    case 'frown':
      return g([artStroke('M 53 78 Q 60 71.6 67 78', T.ink, 2.9)]);
    default:
      return g([artStroke('M 52.4 72.6 Q 60 79 67.6 72.6', T.ink, 2.9)]);
  }
}

function artBody(L, T) {
  const base = (fill) => artPath('M 8 120 C 9 103 22 95 42 92 L 78 92 C 98 95 111 103 112 120 Z', fill);
  const neck = artPath('M 49.5 78 L 70.5 78 L 70.5 92 Q 60 100.5 49.5 92 Z', T.shade);
  const shirt = artLum(T.top) > 0.8 ? ART_C.mist : '#efe3d2';
  const shirtDark = artMix(shirt, ART_C.ink, 0.14);
  switch (L.top) {
    case 'hoodie':
      return [
        artPath('M 35 97 C 28 78 40 69 60 69 C 80 69 92 78 85 97 Z', T.topDark),
        base(T.top),
        artPath('M 47 90 L 73 90 L 60 105 Z', T.shade),
        artStroke('M 46.5 89.5 L 60 105 L 73.5 89.5', T.topDark, 3.4),
        artLine(54.5, 100.5, 53.5, 112, ART_C.cream, 2), artLine(65.5, 100.5, 66.5, 112, ART_C.cream, 2),
        artCircle(53.4, 113.4, 1.7, ART_C.cream), artCircle(66.6, 113.4, 1.7, ART_C.cream),
        artPath('M 49.5 78 L 70.5 78 L 70.5 91 L 49.5 91 Z', T.shade),
      ];
    case 'collar':
      return [
        base(T.top),
        neck,
        artLine(60, 101, 60, 120, T.topDark, 2),
        artCircle(63.4, 110, 1.5, T.topLight),
        artPoly('48,86.5 60,101 51,107.5 40.5,93', T.topLight),
        artPoly('72,86.5 60,101 69,107.5 79.5,93', T.topLight),
      ];
    case 'apron':
      return [
        base(shirt),
        neck,
        artStroke('M 48.5 91.5 Q 60 101.5 71.5 91.5', shirtDark, 3),
        artLine(43, 104, 47, 91.5, T.top, 5), artLine(77, 104, 73, 91.5, T.top, 5),
        artPath('M 41 102 L 79 102 L 84 120 L 36 120 Z', T.top),
        artStroke('M 50 111 L 70 111 L 69 120 M 50 111 L 51 120', T.topDark, 2),
      ];
    case 'jacket':
      return [
        base(T.top),
        artPath('M 47 91 L 73 91 L 68 120 L 52 120 Z', shirt),
        neck,
        artStroke('M 49 91.5 Q 60 100.5 71 91.5', shirtDark, 2.6),
        artPoly('47.5,88 40,92.5 46,113 54,120 51,120 52,103', T.topDark),
        artPoly('72.5,88 80,92.5 74,113 66,120 69,120 68,103', T.topDark),
        artLine(22, 108, 23, 120, T.topDark, 2), artLine(98, 108, 97, 120, T.topDark, 2),
      ];
    case 'sweater':
      return [
        base(T.top),
        artPath('M 14 110 L 106 110 L 108.5 114 L 11.5 114 Z', T.topLight, { opacity: 0.75 }),
        neck,
        artRect(46, 84.5, 28, 11.5, 5, T.topLight),
        ...[52, 57.4, 62.6, 68].map((x) => artLine(x, 87.5, x, 93, T.top, 1.7)),
      ];
    case 'overalls': {
      const under = artLum(T.top) > 0.6 ? ART_C.slate : shirt;
      const underDark = artMix(under, ART_C.ink, 0.14);
      return [
        base(under),
        neck,
        artStroke('M 48.5 91.5 Q 60 101.5 71.5 91.5', underDark, 3),
        artPoly('38,93 45.5,92 49,106 42,106', T.top), artPoly('82,93 74.5,92 71,106 78,106', T.top),
        artRect(40, 103, 40, 22, 4, T.top),
        artCircle(45.5, 107.5, 2, ART_C.cream), artCircle(74.5, 107.5, 2, ART_C.cream),
        artStroke('M 52 114 L 68 114', T.topDark, 2),
      ];
    }
    default:
      return [base(T.top), neck, artStroke('M 48.5 91.5 Q 60 101.5 71.5 91.5', T.topDark, 3.2)];
  }
}

function artScarf(T) {
  return [
    artPath('M 67 96 L 78 97 L 79.5 118 L 68 118 Z', T.accentDark),
    artPath('M 41 86 C 48 92.5 72 92.5 79 86 L 83 97 C 74 105 46 105 37 97 Z', T.accent),
    artStroke('M 45 95.5 Q 60 101 75 95.5', T.accentLight, 2, { opacity: 0.7 }),
    artLine(71, 114, 71, 118, T.accentLight, 1.6), artLine(75.5, 114, 75.5, 118, T.accentLight, 1.6),
  ];
}

/**
 * A neighbour's portrait (120 x 120, bust, transparent ground).
 * The head sits in g.art-head (hair behind the shoulders is a second g.art-head
 * so both bob together) and the eyes in g.art-eyes for CSS blinking.
 */
export function artPortrait(look, expression = 'neutral', opts = {}) {
  const L = artCleanLook(look);
  const T = artTones(L);
  const ex = ART_EXPRESSIONS.includes(expression) ? expression : 'neutral';
  const face = ART_FACES[ex];
  const size = opts && Number.isFinite(opts.size) && opts.size > 0 ? opts.size : null;
  const covered = ['cap', 'beanie', 'hat'].includes(L.accessory);
  const shades = L.accessory === 'sunglasses';
  const hair = artHair(L, T, covered);
  const young = L.age === 'young';
  const older = L.age === 'older';
  const peek = shades && ex === 'surprised';

  const eyes = [];
  if (!shades || peek) {
    const look2 = peek ? [0, -2.6] : face.look;
    eyes.push(...artEye(face.eyeL, T, look2, young, false));
    eyes.push(artFlip(artEye(face.eyeR, T, look2, young, true)));
  }

  const head = [];
  head.push(...hair.under);
  head.push(artCircle(32.5, 58, 5.6, T.skin), artCircle(87.5, 58, 5.6, T.skin));
  head.push(artCircle(32.6, 58.4, 2.4, T.shade), artCircle(87.4, 58.4, 2.4, T.shade));
  head.push(artPath(ART_HEAD, T.skin));
  if (L.facialHair === 'stubble') head.push(artPath('M 33.8 58 C 36 75 46.6 86.6 60 86.6 C 73.4 86.6 84 75 86.2 58 C 83 67 77 70.6 70.6 69.4 C 66 66.6 54 66.6 49.4 69.4 C 43 70.6 37 67 33.8 58 Z', T.ink, { opacity: 0.13 }));
  if (L.facialHair === 'beard') {
    head.push(artPath('M 32.6 52 C 32 74 43 90.5 60 90.5 C 77 90.5 88 74 87.4 52 L 83.6 58 C 81 66 76 68.6 70 67.4 C 66 65 54 65 50 67.4 C 44 68.6 39 66 36.4 58 Z', T.hair));
    head.push(artEllipse(60, 74.8, 10.4, 5.2, T.skin));
  }
  if (face.blush || young) head.push(artCircle(41, 67.5, 5, ART_C.coral, { opacity: 0.2 }), artCircle(79, 67.5, 5, ART_C.coral, { opacity: 0.2 }));
  if (older && L.facialHair !== 'beard') {
    head.push(artStroke('M 51.6 65.6 Q 49.6 69.6 50.8 73', T.nose, 1.5, { opacity: 0.7 }), artStroke('M 68.4 65.6 Q 70.4 69.6 69.2 73', T.nose, 1.5, { opacity: 0.7 }));
    head.push(artStroke('M 40.2 62.6 L 37.4 64', T.nose, 1.4, { opacity: 0.7 }), artStroke('M 79.8 62.6 L 82.6 64', T.nose, 1.4, { opacity: 0.7 }));
  }
  head.push(artStroke('M 57.6 64 Q 60 66.8 62.8 64', T.nose, 2.3));
  head.push(...hair.front);
  head.push(artG(eyes, { class: `art-eyes art-blink-${artHash(JSON.stringify(L)) % 4}` }));
  if (L.accessory === 'glasses') {
    head.push(artCircle(49, 57.8, 7.7, ART_C.white, { opacity: 0.16 }), artCircle(71, 57.8, 7.7, ART_C.white, { opacity: 0.16 }));
    head.push(artCircle(49, 57.8, 7.7, 'none', { stroke: T.ink, 'stroke-width': 2.1 }), artCircle(71, 57.8, 7.7, 'none', { stroke: T.ink, 'stroke-width': 2.1 }));
    head.push(artStroke('M 56.6 56.4 Q 60 54.4 63.4 56.4', T.ink, 2.1), artLine(41.4, 56.6, 34, 55, T.ink, 2), artLine(78.6, 56.6, 86, 55, T.ink, 2));
  }
  if (shades) {
    const lens = [
      artLine(40, 54.6, 34, 53.4, ART_C.ink, 2.2), artLine(80, 54.6, 86, 53.4, ART_C.ink, 2.2),
      artRect(39.6, 50, 18.6, 13.4, 5.6, ART_C.ink), artRect(61.8, 50, 18.6, 13.4, 5.6, ART_C.ink),
      artStroke('M 57 53.6 Q 60 52 63 53.6', ART_C.ink, 2.6),
      artLine(44, 53.6, 47.6, 53.6, ART_C.white, 1.8, { opacity: 0.5 }), artLine(66.2, 53.6, 69.8, 53.6, ART_C.white, 1.8, { opacity: 0.5 }),
    ];
    head.push(peek ? artG(lens, { transform: 'translate(0 6.4)' }) : artG(lens));
  }
  head.push(artBrow(face.browL, T), artFlip([artBrow(face.browR, T)]));
  if (L.facialHair === 'mustache') head.push(artPath('M 60 67.2 C 56 64.6 50 66 47.4 70.8 C 52 72 57 71 60 69 C 63 71 68 72 72.6 70.8 C 70 66 64 64.6 60 67.2 Z', T.hair));
  head.push(...artMouth(face.mouth, T, L.facialHair === 'mustache' ? 1.8 : 0));
  head.push(...artHeadwear(L, T));
  if (L.accessory === 'earrings') head.push(artCircle(32.4, 66.6, 3, 'none', { stroke: ART_C.brass, 'stroke-width': 1.9 }), artCircle(87.6, 66.6, 3, 'none', { stroke: ART_C.brass, 'stroke-width': 1.9 }));

  const body = artBody(L, T);
  if (L.accessory === 'scarf') body.push(...artScarf(T));

  // A thinking head tips to one side: the one cue that still reads behind sunglasses.
  const fit = (face.tilt ? `rotate(${face.tilt} 60 94) ` : '') + ART_HEAD_FIT;
  const svg = artSvg(120, 120, `art art-portrait art-is-${ex}`, `Portrait, ${ex}`, [
    hair.back.length ? artG([artG(hair.back, { transform: fit })], { class: 'art-head art-head-back' }) : null,
    artG(body, { class: 'art-body', transform: 'translate(0 4)' }),
    artG([artG(head, { transform: fit })], { class: 'art-head' }),
  ]);
  if (size) { svg.attrs.width = size; svg.attrs.height = size; }
  return svg;
}

// ------------------------------------------------------------------ items --

const ART_I = {
  wood: '#b9834f',
  woodDark: '#8f5f38',
  leather: '#4b3230',
  leatherLight: '#6d4a40',
  glass: '#3a3357',
  steelDark: '#8d90a3',
  navy: '#2f4a78',
  tyre: '#2b2440',
  // disc tints
  tMist: '#d6e9f4',
  tRose: '#f8dcd5',
  tLilac: '#e4dcf1',
  tMint: '#d3ece6',
  tSand: '#efe5d6',
};

function artShadow(cx, cy, rx) {
  return artEllipse(cx, cy, rx, 3.2, ART_C.ink, { opacity: 0.13 });
}
function artWheel(cx, cy, r) {
  return [artCircle(cx, cy, r, ART_I.tyre), artCircle(cx, cy, artNum(r * 0.58), ART_C.steel), artCircle(cx, cy, artNum(r * 0.22), ART_I.steelDark)];
}
function artSpokeWheel(cx, cy, r, tyre) {
  return [
    artCircle(cx, cy, r, 'none', { stroke: ART_I.tyre, 'stroke-width': tyre }),
    artCircle(cx, cy, artNum(r - tyre / 2 - 1.2), 'none', { stroke: ART_C.steel, 'stroke-width': 1.2 }),
    artLine(cx - r + 3, cy, cx + r - 3, cy, ART_C.steel, 0.9), artLine(cx, cy - r + 3, cx, cy + r - 3, ART_C.steel, 0.9),
    artLine(artNum(cx - r * 0.64), artNum(cy - r * 0.64), artNum(cx + r * 0.64), artNum(cy + r * 0.64), ART_C.steel, 0.9),
    artLine(artNum(cx - r * 0.64), artNum(cy + r * 0.64), artNum(cx + r * 0.64), artNum(cy - r * 0.64), ART_C.steel, 0.9),
    artCircle(cx, cy, 2, ART_I.steelDark),
  ];
}
function artSpark(cx, cy, r, fill) {
  const k = artNum(r * 0.28);
  return artPoly(`${cx},${cy - r} ${cx + k},${cy - k} ${cx + r},${cy} ${cx + k},${cy + k} ${cx},${cy + r} ${cx - k},${cy + k} ${cx - r},${cy} ${cx - k},${cy - k}`, fill);
}

// Each entry: [disc tint, () => shapes], drawn on a 96 x 96 tile.
const ART_ITEMS = {
  civic: [ART_I.tMist, () => [
    artShadow(48, 69.5, 37),
    artPath('M 10 62 L 10 55 C 10 50.5 13 48.5 17 48 L 29 46.5 C 33 38 39 33.5 47 33.5 L 57 33.5 C 65 33.5 70 37.5 75 45.5 L 80.5 47 C 84.5 48 86 50.5 86 54.5 L 86 62 C 86 64 85 65 83 65 L 13 65 C 11 65 10 64 10 62 Z', ART_C.sky),
    artPath('M 10 59 L 86 59 L 86 62 C 86 64 85 65 83 65 L 13 65 C 11 65 10 64 10 62 Z', artMix(ART_C.sky, ART_C.ink, 0.3)),
    artPath('M 33.5 46 C 36.5 40 41 37 47 37 L 51 37 L 51 46 Z', ART_I.glass),
    artPath('M 54 37 L 57 37 C 62.5 37 66.5 40 70.5 46 L 54 46 Z', ART_I.glass),
    artLine(37.5, 44.5, 41.5, 39.5, ART_C.white, 1.6, { opacity: 0.4 }),
    artLine(52.5, 47, 52.5, 58.5, artMix(ART_C.sky, ART_C.ink, 0.3), 1.2),
    artLine(56, 50.5, 60, 50.5, ART_C.paper, 1.6), artLine(36, 50.5, 40, 50.5, ART_C.paper, 1.6),
    artEllipse(83.8, 52.5, 2, 2.8, ART_C.paper), artRect(10, 51, 3, 4.6, 1.2, ART_C.coral),
    ...artWheel(28, 65, 8.6), ...artWheel(69, 65, 8.6),
  ]],
  roadbike: [ART_I.tRose, () => [
    artShadow(48, 79.5, 36),
    ...artSpokeWheel(25, 62, 15.5, 2.4), ...artSpokeWheel(71, 62, 15.5, 2.4),
    artStroke('M 25 62 L 39.5 41 L 61.5 39 L 45 62 Z M 39.5 41 L 45 62 M 37.5 35.5 L 39.5 41', ART_C.teal, 3),
    artStroke('M 61.5 39 L 71 62', ART_C.teal, 3),
    artStroke('M 60 33.5 L 61.5 39', ART_I.tyre, 2.6),
    artStroke('M 57 33 L 65 33.5 C 69.5 34 70.5 38.5 67 41', ART_I.tyre, 2.6),
    artRect(31, 33.2, 12.5, 3.6, 1.8, ART_I.leather),
    artCircle(45, 62, 4.2, ART_C.steel), artCircle(45, 62, 1.6, ART_I.tyre),
    artLine(45, 62, 49.5, 69, ART_I.tyre, 2.2), artLine(47, 69.5, 52.5, 69.5, ART_I.tyre, 2.6),
  ]],
  couch: [ART_I.tSand, () => [
    artShadow(48, 77, 37),
    artLine(20, 68, 17.5, 76, ART_I.woodDark, 3), artLine(76, 68, 78.5, 76, ART_I.woodDark, 3),
    artRect(15, 32, 66, 28, 8, artMix(ART_C.teal, ART_C.ink, 0.2)),
    artCircle(31, 43, 1.5, artMix(ART_C.teal, ART_C.ink, 0.45)), artCircle(48, 43, 1.5, artMix(ART_C.teal, ART_C.ink, 0.45)), artCircle(65, 43, 1.5, artMix(ART_C.teal, ART_C.ink, 0.45)),
    artRect(17.5, 51, 20.6, 13, 4, ART_C.teal), artRect(37.7, 51, 20.6, 13, 4, ART_C.teal), artRect(57.9, 51, 20.6, 13, 4, ART_C.teal),
    artLine(21, 54, 34, 54, ART_C.white, 1.6, { opacity: 0.3 }), artLine(41.2, 54, 54.2, 54, ART_C.white, 1.6, { opacity: 0.3 }), artLine(61.4, 54, 74.4, 54, ART_C.white, 1.6, { opacity: 0.3 }),
    artRect(9, 42, 11, 25, 5, artMix(ART_C.teal, ART_C.white, 0.14)), artRect(76, 42, 11, 25, 5, artMix(ART_C.teal, ART_C.white, 0.14)),
    artRect(13, 63.5, 70, 5, 2.5, ART_I.wood),
  ]],
  macbook: [ART_I.tLilac, () => [
    artShadow(48, 71, 37),
    artRect(21, 23, 54, 39, 4, ART_I.tyre),
    artRect(23.6, 25.6, 48.8, 33.8, 2, ART_C.plum),
    artPath('M 23.6 48 C 34 40 42 52 52 45 C 60 39.5 66 42 72.4 38 L 72.4 59.4 L 23.6 59.4 Z', ART_C.coral),
    artPath('M 23.6 54 C 34 48 44 58 56 51 C 63 47 68 49 72.4 47 L 72.4 59.4 L 23.6 59.4 Z', ART_C.rose),
    artRect(44, 25.6, 8, 2.2, 1, ART_I.tyre),
    artPath('M 12 62 L 84 62 L 80.5 67.4 C 80 68.4 79 69 77.5 69 L 18.5 69 C 17 69 16 68.4 15.5 67.4 Z', ART_C.steel),
    artRect(41, 62, 14, 2.2, 1.1, ART_I.steelDark),
  ]],
  strat: [ART_I.tMint, () => [artG([
    artRect(45.6, 13, 4.8, 40, 1, ART_I.wood),
    ...[19, 24.6, 30.2, 35.8, 41.4].map((y) => artLine(45.9, y, 50.1, y, ART_I.woodDark, 0.9)),
    artPath('M 45.2 14 L 44.4 6.5 C 44.2 3 46.8 1.4 50 2 C 53 2.6 54 5.6 52.4 8.4 L 50.8 14 Z', artMix(ART_I.wood, ART_C.white, 0.3)),
    artCircle(46.8, 5.6, 1, ART_I.steelDark), artCircle(47.2, 9, 1, ART_I.steelDark), artCircle(47.6, 12.2, 1, ART_I.steelDark),
    artPath('M 45.4 50 C 43 45 40 39 36.5 38 C 33 39.5 32.5 45 34.5 50 C 36 54 35 57 33.5 61 C 30.5 69 33 79 41 82.5 C 46 84.5 52 84.5 56.5 82 C 64 78 65 69 62 62 C 60.5 58 60 55 61 51 C 62 47 61 43 58.5 42 C 55.5 42.5 53.5 46 50.6 50 Z', ART_C.coral),
    artPath('M 41.6 52.6 L 55 52.6 C 57.4 55 58.2 58.6 57.2 62.6 C 56 68.4 53 71.6 49.6 74.6 C 45 72.6 41.6 68.6 41 62.6 C 40.6 58 40.8 55 41.6 52.6 Z', ART_C.paper),
    artRect(43.6, 55.4, 9, 2.3, 1.1, ART_I.tyre), artRect(43.6, 60.4, 9, 2.3, 1.1, ART_I.tyre), artRect(43.4, 65.6, 9, 2.3, 1.1, ART_I.tyre, { transform: 'rotate(-10 48 66.8)' }),
    artRect(43.6, 75.6, 8.8, 3.4, 1, ART_C.steel),
    artCircle(57, 71.6, 1.4, ART_I.tyre), artCircle(58.6, 76, 1.4, ART_I.tyre),
    artStroke('M 36 44 C 35.4 47 36.6 50 37.6 52', ART_C.white, 1.5, { opacity: 0.35 }),
  ], { transform: 'rotate(38 48 46) translate(0 3)' })]],
  omega: [ART_I.tMist, () => [
    artRect(38, 5, 20, 86, 5, ART_C.steel),
    ...[11, 17, 23, 73, 79, 85].map((y) => artLine(39.5, y, 56.5, y, ART_I.steelDark, 1.3)),
    artRect(66.5, 45, 5.5, 6, 1.6, ART_I.steelDark),
    artCircle(48, 48, 21.5, ART_C.steel),
    artCircle(48, 48, 19, ART_I.navy),
    artCircle(48, 48, 13.6, artMix(ART_I.navy, ART_C.ink, 0.45)),
    artPoly('48,30.6 45.9,34.2 50.1,34.2', ART_C.paper),
    artCircle(64.4, 48, 1.2, ART_C.paper), artCircle(48, 64.4, 1.2, ART_C.paper), artCircle(31.6, 48, 1.2, ART_C.paper),
    artCircle(59.6, 36.4, 0.9, ART_C.paper), artCircle(59.6, 59.6, 0.9, ART_C.paper), artCircle(36.4, 59.6, 0.9, ART_C.paper), artCircle(36.4, 36.4, 0.9, ART_C.paper),
    artLine(48, 48, 48, 38.4, ART_C.paper, 2.2), artLine(48, 48, 54.4, 51.6, ART_C.paper, 2.2), artLine(48, 48, 41.6, 54.8, ART_C.coral, 1.1),
    artCircle(48, 48, 1.7, ART_C.paper),
  ]],
  records: [ART_I.tLilac, () => [
    artShadow(48, 80, 37),
    artCircle(60, 28, 16, ART_I.tyre),
    artCircle(60, 28, 10.6, 'none', { stroke: ART_C.inkSoft, 'stroke-width': 1.1 }),
    artCircle(60, 28, 5.2, ART_C.coral), artCircle(60, 28, 1.3, ART_C.paper),
    artG([artRect(19, 31, 30, 34, 2, ART_C.teal), artCircle(34, 46, 6, ART_C.mint)], { transform: 'rotate(-7 34 48)' }),
    artRect(33, 36, 31, 30, 2, ART_C.plum), artRect(37.5, 41, 22, 3, 1.5, ART_C.lilac), artRect(37.5, 46.5, 14, 3, 1.5, ART_C.lilac),
    artG([artRect(51, 34, 28, 32, 2, ART_C.sky)], { transform: 'rotate(6 65 50)' }),
    artRect(13, 51, 70, 28, 3.5, ART_I.wood),
    artRect(13, 59.4, 70, 1.8, 0, ART_I.woodDark), artRect(13, 69.4, 70, 1.8, 0, ART_I.woodDark),
    artRect(40, 62.6, 16, 5.2, 2.6, ART_I.woodDark),
  ]],
  peloton: [ART_I.tRose, () => [
    artShadow(48, 81, 34),
    artStroke('M 20 79 L 40 79 M 58 79 L 78 79', ART_I.tyre, 4.2),
    artStroke('M 30 79 L 37 44 M 34.6 58 L 62 62 M 68 79 L 62 62 L 66.4 36', ART_I.tyre, 4.6),
    artCircle(62, 62, 12.5, ART_I.tyre), artCircle(62, 62, 9.4, 'none', { stroke: ART_C.coral, 'stroke-width': 2.2 }), artCircle(62, 62, 2.4, ART_C.steel),
    artRect(27.5, 38.5, 16.5, 5.2, 2.6, ART_I.tyre),
    artStroke('M 58 37 L 71 35', ART_I.tyre, 3.6),
    artCircle(46.5, 66.5, 3.4, ART_C.steel), artLine(46.5, 66.5, 50, 73.5, ART_I.steelDark, 2.4), artRect(46.6, 72.6, 8, 3, 1.5, ART_I.tyre),
    artG([artRect(61, 14, 21, 15.5, 2.6, ART_I.tyre), artRect(63.2, 16.2, 16.6, 11.1, 1.2, ART_C.coral), artPoly('69.4,19 69.4,24.6 74.4,21.8', ART_C.paper)], { transform: 'rotate(-8 71 22)' }),
  ]],
  dj: [ART_I.tMint, () => [
    artShadow(48, 76, 39),
    artStroke('M 31 34 C 29 8 67 8 65 34', ART_I.tyre, 4.2),
    artRect(25.5, 27, 10.5, 15, 4.6, ART_C.coral), artRect(60, 27, 10.5, 15, 4.6, ART_C.coral),
    artRect(8, 40, 80, 34, 6, ART_C.inkSoft),
    artRect(8, 68, 80, 6, 3, ART_I.tyre),
    artCircle(26, 56, 12, ART_I.tyre), artCircle(26, 56, 8, 'none', { stroke: ART_C.slate, 'stroke-width': 1 }), artCircle(26, 56, 4, ART_C.teal), artCircle(26, 56, 1.1, ART_C.paper),
    artCircle(70, 56, 12, ART_I.tyre), artCircle(70, 56, 8, 'none', { stroke: ART_C.slate, 'stroke-width': 1 }), artCircle(70, 56, 4, ART_C.coral), artCircle(70, 56, 1.1, ART_C.paper),
    artLine(43.5, 46, 43.5, 60, ART_I.tyre, 1.8), artLine(48, 46, 48, 60, ART_I.tyre, 1.8), artLine(52.5, 46, 52.5, 60, ART_I.tyre, 1.8),
    artRect(41.6, 48, 3.8, 3.2, 1, ART_C.paper), artRect(46.1, 54.6, 3.8, 3.2, 1, ART_C.paper), artRect(50.6, 50.4, 3.8, 3.2, 1, ART_C.paper),
    artLine(42, 64.6, 54, 64.6, ART_I.tyre, 1.8), artRect(46.4, 62.8, 3.2, 3.6, 1, ART_C.mint),
  ]],
  kayak: [ART_I.tMist, () => [artG([
    artG([artLine(26, 26, 70, 70, ART_I.wood, 2.6), artEllipse(21.5, 21.5, 4.2, 8, ART_C.teal, { transform: 'rotate(-45 21.5 21.5)' }), artEllipse(74.5, 74.5, 4.2, 8, ART_C.teal, { transform: 'rotate(-45 74.5 74.5)' })], { transform: 'rotate(30 48 48)' }),
    artPath('M 4 48 C 22 36.5 74 36.5 92 48 C 74 59.5 22 59.5 4 48 Z', ART_C.coral),
    artPath('M 4 48 C 22 41 74 41 92 48 C 74 43.6 22 43.6 4 48 Z', ART_C.white, { opacity: 0.25 }),
    artEllipse(48, 48, 12.5, 6, ART_I.tyre), artEllipse(48, 48.8, 9, 3.6, ART_C.inkSoft),
    artLine(66, 44.6, 76, 46.4, ART_C.paper, 1.2), artLine(66, 51.4, 76, 49.6, ART_C.paper, 1.2),
    artLine(20, 46.4, 30, 44.6, ART_C.paper, 1.2), artLine(20, 49.6, 30, 51.4, ART_C.paper, 1.2),
  ], { transform: 'rotate(-32 48 48)' })]],
  gamingpc: [ART_I.tLilac, () => [
    artShadow(48, 82, 28),
    artRect(27, 79, 9, 4, 1.5, ART_I.tyre), artRect(60, 79, 9, 4, 1.5, ART_I.tyre),
    artRect(24, 12, 48, 69, 6, ART_I.tyre),
    artRect(29.5, 17.5, 37, 50, 3.5, ART_I.glass),
    artCircle(48, 31, 10.5, 'none', { stroke: ART_C.coral, 'stroke-width': 2.4 }), artCircle(48, 31, 6.2, 'none', { stroke: ART_C.plum, 'stroke-width': 2.4 }), artCircle(48, 31, 2.2, ART_C.mint),
    artRect(33, 47, 30, 9, 2, ART_C.steel), artRect(33, 53.2, 30, 2.8, 1.4, ART_C.teal), artCircle(39, 50.2, 1.8, ART_I.steelDark), artCircle(47, 50.2, 1.8, ART_I.steelDark),
    artRect(33, 60, 12, 3, 1.5, ART_C.coral), artRect(47, 60, 8, 3, 1.5, ART_C.plum), artRect(57, 60, 6, 3, 1.5, ART_C.mint),
    artCircle(48, 74, 2.2, ART_C.mint),
    artLine(32.5, 21, 36.5, 21, ART_C.white, 1.5, { opacity: 0.35 }),
  ]],
  lease: [ART_I.tSand, () => [
    artShadow(44, 79, 30),
    artRect(19, 21, 46, 57, 3, ART_C.brick),
    artRect(16, 16, 52, 8, 2.5, artMix(ART_C.brick, ART_C.ink, 0.3)),
    ...[30, 44].flatMap((y) => [24, 37, 50].map((x) => artRect(x, y, 9, 10, 1.5, ART_C.mist))),
    artRect(24, 58, 9, 10, 1.5, ART_C.mist), artRect(50, 58, 9, 10, 1.5, ART_C.mist),
    artRect(36.5, 60, 11, 18, 2, ART_I.tyre), artCircle(45, 70, 1.1, ART_C.brass),
    artG([
      artCircle(72, 50, 8, ART_C.paper), artCircle(72, 50, 8, 'none', { stroke: ART_C.brass, 'stroke-width': 4 }),
      artStroke('M 72 58 L 72 82 M 72 73.5 L 77.5 73.5 M 72 79.5 L 76.5 79.5', ART_C.brass, 4),
    ], { transform: 'rotate(22 72 56)' }),
  ]],
  jacket: [ART_I.tSand, () => [
    artPath('M 26 26.6 C 17.6 30.6 13 38 12 47 L 10 72 L 21.6 74 L 28 44 Z', ART_I.leather),
    artFlip([artPath('M 26 26.6 C 17.6 30.6 13 38 12 47 L 10 72 L 21.6 74 L 28 44 Z', ART_I.leather)], 96),
    artPath('M 36 18.6 L 60 18.6 L 72 26.6 L 69.6 80 L 26.4 80 L 24 26.6 Z', ART_I.leather),
    artPath('M 26.6 44 L 28 44 L 26 72 L 25 72 Z', ART_C.ink, { opacity: 0.25 }), artPath('M 69.4 44 L 68 44 L 70 72 L 71 72 Z', ART_C.ink, { opacity: 0.25 }),
    artPoly('40.6,18.6 55.4,18.6 49.6,40', ART_C.brick),
    artPoly('36,18 41.6,18 49.8,42.6 40.6,53 31,26.4', ART_I.leatherLight), artPoly('60,18 54.4,18 49.8,42.6 58.4,50.6 64.6,26.4', ART_I.leatherLight),
    artPoly('25.4,26 34.6,20.6 36,23.6 27,29.4', ART_I.leatherLight), artPoly('70.6,26 61.4,20.6 60,23.6 69,29.4', ART_I.leatherLight),
    artCircle(34, 22.8, 1, ART_C.steel), artCircle(62, 22.8, 1, ART_C.steel),
    artLine(49.8, 42.6, 46.4, 73, ART_C.steel, 1.7),
    artLine(30.6, 63, 39, 60.4, ART_C.steel, 1.7), artLine(57, 60.4, 65.4, 63, ART_C.steel, 1.7), artLine(57.6, 50.6, 64, 52.6, ART_C.steel, 1.7),
    artRect(26.6, 73, 42.8, 7, 1.5, artMix(ART_I.leather, ART_C.ink, 0.4)), artRect(41.6, 71.8, 9.4, 9.4, 1.8, ART_C.steel), artRect(44.2, 74.4, 4.2, 4.2, 0.8, artMix(ART_I.leather, ART_C.ink, 0.4)),
    artStroke('M 15 46 C 15.6 40.6 18 36 22 32.6', ART_C.white, 1.7, { opacity: 0.18 }), artLine(28.6, 32, 29.6, 40, ART_C.white, 1.7, { opacity: 0.18 }),
  ]],
  espresso: [ART_I.tRose, () => [
    artShadow(48, 81, 34),
    artRect(20, 73, 56, 8, 3, ART_I.tyre),
    artRect(22, 19, 52, 57, 5, ART_C.steel),
    artRect(19, 14, 58, 9, 3.5, ART_I.steelDark),
    artRect(27, 27, 42, 13, 3, ART_C.inkSoft),
    artCircle(34.5, 33.5, 2.6, ART_C.coral), artCircle(44, 33.5, 2.6, ART_C.paper), artCircle(53.5, 33.5, 2.6, ART_C.paper),
    artRect(39, 40, 18, 6.5, 1.5, ART_I.tyre),
    artStroke('M 40 49.6 L 24 54', ART_I.tyre, 4), artRect(39, 46.5, 18, 4.6, 1.5, ART_I.steelDark),
    artStroke('M 66 40 L 68.5 58', ART_I.steelDark, 2.4),
    artRect(26, 68, 44, 5.5, 2, ART_I.tyre),
    artPath('M 41.5 57 L 54.5 57 L 53 67 C 52.8 67.8 52 68 51.4 68 L 44.6 68 C 44 68 43.2 67.8 43 67 Z', ART_C.paper),
    artStroke('M 54.2 59.4 C 58.5 59 58.5 64.6 53.6 64.6', ART_C.paper, 1.8),
    artStroke('M 46 54.4 C 44.6 52.6 47.4 51.8 46 50', ART_C.white, 1.3, { opacity: 0.8 }),
    artLine(26, 23.6, 34, 23.6, ART_C.white, 1.6, { opacity: 0.45 }),
  ]],
  drone: [ART_I.tMist, () => [
    artShadow(48, 80, 26),
    artStroke('M 40 43 L 24 29 M 56 43 L 72 29 M 40 55 L 24 67 M 56 55 L 72 67', ART_I.steelDark, 4.4),
    ...[[24, 29], [72, 29], [24, 67], [72, 67]].flatMap(([x, y]) => [
      artEllipse(x, y, 14.5, 4.4, ART_C.ink, { opacity: 0.2, transform: `rotate(${x < 48 ? -8 : 8} ${x} ${y})` }),
      artCircle(x, y, 3.4, ART_I.tyre),
    ]),
    artRect(35, 39, 26, 20, 8, ART_C.paper),
    artRect(35, 39, 26, 8, 4, ART_C.steel),
    artCircle(48, 60, 6, ART_I.tyre), artCircle(48, 60, 3, ART_C.sky), artCircle(49, 59, 1, ART_C.white),
    artCircle(40, 43, 1.3, ART_C.leaf), artCircle(56, 43, 1.3, ART_C.coral),
  ]],
  ninja: [ART_I.tMint, () => [
    artShadow(48, 78, 40),
    artStroke('M 22 65 L 46 58', ART_C.inkSoft, 4.4), artStroke('M 74 65 L 67 42', ART_C.steel, 3.4),
    ...artWheel(22, 65, 12.5), ...artWheel(74, 65, 12.5),
    artStroke('M 29 59.6 L 47 65.6', ART_C.steel, 4.6), artCircle(28.6, 59.4, 2.6, ART_I.steelDark),
    artPath('M 9 32 L 36 40.4 L 47 44 C 49 37.6 56 34.6 63 36 L 70 32 L 81 38.6 L 85 45 L 80 50.4 L 44 51 L 23 44.6 Z', ART_C.leaf),
    artPath('M 26 37.4 C 33 38 41 40.4 47 44 L 45 49 L 29 44.6 Z', ART_I.tyre),
    artPath('M 46.6 45 C 49 38.6 56 35.8 62.6 37.2 L 64 47 L 47.6 50.4 Z', artMix(ART_C.leaf, ART_C.ink, 0.36)),
    artPath('M 51 50 L 79 50.4 L 72 55 L 66.6 65 L 50 67 L 46.6 60 Z', artMix(ART_C.leaf, ART_C.ink, 0.14)),
    artPath('M 54.6 55.4 L 67 53.4 L 63.6 60.4 L 53 62 Z', ART_I.tyre),
    artPath('M 65 35 C 66.6 29 70.6 26 75 26.6 L 78.4 37.4 Z', ART_C.mist),
    artPoly('81.4,40.6 84.6,45 80.6,46.8', ART_C.paper),
    artRect(8.4, 30.8, 5, 3, 1.2, ART_C.coral, { transform: 'rotate(17 11 32.4)' }),
    artLine(66, 41.6, 76, 41.2, ART_C.white, 1.6, { opacity: 0.4 }),
  ]],
  gown: [ART_I.tLilac, () => [
    artShadow(48, 85, 32),
    artStroke('M 49 6 C 44 3 44.6 9.6 48 11 L 30 20 L 66 20 L 48 11', ART_C.brass, 2),
    artLine(40.8, 26, 42.6, 19.6, ART_C.paper, 1.8), artLine(55.2, 26, 53.4, 19.6, ART_C.paper, 1.8),
    artPath('M 41.5 43 L 54.5 43 C 60 54 71 66 77 84 C 60 88 36 88 19 84 C 25 66 36 54 41.5 43 Z', ART_C.paper),
    artStroke('M 44.5 47 C 41 60 36 72 32.5 85.4', ART_C.lilac, 1.5), artStroke('M 48 47 L 48 86.6', ART_C.lilac, 1.5), artStroke('M 51.5 47 C 55 60 60 72 63.5 85.4', ART_C.lilac, 1.5),
    artPath('M 40 26.5 C 42.6 22.6 46 23.6 48 27 C 50 23.6 53.4 22.6 56 26.5 L 54.8 43 L 41.2 43 Z', ART_C.paper),
    artRect(40.4, 40.6, 15.2, 4.4, 1.6, ART_C.rose),
    artSpark(22, 30, 4.4, ART_C.paper), artSpark(74, 40, 3.4, ART_C.paper), artSpark(70, 24, 2.2, ART_C.paper),
  ]],
  teardrop: [ART_I.tMint, () => [
    artShadow(50, 76.5, 36),
    artStroke('M 20 62 L 7 62 M 10.5 62 L 10.5 74', ART_I.tyre, 3),
    artPath('M 18 64 L 18 47 C 18 31 31 23 46 23 C 63 23 78 40 84 64 Z', ART_C.paper),
    artPath('M 18 54 L 80.6 54 C 82 57 83 60.4 84 64 L 18 64 Z', ART_C.teal),
    artRect(18, 51, 61.6, 3, 0, ART_C.coral),
    artRect(34, 33, 16, 28, 6, artMix(ART_C.paper, ART_C.ink, 0.1)), artRect(36, 35, 12, 12, 4.4, ART_I.glass), artCircle(46.6, 51, 1.1, ART_I.steelDark),
    artRect(56, 35, 13, 9, 3, ART_I.glass), artLine(58.5, 38, 62, 38, ART_C.white, 1.3, { opacity: 0.4 }),
    artCircle(56, 66, 11.5, artMix(ART_C.teal, ART_C.ink, 0.35)),
    ...artWheel(56, 67, 8.6),
  ]],
  ae1: [ART_I.tRose, () => [
    artShadow(48, 75, 37),
    artPoly('36,31 40,21.5 56,21.5 60,31', ART_C.steel),
    artRect(18, 26, 11, 6, 1.6, ART_I.steelDark), artRect(66, 25, 10, 7, 1.6, ART_I.steelDark), artRect(21, 23.4, 5, 3, 1, ART_C.steel),
    artRect(12, 30, 72, 43, 5, ART_I.tyre),
    artPath('M 12 41 L 12 35 C 12 32 14 30 17 30 L 79 30 C 82 30 84 32 84 35 L 84 41 Z', ART_C.steel),
    artCircle(48, 54, 17.5, ART_I.tyre), artCircle(48, 54, 15, ART_C.steel), artCircle(48, 54, 12.6, ART_I.tyre),
    artCircle(48, 54, 8.2, ART_I.glass), artCircle(48, 54, 4.4, ART_I.navy), artCircle(51, 50.6, 1.8, ART_C.white, { opacity: 0.7 }),
    artCircle(21.5, 47, 2, ART_C.coral), artRect(69, 44, 9, 5, 1.2, ART_C.inkSoft),
    artLine(17, 35.5, 27, 35.5, ART_C.white, 1.5, { opacity: 0.55 }),
  ]],
  desk: [ART_I.tSand, () => [
    artShadow(48, 82, 38),
    artRect(44.6, 33, 6.8, 9, 0, ART_I.steelDark), artRect(40, 38.6, 16, 3, 1.5, ART_I.steelDark),
    artRect(30, 12, 36, 23, 3, ART_I.tyre), artRect(32.4, 14.4, 31.2, 18.2, 1.4, ART_C.sky), artPath('M 32.4 28 C 40 22 46 30 54 25 C 58 22.6 61 23.6 63.6 22 L 63.6 32.6 L 32.4 32.6 Z', ART_C.mist),
    artRect(18.6, 46, 6.8, 34, 0, ART_C.steel), artRect(70.6, 46, 6.8, 34, 0, ART_C.steel),
    artRect(19.8, 46, 4.4, 17, 0, ART_I.steelDark), artRect(71.8, 46, 4.4, 17, 0, ART_I.steelDark),
    artRect(12, 78.5, 20, 4.6, 2.3, ART_I.tyre), artRect(64, 78.5, 20, 4.6, 2.3, ART_I.tyre),
    artRect(8, 41, 80, 6, 2.4, ART_I.wood), artRect(8, 44.6, 80, 2.4, 1.2, ART_I.woodDark),
    artLine(48, 55.5, 48, 70.5, ART_C.coral, 2.6), artPoly('48,50.6 43,57.4 53,57.4', ART_C.coral), artPoly('48,75.4 43,68.6 53,68.6', ART_C.coral),
  ]],
  ebike: [ART_I.tSand, () => [
    artShadow(48, 81, 37),
    ...artSpokeWheel(24, 64, 13.5, 4), ...artSpokeWheel(72, 64, 13.5, 4),
    artStroke('M 9.5 60 C 12 49 22 46 31 49.5', ART_I.tyre, 2.2), artStroke('M 59 57 C 62 49 72 46.6 80 50.4', ART_I.tyre, 2.2),
    artStroke('M 24 64 L 40 46 M 40 46 L 47 64 L 24 64 M 37.6 38 L 47 64', ART_C.teal, 3.4),
    artStroke('M 47 64 C 55 60 60 52 63.5 41.5 M 63.5 41.5 L 72 64 M 62.2 34 L 63.5 41.5', ART_C.teal, 3.4),
    artG([artRect(47, 44.5, 19.5, 6.8, 2.4, ART_I.tyre), artCircle(62.6, 47.9, 1.2, ART_C.leaf)], { transform: 'rotate(-58 56.8 47.9)' }),
    artStroke('M 14 45.6 L 33 45.6 M 17 46 L 24 64', ART_I.tyre, 2.4),
    artRect(29.6, 34.6, 14.4, 4.4, 2.2, ART_I.leather),
    artStroke('M 55.5 32.4 L 63.4 34.2 L 67.4 31', ART_I.tyre, 2.8),
    artCircle(47, 64, 4.4, ART_C.steel), artLine(47, 64, 51.6, 70.6, ART_I.tyre, 2.2), artLine(49, 71, 55, 71, ART_I.tyre, 2.6),
    artCircle(76, 22, 9, ART_C.coral), artPoly('77.6,15 71.6,23.4 75.4,23.4 73.8,29.4 80.4,20.6 76.4,20.6', ART_C.paper),
  ]],
  switch: [ART_I.tLilac, () => [
    artShadow(48, 72, 38),
    artRect(8, 29, 30, 38, 9, ART_C.sky), artRect(58, 29, 30, 38, 9, ART_C.coral),
    artRect(24, 29, 48, 38, 2, ART_I.tyre),
    artRect(27, 32, 42, 32, 1.6, ART_I.glass),
    artPath('M 27 56 C 36 48 42 58 51 52 C 58 47.6 63 50 69 46 L 69 62.4 C 69 63.4 68.4 64 67.4 64 L 28.6 64 C 27.6 64 27 63.4 27 62.4 Z', ART_C.teal),
    artCircle(58, 41, 4.2, ART_C.rose),
    artCircle(16, 40, 4, ART_I.tyre), artCircle(80, 55, 4, ART_I.tyre),
    artCircle(16, 51.4, 1.4, ART_I.tyre), artCircle(16, 58.6, 1.4, ART_I.tyre), artCircle(12.4, 55, 1.4, ART_I.tyre), artCircle(19.6, 55, 1.4, ART_I.tyre),
    artCircle(80, 36.4, 1.4, ART_I.tyre), artCircle(80, 43.6, 1.4, ART_I.tyre), artCircle(76.4, 40, 1.4, ART_I.tyre), artCircle(83.6, 40, 1.4, ART_I.tyre),
  ]],
  pinball: [ART_I.tMist, () => [
    artShadow(48, 88, 30),
    artStroke('M 22 72 L 19.5 88 M 74 72 L 76.5 88', ART_I.steelDark, 3.4),
    artRect(27, 6, 42, 28, 4, ART_C.plum),
    artRect(30.4, 9.4, 35.2, 21.2, 2, ART_I.glass),
    artSpark(48, 20, 8.4, ART_C.coral), artCircle(36, 14, 1.3, ART_C.mint), artCircle(60, 14, 1.3, ART_C.mint), artCircle(36, 26, 1.3, ART_C.mint), artCircle(60, 26, 1.3, ART_C.mint),
    artPoly('26,34 70,34 78,70 18,70', ART_C.plum),
    artPoly('29.4,37.4 66.6,37.4 73,66.6 23,66.6', ART_C.teal),
    artStroke('M 64.6 61 L 62.6 44 C 62 40 56 39.6 55 43.6', ART_C.mint, 1.6),
    artCircle(37.6, 45.4, 3.6, ART_C.coral), artCircle(46.6, 43, 3.6, ART_C.paper), artCircle(42.6, 52.6, 3.6, ART_C.coral),
    artCircle(46.6, 43, 1.4, ART_C.coral),
    artLine(36, 60.4, 43.6, 63.4, ART_C.paper, 2.8), artLine(57, 60.4, 49.4, 63.4, ART_C.paper, 2.8),
    artCircle(67.4, 61.6, 2, ART_C.steel),
    artRect(17, 69, 62, 8.6, 2, artMix(ART_C.plum, ART_C.ink, 0.3)), artCircle(27, 73.4, 2, ART_C.coral), artRect(42, 71.4, 12, 4, 1.4, ART_I.glass),
  ]],
  telescope: [ART_I.tLilac, () => [
    artShadow(48, 87, 30),
    artStroke('M 48 62 L 28 86 M 48 62 L 48 87.4 M 48 62 L 68 86', ART_I.steelDark, 3.2),
    artRect(40, 56, 16, 9, 3, ART_I.tyre),
    artPath('M 42 58 L 42 40 C 42 36 45 34 48 34 C 51 34 54 36 54 40 L 54 58 Z', ART_I.tyre),
    artG([
      artRect(20, 26, 50, 22, 4, ART_C.coral),
      artRect(20, 26, 50, 7, 3, ART_C.white, { opacity: 0.2 }),
      artRect(66, 23.6, 9, 26.8, 2.4, ART_I.tyre),
      artRect(14, 31, 8, 12, 2, ART_I.tyre), artRect(9, 34.6, 6, 4.8, 1.4, ART_I.steelDark),
      artRect(30, 20, 14, 4.6, 1.6, ART_I.tyre),
    ], { transform: 'rotate(-32 46 38)' }),
    artCircle(48, 42, 3.2, ART_C.steel),
    artSpark(17, 18, 4.6, ART_C.paper), artSpark(29, 9, 2.6, ART_C.paper), artSpark(83, 30, 3.2, ART_C.paper),
  ]],
};

function artParcel() {
  return [
    artShadow(48, 79, 34),
    artRect(17, 34, 62, 44, 4, ART_I.wood),
    artPath('M 17 44 L 17 38 C 17 35.6 18.6 34 21 34 L 75 34 C 77.4 34 79 35.6 79 38 L 79 44 Z', artMix(ART_I.wood, ART_C.white, 0.2)),
    artRect(43, 34, 10, 44, 0, ART_C.paper, { opacity: 0.75 }),
    artStroke('M 48 34 C 40 22 32 26 38 31 C 41 33.4 45 34 48 34 C 51 34 55 33.4 58 31 C 64 26 56 22 48 34 Z', ART_C.coral, 2.6),
    artRect(57, 58, 16, 12, 1.6, ART_C.paper), artLine(60, 62, 70, 62, ART_I.steelDark, 1.4), artLine(60, 66, 67, 66, ART_I.steelDark, 1.4),
  ];
}

/** The item on a soft round tile (96 x 96). Unknown ids get a parcel. */
export function artItem(scenarioId) {
  const known = typeof scenarioId === 'string' && Object.prototype.hasOwnProperty.call(ART_ITEMS, scenarioId);
  const [tint, draw] = known ? ART_ITEMS[scenarioId] : [ART_I.tSand, artParcel];
  return artSvg(96, 96, `art art-item art-item-${known ? scenarioId : 'parcel'}`, known ? `Item: ${scenarioId}` : 'Item', [
    artCircle(48, 48, 46, tint, { class: 'art-item-disc' }),
    artG(draw(), { class: 'art-item-body' }),
  ]);
}

// ------------------------------------------------------ scene, mark, stamps --

/**
 * The stall behind a neighbour (200 x 150). Put the portrait in front of it,
 * bottom-centred at 80% of the scene's height, so both share one unit size.
 * The valance is g.art-awning so CSS can sway it.
 */
export function artScene(look, opts = {}) {
  const L = artCleanLook(look);
  let awning = artHex(opts && opts.awning, L.topColor);
  if (artLum(awning) > 0.8) awning = artMix(awning, ART_C.slate, 0.4);
  const awningDark = artMix(awning, ART_C.ink, 0.25);
  const wall = artMix(awning, '#e6f0f4', 0.8);
  const wallDark = artMix(awning, '#d3e2e8', 0.66);
  const accent = artAccent(awning);
  const stripe = 188 / 9;
  const scallops = [];
  const stripes = [];
  for (let i = 0; i < 9; i++) {
    scallops.push(artCircle(artNum(6 + stripe * (i + 0.5)), 26, artNum(stripe / 2), i % 2 ? ART_C.cream : awning));
    if (i % 2) stripes.push(artRect(artNum(6 + stripe * i), 5, artNum(stripe), 22, 0, ART_C.cream));
  }
  const bricks = [[22, 52], [34, 58], [160, 46], [172, 52], [20, 112], [166, 118], [178, 124], [30, 128]].map(([x, y]) => artRect(x, y, 13, 5, 1.5, wallDark));
  const shelf = (x, y) => [artRect(x, y, 36, 3.4, 1.2, ART_I.wood), artRect(x + 3, y + 3.4, 2.4, 5, 0, ART_I.woodDark), artRect(x + 30.6, y + 3.4, 2.4, 5, 0, ART_I.woodDark)];
  const things = [
      ...shelf(17, 96),
      artPath('M 23 84 L 33 84 L 31.6 96 L 24.4 96 Z', ART_C.brick), artEllipse(24.6, 78, 3, 6, ART_C.leaf, { transform: 'rotate(-24 24.6 78)' }), artEllipse(31.4, 78, 3, 6, ART_C.leaf, { transform: 'rotate(24 31.4 78)' }), artEllipse(28, 75.4, 3, 6.6, artMix(ART_C.leaf, ART_C.ink, 0.2)),
      artRect(38, 83, 9, 13, 2.4, ART_C.mist), artRect(39, 80.6, 7, 3.2, 1, accent),
      ...shelf(17, 126),
      artRect(21, 119, 16, 3.5, 1, accent), artRect(22.5, 115.5, 14, 3.5, 1, ART_C.cream), artRect(21.6, 112, 13, 3.5, 1, awningDark),
      artCircle(44, 120.6, 5.4, ART_C.rose),
      ...shelf(147, 96),
      artRect(150, 84, 14, 12, 1.6, ART_I.wood), artRect(155.6, 84, 2.8, 12, 0, ART_C.cream, { opacity: 0.7 }),
      artRect(170, 78, 5, 18, 2, ART_C.teal), artRect(171, 74.6, 3, 4.4, 1, ART_C.teal), artRect(176.6, 82, 5, 14, 2, ART_C.coral), artRect(177.6, 78.6, 3, 4.4, 1, ART_C.coral),
      ...shelf(147, 126),
      artRect(151, 112, 12, 14, 2, ART_C.lilac), artRect(166, 116, 15, 10, 1.6, ART_C.sand), artCircle(173.5, 121, 2.2, accent),
  ];
  const props = artHash(JSON.stringify(L)) % 2 ? artFlip(things, 200) : artG(things);
  return artSvg(200, 150, 'art art-scene', 'Market stall', [
    artRect(0, 0, 200, 150, 12, wall),
    ...bricks,
    artRect(11, 26, 4, 124, 0, ART_I.woodDark), artRect(185, 26, 4, 124, 0, ART_I.woodDark),
    // shelves: a plant, a jar and books on one side; a box and bottles on the other
    props,
    // string lights
    artStroke('M 15 42 Q 100 60 185 42', ART_C.inkSoft, 1.1),
    ...[[32, 47.6, ART_C.coral], [52, 51, ART_C.paper], [148, 51, ART_C.paper], [168, 47.6, ART_C.mint]].map(([x, y, c]) => artCircle(x, y, 2.8, c)),
    artG(scallops, { class: 'art-awning' }),
    artRect(6, 5, 188, 22, 5, awning),
    ...stripes,
    artRect(6, 23, 188, 4, 0, ART_C.ink, { opacity: 0.12 }),
  ]);
}

/** The Haggle mark (64 x 64): a speech bubble whose H has a falling crossbar. */
export function artLogo() {
  return artSvg(64, 64, 'art art-logo', 'Haggle', [
    artRect(0, 0, 64, 64, 15, ART_C.teal),
    artPath('M 19 43 L 15.6 56 L 30 45 Z', ART_C.cream),
    artRect(9, 11, 46, 35, 11, ART_C.cream),
    artRect(19.4, 18, 6.6, 21, 2, ART_C.ink), artRect(38, 18, 6.6, 21, 2, ART_C.ink),
    artPath('M 24 22.6 L 40 28.6 L 40 34.4 L 24 28.4 Z', ART_C.coral),
  ]);
}

const ART_GLYPHS = {
  W: 'M 0 0 L 2.5 14 L 5 5 L 7.5 14 L 10 0',
  K: 'M 1 0 L 1 14 M 9.4 0 L 1 8 M 4 5.4 L 9.4 14',
  P: 'M 1 14 L 1 0 L 6 0 Q 9.6 0 9.6 3.8 Q 9.6 7.6 6 7.6 L 1 7.6',
  C: 'M 9.4 2.4 Q 8 0 5 0 Q 0 0 0 7 Q 0 14 5 14 Q 8 14 9.4 11.6',
  U: 'M 1 0 L 1 9.6 Q 1 14 5 14 Q 9 14 9 9.6 L 9 0',
  S: 'M 9 2.6 Q 7.6 0 5 0 Q 0.6 0 0.6 3.6 Q 0.6 6.4 5 7 Q 9.6 7.6 9.6 10.6 Q 9.6 14 5 14 Q 2 14 0.6 11.4',
  O: 'M 5 0 Q 0 0 0 7 Q 0 14 5 14 Q 10 14 10 7 Q 10 0 5 0 Z',
  L: 'M 1 0 L 1 14 L 9.4 14',
  D: 'M 0.6 0 L 0.6 14 L 4 14 Q 10 14 10 7 Q 10 0 4 0 Z',
  N: 'M 0.6 14 L 0.6 0 L 9.4 14 L 9.4 0',
  E: 'M 9 0 L 0.6 0 L 0.6 14 L 9 14 M 0.6 7 L 7 7',
  A: 'M 0 14 L 5 0 L 10 14 M 2 9.4 L 8 9.4',
};

/** Letters as strokes (there is no text in this art), centred on x = 80. */
function artWord(word, y, scale, gap, colour, weight) {
  const chars = word.split('');
  const total = chars.reduce((w, ch) => w + (ch === ' ' ? 5 : 10) * scale + gap, -gap);
  let x = 80 - total / 2;
  const out = [];
  for (const ch of chars) {
    if (ART_GLYPHS[ch]) out.push(artStroke(ART_GLYPHS[ch], colour, artNum(weight / scale), { transform: `translate(${artNum(x)} ${y}) scale(${scale})` }));
    x += (ch === ' ' ? 5 : 10) * scale + gap;
  }
  return out;
}

/** A rubber stamp (160 x 100): 'deal' reads SOLD, 'packed' PACKED UP, anything else WALKED (H9). */
export function artStamp(kind) {
  const deal = kind === 'deal';
  const packed = kind === 'packed';
  const c = deal ? ART_C.coral : ART_C.slate;
  const rules = [artLine(30, 70.4, 130, 70.4, c, 1.8), artLine(30, 29.6, 130, 29.6, c, 1.8)];
  const inner = deal
    ? artWord('SOLD', 34.6, 2.2, 7, c, 6.2)
    : packed
      ? [...artWord('PACKED UP', 42.3, 1.1, 2.5, c, 4.2), ...rules]
      : [...artWord('WALKED', 38.8, 1.6, 4, c, 5), ...rules];
  const name = deal ? 'deal' : packed ? 'packed' : 'walk';
  return artSvg(160, 100, `art art-stamp art-stamp-${name}`, deal ? 'Sold' : packed ? 'Packed up' : 'Walked', [
    artG([
      artRect(9, 14, 142, 72, 13, 'none', { stroke: c, 'stroke-width': 5 }),
      artRect(15.6, 20.6, 128.8, 58.8, 8, 'none', { stroke: c, 'stroke-width': 1.6 }),
      ...inner,
    ], { transform: `rotate(${deal ? -7 : 6} 80 50)`, opacity: 0.94 }),
  ]);
}

// ------------------------------------------------------------- serialisers --

const ART_TAGS = ['svg', 'g', 'rect', 'circle', 'ellipse', 'polygon', 'path', 'line', 'title'];
const ART_NS = 'http://www.w3.org/2000/svg';

function artEscape(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** SVG markup for a shape tree. Safe to use as an <img> data URL or on a canvas. */
export function artToString(tree) {
  if (!tree || !ART_TAGS.includes(tree.tag)) return '';
  let out = '<' + tree.tag;
  if (tree.tag === 'svg') out += ` xmlns="${ART_NS}"`;
  for (const [k, v] of Object.entries(tree.attrs || {})) {
    if (v === undefined || v === null || v === '') continue;
    out += ` ${k}="${artEscape(v)}"`;
  }
  if (tree.tag === 'title') return out + '>' + artEscape(tree.text || '') + '</title>';
  const kids = (tree.children || []).map(artToString).join('');
  return kids ? out + '>' + kids + '</' + tree.tag + '>' : out + '/>';
}

/** A live SVG element for a shape tree. Attributes only, never inline style. */
export function artToElement(tree, doc = document) {
  if (!tree || !ART_TAGS.includes(tree.tag)) return null;
  const el = doc.createElementNS(ART_NS, tree.tag);
  for (const [k, v] of Object.entries(tree.attrs || {})) {
    if (v === undefined || v === null || v === '') continue;
    el.setAttribute(k, String(v));
  }
  if (tree.tag === 'title') el.textContent = tree.text || '';
  for (const child of tree.children || []) {
    const node = artToElement(child, doc);
    if (node) el.appendChild(node);
  }
  return el;
}
