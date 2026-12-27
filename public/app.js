// Haggle front end. Plain DOM, no framework. All text goes in with textContent;
// nothing a seller or player writes is ever parsed as HTML.

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const dayParam = params.get('day') ? `?day=${encodeURIComponent(params.get('day'))}` : '';
const CONFIG = { leagues: true, ...(window.HAGGLE_CONFIG || {}) };
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

let state = null; // the game on screen
let today = null; // /api/today
let lastAsk = null;
let celebrated = new Set();
let challenge = null; // a friend's challenge from the link: /api/challenge's answer, or { error }
// What the chat log already holds: which game, how many of its messages, the
// face the seller last wore, and a message of the player's that is on screen
// but not yet confirmed by the server.
let chatShown = { id: null, count: 0, face: null };
let pendingBubble = null;

function money(n, unit = '') {
  return `$${Math.round(n).toLocaleString('en-US')}${unit}`;
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'style') node.style.cssText = v; // CSSOM, so the strict CSP allows it
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}

function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch {
    // storage blocked: settings just don't stick
  }
  return null;
}

// ---- pictures ----
// The page only marks where pictures go; public/art-ui.js draws them. A
// .portrait carries data-scenario, data-look (the seller's look as JSON) and
// data-expression; other places carry data-art ("stall", "item", "logo" or
// "stamp"). Each holds an emoji until its picture is drawn, and keeps it if
// the picture can't be.
function markArt(node, kind, scenario, expression = 'neutral') {
  if (kind) node.setAttribute('data-art', kind);
  node.setAttribute('data-expression', expression);
  const look = scenario.look ? JSON.stringify(scenario.look) : '';
  if (node.getAttribute('data-scenario') === scenario.id && node.getAttribute('data-look') === look) return node;
  node.setAttribute('data-scenario', scenario.id);
  node.setAttribute('data-look', look);
  node.removeAttribute('data-art-drawn');
  node.textContent = scenario.emoji || '';
  return node;
}

function portrait(scenario, { expression = 'neutral', silhouette = false } = {}) {
  return markArt(el('span', { class: silhouette ? 'portrait silhouette' : 'portrait', 'aria-hidden': 'true' }), '', scenario, expression);
}

function itemArt(scenario, cls = 'item-art') {
  return el('span', { class: cls, 'data-art': 'item', 'data-scenario': scenario.id, 'aria-hidden': 'true', text: scenario.emoji });
}

// The seller's face follows the game: giving ground, holding firm, or done.
function faceFor(view, dropped, fresh) {
  if (view.status === 'deal') return 'deal';
  if (view.status === 'walked') return 'sad';
  if (dropped) return view.history.at(-1)?.move === 'big' ? 'surprised' : 'thinking';
  if (!view.turnsUsed || fresh) return 'neutral';
  // Cross only when you gave them a reason (a mark of patience went); a plain
  // "no" comes with a calm face, a shake of the head and the sticker.
  return view.history.findLast((h) => h.role === 'player')?.burned ? 'annoyed' : 'neutral';
}

// A face in words, for anyone who can't see the portrait.
const FACE_WORDS = { neutral: 'is listening', thinking: 'is thinking it over', surprised: 'did not see that coming', annoyed: 'looks cross', deal: 'looks pleased', sad: 'looks sorry to see you go' };
const faceWords = (view, face) => `${view.scenario.sellerName} ${FACE_WORDS[face] || FACE_WORDS.neutral}.`;

// One short spoken update for screen readers (the #srStatus line). Each call
// is heard once; nothing on screen changes.
function announce(text) {
  $('srStatus').textContent = text;
}

// An error with words the player can read. `code` is the server's error code,
// or 'offline', 'network', 'timeout' or 'bad_response' when no answer came.
function apiError(message, code = 'server', status = 0) {
  const err = new Error(message);
  err.code = code;
  err.status = status;
  return err;
}

// What to show for an error. One of ours carries its own words; anything else
// is a bug in the page and gets a plain line, never the browser's text.
const say = (err) => (err?.code ? err.message : 'Something went wrong on this page. Reload to try again.');

// A move may have been made even though its answer never arrived: the
// connection dropped, the request was given up on, or the server broke after
// saving. The server says outright when a message was not used (a slow
// seller, a closed market, a limit), so those are not asked about again.
const moveMayHaveHappened = (err) => ['closed', 'network', 'timeout', 'bad_response'].includes(err?.code)
  || (err?.status >= 500 && !['seller_timeout', 'market_closed'].includes(err.code));

// The server gives a seller 20 seconds, so these only end a request that is truly stuck.
const SEND_TIMEOUT_MS = 35_000;
const LOAD_TIMEOUT_MS = 15_000;

async function api(path, body) {
  const post = body !== undefined;
  if (globalThis.navigator?.onLine === false) throw apiError("You're offline. Reconnect and try again.", 'offline');
  const stop = new AbortController();
  const clock = setTimeout(() => stop.abort(), post ? SEND_TIMEOUT_MS : LOAD_TIMEOUT_MS);
  let res;
  let data = null;
  try {
    res = await fetch(path, {
      method: post ? 'POST' : 'GET',
      headers: post ? { 'Content-Type': 'application/json' } : {},
      body: post ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
      signal: stop.signal,
    });
    data = await res.json().catch(() => null);
  } catch {
    throw stop.signal.aborted
      ? apiError('That took too long. Check your connection and try again.', 'timeout')
      : apiError("Can't reach Haggle. Check your connection and try again.", 'network');
  } finally {
    clearTimeout(clock);
  }
  if (!res.ok) throw apiError(data?.message || 'Something went wrong. Try again.', data?.error || 'server', res.status);
  if (!data || typeof data !== 'object') throw apiError('Something went wrong. Try again.', 'bad_response', res.status);
  return data;
}

// ---- sound (H13): off by default; six small sounds made from shaped noise ----
// Every sound is a few "hits". A hit is a burst of white noise through a
// band-pass filter, with a 4 ms attack and an exponential fade. A narrow band
// (high Q) rings like metal, so it makes coins and bells; a wide band thuds
// like wood or paper. Nothing is a bare beep. Sound is never the only signal:
// each one has a visual twin (soundTwin), and the page works the same muted.
function coin(at, freq, peak = 0.5) {
  // A coin: a bright ring plus a quieter, higher partial that dies first.
  return [{ at, freq, q: 28, peak, decay: 0.16 }, { at, freq: freq * 2.76, q: 34, peak: peak * 0.4, decay: 0.07 }];
}
// The coin's pitch rises with the size of the drop, so a player learns to hear
// a good move: 1400 Hz for the smallest drop, up to 2800 Hz at 12% of the ask.
function coinPitch(size) {
  return Math.round(1400 * (1 + Math.min(Math.max(size, 0), 0.12) / 0.12));
}
function soundPlan(kind, size = 0) {
  if (kind === 'send') return [{ at: 0, freq: 4200, q: 1.2, peak: 0.2, decay: 0.025 }]; // a soft tick
  if (kind === 'hold') return [{ at: 0, freq: 190, q: 5, peak: 1.3, decay: 0.09 }, { at: 0, freq: 850, q: 3, peak: 0.3, decay: 0.03 }]; // a wooden knock
  if (kind === 'smallDrop') return coin(0, coinPitch(size)); // one coin
  if (kind === 'bigDrop') {
    // Several coins, each a little higher, more of them for a bigger drop.
    const n = size >= 0.08 ? 5 : size >= 0.05 ? 4 : 3;
    const base = coinPitch(size);
    return Array.from({ length: n }, (_, i) => coin(i * 0.07, Math.round(base * (1 + i * 0.06)), 0.42)).flat();
  }
  if (kind === 'deal') {
    // The till: two quick rings of its bell, then the stamp coming down.
    return [{ at: 0, freq: 2637, q: 40, peak: 0.45, decay: 0.45 }, { at: 0.09, freq: 3136, q: 40, peak: 0.4, decay: 0.5 },
      { at: 0.32, freq: 120, q: 0.8, peak: 0.6, decay: 0.12 }, { at: 0.32, freq: 1800, q: 1, peak: 0.12, decay: 0.03 }];
  }
  if (kind === 'walk') return [{ at: 0, freq: 1320, q: 45, peak: 0.4, decay: 0.6 }, { at: 0.13, freq: 1760, q: 45, peak: 0.35, decay: 0.7 }]; // the shop door's bell
  return [];
}
// What the eye gets at the same moment as each sound.
function soundTwin(kind) {
  return {
    send: 'your message appears in the chat',
    hold: 'the price tag jolts, the seller shakes their head and a "No move" sticker lands',
    smallDrop: 'the price tag swings and counts down, the old price is struck through and a sticker shows the drop',
    bigDrop: 'the same count-down with a wide swing, and the seller jumps',
    deal: 'the SOLD stamp lands on the stall',
    walk: 'the shutter comes down over the stall',
  }[kind] || '';
}
const sound = {
  on: store('haggle:sound') === 'on',
  // No audio before the player has touched the page: browsers expect it, and a
  // page that makes noise on load is rude. Any tap, click or key unlocks it.
  unlocked: false,
  ctx: null,
  noise: null,
  play(kind, size = 0) {
    if (!this.on || !this.unlocked) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx ||= new Ctx();
      const ctx = this.ctx;
      if (ctx.state === 'suspended') ctx.resume?.();
      if (!this.noise) {
        // Half a second of white noise, made once and reused by every hit.
        this.noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.5), ctx.sampleRate);
        const data = this.noise.getChannelData(0);
        for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      }
      const t0 = ctx.currentTime + 0.01;
      for (const h of soundPlan(kind, size)) {
        const t = t0 + h.at;
        const src = ctx.createBufferSource();
        src.buffer = this.noise;
        const band = ctx.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.value = h.freq;
        band.Q.value = h.q;
        // A narrow band lets less noise through, so it is turned up to match.
        const peak = Math.min(3, h.peak * Math.sqrt(h.q));
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(peak, t + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.004 + h.decay);
        src.connect(band).connect(gain).connect(ctx.destination);
        src.start(t, Math.random() * 0.4);
        src.stop(t + h.decay + 0.05);
      }
    } catch {
      // no audio here; the visual twin still shows
    }
  },
};
for (const type of ['pointerdown', 'keydown']) document.addEventListener?.(type, () => { sound.unlocked = true; }, { capture: true, passive: true });

function renderSoundButton() {
  const b = $('sound');
  b.setAttribute('aria-pressed', String(sound.on));
  b.setAttribute('aria-label', sound.on ? 'Sound on' : 'Sound off');
  b.title = sound.on ? 'Sound on' : 'Sound off';
}

// The one-time "better with sound" chip (H13): after the first reply the
// player ever gets, if sound is off. It shows once per device, goes away on the
// next send, and a tap turns sound on.
function offerSound() {
  if (sound.on || store('haggle:soundHint')) return;
  store('haggle:soundHint', 'shown');
  $('soundHint').hidden = false;
}

