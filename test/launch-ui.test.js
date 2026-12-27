// Launch-ready pass: phone layout, touch, accessibility and first-run words,
// read straight from the page's markup, styles and script. The behaviour that
// goes with these is in demo-smoke.test.js; sizes on a real phone screen were
// measured in a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync('public/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const page = fs.readFileSync('public/index.html', 'utf8');
const app = fs.readFileSync('public/app.js', 'utf8');

// The body of the first `@media <query> { ... }` block.
function media(query) {
  const at = css.indexOf(`@media ${query} {`);
  assert.ok(at >= 0, `no @media ${query} block`);
  let depth = 0;
  for (let i = css.indexOf('{', at); i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}') { depth -= 1; if (depth === 0) return css.slice(css.indexOf('{', at) + 1, i); }
  }
  return assert.fail('unclosed @media block');
}

test('dark mode on the device paints night from the first frame, before any script runs', () => {
  const block = media('(prefers-color-scheme: dark)');
  const auto = block.match(/:root:not\(\[data-theme="day"\]\) \{([^}]*)\}/);
  assert.ok(auto, 'night tokens for a device in dark mode, unless daylight was chosen');
  const night = css.match(/:root\[data-theme="night"\] \{([^}]*)\}/)[1];
  const list = (s) => s.split(';').map((d) => d.trim()).filter(Boolean).sort();
  assert.deepEqual(list(auto[1]), list(night), 'the same tokens as the night theme');
  assert.match(app, /setAttribute\('data-theme', theme\.night \? 'night' : 'day'\)/, 'a choice of daylight is written down, so it wins over the device');
  assert.match(page, /<meta name="theme-color" content="#17122e" media="\(prefers-color-scheme: dark\)">\s*<meta name="theme-color" content="#e4f1ef">/);
});

test('the keyboard pushes the page up instead of covering the message box', () => {
  assert.match(page, /<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">/);
});

test('buttons answer a press, and hover styles are kept to devices that hover', () => {
  assert.match(css, /button:active:not\(:disabled\) \{ transform: scale\(0\.97\); \}/);
  assert.match(css, /button \{[^}]*touch-action: manipulation;[^}]*\}/);
  assert.match(css, /-webkit-tap-highlight-color: transparent/);
  const hover = media('(hover: hover) and (pointer: fine)');
  assert.match(hover, /\.primary:hover:not\(:disabled\)/);
  const outside = css.replace(hover, '');
  assert.doesNotMatch(outside, /:hover/, 'no hover rule left outside the hover block (a tap would leave it stuck on)');
});

test('on a short screen (a phone on its side, or the page zoomed far in) nothing sticks over the conversation', () => {
  // min-width 480: a phone held upright with its keyboard open is short too, and there the bars must stay put.
  const short = media('(max-height: 520px) and (min-width: 480px), (max-width: 340px) and (max-height: 500px)');
  assert.match(short, /\.dock \{ position: static; \}/);
  assert.match(short, /\.stage \{ position: relative; \}/, 'nor does the stall');
  assert.match(css, /\.help-card \{[^}]*max-height: calc\(100dvh - 32px\);[^}]*overflow-y: auto;/);
  assert.match(css, /\.more-menu \{[^}]*max-height: calc\(100dvh - 80px\);[^}]*overflow-y: auto;/);
});

