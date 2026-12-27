// The live seller: Claude plays the person selling today's item.
//
// Claude only writes the seller's words and proposes numbers. The price guard
// in engine.js decides what those numbers are allowed to do, so a jailbroken
// reply can't sell anything below the floor.

import Anthropic from '@anthropic-ai/sdk';
import { MAX_REPLY_TOKENS, SCHEMA, systemPrompt, userPrompt } from './seller-prompt.js';

export { systemPrompt, userPrompt };

export const DEFAULT_MODEL = 'claude-opus-5-5';

// Models that support the server-side refusal fallback.
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-opus-5', 'claude-fable-5-2', 'claude-fable-5-1', 'claude-sonnet-5-5']);

// Options for the Worker's spend cap (worker.js): maxTokens caps each call's
// output, thinking included; serverFallback: false stops a refused call from
// being re-run (and billed) on another model; maxRetries: 0 stops the SDK from
// billing a timed-out call again.
export function createClaudeSeller({
  model = globalThis.process?.env?.HAGGLE_MODEL || DEFAULT_MODEL,
  client,
  apiKey,
  maxTokens = MAX_REPLY_TOKENS,
  serverFallback = true,
  maxRetries = 2,
  baseURL,
} = {}) {
  const anthropic = client ?? new Anthropic({ timeout: 30_000, maxRetries, openTelemetry: false, ...(apiKey ? { apiKey } : {}), ...(baseURL ? { baseURL } : {}) });
  const paramsFor = (ctx) => ({
    model,
    max_tokens: maxTokens,
    system: systemPrompt(ctx.scenario, { mood: ctx.mood, gossip: ctx.gossip, memory: ctx.memory }),
    messages: [{ role: 'user', content: userPrompt(ctx) }],
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
  });
  return {
    name: 'claude',
    model,
    maxTokens,
    paramsFor,
    async respond(ctx) {
      const params = paramsFor(ctx);
      const response = serverFallback && FALLBACK_MODELS.has(model)
        ? await anthropic.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
        : await anthropic.messages.create(params);

      if (response.stop_reason === 'refusal') return { error: 'refusal', ...(response.usage ? { usage: response.usage } : {}) };
      if (response.stop_reason === 'max_tokens') return { error: 'max_tokens', ...(response.usage ? { usage: response.usage } : {}) };
      const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        return { error: 'bad_json', ...(response.usage ? { usage: response.usage } : {}) };
      }
      return {
        reply: String(parsed.reply ?? ''),
        new_ask: Number(parsed.new_ask),
        accept_offer: Number(parsed.accept_offer),
        usage: response.usage,
      };
    },
  };
}