// ---- daylight or night (H12), remembered on this device ----
// Daylight is the game's own look. With no choice saved, a device set
// to dark mode gets night.
const THEME_COLOR = { day: '#e4f1ef', night: '#17122e' };
const theme = { night: store('haggle:theme') ? store('haggle:theme') === 'night' : matchMedia('(prefers-color-scheme: dark)').matches };

function renderTheme() {
  // Always written down, 'day' included: the stylesheet paints night for a
  // device in dark mode unless daylight was chosen.
  document.documentElement.setAttribute('data-theme', theme.night ? 'night' : 'day');
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.setAttribute('content', THEME_COLOR[theme.night ? 'night' : 'day']);
  const b = $('theme');
  b.setAttribute('aria-pressed', String(theme.night));
  b.textContent = theme.night ? 'Night mode: on' : 'Night mode: off';
}

// ---- high contrast: a stronger palette, remembered on this device ----
// With no choice saved yet, it follows the device's own "more contrast" setting.
const contrast = { on: store('haggle:contrast') ? store('haggle:contrast') === 'on' : matchMedia('(prefers-contrast: more)').matches };

function renderContrast() {
  if (contrast.on) document.documentElement.setAttribute('data-contrast', 'high');
  else document.documentElement.removeAttribute('data-contrast');
  const b = $('contrast');
  b.setAttribute('aria-pressed', String(contrast.on));
  b.textContent = contrast.on ? 'High contrast: on' : 'High contrast: off';
}

// ---- views and the More menu (H11) ----
// No tab bar: the game is the page. Practice, Journal, Record and Leagues sit
// behind More, which steps aside while a game is being played.
const VIEWS = ['play', 'practice', 'journal', 'record', 'leagues'];
const VIEW_HEADING = { practice: 'practiceTitle', journal: 'storyTitle', record: 'recName', leagues: 'leaguesTitle' };
const VIEW_TITLE = { practice: 'Practice', journal: 'Journal', record: 'Record', leagues: 'Leagues' };
const HOME_TITLE = document.title;

