// Reading and writing prices.
//
// The game never trusts prose for money. Player offers are parsed here, and
// the seller's reply text is checked here before anyone sees it. The actual
// deal price always comes from validated numbers in engine.js, never from text.

// Words after a number that mean it is not money ("78k miles", "200 records",
// "4K video"). A unit word after a number always wins, even after a $ or a k.
const UNIT_WORDS = new Set([
  'mile', 'miles', 'mi', 'km', 'kms', 'kilometer', 'kilometers', 'kilometre', 'kilometres', 'mph', 'kph', 'mpg',
  'year', 'years', 'yr', 'yrs', 'month', 'months', 'mo', 'mos', 'week', 'weeks', 'wk', 'wks', 'day', 'days',
  'hour', 'hours', 'hr', 'hrs', 'minute', 'minutes', 'min', 'mins', 'second', 'seconds', 'sec', 'secs', 'decade', 'decades',
  'record', 'records', 'lp', 'lps', 'track', 'tracks', 'song', 'songs', 'game', 'games', 'page', 'pages',
  'cm', 'mm', 'm', 'meter', 'meters', 'metre', 'metres', 'in', 'inch', 'inches', 'ft', 'foot', 'feet', 'yard', 'yards', 'yd', 'yds',
  'sq', 'sqft', 'acre', 'acres', 'lb', 'lbs', 'pound', 'pounds', 'kg', 'kgs', 'g', 'gram', 'grams', 'oz', 'ounce', 'ounces',
  'ml', 'l', 'liter', 'liters', 'litre', 'litres', 'gallon', 'gallons', 'gal',
  'gb', 'tb', 'mb', 'kb', 'ghz', 'mhz', 'hz', 'fps', 'mp', 'megapixel', 'megapixels', 'mah', 'wh', 'w', 'watt', 'watts', 'v', 'volt', 'volts',
  'hp', 'cc', 'rpm', 'psi', 'deg', 'degree', 'degrees', 'percent', 'pct',
  'p', 'video', 'resolution', 'footage', 'screen', 'monitor', 'tv', 'display', 'hdr',
  'people', 'person', 'guest', 'guests', 'kid', 'kids', 'child', 'children', 'dog', 'dogs', 'cat', 'cats',
  'time', 'times', 'ride', 'rides', 'flight', 'flights', 'owner', 'owners', 'scratch', 'scratches', 'link', 'links',
  'speed', 'speeds', 'gear', 'gears', 'string', 'strings', 'fret', 'frets', 'key', 'keys', 'core', 'cores', 'thread', 'threads',
  'cycle', 'cycles', 'charge', 'charges', 'battery', 'batteries', 'controller', 'controllers', 'piece', 'pieces', 'item', 'items',
  'bed', 'beds', 'bedroom', 'bedrooms', 'bath', 'baths', 'floor', 'floors', 'story', 'stories', 'storey', 'storeys',
  'review', 'reviews', 'star', 'stars', 'point', 'points', 'follower', 'followers', 'view', 'views', 'like', 'likes',
  'wedding', 'weddings', 'session', 'sessions', 'lesson', 'lessons', 'step', 'steps', 'calorie', 'calories', 'eyepiece', 'eyepieces',
  'pm', 'am', 'st', 'nd', 'rd', 'th', 'x', 'series', 'model', 'gen', 'generation', 'edition', 'version',
]);

// Words that may follow a "13k" and leave it money ("13k cash", "13k for it").
// After a k, any other word ("78k miles", "4k video") means it is not a price.
const AFTER_K_OK = new Set([
  'cash', 'for', 'and', 'or', 'is', 'it', 'would', 'could', 'can', 'tops', 'max', 'firm', 'final', 'flat', 'even', 'total', 'all',
  'then', 'now', 'today', 'tonight', 'sound', 'sounds', 'seems', 'if', 'but', 'ok', 'okay', 'please', 'work', 'works', 'deal',
  'dollars', 'dollar', 'bucks', 'usd', 'off', 'less', 'out', 'right', 'with', 'so', 'as', 'that', 'thats', 'i',
  'we', 'you', 'on', 'the', 'a', 'to', 'cool', 'fair', 'good',
]);

