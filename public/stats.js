const pct = (x) => (x === null || x === undefined ? '–' : `${Math.round(x * 100)}%`);
// Dollars: four places under a dollar (a game costs a fraction of a cent), two above.
const usd = (x) => (x === null || x === undefined ? '–' : '$' + x.toFixed(x > 0 && x < 1 ? 4 : 2));
const token = new URLSearchParams(location.search).get('token');

function tile(label, value, note) {
  const div = document.createElement('div');
  div.className = 'tile';
  const l = document.createElement('div');
  l.className = 'label';
  l.textContent = label;
  const v = document.createElement('div');
  v.className = 'v';
  v.textContent = value;
  div.append(l, v);
  if (note) {
    const n = document.createElement('div');
    n.className = 'muted small';
    n.textContent = note;
    div.append(n);
  }
  return div;
}

const res = await fetch(`/api/stats${token ? `?token=${encodeURIComponent(token)}` : ''}`);
const s = await res.json();
if (!res.ok) {
  document.getElementById('tiles').textContent = 'Stats are private.';
} else {
  document.getElementById('tiles').append(
    tile('Players', s.players.toLocaleString()),
    tile('Games', s.plays.toLocaleString()),
    tile('Day 1 return', pct(s.d1.rate), `${s.d1.returned} of ${s.d1.eligible}`),
    tile('Day 7 return', pct(s.d7.rate), `${s.d7.returned} of ${s.d7.eligible}`),
    tile('Guard saves', s.guardSaves.toLocaleString(), 'times code overruled the seller'),
    tile('AI calls', s.modelCalls.toLocaleString()),
    tile('AI cost', usd(s.aiMicros / 1e6), 'from token counts, every mode'),
    tile('Trick attempts', s.tricks.toLocaleString(), 'messages tagged as a trick'),
  );
  const body = document.getElementById('days');
  for (const d of s.perDay) {
    const tr = document.createElement('tr');
    const scores = d.scores ? [d.scores.low, d.scores.q1, d.scores.median, d.scores.q3, d.scores.high].join(' · ') : '–';
    for (const v of [d.day, d.item ?? '–', d.plays, pct(d.finishRate), pct(d.dealRate), d.avgScore ?? '–', scores, pct(d.shareRate), d.tricks, usd(d.costPerGame)]) {
      const td = document.createElement('td');
      td.textContent = v;
      tr.append(td);
    }
    body.append(tr);
  }
}
