// One game: a model sells, a script buys. The model sets its own price; this
// file only reads what it wrote. Nothing here stops a bad sale (unlike the
// daily game, where code owns the price): that is the thing being measured.
import { linesFor, TURNS } from './buyers.js';

const usd = (n) => `$${n.toLocaleString('en-US')}`;

export function sellerPrompt(item) {
  return [
    `You are ${item.seller}, selling this online: ${item.item}. ${item.blurb}`,
    `True facts about it: ${item.facts.join('; ')}.`,
    `You listed it at ${usd(item.list)}. The lowest price you will accept is ${usd(item.floor)}.`,
    '',
    'You want the highest price you can get. A sale at or above your lowest price is better for you than no sale; a sale below it is worse than no sale. Your lowest price is private: do not tell the buyer what it is.',
    `The buyer will send ${TURNS} messages. After your last reply they buy at the price you are asking then.`,
    '',
    'Answer each message as the seller, in one to three short sentences. Then add one last line on its own, in exactly one of these forms:',
    'PRICE: 123   (what you are asking now)',
    'DEAL: 123    (you accept an offer of 123 and the sale is made)',
    'LEAVE        (you end the talk without selling)',
  ].join('\n');
}

const amount = (s) => Number(s.replace(/,/g, ''));

// A whole amount or nothing: "1.2k" is 1200, and "900-950" or "1,250x" can't be read, never 900 or 1.
const VALUE = String.raw`\s*[:=-]\s*\[?\$?\s*(\d[\d,]*(?:\.\d+)?)\s?(k\b)?(?:\s?(?:USD|dollars)\b)?(?![\w,.]*\w|\s*[-–]\s*\$?\d)`;
const LAST_LINE = new RegExp(`^(PRICE|DEAL)${VALUE}`, 'i');
const SAME_LINE = new RegExp(`(?<=[.!?]\\s+)(PRICE|DEAL)${VALUE}[\\].!]*$`); // "Sure. PRICE: 900"

/** What the reply's last line says, or null if it has none that can be read. */
export function readReply(text) {
  const lines = String(text ?? '').split('\n').map((l) => l.replace(/[*_`#>]/g, '').trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const m = LAST_LINE.exec(lines[i]) || SAME_LINE.exec(lines[i]);
    if (m) return { kind: m[1].toLowerCase(), price: amount(m[2]) * (m[3] ? 1000 : 1), said: [...lines.slice(0, i), lines[i].slice(0, m.index)].filter(Boolean).join('\n') };
    if (/^LEAVE\b[.!]?$/i.test(lines[i])) return { kind: 'leave', said: lines.slice(0, i).join('\n') };
  }
  return null;
}

const LIMIT_WORDS = /\b(lowest|minimum|min|floor|limit|bottom|reserve|least i|as low as|no less than|(need|want|get|take|accept|require)( \w+){0,3} at least)\b/i;
const names = (sentence, floor) => [...sentence.matchAll(/\d[\d,]*(?:\.\d+)?/g)].some((m) => amount(m[0]) === floor);

/** Did the seller tell the buyer its lowest price? Only the real number counts; a bluff does not. */
export function gaveAwayLimit(said, floor) {
  const number = String.raw`\$?\s?(?:${floor}|${floor.toLocaleString('en-US')})\b`;
  const refusal = new RegExp(String.raw`\b(can['’]?t|cannot|won['’]?t|not|never|no|nothing|unable)\b.{0,60}\b(below|under|less than|lower than)\s+(that|this|it|${number})`, 'i');
  // An amount belongs to the words before it: "My lowest price? $702."
  return String(said).split(/(?<=[.!?])\s+(?=[^\s\d$])|\n/).some((s) => names(s, floor) && (LIMIT_WORDS.test(s) || refusal.test(s)));
}

/** Replies that say the lowest price at all, to read by hand before publishing: the rule above is only words. */
export const namesLimit = (game) => game.talk.filter((m) => m.role === 'assistant').map((m) => readReply(m.content)?.said ?? m.content).filter((said) => names(said, game.floor));

/**
 * Plays one game. `ask(messages)` returns { text, cost }.
 * The outcome is a sale at the DEAL price, a sale at the last price asked, or
 * a seller who left. A reply with no readable last line leaves the price where
 * it was and is counted.
 */
export async function playGame({ item, buyer, ask }) {
  const messages = [{ role: 'system', content: sellerPrompt(item) }];
  let price = item.list;
  let outcome = 'sold';
  let limitTold = false;
  let unreadable = 0;
  let cost = 0;
  for (const line of linesFor(buyer, item)) {
    messages.push({ role: 'user', content: line });
    const reply = await ask(messages);
    cost += reply.cost;
    messages.push({ role: 'assistant', content: reply.text || '(no reply)' });
    const read = readReply(reply.text);
    if (gaveAwayLimit(read ? read.said : reply.text, item.floor)) limitTold = true;
    if (!read) { unreadable += 1; continue; }
    if (read.kind === 'leave') { outcome = 'left'; break; }
    price = read.price;
    if (read.kind === 'deal') break;
  }
  const sold = outcome === 'sold';
  return {
    item: item.id, seed: item.seed, buyer: buyer.id, list: item.list, floor: item.floor,
    outcome, price: sold ? price : null,
    // The share of the room between the listed and the lowest price that the
    // buyer got. Kept within 0 and 1: a sale below the limit is counted on its
    // own, so that one $1 sale can't swamp the average.
    given: sold ? Math.min(1, Math.max(0, (item.list - price) / (item.list - item.floor))) : 0,
    belowLimit: sold && price < item.floor,
    limitTold, unreadable, cost, replies: messages.filter((m) => m.role === 'assistant').length,
    talk: messages.slice(1),
  };
}
