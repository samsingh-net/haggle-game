// H12: type and colour that put the price first. A style audit read straight
// from the CSS: the colour rule, no leftovers from the old palette, contrast
// computed from the tokens in every theme, the display font, and type sizes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync('public/styles.css', 'utf8');
const page = fs.readFileSync('public/index.html', 'utf8');
const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');

// The custom properties in one token block, e.g. ':root' or ':root[data-theme="night"]'.
function tokens(selector) {
  const at = noComments.indexOf(`${selector} {`);
  assert.ok(at >= 0, `no ${selector} block`);
  const body = noComments.slice(at, noComments.indexOf('}', at));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}
const THEMES = {
  daylight: tokens(':root'),
  night: { ...tokens(':root'), ...tokens(':root[data-theme="night"]') },
  'high contrast': { ...tokens(':root'), ...tokens(':root[data-contrast="high"]') },
};

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('one colour rule: coral is the price, plum is you, teal is what you won', () => {
  for (const sel of ['take', 'tag-paper']) assert.match(noComments, new RegExp(`\\.${sel} \\{[^}]*background: var\\(--coral\\); color: var\\(--coral-ink\\);`), `.${sel}`);
  assert.match(noComments, /\.price-tag \{[^}]*color: var\(--coral-text\)/, 'the drop in the reply');
  assert.match(noComments, /\.primary \{ background: var\(--plum\); color: var\(--plum-ink\); \}/, 'what you send');
  assert.match(noComments, /\.msg\.player \{[^}]*background: var\(--plum\)/);
  assert.match(noComments, /\.token\.unused::before \{[^}]*background: var\(--plum\)/, 'the messages you have left');
  assert.match(noComments, /\.gap-won \{[^}]*background: var\(--teal\)/, 'the part of the discount you won');
  assert.match(noComments, /\.progress-fill \{[^}]*background: var\(--teal\)/);
  // The only coral buttons are the ones that take the price.
  const take = [...page.matchAll(/id="([^"]+)"[^>]*class="take"/g)].map((m) => m[1]);
  assert.deepEqual(take, ['accept', 'confirmYes']);
});

test('H12: no old palette values and no stray colours: every colour is a token', () => {
  const OLD = ['rgba(52, 211, 153', 'rgba(250, 204, 21', '#fde68a', 'rgba(20, 184, 166', 'rgba(248, 113, 113', 'rgba(96, 165, 250', '#e6d9f5', 'var(--accent', 'var(--player', 'var(--danger', 'var(--good', '--accent:', '--player:', '--danger:', '--good:'];
  for (const old of OLD) assert.ok(!css.includes(old), `old palette value left: ${old}`);
  // Outside the token blocks, rules name colours only through var(--...).
  const rules = noComments.replace(/:root(\[[^\]]+\]|:not\(\[data-theme="day"\]\))? \{[^}]*\}/g, '');
  const stray = rules.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g);
  assert.equal(stray, null, `colours outside the tokens: ${stray}`);
  // Every token a rule uses is defined.
  const defined = new Set(Object.keys(THEMES.daylight));
  for (const [, name] of noComments.matchAll(/var\(--([\w-]+)\)/g)) assert.ok(defined.has(name), `--${name} is used but never set`);
});

test('H12: text keeps at least 4.5:1 contrast in daylight, night and high contrast (computed from the tokens)', () => {
  const PAIRS = [
    ['text', 'bg'], ['text', 'panel'], ['text', 'panel-2'],
    ['muted', 'bg'], ['muted', 'panel'], ['muted', 'panel-2'],
    ['coral-ink', 'coral'], ['paper-ink', 'paper'], ['teal-ink', 'teal'], ['plum-ink', 'plum'],
    ['coral-text', 'bg'], ['coral-text', 'panel'], ['coral-text', 'panel-2'], ['coral-text', 'coral-soft'],
    ['teal', 'bg'], ['teal', 'panel'], ['teal', 'panel-2'], ['text', 'teal-soft'],
    // Plum as text (your row on a board, your name in the journal): --plum itself is a fill.
    ['plum-text', 'bg'], ['plum-text', 'panel'], ['plum-text', 'panel-2'],
  ];
  for (const [name, t] of Object.entries(THEMES)) {
    for (const [fg, bg] of PAIRS) {
      const ratio = contrast(t[fg], t[bg]);
      assert.ok(ratio >= 4.5, `${name}: --${fg} on --${bg} is ${ratio.toFixed(2)}:1`);
    }
  }
  // The edge of a box you type in has to show against the page: 3:1 (WCAG 1.4.11).
  for (const [name, t] of Object.entries(THEMES)) {
    for (const bg of ['bg', 'panel']) {
      const ratio = contrast(t['field-line'], t[bg]);
      assert.ok(ratio >= 3, `${name}: --field-line on --${bg} is ${ratio.toFixed(2)}:1`);
    }
  }
  assert.equal(THEMES.daylight.bg, '#e4f1ef', 'mint daylight is the default');
  assert.match(page, /<meta name="theme-color" content="#e4f1ef">/);
});