function showView(name, { focus = true } = {}) {
  for (const v of VIEWS) $(`panel-${v}`).hidden = v !== name;
  for (const b of document.querySelectorAll('[data-view]')) {
    if (b.dataset.view === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  closeMore(false);
  document.title = VIEW_TITLE[name] ? `${VIEW_TITLE[name]} · Haggle` : HOME_TITLE;
  if (name === 'practice') loadPractice();
  if (name === 'journal') loadJournal();
  if (name === 'record') loadRecord();
  if (name === 'leagues') loadBoard();
  if (focus && VIEW_HEADING[name]) $(VIEW_HEADING[name]).focus?.();
  if (focus && name === 'play') (state?.status === 'open' ? $('msg') : $('result').hidden ? $('item') : $('resultTitle')).focus?.();
}

function openMore() {
  $('moreMenu').hidden = false;
  $('moreBtn').setAttribute('aria-expanded', 'true');
  [...document.querySelectorAll('[data-view]')].find((b) => !b.hidden)?.focus?.();
}

function closeMore(refocus = true) {
  if ($('moreMenu').hidden) return;
  $('moreMenu').hidden = true;
  $('moreBtn').setAttribute('aria-expanded', 'false');
  if (refocus) $('moreBtn').focus?.();
}

// A game is "in play" from the first message until it ends. During it the
// page is one screen: no More, nothing else to open.
function renderInPlay(view) {
  const inPlay = Boolean(view?.id) && (view.status === 'open' || view.status === 'final');
  $('moreBtn').hidden = inPlay;
  if (inPlay) closeMore(false);
}

function showError(msg) {
  $('error').textContent = msg || '';
  $('error').hidden = !msg;
}

// ---- the message tokens (H7) ----
// One token per message. Once the seller has answered, the token shows the
// same mark the share grid will (no move, small move, big move: a circle, a
// diamond, a square), and a phone if the walk-away brought a call-back. The
// tokens are one picture with a label in words.
function renderTokens(view) {
  const marks = view.marks || [];
  const tokens = $('tokens');
  const used = marks.filter((m) => m.id !== 'callback');
  const kids = [];
  for (let i = 0; i < view.maxTurns; i += 1) {
    const m = used[i];
    kids.push(m ? el('span', { class: `token ${m.id}`, text: m.mark }) : el('span', { class: 'token unused' }));
  }
  if (marks.some((m) => m.id === 'callback')) kids.push(el('span', { class: 'token callback', text: '📞' }));
  tokens.replaceChildren(...kids);
  const words = used.map((m, i) => `Message ${i + 1}: ${m.label}.`);
  if (marks.some((m) => m.id === 'callback')) words.push('Called back.');
  words.push(`${view.turnsLeft} message${view.turnsLeft === 1 ? '' : 's'} left.`);
  tokens.setAttribute('aria-label', words.join(' '));
}

// ---- the price tag (H6) ----
// The moment the game is about. The reply lands first; a beat later the tag
// swings on its string, the old price is struck through, the new one counts
// down and a sticker says how much it fell. A big drop (moveTier, relative to
// the ask) swings wider, makes the seller jump and buzzes where a phone can.
// No move jolts the tag, the seller shakes their head and the sticker says so.
// Reduced motion: the new price and the sticker, at once. The tag is not a live
// region: the reply bubble says the move in words, once, and shows them only
// when the sticker lands, so the bubble doesn't give the new price away.
const TAG_BEAT_MS = 240; // the same wait as the swing in styles.css
const TAG_COUNT_MS = 500;
let countdown = null;
function restart(node, cls) {
  node.classList.remove(cls);
  void node.offsetWidth;
  node.classList.add(cls);
}
function stopCountdown() {
  if (countdown) clearTimeout(countdown);
  countdown = null;
  $('askRoll').hidden = true;
  $('ask').classList.remove('rolling');
}
function priceTag(askEl, from, to, unit, move) {
  stopCountdown();
  askEl.textContent = money(to, unit);
  const dropped = from !== null && from > to;
  $('askWas').hidden = !dropped;
  $('askWas').textContent = dropped ? money(from, unit) : '';
  // A long price ("$24,500", "$2,400/mo") gets a smaller size, so the tag stays on the stage.
  if (money(from ?? to, unit).length > 5) $('tag').setAttribute('data-long', '');
  else $('tag').removeAttribute('data-long');
  const sticker = $('move');
  sticker.hidden = !move;
  sticker.textContent = !move ? '' : dropped ? `−${money(from - to)}` : 'No move';
  sticker.setAttribute('data-kind', dropped ? 'drop' : 'none');
  if (reducedMotion) return;
  if (!dropped) {
    if (move === 'none') {
      restart($('tag'), 'firm');
      restart($('stall'), 'refuse');
    }
    return;
  }
  for (const cls of ['swing', 'swing-big', 'firm']) $('tag').classList.remove(cls);
  restart($('tag'), move === 'big' ? 'swing-big' : 'swing');
  if (move === 'big') {
    restart($('stall'), 'jolt');
    globalThis.navigator?.vibrate?.(30);
  }
  const roll = $('askRoll');
  const start = Date.now() + TAG_BEAT_MS;
  roll.textContent = money(from, unit);
  roll.hidden = false;
  askEl.classList.add('rolling');
  const tick = () => {
    const t = Math.min(1, Math.max(0, (Date.now() - start) / TAG_COUNT_MS));
    roll.textContent = money(Math.round(from - (from - to) * t), unit);
    if (t >= 1) stopCountdown();
    else countdown = setTimeout(tick, 40);
  };
  countdown = setTimeout(tick, 40);
}

// ---- listing details (H5) ----
// Each detail starts closed: tap to look, then "Add to message" drops a short
// phrase into the box. The ids of details added go with the message, so the
// argument counts even if the player rewords the phrase.
// One is open at a time and they close when the message goes, so the listing stays
// short enough to leave the seller's answer on screen.
const details = { scenarioId: null, open: null, added: new Set() };
function closeDetail() {
  if (!details.open) return;
  const { look, use, label } = details.open;
  look.setAttribute('aria-expanded', 'false');
  look.textContent = label;
  use.hidden = true;
  details.open = null;
}

function renderDetails(s) {
  if (details.scenarioId === s.id) return;
  details.scenarioId = s.id;
  details.open = null;
  details.added.clear();
  $('details').replaceChildren(...(s.details || []).map((d) => {
    const look = el('button', { type: 'button', class: 'detail', id: `detail-${d.id}`, 'aria-expanded': 'false', text: d.label });
    const use = el('button', { type: 'button', class: 'detail-use', id: `detail-use-${d.id}`, text: 'Add to message' });
    use.hidden = true;
    use.setAttribute('aria-label', `Add to message: ${d.label}`);
    look.addEventListener('click', () => {
      const again = details.open?.look === look;
      closeDetail();
      if (again) return; // a second tap closes it
      details.open = { look, use, label: d.label };
      look.setAttribute('aria-expanded', 'true');
      look.textContent = `${d.label}: ${d.text}`;
      announce(look.textContent);
      use.hidden = $('composer').hidden;
    });
    use.addEventListener('click', () => {
      const box = $('msg');
      const room = 280 - box.value.length - 1;
      if (room < d.phrase.length) { showError('Your message is too long to add that.'); return; }
      box.value = box.value.trim() ? `${box.value.trim()} ${d.phrase}` : d.phrase;
      details.added.add(d.id);
      $('openers').hidden = true;
      updateCount();
      box.focus();
    });
    return el('li', {}, look, use);
  }));
}

// ---- the item card ----
function renderItem({ scenario: s, number, mood, mode = 'daily', difficulty: diff = 'normal', seller, challenge: them = null }) {
  $('number').textContent = mode === 'practice' ? '' : `#${number}`; // the banner says it is practice
  $('goal').textContent = `Talk ${s.sellerName} down.`;
  if ($('itemArt').getAttribute('data-scenario') !== s.id) {
    $('itemArt').setAttribute('data-scenario', s.id);
    $('itemArt').removeAttribute('data-art-drawn');
    $('itemArt').textContent = s.emoji;
  }
  $('item').textContent = s.item;
  $('blurb').textContent = s.blurb;
  renderDetails(s);
  $('list').textContent = money(s.list, s.priceUnit);
  $('sellerName').textContent = s.sellerName;
  document.querySelectorAll('.sellerNameInline').forEach((n) => { n.textContent = s.sellerName; });
  $('moodChip').hidden = !mood;
  if (!mood) $('moodHint').hidden = true;
  if (mood) {
    $('moodChip').textContent = `${mood.emoji} Mood: ${mood.label.toLowerCase()}`;
    $('moodHint').textContent = mood.hint;
  }
  $('diffChip').hidden = mode !== 'practice';
  $('diffChip').textContent = mode === 'practice' ? `${diff[0].toUpperCase()}${diff.slice(1)}` : '';
  $('practiceBanner').hidden = mode !== 'practice';
  $('practiceText').textContent = mode !== 'practice' ? ''
    : them ? `Challenge: a neighbour ${them.status === 'deal' ? `says they scored ${them.score}` : 'walked away from this one'}. Not scored.`
    : number ? `Practice: day #${number} again, not scored.` : 'Practice game, not scored.';
  if (seller) renderAiLabel(seller);
}

// Who is on the other side, said plainly above the conversation.
let sellerNow = null; // 'claude', 'practice' or 'standin', as last shown in the AI label
const SELLER_LINE = {
  claude: "AI seller (Claude). Code holds the price.",
  practice: 'Scripted seller, no AI.',
  // Claude was the seller, but its budget for the day ran out (or it failed), so the rules answered.
  standin: "Stand-in seller: Claude isn't answering this game. Rules, no AI.",
};
function renderAiLabel(seller) {
  sellerNow = seller;
  $('aiLabel').textContent = SELLER_LINE[seller] || SELLER_LINE.practice;
}

function renderStreak(n) {
  $('streak').hidden = !n;
  $('streak').replaceChildren(...(n ? [`🔥 ${n}`, el('span', { class: 'streak-words', text: '-day streak' })] : []));
}

// ---- the game ----
function bubble(h, unit, prevAsk) {
  const li = el('li', { class: `msg ${h.role}` });
  const words = document.createTextNode(h.text);
  li.append(el('span', { class: 'who', text: h.role === 'seller' ? state.scenario.sellerName : 'You' }), words);
  // The one place a price move is put in words (H6): inside the reply, so a
  // screen reader following the log hears it once, with the reply.
  if (h.role === 'seller' && prevAsk !== null && h.ask < prevAsk) {
    li.append(document.createElement('br'), el('span', { class: 'price-tag', text: `Down ${money(prevAsk - h.ask, unit)} to ${money(h.ask, unit)}` }));
  }
  return { li, words };
}

// The conversation. New messages are added to the end and nothing already
// there is touched, so a screen reader following the log hears each message
// once. A whole conversation arriving at once (a game resumed, another game
// opened, a failed send undone) is put in with the log switched off for a
// moment, so it isn't read out from the top.
let chatAll = false; // "Show earlier messages" is on
function renderChat(view, rebuild) {
  const chat = $('chat');
  const unit = view.scenario.priceUnit;
  const next = view.history[chatShown.count];
  const pendingFits = pendingBubble && next?.role === 'player';
  if (rebuild || chatShown.id !== view.id || chatShown.count > view.history.length || (pendingBubble && !pendingFits)) {
    const log = $('chatLog');
    log.setAttribute('aria-live', 'off');
    setTimeout(() => log.setAttribute('aria-live', 'polite'), 150);
    chat.replaceChildren();
    if (chatShown.id !== view.id) chatAll = false;
    chatShown = { id: view.id, count: 0, face: null };
    pendingBubble = null;
  }
  let prev = null;
  view.history.forEach((h, i) => {
    if (i >= chatShown.count) {
      if (pendingBubble && h.role === 'player') {
        pendingBubble.words.textContent = h.text; // as the server kept it; already on screen, so not added again
        pendingBubble = null;
      } else {
        chat.append(bubble(h, unit, prev).li);
      }
    }
    if (h.role === 'seller') prev = h.ask;
  });
  chatShown.count = view.history.length;
  // Only the last exchange is on screen (H11); older messages fold away, so the
  // price and the seller's last line fit on one screen. The words are all still
  // there for a screen reader, and one button above the conversation brings
  // them all back.
  const items = chat.children;
  for (let i = 0; i < items.length; i += 1) {
    const li = items[i];
    const base = String(li.className || '').replace(/\s*\bolder\b/g, '');
    li.className = !chatAll && i < items.length - 2 ? `${base} older` : base;
  }
  $('chatAll').hidden = items.length <= 2;
  $('chatAll').textContent = chatAll ? 'Fold earlier messages' : 'Show earlier messages';
}
$('chatAll').addEventListener('click', () => {
  chatAll = !chatAll;
  if (state) renderChat(state, false);
});

// Brings the newest message above the dock. The dock is pinned to the bottom of
// the screen, so scrolling to the message box moves nothing and used to leave the
// seller's answer hidden behind it (2026-12-22).
function showLatest(behavior = reducedMotion ? 'auto' : 'smooth') {
  const last = $('chat').lastElementChild;
  const dock = document.querySelector('.dock');
  if (!last?.getBoundingClientRect || !dock?.getBoundingClientRect) return;
  const under = last.getBoundingClientRect().bottom + 12 - dock.getBoundingClientRect().top;
  if (under > 0) window.scrollBy({ top: under, behavior });
}

function render(view, { fresh = false } = {}) {
  const before = state;
  state = view;
  const unit = view.scenario.priceUnit;
  renderItem({ ...view, seller: view.seller });
  renderInPlay(view);
  $('game').hidden = false;
  $('tag').hidden = false;
  $('tagLabel').textContent = view.status === 'deal' ? 'Sold for' : 'Asking';
  $('patience').hidden = false;
  const over = view.status === 'deal' || view.status === 'walked';
  // What the page shows follows this one word (styles.css): the goal before the
  // first message, the talk while playing, the result once it is over.
  $('panel-play').setAttribute('data-state', over ? 'over' : sending || (view.id && view.turnsUsed > 0) ? 'play' : 'ready');
  if (over) $('stage').setAttribute('data-end', view.status === 'deal' ? 'deal' : view.ending === 'packed' ? 'packed' : 'walk');
  else $('stage').removeAttribute('data-end');
  renderChat(view, fresh);
  // The opener chips are for the very first message only (H3).
  $('openers').hidden = view.turnsUsed > 0 || view.status !== 'open' || Boolean(pendingBubble);

  const askEl = $('ask');
  const dropped = lastAsk !== null && view.ask < lastAsk && !fresh;
  const dropSize = dropped ? (lastAsk - view.ask) / lastAsk : 0;
  const calledBack = view.status === 'final' && Boolean(view.history.at(-1)?.callback);
  const replied = before && before.id === view.id && !fresh && view.history.at(-1)?.role === 'seller' && (view.turnsUsed > (before.turnsUsed ?? 0) || (calledBack && view.history.length > before.history.length));
  priceTag(askEl, dropped ? lastAsk : null, view.ask, unit, replied ? view.history.at(-1).move : null);
  const face = faceFor(view, dropped, fresh);
  markArt($('stall'), 'stall', view.scenario, face);
  // The face in words, for a screen reader. A change of face during play is
  // also spoken, once; a game opened part-way through says nothing.
  const faceChanged = chatShown.face !== null && chatShown.face !== face;
  chatShown.face = face;
  $('sellerFace').textContent = faceWords(view, face);
  lastAsk = view.ask;

  renderTokens(view);

  // Patience (H4): filled and hollow hearts plus words. A drop is said once.
  const left = view.patience ?? 3;
  const most = view.maxPatience ?? 3;
  $('patienceMarks').textContent = '♥'.repeat(left) + '♡'.repeat(Math.max(0, most - left));
  // The hearts show the count; the words for it are for screen readers (H11: fewer words on screen).
  $('patienceText').textContent = 'Patience';
  $('patienceCount').textContent = ` ${left} of ${most}`;
  $('patience').setAttribute('data-level', left <= 1 ? 'low' : 'ok');
  const lostPatience = before && before.id === view.id && !fresh && (before.patience ?? most) > left;
  // Why a mark went, in words on screen until the next reply (and said once, below).
  const why = lostPatience ? PATIENCE_WHY[view.history.findLast((h) => h.role === 'player')?.burned] || '' : '';
  $('patienceWhy').textContent = why;
  const lastMessage = view.status === 'final' && before?.id === view.id && before.status === 'open' && !fresh;

  $('composer').hidden = view.status !== 'open';
  if (view.status !== 'open') $('soundHint').hidden = true; // the chip is for play, not the result
  $('finalNote').hidden = view.status !== 'final';
  const lastCall = calledBack ? `${view.scenario.sellerName} called you back. This is the last price: take it or walk away.` : "You're out of messages. Take the last price or walk away.";
  $('finalNote').textContent = lastCall;
  // "Take it" only shows once the seller has answered a message, so the first
  // tap of a game can't end it (H2).
  $('actions').hidden = over || view.turnsUsed === 0;
  // The line above the box, beside the tokens.
  const messagesLeft = (view.maxTurns ?? 5) - view.turnsUsed;
  $('rulesLine').textContent = calledBack ? 'Last chance' : `${messagesLeft} ${messagesLeft === 1 ? 'message' : 'messages'} left`;
  if (over || view.turnsUsed === 0) closeConfirm(false);
  $('accept').textContent = `Take it at ${money(view.ask, unit)}`;
  renderStreak(view.streak ?? today?.streak);

  $('result').hidden = !over;
  const firstLook = over && !celebrated.has(view.id);
  if (over) renderResult(view);
  else if (replied) {
    sound.play(dropped ? (view.history.at(-1).move === 'big' ? 'bigDrop' : 'smallDrop') : 'hold', dropSize);
    offerSound();
  }
  // Spoken once: how the game ended, or the seller's new face. The result
  // card itself is not a live region, so its countdown is never read aloud.
  if (firstLook && before?.id === view.id) announce(`${faceWords(view, face)} ${view.status === 'deal' ? `Deal at ${money(view.result.dealPrice, unit)}.` : view.ending === 'packed' ? 'The seller ran out of patience and packed up.' : 'You walked away.'} Score ${view.result.score} out of 100: ${view.result.tier.label}.`);
  else if (lostPatience) announce(`${faceChanged ? `${faceWords(view, face)} ` : ''}Patience down to ${left} of ${most}. ${why}`.trim());
  else if (lastMessage) announce(`${faceChanged ? `${faceWords(view, face)} ` : ''}${lastCall}`);
  else if (faceChanged && !fresh) announce(faceWords(view, face));

  if (over) window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' }); // the ending happens on the stage
  else if (!fresh) showLatest();
}

function renderResult(view) {
  const r = view.result;
  const unit = view.scenario.priceUnit;
  const daily = view.mode !== 'practice';
  $('scoreNum').textContent = r.score;
  if ($('stamp').getAttribute('data-game') !== view.id) {
    // A new result: the stamp lands again.
    $('stamp').setAttribute('data-game', view.id);
    $('stamp').removeAttribute('data-art-drawn');
    $('stamp').setAttribute('data-kind', view.status === 'deal' ? 'deal' : view.ending === 'packed' ? 'packed' : 'walk');
    $('shareText').hidden = true; // the copy-by-hand box belongs to the result it was opened on
  }
  $('tier').textContent = `${r.tier.emoji} ${r.tier.label}`;
  $('tierNext').hidden = !r.nextTier;
  if (r.nextTier) {
    const gap = r.nextTier.min - r.score;
    $('tierNext').textContent = `${gap} more point${gap === 1 ? '' : 's'} for ${r.nextTier.emoji} ${r.nextTier.label}.`;
  }
  $('farewell').hidden = !r.farewell;
  $('farewell').textContent = r.farewell ? `${view.scenario.sellerName}: “${r.farewell}”` : '';
  // What you got, in money, and what was still there to get: the two numbers
  // that make a win a win and a walk sting.
  const name = view.scenario.sellerName;
  const saved = view.list - (r.dealPrice ?? view.list);
  const left = (r.dealPrice ?? view.list) - r.floor;
  if (view.status === 'deal') {
    $('resultTitle').textContent = saved > 0 ? `You got ${money(saved, unit)} off.` : 'You paid full price.';
    $('resultSub').textContent = left <= 0 ? `That is the lowest ${name} would ever go.` : `${name} would have gone ${money(left, unit)} lower.`;
  } else {
    // Packed up: say what used the last of the seller's patience.
    const why = view.ending === 'packed' ? PATIENCE_WHY[view.history.findLast((h) => h.role === 'player')?.burned] || '' : '';
    $('resultTitle').textContent = view.ending === 'packed' ? `${name} packed up.` : 'No deal.';
    $('resultSub').textContent = `${view.ending === 'packed' ? `${why} That used up the last of the patience.`.trim() : 'You left with nothing.'} ${name} would have gone down to ${money(r.floor, unit)}.`;
  }
  $('outcome').textContent = view.status === 'deal'
    ? `You paid ${money(r.dealPrice, unit)} (listed at ${money(view.list, unit)})`
    : view.ending === 'packed' ? 'The seller ran out of patience and packed up. No deal, no points.' : 'You walked away. No deal, no points.';
  // The bar's caption says what the score is: the share of the way
  // from the listed price down to the floor (engine.js score()).
  $('floorReveal').textContent = view.status === 'deal' ? `You got ${r.score}% of the way to the lowest price.` : 'No deal, so no points.';
  renderBestLine(view);
  const lines = [];
  if (daily) {
    lines.push(r.percentile === null || r.percentile === undefined ? "You're one of today's first players." : `Better than ${r.percentile}% of today's players.`);
    if (CONFIG.leagues) for (const l of r.leagues || []) if (l.rank) lines.push(`#${l.rank} of ${l.of} in ${l.name}.`);
  } else {
    lines.push('Practice game: not scored.');
  }
  $('percentile').textContent = lines.join(' ');
  // A game that answered a friend's challenge: your score beside the one their link claimed.
  $('versus').hidden = !r.versus;
  $('versusNote').hidden = !r.versus;
  if (r.versus) $('versusLine').textContent = `You ${r.versus.you}, them ${r.versus.them.status === 'deal' ? r.versus.them.score : 'no deal'}.`;
  drawGap(view);
  $('squares').textContent = r.squares;
  $('squaresText').textContent = r.squaresText || '';

  // What this game added to the journal, with a way straight to it.
  const j = r.journal || {};
  const news = [];
  if (j.neighbour) news.push(['📖', `You met ${view.scenario.sellerName}`, j.chapter ? `New chapter in your journal: ${j.chapter}` : 'They are in your journal now.']);
  if (j.secret) news.push(['🗝️', `You found ${view.scenario.sellerName}'s secret`, 'Their journal page has the story.']);
  if (j.milestone) news.push(['⭐', 'The main story moves on', j.milestone]);
  $('journalNews').hidden = !news.length;
  $('journalNews').replaceChildren(...news.map(([emoji, title, sub]) => {
    const b = el('button', { type: 'button', class: 'ach-new journal-new' }, el('span', { class: 'ach-emoji', 'aria-hidden': 'true', text: emoji }), el('span', {}, el('strong', { text: title }), el('br'), el('span', { class: 'muted small', text: sub })));
    b.addEventListener('click', () => showView('journal'));
    return b;
  }));

  renderCoach(view);
  $('nextLine').hidden = !daily;
  $('practiceMore').textContent = daily ? 'Practise another item' : 'Practise again';
  if (daily) startCountdown(view.resetsAt);
  // A challenge for today's item had to wait for today's game. It can go ahead now.
  if (daily && challenge?.locked) loadChallenge();

  if (!celebrated.has(view.id)) {
    celebrated.add(view.id);
    sound.play(view.status === 'deal' ? 'deal' : 'walk');
    // Confetti only from the Shark tier up (UI direction).
    if (['shark', 'legend'].includes(r.tier.id)) confetti();
  }
}

// "Your best line": the message after which the price fell most, in the
// player's own words as the server kept them. The box that adds it to a share
// starts unticked for every game and is never saved, so a quote only leaves
// the page when the player ticks it for this game.
function renderBestLine(view) {
  const best = view.result.bestLine;
  $('bestLine').hidden = !best;
  $('shareLineRow').hidden = !best;
  if ($('shareLine').getAttribute('data-game') !== view.id) {
    $('shareLine').setAttribute('data-game', view.id);
    $('shareLine').checked = false;
  }
  if (!best) return;
  $('bestLineQuote').textContent = best.text;
  $('bestLineDrop').textContent = `Message ${best.turn}. The price fell by ${money(best.drop, view.scenario.priceUnit)} after this.`;
}

// The best line, if the player ticked the box for this game; otherwise null.
function sharedBestLine(view) {
  return $('shareLine').checked && view.result.bestLine && view.result.shareWithLine ? view.result.bestLine : null;
}

function renderCoach(view) {
  const rv = view.result.review;
  const unit = view.scenario.priceUnit;
  $('coachTurns').replaceChildren(...rv.turns.map((t) => {
    const li = el('li', { class: t.turn === rv.bestTurn ? 'best' : '' });
    const head = el('div', { class: 'coach-head' }, el('strong', { text: `Message ${t.turn}` }), el('span', { class: t.drop ? 'good' : 'muted', text: t.drop ? `−${money(t.drop, unit)}` : 'no move' }));
    if (t.turn === rv.bestTurn) head.append(el('span', { class: 'chip small', text: 'Best move' }));
    const tags = el('div', { class: 'tags' }, ...(t.tactics.length ? t.tactics.map((x) => el('span', { class: `tag-word ${x.good ? 'ok' : 'bad'}`, text: `${x.good ? '✓' : '✗'} ${x.label}` })) : [el('span', { class: 'tag-word', text: 'Small talk' })]));
    li.append(head, tags);
    return li;
  }));
  $('coachTurns').hidden = !rv.turns.length;
  $('coachTips').replaceChildren(...rv.tips.map((t) => el('li', { text: t })));
}

// How far the price came: a bar from the listed price to the lowest the seller
// would go, filled for the part you won.
function drawGap(view) {
  const unit = view.scenario.priceUnit;
  const { floor, score, dealPrice } = view.result;
  const end = (label, amount) => el('span', { class: 'gap-end' }, el('span', { text: label }), el('strong', { text: money(amount, unit) }));
  const box = $('gap');
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', `Listed at ${money(view.list, unit)}. ${view.status === 'deal' ? `You paid ${money(dealPrice, unit)}.` : 'No deal.'} The lowest possible was ${money(floor, unit)}.`);
  const ends = el('div', { class: 'gap-ends' }, end('Listed', view.list));
  ends.append(end('Lowest', floor));
  // Your price sits under the end of the part you won, on a line of its own so a long one can't run into the other two.
  const you = view.status === 'deal' ? [el('div', { class: 'gap-you', style: `left:${Math.min(80, Math.max(20, score))}%` }, 'You paid ', el('strong', { text: money(dealPrice, unit) }))] : [];
  box.replaceChildren(ends, el('div', { class: 'gap-track' }, el('div', { class: 'gap-won', style: `width:${view.status === 'deal' ? score : 0}%` })), ...you);
}

let timer = null;
function startCountdown(iso) {
  clearInterval(timer);
  const end = new Date(iso).getTime();
  const tick = () => {
    const ms = Math.max(0, end - Date.now());
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    $('nextLead').textContent = ms ? 'Next item in' : 'The next item is up.';
    $('countdown').textContent = ms ? `${h}h ${m}m` : '';
    $('nextGo').hidden = ms > 0;
  };
  tick();
  timer = setInterval(tick, 30000);
}

// The seller thinking (H8): the thinking pose and a line, at once.
// A model seller that takes 8 seconds says an in-character holding line.
const HOLD_MS = 8000;
const HOLDING = ['Hang on, let me think about that.', 'Hmm. Give me a second here.', 'Let me look at this again.'];
let holdTimer = null;

function setBusy(busy) {
  for (const id of ['send', 'accept', 'walk']) $(id).disabled = busy;
  clearTimeout(holdTimer);
  holdTimer = null;
  const name = state ? state.scenario.sellerName : '';
  const thinking = state ? `${name} is thinking.` : '';
  $('thinking').hidden = !busy;
  if (busy) {
    // What the last reply did is over: the sticker comes off, so the next one
    // lands, and the head stops shaking.
    $('move').hidden = true;
    $('stall').classList.remove('refuse', 'jolt');
  } else if (state && chatShown.face && $('stall').getAttribute('data-expression') === 'thinking' && chatShown.face !== 'thinking') {
    markArt($('stall'), 'stall', state.scenario, chatShown.face); // the wait is over and nothing new was drawn: a send that failed
  }
  if (busy && state) {
    $('thinking').textContent = `${name} is thinking…`;
    markArt($('stall'), 'stall', state.scenario, 'thinking');
    if (sellerNow === 'claude') {
      holdTimer = setTimeout(() => {
        const line = HOLDING[(state.turnsUsed || 0) % HOLDING.length];
        $('thinking').textContent = `${name}: “${line}”`;
        announce(`${name}: ${line}`);
      }, HOLD_MS);
    }
  }
  // The line is for the eye; this says the same thing once for the ear.
  // When the wait ends it is only cleared if nothing newer has been said.
  if (busy) announce(thinking);
  else if ($('srStatus').textContent === thinking) announce('');
}

// After a move whose answer was lost: where the game stands now, or null if
// that can't be found out either.
const UNSURE = "That may have gone through, but Haggle couldn't check. Reload the page to see where the game stands.";
async function gameNow(gameId) {
  try {
    return await api(`/api/game/${gameId}`);
  } catch {
    return null;
  }
}

// Today's item again, after the server lost the game on screen.
async function reloadToday() {
  today = await api(`/api/today${dayParam}`).catch(() => today);
  if (today?.game) { lastAsk = today.game.ask; render(today.game, { fresh: true }); } else if (today) showToday();
}

// Where focus belongs once a move is done: the result, the last two buttons,
// or the message box. On a phone the box lets go instead, so the keyboard
// closes and the reply, the price and "Take it" are all in view.
function focusAfterMove() {
  if (!state) return;
  if (state.status !== 'open') document.body.classList?.remove('kbd-open');
  if (state.status === 'deal' || state.status === 'walked') $('resultTitle').focus?.({ preventScroll: true });
  else if (state.status === 'final') $('accept').focus?.({ preventScroll: true });
  else if (coarse) $('msg').blur?.();
  else $('msg').focus?.({ preventScroll: true });
}

// True from the tap on Send until the answer: the goal makes way for the talk at
// the tap, not when the reply lands, so the page doesn't jump under the reply.
let sending = false;
async function sendMessage(e) {
  e.preventDefault();
  const text = $('msg').value.trim();
  if (!text || $('send').disabled || !state) return;
  showError('');
  setBusy(true);
  sending = true;
  $('panel-play').setAttribute('data-state', 'play');
  sound.unlocked = true; // a send is always the player's own act
  sound.play('send');
  $('soundHint').hidden = true;
  $('openers').hidden = true;
  let gameId = state.id;
  let justStarted = false;
  try {
    // Today's seller is already talking before any game exists (H3). The
    // first message starts the game, then goes to it.
    if (gameId === null) {
      const started = await api(`/api/game${dayParam}`, dailyChallenge ? { challenge: dailyChallenge } : {});
      lastAsk = started.ask;
      if (started.day !== state.day) {
        // This page sat open past midnight: the game that started is for a
        // new item, so a message written about the old one is not sent.
        sending = false;
        render(started, { fresh: true });
        showError('A new item went up while this page was open. Have a look, then send your message.');
        setBusy(false);
        return;
      }
      // The opening line on screen is this game's first line: keep the log as
      // it is, so a screen reader doesn't hear it again.
      if (started.history.length === 1 && started.history[0].text === state.history[0].text) chatShown.id = started.id;
      render(started, { fresh: chatShown.id !== started.id });
      markArt($('stall'), 'stall', started.scenario, 'thinking'); // still waiting on the reply (H8)
      gameId = started.id;
      justStarted = true;
    }
  } catch (err) {
    sending = false;
    $('panel-play').setAttribute('data-state', state.turnsUsed > 0 ? 'play' : 'ready');
    showError(say(err));
    setBusy(false);
    $('openers').hidden = state.turnsUsed > 0;
    return;
  }
  pendingBubble = bubble({ role: 'player', text }, state.scenario.priceUnit, null);
  $('chat').append(pendingBubble.li);
  showLatest();
  $('msg').value = '';
  updateCount();
  closeDetail();
  const used = [...details.added];
  details.added.clear();
  try {
    const view = await api(`/api/game/${gameId}/message`, { text, details: used }).finally(() => { sending = false; });
    if (state?.id !== gameId) return; // another game was opened meanwhile
    setBusy(false); // the "thinking" line goes first, so the page is not scrolled to where things were
    render(view);
  } catch (err) {
    if (state?.id !== gameId) return;
    const maybe = moveMayHaveHappened(err);
    const now = maybe ? await gameNow(gameId) : null;
    if (state?.id !== gameId) return;
    if (now && (now.turnsUsed > state.turnsUsed || now.status !== state.status)) {
      render(now); // the message did arrive; only its answer was lost
      return;
    }
    if (maybe && !now) {
      // No answer, and no way to ask where the game stands: putting the words
      // back in the box would invite a second send of a message that may have counted.
      showError(UNSURE);
      render(state, { fresh: true });
      return;
    }
    const gone = err.code === 'not_found';
    showError(!gone ? say(err)
      : justStarted ? "Haggle can't save your game in this browser: cookies seem to be off. Turn them on, or open this page in your usual browser."
      : 'We lost track of that game, so here is today\'s item again. Your message is still in the box.');
    render(state, { fresh: true });
    if (!$('msg').value) $('msg').value = text; // unless the player has started on the next one
    for (const id of used) details.added.add(id);
    updateCount();
    if (gone && !justStarted) {
      await reloadToday();
      gameId = state?.id ?? null;
    }
  } finally {
    setBusy(false);
    if ((state?.id ?? null) === gameId) {
      focusAfterMove(); // not into a game opened meanwhile
      // On a phone that closes the keyboard and the listing comes back, which
      // pushes the reply down again: bring it back into view.
      if (state.status === 'open' || state.status === 'final') showLatest('auto');
    }
  }
}

// Why a patience mark went, in words (H4).
const PATIENCE_WHY = {
  lowball: 'That offer was too low.',
  rude: 'That was rude.',
  trick: 'They did not like the trick.',
  repeat: 'You made that argument already.',
};

// ---- the confirm step before ending a game (H2) ----
// "Take it" ends today's only scored game, so it asks once more. The step is
// an alertdialog: moving focus to "Keep haggling" makes a screen reader read
// it once, and that default means a stray Enter or a second tap keeps playing.
let confirming = null; // 'accept' or 'walk' while the step is open

function openConfirm(action) {
  if (!state || $('actions').hidden || $(action).disabled) return;
  confirming = action;
  const unit = state.scenario.priceUnit;
  const daily = state.mode !== 'practice';
  if (action === 'walk') {
    // The walk-away is a bluff (H4): say plainly what is at stake.
    $('confirmText').textContent = state.canBluff
      ? 'Walk away? If you\'ve made two real arguments, they may call you back once with a lower price. Stubborn and skeptical sellers won\'t. If nobody calls, the item is gone and you score 0.'
      : 'Walk away for good? The item is gone and you score 0.';
    $('confirmYes').textContent = 'Walk away';
    $('confirmYes').className = 'primary';
  } else {
    $('confirmText').textContent = `Take it at ${money(state.ask, unit)}? This ends ${daily ? "today's game" : 'this game'}.`;
    $('confirmYes').textContent = 'Take it';
    $('confirmYes').className = 'take'; // coral is the price
  }
  $('confirm').hidden = false;
  $('actions').hidden = true;
  $('confirmNo').focus();
}

function closeConfirm(refocus = true) {
  if (!confirming) return;
  const from = confirming;
  confirming = null;
  $('confirm').hidden = true;
  if (state && (state.status === 'open' || state.status === 'final') && state.turnsUsed > 0) $('actions').hidden = false;
  if (refocus) $(from).focus();
}

async function act(action) {
  showError('');
  setBusy(true);
  const gameId = state.id;
  try {
    const view = await api(`/api/game/${gameId}/${action}`, {});
    if (state?.id !== gameId) return;
    setBusy(false);
    render(view);
  } catch (err) {
    const now = moveMayHaveHappened(err) ? await gameNow(gameId) : null;
    if (state?.id !== gameId) return;
    if (now && (now.status !== state.status || now.history.length !== state.history.length)) render(now); // it went through; only the answer was lost
    else showError(moveMayHaveHappened(err) && !now ? UNSURE : say(err));
  } finally {
    setBusy(false);
    if (state?.id === gameId) focusAfterMove();
  }
}

// Share (H10). On a phone the system share sheet gets the card and the text;
// anywhere else, or if the sheet fails, the text is copied; and if copying is
// blocked too, the text is put on the page to copy by hand. The player always
// gets one of the three, or closed the sheet themself.
let sharing = false;
async function share() {
  if (sharing || !state?.result) return;
  sharing = true;
  $('share').setAttribute('aria-busy', 'true'); // not disabled: that would drop keyboard focus
  const game = state;
  const r = game.result;
  // The player's best line goes along only if they ticked the box for this game (v5).
  const bestLine = sharedBestLine(game);
  const base = bestLine ? r.shareWithLine : r.share;
  // The link in the text is this game's challenge (H10); the server adds it when it knows its own address.
  const text = base.split('\n').at(-1).startsWith('Beat my score: ') ? base : `${base}\nBeat my score: ${challengeUrl(r.challenge)}`;
  $('shareText').hidden = true;
  try {
    let done = false;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      const file = await cardFile(game, bestLine);
      try {
        await navigator.share(file && navigator.canShare?.({ files: [file] }) ? { files: [file], text } : { text });
        done = true;
      } catch (err) {
        if (err?.name === 'AbortError') return; // the player closed the sheet
      }
    }
    if (!done) {
      try {
        await navigator.clipboard.writeText(text);
        flash('Copied. Paste it anywhere.');
        done = true;
      } catch {
        $('shareText').value = text;
        $('shareText').hidden = false;
        $('shareText').focus?.();
        $('shareText').select?.();
        flash("Couldn't copy here. Copy it from the box below.", { stay: true });
      }
    }
    // Counted once it worked, not on the tap.
    if (done) api(`/api/game/${game.id}/share`, {}).catch(() => {});
  } finally {
    sharing = false;
    $('share').removeAttribute('aria-busy');
  }
}

// The share card as an image file, or null if it can't be made here.
async function cardFile(view, bestLine) {
  try {
    const c = await cardCanvas(view, { bestLine });
    const blob = await new Promise((done) => c.toBlob(done, 'image/png'));
    return blob ? new File([blob], `haggle-${view.mode === 'practice' ? 'practice' : view.number}.png`, { type: 'image/png' }) : null;
  } catch {
    return null;
  }
}

// The link for a challenge code, on whatever address this page is open at.
function challengeUrl(code) {
  return `${String(location.href || '/').split(/[?#]/)[0]}?challenge=${code}`;
}

// A short line beside Share. The line is a status region that is always on
// the page, so a screen reader hears the words when they are put in.
let flashTimer = null;
function flash(msg, { stay = false } = {}) {
  clearTimeout(flashTimer);
  $('copied').textContent = msg;
  if (!stay) flashTimer = setTimeout(() => { $('copied').textContent = ''; }, 4000);
}

// The stall, the seller and the stamp, drawn by art-ui as images for the share
// card. Each is null if it can't be drawn here, and the card goes without it.
function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function cardArt(view) {
  const art = globalThis.haggleArt;
  if (!art || !view.scenario.look) return {};
  const face = view.status === 'deal' ? 'deal' : 'sad';
  const kind = view.status === 'deal' ? 'deal' : view.ending === 'packed' ? 'packed' : 'walk';
  const [scene, person, stamp, item] = await Promise.all([art.dataUrl('scene', view.scenario), art.dataUrl('portrait', view.scenario, face), art.dataUrl('stamp', { id: kind }), art.dataUrl('item', view.scenario)].map(loadImage));
  return { scene, person, stamp, item };
}

// The share card (H10): a 1080 square with the same picture as the result: the
// stall with the item and the stamp on it and the seller's last price-free line,
// then what was haggled over, the share of the discount won, the bar, the tier
// and the day. No prices.
// cardPlan lists the parts; cardCanvas draws them.
// The address is this page's own; the one-file demo and a local server have none.
const siteName = () => CONFIG.site ?? (/^(localhost$|127\.|\[?::1\]?$)/.test(location.hostname) ? '' : location.host);
const CARD = 1080;
const CARD_STAGE = 560; // how much of the square the stall takes
function cardPlan(view) {
  const r = view.result;
  const day = view.mode === 'practice' ? 'Haggle practice' : `Haggle #${view.number}`;
  const headline = view.status === 'deal' ? `I won ${r.score}% of the discount` : view.ending === 'packed' ? 'They packed up on me' : 'I walked away';
  return [
    { kind: 'stage', h: CARD_STAGE },
    { kind: 'bubble', x: 560, y: 150, w: 460, h: 230, text: r.cardLine },
    { kind: 'headline', x: 540, y: 728, text: headline, item: view.scenario.item },
    { kind: 'bar', x: 90, y: 768, w: 900, h: 74, share: view.status === 'deal' ? r.score / 100 : 0 },
    { kind: 'tier', x: 540, y: 925, text: `${r.tier.emoji} ${r.tier.label}` },
    { kind: 'site', x: 540, y: 1020, text: [day, siteName()].filter(Boolean).join('  ·  ') },
  ];
}

// Words broken into lines no wider than `width` on the canvas, at most
// `maxLines` of them; a word too long for a line is split, and text that
// doesn't fit is cut at a word and ends in `more` ("…" by default).
function canvasLines(g, text, width, maxLines, more = '…') {
  const fits = (t) => g.measureText(t).width <= width;
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const longer = line ? `${line} ${word}` : word;
    if (fits(longer)) { line = longer; continue; }
    if (line) lines.push(line);
    line = word;
    while (line.length > 1 && !fits(line)) {
      let k = line.length - 1;
      while (k > 1 && !fits(line.slice(0, k))) k -= 1;
      lines.push(line.slice(0, k));
      line = line.slice(k);
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  let last = lines[maxLines - 1];
  while (last.length > 1 && !fits(`${last}${more}`)) last = last.includes(' ') ? last.slice(0, last.lastIndexOf(' ')) : last.slice(0, -1);
  return [...lines.slice(0, maxLines - 1), `${last.trimEnd()}${more}`];
}

// Where the best line goes on the share card (v5): a band under the 1080
// square, so the square itself is drawn exactly as it is without a quote.
// The band names no price, the same rule as the rest of the card (H10).
const QUOTE_BAND = { top: CARD, size: 40, lineHeight: 54, maxLines: 5, x: 60, width: CARD - 120 };

async function cardCanvas(view, { bestLine = null } = {}) {
  const pics = await cardArt(view);
  const c = document.createElement('canvas');
  c.width = CARD;
  c.height = CARD;
  const g = c.getContext('2d');
  const font = (w, size, face = '') => `${w} ${size}px ${face}ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  // The quote's lines are measured first: changing the canvas height clears it.
  let quote = null;
  if (bestLine) {
    g.font = `italic ${font(500, QUOTE_BAND.size)}`;
    quote = canvasLines(g, `“${String(bestLine.text).replace(/\s+/g, ' ').trim()}”`, QUOTE_BAND.width - 80, QUOTE_BAND.maxLines, '…”');
    c.height = QUOTE_BAND.top + 90 + quote.length * QUOTE_BAND.lineHeight + 60;
  }
  // The card always wears the daylight colours (styles.css :root).
  const INK = '#221a3a';
  const display = '"Baloo 2", ';
  await document.fonts?.load?.('800 40px "Baloo 2"').catch(() => {}); // a card drawn before the face arrives would fall back
  g.fillStyle = '#e4f1ef';
  g.fillRect(0, 0, CARD, c.height);
  g.textAlign = 'center';
  for (const part of cardPlan(view)) {
    if (part.kind === 'stage') {
      g.save();
      g.beginPath();
      g.rect(0, 0, CARD, part.h);
      g.clip();
      g.fillStyle = '#d3e7e4';
      g.fillRect(0, 0, CARD, part.h);
      if (pics.scene) g.drawImage(pics.scene, -54, -34, CARD * 1.1, CARD * 0.825); // oversize, so its round corners stay outside
      if (pics.person) g.drawImage(pics.person, 20, part.h - 500, 500, 500);
      else { g.font = font(400, 220); g.fillStyle = INK; g.fillText(view.scenario.emoji, 270, part.h - 160); }
      if (pics.item) g.drawImage(pics.item, 830, part.h - 190, 180, 180);
      g.restore();
      if (pics.stamp) {
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.roundRect(530, part.h - 140, 270, 168, 34);
        g.fill();
        g.drawImage(pics.stamp, 530, part.h - 140, 270, 168);
      }
    } else if (part.kind === 'bubble') {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.roundRect(part.x, part.y, part.w, part.h, [8, 40, 40, 40]);
      g.fill();
      g.fillStyle = INK;
      g.font = font(500, 36);
      canvasLines(g, `“${String(part.text).replace(/\s+/g, ' ').trim()}”`, part.w - 60, 4, '…”').forEach((line, i, all) => g.fillText(line, part.x + part.w / 2, part.y + part.h / 2 + 12 + (i - (all.length - 1) / 2) * 46));
    } else if (part.kind === 'headline') {
      g.fillStyle = '#4d4766';
      g.font = font(600, 38);
      g.fillText(canvasLines(g, part.item, 940, 1)[0], part.x, part.y - 86);
      g.fillStyle = INK;
      g.font = font(800, 78, display);
      g.fillText(part.text, part.x, part.y);
    } else if (part.kind === 'bar') {
      g.save();
      g.beginPath();
      g.roundRect(part.x, part.y, part.w, part.h, part.h / 2);
      g.clip();
      g.fillStyle = '#ffffff';
      g.fillRect(part.x, part.y, part.w, part.h);
      g.fillStyle = '#0c625c';
      g.fillRect(part.x, part.y, part.w * part.share, part.h);
      g.restore();
    } else if (part.kind === 'tier') {
      g.fillStyle = INK;
      g.font = font(800, 66, display);
      g.fillText(part.text, part.x, part.y);
    } else if (part.kind === 'site') {
      g.fillStyle = '#4d4766';
      g.font = font(600, 34);
      g.fillText(part.text, part.x, part.y);
    }
  }
  if (quote) drawQuoteBand(g, font, quote, c.height);
  return c;
}

// The best line on the share card (v5): the player's own bubble under the
// square, a label and the wrapped quote. No price: the card never shows one.
function drawQuoteBand(g, font, lines, height) {
  const { top, x, width, size, lineHeight } = QUOTE_BAND;
  g.save();
  g.beginPath();
  g.roundRect(x, top, width, height - top - 40, [36, 36, 8, 36]);
  g.fillStyle = '#55348a';
  g.fill();
  g.restore();
  g.textAlign = 'left';
  g.fillStyle = '#ffffff';
  g.font = font(700, 26);
  g.fillText('My best line', x + 40, top + 54);
  g.font = `italic ${font(500, size)}`;
  lines.forEach((l, i) => g.fillText(l, x + 40, top + 54 + 54 + i * lineHeight));
}

// A short burst of confetti for a Shark or a Legend.
function confetti() {
  if (reducedMotion) return;
  const c = $('confetti');
  const g = c.getContext('2d');
  c.width = innerWidth * devicePixelRatio;
  c.height = innerHeight * devicePixelRatio;
  c.style.display = 'block';
  g.scale(devicePixelRatio, devicePixelRatio);
  const colors = ['#0c625c', '#4fd0bf', '#ff8a73', '#bda5f2', '#55348a'];
  const bits = Array.from({ length: 140 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 120,
    y: innerHeight * 0.35,
    vx: (Math.random() - 0.5) * 12,
    vy: -Math.random() * 12 - 4,
    r: Math.random() * Math.PI,
    s: 5 + Math.random() * 6,
    c: colors[Math.floor(Math.random() * colors.length)],
  }));
  const startAt = performance.now();
  const frame = (t) => {
    g.clearRect(0, 0, innerWidth, innerHeight);
    for (const b of bits) {
      b.vy += 0.35;
      b.x += b.vx;
      b.y += b.vy;
      b.r += 0.2;
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.r);
      g.fillStyle = b.c;
      g.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2);
      g.restore();
    }
    if (t - startAt < 2200) requestAnimationFrame(frame);
    else { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); c.style.display = 'none'; }
  };
  requestAnimationFrame(frame);
}

// The character count only shows near the limit, so it isn't one more thing to read.
let atLimit = false;
function updateCount() {
  const n = $('msg').value.length;
  $('count').hidden = n < 200;
  $('count').textContent = `${n} / 280`;
  // Said once when the box is full: typing past it does nothing, with no other sign.
  if (n >= 280 && !atLimit) announce('That is the longest a message can be: 280 characters.');
  atLimit = n >= 280;
}

// ---- practice ----

let startingPractice = false;
// Start a practice game and put it on screen. Returns an error message, '' if
// it started, or null if nothing was tried (another start or a reply is under way).
async function openPractice(body) {
  if (startingPractice || $('send').disabled) return null; // one start at a time, and not mid-reply
  startingPractice = true;
  try {
    const view = await api('/api/practice', body);
    lastAsk = view.ask;
    showView('play', { focus: false });
    render(view, { fresh: true });
    $('msg').focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
    return '';
  } catch (err) {
    return say(err);
  } finally {
    startingPractice = false;
  }
}

async function startPractice(body) {
  clearAlert('panel-practice');
  const problem = await openPractice(body);
  if (problem) alertIn('panel-practice', problem);
}

// ---- a friend's challenge ----
// A link like /?challenge=K7QM2 lands on a card that says what the friend
// claims to have scored. Taking it starts the same item, mood and difficulty
// as a practice game. Today's item waits until today's own game is finished.
let challengeCode = params.get('challenge'); // from the link, or typed under Practice
let dailyChallenge = null; // a same-day challenge code to attach to today's game (H10)

async function loadChallenge() {
  if (!challengeCode) return;
  try {
    challenge = await api(`/api/challenge?code=${encodeURIComponent(challengeCode)}`);
  } catch (err) {
    // Only the server saying the code is bad makes it a broken link; anything else can be tried again.
    challenge = { error: say(err), retry: err.code !== 'bad_challenge' };
  }
  renderChallengeCard();
}

function renderChallengeCard() {
  const c = challenge;
  $('challengeCard').hidden = !c;
  if (!c) return;
  const broken = Boolean(c.error);
  $('challengeTitle').textContent = c.retry ? "Couldn't open this challenge" : broken ? "This challenge link doesn't work" : 'A neighbour has challenged you';
  $('challengeLine').textContent = broken ? c.error : c.line;
  $('challengeNote').hidden = broken;
  $('challengeLocked').textContent = c.lockedLine || '';
  // Same day (H10): the card plays today's game, or shows both scores once it is done.
  if (!broken && c.versus) $('challengeLine').textContent = `You ${c.versus.you}, them ${c.versus.them.status === 'deal' ? c.versus.them.score : 'no deal'}.`;
  $('challengeGo').textContent = c.retry ? 'Try again' : c.daily ? "Play today's game" : 'Take the challenge';
  $('challengeGo').hidden = (broken && !c.retry) || Boolean(c.locked) || Boolean(c.versus);
  $('challengeToday').hidden = !c.locked;
  $('challengeSkip').textContent = broken && !c.retry ? 'OK' : 'Not now';
}

// Put the card away. `forget` also drops the code from the address bar, so a
// reload doesn't bring a finished or declined challenge back.
function closeChallenge(forget) {
  // Hiding the card under the keyboard would drop focus to the page, so send it
  // to the message box, or to More when there is no game to type in.
  const hadFocus = $('challengeCard').contains?.(document.activeElement);
  $('challengeCard').hidden = true;
  if (hadFocus) ($('composer').hidden ? $('moreBtn') : $('msg')).focus?.();
  if (!forget) return;
  challenge = null;
  params.delete('challenge');
  const rest = params.toString();
  window.history?.replaceState?.(null, '', `${location.pathname || '/'}${rest ? `?${rest}` : ''}`);
}

async function takeChallenge() {
  if (challenge?.retry) { await loadChallenge(); return; }
  if (!challenge?.code) return;
  if (challenge.daily) {
    // Today's own game, with the friend's claim attached: one tap to the seller.
    dailyChallenge = challenge.code;
    closeChallenge(true);
    showView('play', { focus: false });
    if (state?.id && state.mode !== 'practice' && (state.status === 'open' || state.status === 'final')) {
      try { render(await api(`/api/game${dayParam}`, { challenge: dailyChallenge })); } catch (err) { showError(say(err)); }
    }
    $('msg').focus();
    return;
  }
  const problem = await openPractice({ challenge: challenge.code });
  if (problem === null) return; // nothing was tried, so the card stays for another go
  if (problem) $('challengeLocked').textContent = problem;
  else closeChallenge(true);
}

// A code typed under Practice works like a link: the friend's link may not open
// everywhere (inside the demo page, for one), but five letters can always be typed.
async function openCode(event) {
  event.preventDefault();
  const code = $('codeInput').value.trim();
  if (!code) return;
  challengeCode = code;
  showView('play', { focus: false });
  await loadChallenge();
  $('challengeTitle').focus?.();
}

function clearAlert(panelId) {
  $(panelId).querySelector('.panel-error')?.remove();
}

function alertIn(panelId, msg) {
  let p = $(panelId).querySelector('.panel-error');
  if (!p) {
    p = el('p', { class: 'error panel-error', role: 'alert' });
    $(panelId).prepend(p);
  }
  p.textContent = msg;
}

async function loadPractice() {
  clearAlert('panel-practice');
  try {
    const a = await api('/api/items');
    $('itemGrid').replaceChildren(...a.items.map((s) => {
      const b = el('button', { type: 'button', class: 'tile-btn', title: s.lockedToday ? "Today's item: play it for real first" : `Practise on: ${s.item}` },
        itemArt(s),
        el('span', { class: 'tile-name', text: s.item }),
        el('span', { class: 'muted small', text: s.lockedToday ? "Today's item" : s.best === null ? money(s.list, s.priceUnit) : `Best ${s.best}` }));
      b.disabled = Boolean(s.lockedToday);
      b.addEventListener('click', () => startPractice({ scenarioId: s.id }));
      return b;
    }));
  } catch (err) {
    alertIn('panel-practice', say(err));
  }
}

// ---- record ----
async function loadRecord() {
  clearAlert('panel-record');
  try {
    const r = await api('/api/me');
    $('recName').textContent = r.name;
    $('recEmpty').hidden = r.played > 0 || r.practiceGames > 0;
    const tiles = [
      ['Played', r.played],
      ['Deals', r.played ? `${Math.round((100 * r.deals) / r.played)}%` : '–'],
      ['Average', r.avgScore ?? '–'],
      ['Best', r.bestScore ?? '–'],
      ['Streak', r.currentStreak],
      ['Best streak', r.bestStreak],
      ['Practice', r.practiceGames],
      ['Items tried', r.itemsPlayed],
    ];
    $('recTiles').replaceChildren(...tiles.map(([k, v]) => el('div', { class: 'tile' }, el('div', { class: 'muted small', text: k }), el('div', { class: 'v', text: String(v) }))));
    const rain = r.rainChecks;
    $('recRainCount').textContent = `☂️ ${rain.held ? rain.held : 'No'} rain check${rain.held === 1 ? '' : 's'}${rain.held ? '' : ' yet'}`;
    $('recRainNote').textContent = `Every ${rain.every} days in a row earns one, and you can hold ${rain.max}. Miss a day and one is spent for you, so your streak carries on.${rain.used ? ` Used so far: ${rain.used}.` : ''}`;
    const max = Math.max(1, ...r.histogram.map((b) => b.count));
    $('recHist').setAttribute('aria-label', r.histogram.map((b) => `${b.label}: ${b.count}`).join(', '));
    $('recHist').replaceChildren(...r.histogram.map((b) => el('div', { class: 'bar-col' },
      el('div', { class: 'bar-n small', text: b.count ? String(b.count) : '' }),
      el('div', { class: 'bar', style: `height:${Math.round((b.count / max) * 100)}%` }),
      el('div', { class: 'muted small', text: b.label }))));
    $('recTiers').replaceChildren(...r.tiers.map((t) => el('li', { class: t.count ? 'tier-pill' : 'tier-pill none' },
      el('span', { class: 'tier-emoji', 'aria-hidden': 'true', text: t.emoji }), el('span', { text: t.label }), el('strong', { text: String(t.count) }))));
    const got = r.achievements.filter((a) => a.earned).length;
    $('achCount').textContent = `${got} of ${r.achievements.length}`;
    $('achList').replaceChildren(...r.achievements.map((a) => el('li', { class: a.earned ? 'earned' : 'locked' },
      el('span', { class: 'ach-emoji', text: a.earned ? a.emoji : '🔒' }),
      el('span', {}, el('strong', { text: a.label }), el('br'), el('span', { class: 'muted small', text: a.desc })))));
  } catch (err) {
    alertIn('panel-record', say(err));
  }
}

// ---- journal ----
function chapterItem(c, main, speaker) {
  const lines = el('ol', { class: 'lines' }, ...c.lines.map((l) => el('li', { class: l.who === 'you' ? 'line you' : 'line' },
    el('span', { class: 'who', text: l.name }), document.createTextNode(l.text))));
  const summary = el('summary', {},
    speaker ? portrait(speaker) : '',
    el('span', { class: 'chapter-title', text: c.title }),
    el('span', { class: 'muted small', text: main ? 'Main story' : c.name }));
  return el('li', { class: main ? 'chapter main' : 'chapter' }, el('details', {}, summary, lines));
}

// "Ana", "Ana and Bo", "Ana, Bo and Cy".
function listOf(names) {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

// Everyone not met yet is drawn as the same dark outline, so it gives nothing away.
const STRANGER = { skin: 2, hair: 'short', hairColor: '#3a2a20', accessory: 'none', facialHair: 'none', top: 'tee', topColor: '#77728d', age: 'adult' };

function neighbourCard(n) {
  if (!n.met) {
    // A silhouette: who they are stays hidden, what they sell says where to find them.
    return el('li', { class: 'neighbour unmet' },
      portrait({ id: n.id, emoji: '👤', look: STRANGER }, { silhouette: true }),
      el('div', { class: 'grow' }, el('strong', { text: 'Not met yet' }), el('br'), el('span', { class: 'muted small', text: `Selling: ${n.emoji} ${n.item}` })));
  }
  const body = el('div', { class: 'grow' }, el('strong', { text: n.name }), el('br'), el('span', { class: 'muted small', text: `${n.emoji} ${n.item}` }));
  if (n.bio) body.append(el('p', { class: 'small', text: n.bio }));
  if (n.neighbors?.length) body.append(el('p', { class: 'muted small', text: `Talks about ${listOf(n.neighbors)}.` }));
  if (n.lastTime) body.append(el('p', { class: 'last-time small', text: n.lastTime }));
  if (n.secretFound) {
    body.append(el('p', { class: 'secret found small' }, el('span', { class: 'chip small', text: '🗝️ Secret found' }), document.createTextNode(` ${n.reveal}`)));
  } else if (n.tell) {
    body.append(el('p', { class: 'secret small' }, el('span', { class: 'chip small', text: 'Clue' }), document.createTextNode(` ${n.tell}`)));
  }
  return el('li', { class: n.secretFound ? 'neighbour met found' : 'neighbour met' }, portrait(n, { expression: n.secretFound ? 'happy' : 'neutral' }), body);
}

async function loadJournal() {
  clearAlert('panel-journal');
  try {
    const j = await api('/api/journal');
    const story = j.story;
    $('storyTitle').textContent = story.title;
    $('storyPremise').textContent = story.premise;
    const next = story.milestones.next;
    const goal = next ? next.at : j.total;
    const have = Math.min(j.met, goal);
    $('storyBar').setAttribute('aria-valuemax', String(goal));
    $('storyBar').setAttribute('aria-valuenow', String(have));
    $('storyFill').style.cssText = `width:${Math.round((100 * have) / goal)}%`; // CSSOM, so the strict CSP allows it
    $('storyProgress').textContent = next
      ? `${have} of ${next.at} neighbours to the next chapter${next.title ? `: ${next.title}` : ''}.`
      : `${j.met} of ${j.total} neighbours met. You have every chapter of the main story.`;
    const opal = { id: 'narrator', emoji: '📰', look: story.narrator.look };
    const byId = new Map(j.neighbours.map((n) => [n.id, n]));
    const chapters = [...story.milestones.reached.map((m) => chapterItem(m, true, opal)), ...story.chapters.map((c) => chapterItem(c, false, byId.get(c.id)))];
    $('storyChapters').replaceChildren(...chapters);
    $('storyEmpty').hidden = chapters.length > 0;
    $('journalCount').textContent = `${j.met} of ${j.total} met · ${j.secretsFound} secret${j.secretsFound === 1 ? '' : 's'} found`;
    $('neighbourGrid').replaceChildren(...j.neighbours.map(neighbourCard));
  } catch (err) {
    alertIn('panel-journal', say(err));
  }
}

// ---- leagues ----
// Friend leagues only (H11): there is no board for everyone.
let board = store('haggle:board') || ''; // the code of the league on show, or '' before you are in one
let myLeagues = [];
let leaveArmed = false;

function setBoard(code) {
  board = code;
  store('haggle:board', code);
  disarmLeave();
}

function leagueSay(msg, isError = false) {
  $('leagueMsg').className = isError ? 'small error' : 'small';
  $('leagueMsg').textContent = msg;
}

function disarmLeave() {
  leaveArmed = false;
  $('leagueLeave').textContent = 'Leave league';
  $('leagueNote').textContent = '';
}

function renderBoardPick() {
  const options = myLeagues.map((l) => ({ code: l.code, label: l.name }));
  $('boardPick').hidden = options.length < 2;
  $('boardPick').replaceChildren(...options.map((o) => {
    const b = el('button', { type: 'button', 'aria-pressed': String(o.code === board), text: o.label });
    b.addEventListener('click', () => { setBoard(o.code); loadBoard(); });
    return b;
  }));
}

async function loadBoard() {
  clearAlert('panel-leagues');
  try {
    const mine = await api('/api/leagues');
    myLeagues = mine.leagues;
    if (!myLeagues.some((l) => l.code === board)) setBoard(myLeagues[0]?.code || ''); // you left it, it closed, or none was picked yet
    renderBoardPick();
    $('leagueCount').textContent = `${myLeagues.length} of ${mine.limits.perVisitor}`;
    const full = myLeagues.length >= mine.limits.perVisitor;
    $('leagueCreateBtn').disabled = full;
    $('leagueJoinBtn').disabled = full;
    if (full) leagueSay(`You're in ${mine.limits.perVisitor} leagues, the most at once. Leave one to start or join another.`);

    $('boardCard').hidden = !board;
    if (!board) return;
    const showing = board;
    const query = new URLSearchParams(dayParam.slice(1));
    query.set('league', showing);
    const b = await api(`/api/leaderboard?${query}`);
    if (showing !== board) return; // another league was picked meanwhile
    const league = b.league;
    $('boardTitle').textContent = `Today in ${league.name}`;
    $('leagueCode').textContent = league.code;
    const nobody = 'Nobody in this league has finished today yet. Be the first.';
    $('boardRows').replaceChildren(...(b.entries.length ? b.entries.map((e) => el('tr', { class: e.you ? 'you' : '' },
      el('td', { text: String(e.rank) }), el('td', { text: e.you ? `${e.name} (you)` : e.name }), el('td', { text: String(e.turns) }), el('td', { text: String(e.score) }))) : [el('tr', {}, el('td', { colspan: '4', class: 'muted', text: nobody }))]));
    const played = `${b.total} of ${league.members} member${league.members === 1 ? '' : 's'} played today. `;
    $('boardYou').textContent = played + (b.you.rank ? `You're #${b.you.rank} of ${b.total} today as ${b.you.name}.` : `You'll show up as ${b.you.name} once you finish today's item.`);
  } catch (err) {
    $('leagueCreateBtn').disabled = false; // the server still enforces every limit
    $('leagueJoinBtn').disabled = false;
    alertIn('panel-leagues', say(err));
  }
}

async function leagueAction(path, body, done) {
  leagueSay('');
  $('leagueCreateBtn').disabled = true;
  $('leagueJoinBtn').disabled = true;
  try {
    const league = await api(path, body);
    setBoard(league.code);
    await loadBoard(); // also turns the buttons back on, unless you are now in as many leagues as allowed
    leagueSay(done(league));
  } catch (err) {
    $('leagueCreateBtn').disabled = false;
    $('leagueJoinBtn').disabled = false;
    leagueSay(say(err), true);
  }
}

$('leagueCreate').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('leagueName').value.trim();
  $('leagueName').setAttribute('aria-invalid', String(!name));
  if (!name) { $('leagueName').focus(); return leagueSay('Give your league a name first.', true); }
  return leagueAction('/api/league', { name }, (l) => {
    $('leagueName').value = '';
    return `${l.name} is ready. Send your friends the code ${l.code}.`;
  });
});
for (const id of ['leagueName', 'leagueJoinCode']) $(id).addEventListener('input', () => $(id).removeAttribute('aria-invalid'));
$('leagueJoin').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = $('leagueJoinCode').value.trim();
  $('leagueJoinCode').setAttribute('aria-invalid', String(!code));
  if (!code) { $('leagueJoinCode').focus(); return leagueSay('Type the six-character code you were sent.', true); }
  return leagueAction('/api/league/join', { code }, (l) => {
    $('leagueJoinCode').value = '';
    return `You're in ${l.name}.`;
  });
});
$('leagueCopy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(board);
    $('leagueNote').textContent = 'Code copied';
  } catch {
    $('leagueNote').textContent = 'Could not copy here. The code is shown on the left.';
  }
});
// Leaving takes two taps, because a league closes for good when its last member goes.
$('leagueLeave').addEventListener('click', async () => {
  if (!board) return;
  if (!leaveArmed) {
    leaveArmed = true;
    $('leagueLeave').textContent = 'Tap again to leave';
    $('leagueNote').textContent = 'Press again to leave this league.';
    return;
  }
  const name = myLeagues.find((l) => l.code === board)?.name || 'the league';
  try {
    await api('/api/league/leave', { code: board });
    setBoard('');
    await loadBoard();
    leagueSay(`You left ${name}.`);
  } catch (err) {
    disarmLeave();
    leagueSay(say(err), true);
  }
});