test('on a phone the price stays in view, and nothing pushes the page sideways', () => {
  assert.match(css, /\.stage \{ position: sticky; top: 0;/, 'the stall and its price tag are pinned');
  assert.match(css, /@media \(max-width: 420px\) \{[^@]*\.item-more \{ flex-wrap: nowrap; overflow-x: auto;/, 'the mood and the details share one row that slides');
  assert.match(css, /\.openers \{[^}]*overflow-x: auto;/, 'the three ways to start share one row');
  assert.match(css, /\.tag\[data-long\] \.ask \{ font-size: 34px; \}/, 'a long price is set smaller, so the tag stays on the stage');
  assert.match(css, /body \{[^}]*overflow-x: clip;/);
});

test('the page keeps clear of the notch and the rounded corners', () => {
  assert.match(css, /\.top \{[^}]*padding-left: max\(16px, env\(safe-area-inset-left\)\);[^}]*padding-right: max\(16px, env\(safe-area-inset-right\)\);/);
  assert.match(css, /\.wrap \{[^}]*padding-left: max\(16px, env\(safe-area-inset-left\)\);/);
});

test('your own row and name are readable in every theme, and nothing is dimmed below contrast', () => {
  assert.match(css, /tr\.you td \{ color: var\(--plum-text\);/);
  assert.match(css, /\.line\.you \.who \{ color: var\(--plum-text\); \}/);
  assert.doesNotMatch(css, /\.ach-list li\.locked \{[^}]*opacity/);
  assert.doesNotMatch(css, /\.tier-pill\.none \{[^}]*opacity/);
  assert.match(css, /::placeholder \{ color: var\(--muted\); opacity: 1; \}/);
  assert.match(css, /\.inline-form input \{[^}]*border: 1px solid var\(--field-line\);/);
  assert.match(css, /\.code-form input \{[^}]*border: 1px solid var\(--field-line\);/);
  assert.match(css, /:root\[data-contrast="high"\] \{[^}]*color-scheme: dark;/);
});

test('the league picker is a group of toggle buttons, and leaving a league says what a second press does', () => {
  assert.match(page, /<div id="boardPick" class="picker" role="group" aria-label="Which league" hidden>/);
  assert.match(app, /'aria-pressed': String\(o\.code === board\)/);
  assert.doesNotMatch(app, /role: 'radio'/);
  assert.match(css, /\.picker button\[aria-pressed="true"\]/);
  assert.match(app, /\$\('leagueNote'\)\.textContent = 'Press again to leave this league\.'/);
});

test('first-run words: the goal on the first screen, a prompt in the box, and the whole game in How to play', () => {
  assert.match(page, /<h2 id="goal" class="goal">Talk the price down\.<\/h2>\s*<p class="goal-sub">Five messages\. Lower price, higher score\.<\/p>/);
  assert.match(page, /<p id="rulesLine" class="rules-line">5 messages left<\/p>/);
  assert.match(page, /placeholder="Why should the price drop\?"/);
  assert.match(page, /aria-describedby="rulesLine count"/);
  const help = page.slice(page.indexOf('<ul class="help-list">'), page.indexOf('</ul>', page.indexOf('<ul class="help-list">')));
  for (const word of [/five messages/i, /look closer/i, /patience|♥/i, /Take it/, /Walk away/i, /score/i, /midnight Eastern/]) assert.match(help, word);
  assert.ok((help.match(/<li>/g) || []).length <= 6, 'six points at most');
  assert.doesNotMatch(help, /—/);
  assert.match(css, /\.chip\.mood::after \{ content: " ▾"; content: " ▾" \/ ""; \}/, 'the mood chip shows it opens, and the mark is not read aloud');
  assert.match(page, /<h2 class="h2" id="recName" tabindex="-1">Your record<\/h2>/, 'a heading before the record loads');
  assert.match(page, /id="codeInput"[^>]*enterkeyhint="go"/);
});

test('the result says when the next item comes without opening the breakdown', () => {
  const first = page.slice(page.indexOf('<section id="result"'), page.indexOf('<details id="breakdown"'));
  assert.match(first, /id="nextLine"/);
  assert.match(first, /id="countdown"/);
  assert.ok(first.indexOf('id="nextLine"') > first.indexOf('id="share"'), 'after Share, which stays the main thing to do');
});

test('the newest reply is scrolled above the pinned dock, never to the message box inside it', () => {
  // The dock is sticky, so scrolling to anything in it moves nothing and hid the seller's answer (2026-12-22).
  assert.match(app, /function showLatest\([^)]*\) \{[^]*?lastElementChild[^]*?querySelector\('\.dock'\)[^]*?window\.scrollBy/);
  assert.match(app, /else if \(!fresh\) showLatest\(\);/);
  assert.doesNotMatch(app, /\$\('msg'\)\.scrollIntoView|: \$\('msg'\);/);
  assert.match(css, /\.msg\.older \{ position: absolute; width: 1px; height: 1px;/, 'folded messages leave the screen but stay readable to a screen reader');
});

test('the line under the box counts the messages left', () => {
  assert.match(app, /messagesLeft === 1 \? 'message' : 'messages'\} left`/);
});

test('a tap on Send keeps the focus in the box, so the page does not move away from the finger', () => {
  assert.match(app, /querySelector\('\.dock'\)\?\.addEventListener\?\.\('mousedown', \(e\) => \{ if \(e\.target !== \$\('msg'\)\) e\.preventDefault\(\); \}\);/);
});
