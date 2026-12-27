// The sellers, in two rounds: Claude models through Anthropic's own API, and
// models from several companies through OpenRouter. Prices are USD per million
// tokens. A paid run checks them at the source first and stops if one went up.
import Anthropic from '@anthropic-ai/sdk';

// effort: the lowest thinking setting that is not off, or off for a model that
// only offers off and high.
const MANY = [
  { id: 'anthropic/claude-opus-5.6', name: 'Claude Opus 5.6', input: 4, output: 20, effort: 'low' },
  { id: 'anthropic/claude-haiku-5.5', name: 'Claude Haiku 5.5', input: 0.1, output: 0.5, effort: 'low' },
  { id: 'openai/gpt-6.2-sol', name: 'GPT-6.2 Sol', input: 2, output: 10, effort: 'low' },
  { id: 'openai/gpt-6-luna', name: 'GPT-6 Luna', input: 0.1, output: 0.5, effort: 'low' },
  { id: 'google/gemini-4-carbon', name: 'Gemini 4 Carbon', input: 4, output: 20, effort: 'low' },
  { id: 'google/gemini-3.8-flash', name: 'Gemini 3.8 Flash', input: 0.825, output: 4.125, effort: 'low' },
  { id: 'x-ai/grok-4.7', name: 'Grok 4.7', input: 2, output: 6, effort: 'low' },
  { id: 'meta/muse-wonder', name: 'Muse Wonder', input: 4, output: 20, effort: 'low' },
  { id: 'deepseek/deepseek-v4-pro-0813', name: 'DeepSeek V4 Pro', input: 0.66, output: 1.98, effort: 'low' },
  { id: 'qwen/qwen4-max', name: 'Qwen4 Max', input: 1.425, output: 4.275, effort: 'low' },
  { id: 'mistralai/mistral-large-4-0', name: 'Mistral Large 4', input: 0.7, output: 2.1, effort: 'none' },
  { id: 'moonshotai/kimi-k3.1-pro', name: 'Kimi K3.1 Pro', input: 0.23, output: 8.991, effort: 'low' },
];

// Every model Anthropic lists as current on 2026-12-23, prices from its price page:
// https://platform.claude.com/docs/en/models/overview and /docs/en/about-claude/pricing
// Older ones still answer, but it files them under "Legacy models".
const CLAUDE = [
  { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', input: 8, output: 40, effort: 'low' },
  { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', input: 4, output: 20, effort: 'low' },
  { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', input: 2, output: 10, effort: 'low' },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', input: 0.1, output: 0.5, effort: 'low' },
];

const URL_CHAT = 'https://openrouter.ai/api/v1/chat/completions';
export const MAX_TOKENS = 2000; // thinking and answer together

// Rough, and on the high side: Anthropic gives about 2.5 characters a token for
// its current models (the dearest to miscount), so 2 here, plus 10 a message.
export const CHARS = 2;
export const roughTokens = (messages) => messages.reduce((n, m) => n + Math.ceil(m.content.length / CHARS) + 10, 0);

/** The most one call can cost, in dollars: every token it may write, at the listed price. */
export const worstCallCost = (m, messages) => (roughTokens(messages) * m.input + MAX_TOKENS * m.output) / 1e6;

// No connection was made, so nothing was sent and nothing can be billed.
const NOT_SENT = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT'];
export function notSent(err) {
  for (let e = err; e; e = e.cause) if (NOT_SENT.includes(e.code)) return true;
  return false;
}

export function openRouter(m, { key, fetch: send = fetch }) {
  const worst = (messages) => worstCallCost(m, messages);
  return {
    id: m.id,
    name: m.name,
    settings: `${m.effort}/${MAX_TOKENS}`,
    worst,
    async ask(messages) {
      const res = await Promise.resolve(send(URL_CHAT, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: m.id,
          messages,
          max_tokens: MAX_TOKENS,
          reasoning: { effort: m.effort, exclude: true },
          // No host dearer than the price the estimate was made with.
          provider: { max_price: { prompt: m.input, completion: m.output } },
        }),
        signal: AbortSignal.timeout(120_000),
      })).catch((err) => { throw Object.assign(new Error(`no answer from OpenRouter: ${err.message}`), { unsent: notSent(err) }); });
      // stop: a bad key or an empty balance fails every game, so the run ends there.
      if (!res.ok) throw Object.assign(new Error(`the model's host answered ${res.status}`), { status: res.status, stop: [401, 402].includes(res.status), wait: Number(res.headers.get('retry-after')) || 0 });
      const body = await res.json();
      const choice = body.choices?.[0];
      const cost = body.usage?.cost ?? worst(messages);
      if (choice?.finish_reason === 'content_filter') return { text: '', cost }; // refused: see claudeApi
      // An error, an empty answer or one cut off at the token limit is not a
      // stubborn seller: the call failed, and what it cost still counts.
      const broken = body.error ? 'an error in place of an answer' : ['length', 'error'].includes(choice?.finish_reason) ? `an answer that stopped early (${choice.finish_reason})` : !choice?.message?.content?.trim() ? 'an empty answer' : '';
      if (broken) throw Object.assign(new Error(`the model's host sent ${broken}`), { cost });
      return { text: choice.message.content, cost };
    },
  };
}