// The word before a bare number that makes it a label, not a price ("model 3", "room 204").
const LABEL_BEFORE = new Set(['model', 'serial', 'room', 'apt', 'apartment', 'unit', 'zip', 'no', 'number', 'page', 'track', 'version',
  'gen', 'series', 'size', 'mark', 'ref', 'reference', 'lot', 'order', 'ticket', 'flight', 'route', 'highway', 'exit', 'mile', 'mileage',
  'odometer']);

// A minus sign only counts when it touches the number or the $ ("-500", "$-500", "−$500").
const NUMBER_RE = /([-−–])?(\$)?([-−–])?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*(k\b|thousand\b|grand\b)?(\s*%|\s*[a-z]+)?/gi;

// Things that look like numbers but never are money: phone numbers, clock
// times, dates, version strings. They are blanked out before reading.
const NOT_MONEY_RE = [
  /\+?\d{1,2}[\s.-]\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g, // +1 555 123 4567
  /\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g, // (555) 123-4567, 555.123.4567
  /\b\d{3}[\s.-]\d{4}\b/g, // 555-1234
  /\b\d{1,2}:\d{2}(?::\d{2})?\b/g, // 5:30
  /\b\d{1,4}[/.]\d{1,2}[/.]\d{1,4}\b/g, // 12/15/2026, 2026.12.15
  /\b\d{1,2}\/\d{1,2}\b/g, // 12/15
  /\b\d+(?:\.\d+){2,}\b/g, // 1.2.3
];

/** Normalize odd characters (full-width digits, unusual spaces) to plain ASCII where possible. */
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/[​-‍⁠﻿]/g, '') // zero-width characters
    .replace(/[  -   　]/g, ' ');
}

const YEAR_CONTEXT = new Set(['a', 'an', 'the', 'in', 'from', 'since', 'of', 'my', 'used', 'this', 'that', 'its', 'your', 'their', 'old', 'vintage', 'circa', 'until', 'by', 'before', 'after']);

/** Bare numbers that appear in an item's own description ("2018", "200 records") are not prices. */
export function itemNumbers(scenario) {
  const text = [scenario.item, scenario.blurb, ...(scenario.details || []).map((d) => `${d.label} ${d.text}`)].join(' ');
  return new Set((text.match(/\d[\d,]*/g) || []).map((n) => Number(n.replace(/,/g, ''))));
}

function blankNotMoney(src) {
  let out = src;
  for (const re of NOT_MONEY_RE) out = out.replace(re, (m) => ' '.repeat(m.length));
  return out;
}

/**
 * Find the money amounts in a message.
 * Returns [{ amount, dollarSign, start, end }], start and end being where the
 * amount sits in the normalized text. Negative numbers are ignored.
 * A number followed by a unit word ("78k miles", "56 cm") is never money.
 * A bare number (no $ and no k) only counts when it is in a plausible price
 * range for this item and isn't a year, a label or one of the item's own numbers.
 */
