// H15: the result's first view fits one 360x640 phone screen. The real
// measurement runs in a browser on the PC; this guards the rules it relies on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync('public/styles.css', 'utf8');
const app = fs.readFileSync('public/app.js', 'utf8');

test('H15: on a short phone the headline, the bar, the score and Share fit the first screen', () => {
  const at = css.indexOf('@media (max-width: 420px) and (max-height: 700px)');
  assert.ok(at >= 0, 'a short phone has its own block in styles.css');
  assert.match(css.slice(at), /\.result-title \{ font-size: 30px; \}/);
  assert.match(css, /\.gap-track \{[^}]*height: 22px;/);
  assert.match(app, /window\.scrollTo\(/, 'the result opens at the top');
  assert.match(css, /\.share-opt label \{ min-height: 44px;/, 'the opt-in keeps its 44 px tap target');
});