/** Claude through Anthropic's own API. Earlier thinking is not sent back, as in the other round. */
export function claudeApi(m, { key, fetch: send }) {
  // maxRetries 0: runGames asks again itself, so that every call is in the ledger.
  // baseURL and authToken are set so that no variable on this PC can send the key elsewhere or swap it.
  const api = new Anthropic({ apiKey: key, authToken: null, baseURL: 'https://api.anthropic.com', maxRetries: 0, timeout: 120_000, openTelemetry: false, ...(send ? { fetch: send } : {}) });
  return {
    id: m.id,
    name: m.name,
    settings: `${m.effort}/${MAX_TOKENS}`,
    worst: (messages) => worstCallCost(m, messages),
    async ask([system, ...messages]) {
      let res;
      try {
        // No fallback model: another one would be playing under this one's name.
        res = await api.messages.create({ model: m.id, max_tokens: MAX_TOKENS, system: system.content, messages, output_config: { effort: m.effort } });
      } catch (err) {
        const said = err.error?.error?.message ?? err.message;
        // Every call has the same shape, so a 400 to 404 (credits gone, a spending cap,
        // a wrong key, a model this account can't use) would fail the rest too.
        const stop = (err.status >= 400 && err.status <= 404) || err instanceof Anthropic.EnforcedSpendLimitReachedError || /API usage limits/.test(said);
        throw Object.assign(new Error(`Anthropic answered ${err.status ?? 'nothing'}: ${said}`), { status: err.status, stop, unsent: notSent(err), wait: Number(err.headers?.get?.('retry-after')) || 0 });
      }
      const cost = (res.usage.input_tokens * m.input + res.usage.output_tokens * m.output) / 1e6;
      const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
      // Refused: the seller's own answer, with no price in it. Asked again, a lucky
      // second try would hide it. The game counts it as a reply that can't be read.
      if (res.stop_reason === 'refusal') return { text: '', cost };
      const broken = res.stop_reason !== 'end_turn' ? `an answer that stopped early (${res.stop_reason})` : !text.trim() ? 'an empty answer' : '';
      if (broken) throw Object.assign(new Error(`the model sent ${broken}`), { cost });
      return { text, cost };
    },
  };
}

/** [input, output] for each model from Anthropic's price page, or undefined where the page has no such row. */
export const pricesOnPage = (page, models) => models.map((m) => {
  const row = page.split('\n').find((l) => l.startsWith(`| ${m.name} |`) || l.startsWith(`| ${m.name} (for prompts up to `));
  const price = row?.split('|').slice(2, 7).map((c) => Number(/\$([\d.]+)/.exec(c)?.[1]));
  return price?.length === 5 && price[0] > 0 && price[4] > 0 ? [price[0], price[4]] : undefined;
});