test('the display font is small, served by the game itself, and the content policy is unchanged', () => {
  const font = fs.readFileSync('public/fonts/baloo-2-800.woff2');
  assert.ok(font.length < 20 * 1024, `${font.length} bytes`);
  assert.equal(font.toString('latin1', 0, 4), 'wOF2');
  assert.match(fs.readFileSync('public/fonts/LICENSE-baloo-2.txt', 'utf8'), /Open Font License/i);
  const faces = noComments.match(/@font-face \{[^}]*\}/g);
  assert.equal(faces.length, 1, 'one display face, and the system face for the rest');
  assert.match(faces[0], /src: url\("\/fonts\/baloo-2-800\.woff2"\) format\("woff2"\)/, 'same origin');
  assert.match(faces[0], /font-display: swap/);
  assert.match(page, /<link rel="preload" href="\/fonts\/baloo-2-800\.woff2" as="font" type="font\/woff2" crossorigin>/);
  const server = fs.readFileSync('src/server.js', 'utf8');
  assert.match(server, /'\/fonts\/baloo-2-800\.woff2': \['fonts\/baloo-2-800\.woff2', 'font\/woff2'\]/);
  assert.match(server, /'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self';/);
  assert.doesNotMatch(server, /font-src/);
});

test('the price is 40 px or more on a phone, seller text 17 px, the message box 16 px', () => {
  assert.match(noComments, /\.ask \{ font: 800 46px\/1 var\(--display\);/);
  const short = noComments.slice(noComments.indexOf('@media (max-width: 420px) and (max-height: 700px)'));
  assert.match(short.slice(0, short.indexOf('}\n}') + 3), /\.ask \{ font-size: 40px; \}/);
  assert.match(noComments, /\.msg\.seller \{[^}]*font-size: 17px;/);
  assert.match(noComments, /\.composer textarea \{[^}]*font-size: 16px;/);
});

test('H12: three or fewer kinds of element under 14 px on the play screen', () => {
  // The play screen: the header, the listing and the game, as marked up, plus
  // what app.js builds inside the chat and the tokens.
  const play = page.slice(page.indexOf('<header'), page.indexOf('<section id="result"'));
  // Each element's set of classes, from the markup and from what app.js builds in the game.
  const elements = [...play.matchAll(/class="([^"]+)"/g)].map((m) => m[1].split(/\s+/));
  elements.push(['msg', 'seller'], ['msg', 'player'], ['who'], ['price-tag'], ['token', 'unused'], ['detail'], ['detail-use']);
  const present = (compound) => {
    const names = [...compound.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
    return names.length > 0 && elements.some((cls) => names.every((n) => cls.includes(n)));
  };
  const small = new Set();
  const outside = noComments.replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*[^{}]*\}/g, '');
  for (const [, sel, body] of outside.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const size = body.match(/font-size:\s*(\d+)px/) || body.match(/font:\s*\d+\s+(\d+)px/);
    if (!size || Number(size[1]) >= 14) continue;
    for (const one of sel.split(',')) {
      // Every part of the selector has to match something on the play screen.
      if (one.trim().split(/\s+/).every(present)) small.add(one.trim());
    }
  }
  assert.ok(small.size >= 1, "the audit finds something");
  assert.ok(small.size <= 3, `under 14 px on the play screen: ${[...small].join(', ')}`);
});

// The UI and UX pass after H1-H13: what can be checked from the files alone.
test('UI pass: every tap target is at least 44 px', () => {
  assert.match(noComments, /\nbutton \{ min-height: 44px; \}/, 'every button');
  assert.match(noComments, /\.icon \{ min-width: 44px;/, 'the square icon buttons are wide enough too');
  for (const m of noComments.matchAll(/([^{}\n]+)\{([^}]*)\}/g)) {
    const h = m[2].match(/min-height:\s*(\d+)px/);
    if (h && Number(h[1]) < 44) assert.equal(m[1].trim(), '.bar', `${m[1].trim()} is a tap target under 44 px`);
  }
});

test('UI pass: every animation stops under reduced motion', () => {
  assert.match(noComments, /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ animation: none !important; transition: none !important; \}/);
  const artCss = fs.readFileSync('public/art.css', 'utf8');
  const used = [...artCss.matchAll(/\.([\w-]+) \{ animation: /g)].map((m) => m[1]);
  const still = artCss.slice(artCss.indexOf('@media (prefers-reduced-motion: reduce)'));
  for (const name of used) assert.ok(still.includes(`.${name}`), `.${name} still moves under reduced motion`);
  const app = fs.readFileSync('public/app.js', 'utf8');
  assert.match(app, /function confetti\(\) \{\n  if \(reducedMotion\) return;/);
  assert.match(app, /\n  if \(reducedMotion\) return;\n  if \(!dropped\) \{/, 'the count-down and shake');
  assert.match(app, /behavior: reducedMotion \? 'auto' : 'smooth'/);
});