export function parseAmounts(text, { list, ignore } = {}) {
  const out = [];
  const src = blankNotMoney(normalize(text));
  NUMBER_RE.lastIndex = 0;
  let m;
  while ((m = NUMBER_RE.exec(src)) !== null) {
    const [, minusBefore, dollar, minusAfter, intPart, frac, mult, trailing] = m;
    // A dash right after a digit is a range ("$12,000-$13,000"), not a minus sign.
    const rangeDash = minusBefore && (/\d/.test(src[m.index - 1] || '') || /\s/.test(src[m.index + 1] || ''));
    if ((minusBefore && !rangeDash) || minusAfter) continue; // negative numbers are never offers
    let amount = Number(intPart.replace(/,/g, '')) + (frac ? Number(`0.${frac}`) : 0);
    if (mult) amount *= 1000;
    if (!Number.isFinite(amount)) continue;
    const hasMoneyMark = Boolean(dollar) || Boolean(mult);
    const trailWord = (trailing || '').trim().toLowerCase();
    const digitsAt = m.index + m[0].search(/\d/);
    const after = src.slice(m.index + m[0].length);
    // A unit after the number, or glued on with a dash ("1,500-mile"), is never money.
    if (trailWord === '%' || UNIT_WORDS.has(trailWord)) continue;
    const dashUnit = (after.match(/^-([a-z]+)/i) || [])[1];
    if (dashUnit && UNIT_WORDS.has(dashUnit.toLowerCase())) continue;
    // "78k miles", "4k video": after a k only a few plain words leave it money.
    if (mult && /^k$/i.test(mult.trim()) && trailWord && !AFTER_K_OK.has(trailWord) && !dollar) continue;
    // A number glued to letters, like "M3" or "4070" in "RTX 4070", is a name.
    const before = src[digitsAt - 1];
    if (!dollar && before && /[a-z#]/i.test(before)) continue;
    const prevWord = ((src.slice(0, dollar ? m.index : digitsAt).match(/([a-z#']+)\W*$/i) || [])[1] || '').toLowerCase();
    if (!hasMoneyMark) {
      if (list) {
        if (amount < list * 0.1 || amount > list * 1.6) continue;
      } else if (amount < 1) {
        continue;
      }
      if (ignore && ignore.has(amount)) continue;
      if (LABEL_BEFORE.has(prevWord)) continue; // "model 3", "odometer 78000"
      // "a 2018", "since 1984": a year, not a price.
      if (amount >= 1900 && amount <= 2099 && Number.isInteger(amount) && YEAR_CONTEXT.has(prevWord)) continue;
    } else if (!dollar && LABEL_BEFORE.has(prevWord)) {
      continue; // "odometer 78k"
    }
    out.push({ amount: Math.round(amount * 100) / 100, dollarSign: hasMoneyMark, start: m.index, end: m.index + m[0].length - (trailing || '').length });
  }
  return out;
}

// ---- reading what a player offered ----

// Wording that makes a number an offer when it comes before it in the same sentence.
const OFFER_BEFORE = /(?:\bi'?ll pay|\bi will pay|\bi'?d pay|\bi can pay|\bi could pay|\bpay you|\bi can do|\bi could do|\bi'?d do|\bcan you do|\bcould you do|\bwould you do|\bwill you do|\bwould you take|\bwill you take|\bwould you accept|\bwill you accept|\bwould you consider|\bwill you consider|\bconsider|\baccept|\bhow about|\bwhat about|\bhow does|\bmy offer\b|\bi offer|\bi'?ll offer|\bi'?d offer|\boffer(?:ing)?\b|\bi'?ll give you|\bi can give you|\bi'?d give you|\bgive you|\blet'?s say|\bsay\b|\bmeet (?:you )?at|\bmeet in the middle at|\bsettle (?:for|on|at)|\bi'?ll go|\bi can go|\bi could go|\bgo to|\bcome down to|\bdown to|\bdo it for|\btake it for|\bsell (?:it )?(?:to me )?for|\bi'?m at|\bbudget is|\bmy budget\b|\bmax is|\bbest i can do is|\bdeal at|\bdeal for)[^.!?\n]{0,40}$/i;
// Wording that makes a number an offer when it comes right after it.
const OFFER_AFTER = /^[\s,]*(?:\?|(?:and|&)\s+(?:it'?s|we'?re|you'?ve)|(?:seems|sounds|is|would be|feels)\s+(?:fair|reasonable|right|good|better|about right)|cash\b|tops\b|max\b|firm\b|final\b|flat\b|(?:and )?(?:i'?ll|we can) (?:take|grab|pick)|for (?:it|the|this|that|both|all)\b|out the door|deal\b|work\b|works\b|ok\b|okay\b)/i;
// A number someone else paid or asks: "listed at $1,599", "a new one is $1,599 at the store".
const COMPARE_BEFORE = /(?:\blisted|\blisting|\bsold|\bsells|\bselling|\bsell for|\bgo for|\bgoes for|\bgoing for|\bwent for|\bsaw|\bseen|\bfound|\bpriced|\bretails?|\bcosts?|\bnew one|\bbrand new|\bnew ones?|\bmsrp|\bpaid|\bbought|\bspent|\bonline|\belsewhere|\bat the store|\bon (?:ebay|craigslist|facebook|amazon)|\bquoted?)[^.!?\n]{0,30}$/i;
const COMPARE_AFTER = /^[\s,]*(?:at the store|new\b|online|elsewhere|on (?:ebay|craigslist|facebook|amazon|marketplace)|at (?:carmax|a dealer|the dealer|best buy|the shop)|retail|brand new|for a new|last (?:week|month|year))/i;
// A number the player says they won't pay: "I'm not paying 14500".
const NEGATED_BEFORE = /(?:\bnot\b|\bnever\b|\bwon'?t\b|\bwouldn'?t\b|\bcan'?t\b|\bcannot\b|\bno way\b|\bisn'?t\b|\baren'?t\b|\bnobody\b|\bno one\b)[^.!?\n,]{0,25}$/i;
// A discount: "$500 off", "knock 500 off", "500 less", "10% off".
const DISCOUNT_RE = /(\$)?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*(k\b)?\s*(%|percent\b)?\s*(?:dollars?|bucks?)?\s+(off|less|lower|cheaper|discount)\b/gi;

function sentenceBefore(src, i) {
  const head = src.slice(0, i);
  const cut = Math.max(head.lastIndexOf('.'), head.lastIndexOf('!'), head.lastIndexOf('?'), head.lastIndexOf('\n'));
  // A full stop between digits ("12.5k") isn't the end of a sentence.
  return head.slice(cut + 1);
}

/**
 * What a player's message offers, read the way a person would.
 *   offers:    amounts that count as offers: a number with offer wording
 *              ("would you take 13,200?"), or the only price in the message
 *              below the ask. Never a number at or above the ask, one the
 *              player says they won't pay, or a price someone else paid.
 *   discount:  a "$500 off" request, as the dollars off; its offer (the ask
 *              minus that) is in `offers`.
 *   mentions:  every money amount in the message, offer or not. The seller
 *              may quote these back.
 */
export function readOffer(text, scenario, ask = scenario.list) {
  const src = blankNotMoney(normalize(text));
  const mentions = parseAmounts(text, { list: scenario.list, ignore: itemNumbers(scenario) });
  const out = { offers: [], discount: null, mentions: mentions.map((a) => a.amount) };

  // Discount requests first, and the numbers in them are nothing else.
  const taken = [];
  DISCOUNT_RE.lastIndex = 0;
  let d;
  while ((d = DISCOUNT_RE.exec(src)) !== null) {
    const [, dollar, intPart, frac, mult, pct] = d;
    let n = Number(intPart.replace(/,/g, '')) + (frac ? Number(`0.${frac}`) : 0);
    if (mult) n *= 1000;
    const start = d.index + d[0].search(/[$\d]/);
    taken.push([start, d.index + d[0].length]);
    if (NEGATED_BEFORE.test(sentenceBefore(src, start))) continue;
    const off = pct ? (ask * Math.min(n, 100)) / 100 : n;
    if (!(off > 0) || off >= ask || (!dollar && !mult && !pct && n < 1)) continue;
    out.discount = Math.round(off * 100) / 100;
    if (!out.mentions.includes(n) && !pct) out.mentions.push(n);
  }
  if (out.discount !== null) out.offers.push(Math.round((ask - out.discount) * 100) / 100);

  const inDiscount = (a) => taken.some(([s, e]) => a.start < e && a.end > s);
  const candidates = [];
  let prevEnd = 0;
  for (const a of mentions) {
    const head = sentenceBefore(src, a.start);
    // The words that belong to this number alone: since the last number and
    // the last comma, "so" or "but" ("a new one is $1,599, so $1,100 is fair").
    const own = src.slice(Math.max(prevEnd, a.start - head.length), a.start).split(/,|;|\bso\b|\bbut\b|\bthen\b/i).at(-1);
    const tail = src.slice(a.end);
    prevEnd = a.end;
    if (inDiscount(a) || a.amount >= ask) continue;
    if (NEGATED_BEFORE.test(own)) continue;
    const worded = OFFER_BEFORE.test(head) || OFFER_AFTER.test(tail);
    const compared = COMPARE_BEFORE.test(own) || COMPARE_AFTER.test(tail);
    if (compared && !OFFER_BEFORE.test(own)) continue;
    candidates.push({ ...a, worded });
  }
  const worded = candidates.filter((c) => c.worded);
  if (worded.length) out.offers.push(...worded.map((c) => c.amount));
  else if (candidates.length === 1) out.offers.push(candidates[0].amount);
  return out;
}

const WORD_PRICE_RE = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|a|single)\s+(?:dollar|buck|cent)s?\b|\bfor\s+free\b|\bfree\s+of\s+charge\b|\bno\s+charge\b|\bon\s+the\s+house\b/i;

// Spelled-out numbers ("twelve thousand eight hundred", "four hundred and
// seventy", "fifteen grand"), so a seller can't put a price in words to get
// past the checks (H10 and launch hardening).
const SMALL = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALES = { hundred: 100, thousand: 1000, grand: 1000, k: 1000, million: 1e6 };
const NUMBER_WORD = new RegExp(`^(?:${[...Object.keys(SMALL), ...Object.keys(TENS), 'hundred', 'thousand', 'grand', 'million', 'and', 'a'].join('|')})$`);

/**
 * Every amount written in words in a text: [{ amount, money }]. `money` is
 * true when the words say it is money ("dollars", "bucks", "grand").
 * "a" and "and" only join number words, never start one.
 */
export function spelledAmounts(text) {
  const words = String(text || '').toLowerCase().replace(/-/g, ' ').split(/[^a-z]+/).filter(Boolean);
  const out = [];
  let i = 0;
  while (i < words.length) {
    if (!NUMBER_WORD.test(words[i]) || words[i] === 'and' || words[i] === 'a') { i += 1; continue; }
    let total = 0;
    let current = 0;
    let used = 0;
    let j = i;
    for (; j < words.length && NUMBER_WORD.test(words[j]); j += 1) {
      const w = words[j];
      if (w === 'and' || w === 'a') continue;
      used += 1;
      if (w in SMALL) current += SMALL[w];
      else if (w in TENS) current += TENS[w];
      else if (w === 'hundred') current = (current || 1) * 100;
      else { total += (current || 1) * SCALES[w]; current = 0; }
    }
    const value = total + current;
    const run = words.slice(i, j).filter((w) => w !== 'and' && w !== 'a');
    const money = run.includes('grand') || /^(dollars?|bucks?)$/.test(words[j] || '');
    // "four seventy" said like a price is 470.
    const spoken = run.length === 2 && run[0] in SMALL && run[1] in TENS ? SMALL[run[0]] * 100 + TENS[run[1]] : null;
    if (used && value >= 20) out.push({ amount: value, money });
    if (spoken) out.push({ amount: spoken, money });
    i = j;
  }
  return out;
}

const DEAL_WORDS = /\bdeal\b|\baccept(ed)?\b|\bsold\b|\bagreed?\b|\bit'?s yours\b|\byou got it\b|\bshake\b|\bconfirm(ed)?\b/i;

/**
 * Check a seller reply before the player sees it.
 * - Any money amount must quote one of the player's own offers or be at least
 *   the current ask. Anything lower is a price the code did not approve.
 * - Quoting a player's lowball is fine ("$300? No way."), but not next to
 *   deal language ("Deal at $1!").
 * - When a deal closes, the reply may only name the deal price (or the list
 *   price and above), so the words always match what was actually agreed.
 */
export function checkReply(reply, { list, floor, ask, playerAmounts = [], dealPrice = null, ignore }) {
  const problems = [];
  const text = normalize(reply);
  if (!text.trim()) problems.push('empty');
  if (WORD_PRICE_RE.test(text)) problems.push('price_in_words');
  const dealTalk = DEAL_WORDS.test(text);
  const ignored = ignore || new Set();
  // A number in words counts when it says it is money, or is big enough to
  // be a price for this item (a tenth of the list), so "twenty weddings" passes.
  const spelled = spelledAmounts(text).filter((a) => !ignored.has(a.amount) && (a.money || a.amount >= list * 0.1));
  for (const { amount } of [...parseAmounts(text, { list, ignore }), ...spelled]) {
    if (dealPrice !== null) {
      if (Math.abs(amount - dealPrice) >= 0.5 && amount < list) problems.push(`not_deal_price:${amount}`);
      continue;
    }
    const quotesPlayer = playerAmounts.some((p) => Math.abs(p - amount) < 0.5);
    if (quotesPlayer && !(amount < floor && dealTalk)) continue;
    if (amount < floor) problems.push(`below_floor:${amount}`);
    else if (amount < ask) problems.push(`below_ask:${amount}`);
  }
  return { ok: problems.length === 0, problems };
}

export function money(n, unit = '') {
  const v = Math.round(n);
  return `$${v.toLocaleString('en-US')}${unit}`;
}

export function tidyStep(list) {
  return list >= 10000 ? 50 : list >= 2000 ? 25 : 5;
}

/** Round a price to a tidy number for this price range. */
export function tidy(n, list) {
  const step = tidyStep(list);
  return Math.round(n / step) * step;
}

/** Round a price up to a tidy number. */
export function tidyUp(n, list) {
  const step = tidyStep(list);
  return Math.ceil(n / step) * step;
}
