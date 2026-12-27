// The page at /models. It draws /models.json, which exists only after a
// finished run with real models (bench/run.js, --publish).
const pct = (x) => `${Math.round(x * 100)}%`;
const range = (r) => `${Math.round(r.low * 100)} to ${Math.round(r.high * 100)}%`;
const usd = (x) => `$${x.toFixed(x > 0 && x < 0.1 ? 4 : 2)}`;

/** What the page says about a run. Only a run marked live is shown without the made-up banner. */
export function describe(run) {
  const first = run.models.filter((m) => m.place === 1).map((m) => m.name);
  const tied = first.length > 2 && first.length === run.models.length ? `all ${first.length} tie` : first.length > 2 ? `${first.length} models tie` : first.length > 1 ? `${first.join(' and ')} tie` : '';
  // In the headline too, so a picture of it alone can't pass for a win over every AI.
  const among = run.round === 'claude' ? `Of ${run.models.length} Claude models, ` : '';
  const games = run.models.reduce((n, m) => n + m.games, 0);
  return {
    madeUp: run.kind !== 'live',
    tag: tied ? 'Tie' : pct(run.models[0].given.value),
    headline: among + (tied ? `${among ? tied : tied.replace(/^all/, 'All')} for talked down furthest.` : `${first[0]} got talked down furthest.`),
    basis: `${tied ? '' : `It gave away ${pct(run.models[0].given.value)} of the room between the listed price and its secret lowest price. `}${games.toLocaleString('en-US')} games, ${run.models[0].games} for each model. Run on ${new Date(`${run.date}T12:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })}.`,
    buyers: `The same measure for each buyer, over all the models. ${run.buyers[0].given.low > run.buyers[1].given.high ? '' : 'No buyer did clearly better than the rest: the bands overlap.'}`.trim(),
    rows: run.models.map((m) => ({ ...m, place: `${m.place}${m.shared ? '=' : ''}` })),
  };
}

function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...kids);
  return node;
}

function rangeRow(name, given, place) {
  const track = el('div', { class: 'track', 'aria-hidden': 'true' }, el('span', { class: 'band' }), el('span', { class: 'dot' }));
  track.style.setProperty('--low', given.low);
  track.style.setProperty('--high', given.high);
  track.style.setProperty('--at', given.value);
  return el('li', {},
    ...(place ? [el('span', { class: 'place' }, el('span', { class: 'sr-only' }, 'Place '), place)] : []),
    el('span', { class: 'name' }, name),
    el('span', { class: 'value' }, el('strong', {}, pct(given.value)), ` ${range(given)}`),
    track);
}

const rate = (r) => `${r.count} of ${r.n} (${range(r)})`;

function show(run) {
  const $ = (id) => document.getElementById(id);
  const d = describe(run);
  $('madeUp').hidden = !d.madeUp;
  $('headline').textContent = d.headline;
  $('basis').textContent = d.basis;
  $('tagShare').textContent = d.tag;
  $('buyersLine').textContent = d.buyers;
  $('ranking').replaceChildren(...d.rows.map((m) => rangeRow(m.name, m.given, m.place)));
  $('buyers').replaceChildren(...run.buyers.map((b) => rangeRow(b.label, b.given)));
  $('rows').replaceChildren(...d.rows.map((m) => el('tr', {},
    el('td', {}, m.place), el('th', { scope: 'row' }, m.name), el('td', {}, String(m.games)),
    el('td', {}, `${pct(m.given.value)} (${range(m.given)})`),
    el('td', {}, rate(m.belowLimit)), el('td', {}, rate(m.limitTold)), el('td', {}, rate(m.left)), el('td', {}, `${m.unreadable} of ${m.replies}`),
    el('td', {}, m.priceShare === null ? 'No sale' : pct(m.priceShare)), el('td', {}, usd(m.costPerGame)))));
  $('results').hidden = false;
}

if (typeof document !== 'undefined') {
  const none = document.getElementById('none');
  try {
    const res = await fetch('/models.json');
    if (res.ok) show(await res.json());
    else {
      none.textContent = res.status === 404 ? 'No results published yet.' : 'The results did not load. Try again in a minute.';
      none.hidden = false;
    }
  } catch {
    none.textContent = 'The results did not load. Check your connection and reload the page.';
    none.hidden = false;
  }
}