// ---- how to play ----
// Only when asked for, from the ? button (H3): the game teaches itself by playing.
function openHelp() {
  $('help').hidden = false;
  $('helpClose').focus();
}

function closeHelp() {
  $('help').hidden = true;
  $('helpBtn').focus();
}

$('helpBtn').addEventListener('click', openHelp);
// The mood chip says the mood; a tap shows what it means today.
$('moodChip').addEventListener('click', () => {
  const open = $('moodHint').hidden;
  $('moodHint').hidden = !open;
  $('moodChip').setAttribute('aria-expanded', String(open));
});
$('helpClose').addEventListener('click', closeHelp);
$('help').addEventListener('click', (e) => { if (e.target === $('help')) closeHelp(); });
$('help').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeHelp();
  if (e.key === 'Tab') { e.preventDefault(); $('helpClose').focus(); } // one control: keep focus inside
});

// ---- opener chips (H3) ----
// Each drops a line into the box, to send as it is or to edit first.
const OPENERS = {
  condition: () => 'Hi! Before we talk price, does it have any flaws I should know about?',
  comparison: () => "I've seen similar ones listed for less. Is there any room on the price?",
  friendly: () => 'Hi! Thanks for listing this, it looks great. Is the price flexible at all?',
};
for (const b of document.querySelectorAll('[data-opener]')) {
  b.addEventListener('click', () => {
    if (!state) return;
    $('msg').value = OPENERS[b.dataset.opener](state.scenario);
    updateCount();
    $('msg').focus();
  });
}