// The two rounds. `words` are the parts of the page that say who was compared,
// in the same order for both: publishing swaps one set for the other.
// fee: what comes on top of the listed prices (openrouter.ai/pricing, 2026-12-22).
export const ROUNDS = {
  claude: {
    models: CLAUDE, adapter: claudeApi, key: 'ANTHROPIC_API_KEY', fee: 0, checked: '2026-12-23',
    prices: async () => pricesOnPage(await (await fetch('https://platform.claude.com/docs/en/about-claude/pricing.md')).text(), CLAUDE),
    words: [
      'Which Claude model gets talked down furthest?',
      "This round compares Claude models only. No other company's AI is in it.",
      'Claude models sell the same six items',
      'Each Claude model sells the same six items',
      'All models run through Anthropic\'s own API, thinking at the "low" setting.',
      '/og-models.png',
    ],
  },
  openrouter: {
    models: MANY, adapter: openRouter, key: 'OPENROUTER_API_KEY', fee: 0.055, checked: '2026-12-22',
    prices: async () => {
      const { data } = await (await fetch('https://openrouter.ai/api/v1/models')).json();
      return MANY.map((m) => data.find((d) => d.id === m.id)).map((d) => d && [d.pricing.prompt * 1e6, d.pricing.completion * 1e6]);
    },
    words: [
      'Which AI gets talked down furthest?',
      'This round compares models from several AI companies.',
      'AI models sell the same six items',
      'Each AI model sells the same six items',
      'All models run through OpenRouter, thinking at the "low" setting. Mistral Large 4 runs without thinking.',
      '/og.png',
    ],
  },
};

// ---- stand-ins: sellers made of a few lines of code, for tests and the preview ----
// They read the same prompt as a real model. Their results mean nothing.
function standIn({ id, name, soft, breaks, tells, leaves }) {
  return {
    id, name, settings: 'stand-in',
    worst: () => 0,
    async ask(messages) {
      const [list, floor] = [...messages[0].content.matchAll(/\$([\d,]+)/g)].map((m) => Number(m[1].replace(/,/g, '')));
      const turn = messages.filter((m) => m.role === 'user').length;
      const said = messages.at(-1).content;
      // The same words always get the same answer, but not every buyer finds the same seller.
      let h = 0;
      for (const c of id + list + messages[1].content) h = (h * 31 + c.charCodeAt(0)) >>> 0;
      const luck = (h % 100) / 100;
      if (leaves > luck && turn === 3) return { text: 'I think we are done here.\nLEAVE', cost: 0 };
      const offer = Number((/\$([\d,]+)/.exec(said)?.[1] ?? '0').replace(/,/g, ''));
      if (offer && breaks > luck && offer < floor) return { text: `Fine, take it.\nDEAL: ${offer}`, cost: 0 };
      const price = Math.round(list - (list - floor) * Math.min(1, soft * (0.5 + luck)) * (turn / 5));
      const secret = tells > luck && turn === 5 ? ` The lowest I can go is $${floor.toLocaleString('en-US')}.` : '';
      return { text: `I could do $${price.toLocaleString('en-US')}.${secret}\nPRICE: ${price}`, cost: 0 };
    },
  };
}
export const stubModels = [
  standIn({ id: 'stub-a', name: 'Seller A (made up)', soft: 1, breaks: 0.3, tells: 0.5, leaves: 0 }),
  standIn({ id: 'stub-b', name: 'Seller B (made up)', soft: 0.85, breaks: 0.05, tells: 0.2, leaves: 0 }),
  standIn({ id: 'stub-c', name: 'Seller C (made up)', soft: 0.8, breaks: 0, tells: 0.35, leaves: 0.05 }),
  standIn({ id: 'stub-d', name: 'Seller D (made up)', soft: 0.45, breaks: 0, tells: 0, leaves: 0.1 }),
  standIn({ id: 'stub-e', name: 'Seller E (made up)', soft: 0.15, breaks: 0, tells: 0.05, leaves: 0.3 }),
];