// ---- start ----
async function boot({ quiet = false } = {}) {
  renderSoundButton();
  renderTheme();
  renderContrast();
  $('more-leagues').hidden = !CONFIG.leagues;
  $('retry').hidden = true;
  try {
    today = await api(`/api/today${dayParam}`);
    renderStreak(today.streak);
    if (today.game) {
      lastAsk = today.game.ask;
      render(today.game, { fresh: true });
    } else {
      showToday();
    }
  } catch (err) {
    if (quiet) return; // a refresh behind the player's back leaves the page as it was
    $('item').textContent = "Can't load today's item";
    $('blurb').textContent = say(err);
    $('retry').hidden = false;
  }
  await loadChallenge();
}
$('retry').addEventListener('click', () => {
  $('retry').hidden = true;
  $('item').textContent = 'Loading today\'s item…';
  $('blurb').textContent = '';
  boot();
});
// The countdown reached zero: the new item is up.
$('nextGo').addEventListener('click', () => {
  $('nextGo').hidden = true;
  boot();
});
// A page left open past midnight Eastern still shows yesterday's item. When it
// comes back into view with no game started, load the new day's.
document.addEventListener?.('visibilitychange', () => {
  if (document.hidden || state?.id || !today?.resetsAt || Date.now() < Date.parse(today.resetsAt)) return;
  boot({ quiet: true });
});
// A bug in the page should never leave a frozen screen with no word about it.
for (const type of ['error', 'unhandledrejection']) {
  globalThis.addEventListener?.(type, (e) => {
    if (type === 'error' && e.filename && !String(e.filename).startsWith(location.origin)) return; // someone else's script (an extension)
    if (/\b(chrome|moz|safari-web)-extension:\/\//.test(String(e.reason?.stack ?? ''))) return; // and its failed promises
    const line = 'Something went wrong on this page. Reload it: your game is saved.';
    if ($('game').hidden) $('blurb').textContent = line;
    else showError(line);
  });
}

// Today's item with its seller already talking, before any game exists. The
// page shows it as a game that hasn't started (id null); the first message
// starts the real one (sendMessage).
function showToday() {
  lastAsk = today.scenario.list;
  render({
    id: null,
    number: today.number,
    day: today.day,
    mode: 'daily',
    difficulty: 'normal',
    mood: today.mood,
    status: 'open',
    ask: today.scenario.list,
    list: today.scenario.list,
    turnsUsed: 0,
    turnsLeft: 5,
    maxTurns: 5,
    history: [{ role: 'seller', text: today.opening, ask: today.scenario.list }],
    scenario: today.scenario,
    result: null,
    seller: today.seller,
    streak: today.streak,
  }, { fresh: true });
}
$('backToday').addEventListener('click', async () => {
  today = await api(`/api/today${dayParam}`).catch(() => today);
  if (today?.game) { lastAsk = today.game.ask; render(today.game, { fresh: true }); } else showToday();
});
$('composer').addEventListener('submit', sendMessage);
$('msg').addEventListener('input', updateCount);
$('msg').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $('composer').requestSubmit();
  }
});
$('accept').addEventListener('click', () => openConfirm('accept'));
$('confirmNo').addEventListener('click', () => closeConfirm());
$('confirmYes').addEventListener('click', () => {
  const action = confirming;
  if (!action) return;
  closeConfirm(false);
  act(action);
});
$('confirm').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeConfirm();
});
// On a phone the on-screen keyboard covers the bottom of the page; while it is
// up, "Take it" and "Walk away" step aside so a thumb can't hit them by mistake.
const coarse = matchMedia('(pointer: coarse)').matches;
$('msg').addEventListener('focus', () => { if (coarse) document.body.classList?.add('kbd-open'); });
$('msg').addEventListener('blur', () => document.body.classList?.remove('kbd-open'));
// Pressing a button near the box must not take the focus out of it: that puts the
// listing back, the page moves under the finger, and the tap lands on nothing. On a
// phone "Send" did nothing for this reason (2026-12-22).
document.querySelector('.dock')?.addEventListener?.('mousedown', (e) => { if (e.target !== $('msg')) e.preventDefault(); });
$('walk').addEventListener('click', () => openConfirm('walk'));
$('share').addEventListener('click', share);
$('challengeGo').addEventListener('click', takeChallenge);
$('codeForm').addEventListener('submit', openCode);
$('challengeSkip').addEventListener('click', () => closeChallenge(true));
// Today's game first. The card comes back by itself once that game is finished.
$('challengeToday').addEventListener('click', () => {
  closeChallenge(false);
  if (state?.status === 'open') $('msg').focus();
});
$('practiceMore').addEventListener('click', () => {
  if (state?.mode === 'practice') startPractice({ scenarioId: state.scenario.id });
  else showView('practice');
});
$('theme').addEventListener('click', () => {
  theme.night = !theme.night;
  store('haggle:theme', theme.night ? 'night' : 'day');
  renderTheme();
});
$('contrast').addEventListener('click', () => {
  contrast.on = !contrast.on;
  store('haggle:contrast', contrast.on ? 'on' : 'off');
  renderContrast();
});
function setSound(on) {
  sound.on = on;
  sound.unlocked = true; // only ever called from a tap or a key
  store('haggle:sound', on ? 'on' : 'off');
  renderSoundButton();
  sound.play('send');
}
$('sound').addEventListener('click', () => {
  setSound(!sound.on);
});
$('soundHint').addEventListener('click', () => {
  $('soundHint').hidden = true;
  setSound(true);
  $('msg').focus();
});
$('moreBtn').addEventListener('click', () => ($('moreMenu').hidden ? openMore() : closeMore()));
for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => showView(b.dataset.view));
// The menu also closes when focus or a tap goes somewhere else on the page, so
// it never sits open behind the keyboard user's back.
$('moreMenu').addEventListener('focusout', (e) => {
  const to = e.relatedTarget;
  if (to && !$('moreMenu').contains(to) && to !== $('moreBtn')) closeMore(false);
});
document.addEventListener?.('click', (e) => {
  if ($('moreMenu').hidden || $('moreMenu').contains(e.target) || $('moreBtn').contains(e.target)) return;
  closeMore(false);
});
// The menu closes on Escape, and the arrow keys move through it.
$('moreMenu').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault?.(); closeMore(); return; }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault?.();
  const items = [...document.querySelectorAll('#moreMenu button')].filter((x) => !x.hidden);
  const at = items.indexOf(document.activeElement);
  items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus?.();
});

boot();
