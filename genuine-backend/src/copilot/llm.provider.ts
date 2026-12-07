import { Injectable, Logger } from '@nestjs/common';

/**
 * Uliza LLM provider — OpenAI-compatible chat-completions API.
 * Server-side credentials only (ULIZA_LLM_BASE_URL / _API_KEY / _MODEL).
 * If unconfigured or failing, callers fall back to the rules engine —
 * core functionality never depends on the provider.
 */
import { TOOLS } from './tools';

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: string;
}
export type LlmContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail: 'auto' } };
export interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | LlmContentPart[] | null;
  tool_call_id?: string;
  name?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

@Injectable()
export class LlmProvider {
  private readonly logger = new Logger(LlmProvider.name);
  readonly configured: boolean;
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly timeoutMs = 30_000;
  private readonly maxToolRounds = 4;

  constructor() {
    this.baseUrl = (process.env.ULIZA_LLM_BASE_URL || '').replace(/\/+$/, '');
    this.apiKey = process.env.ULIZA_LLM_API_KEY || '';
    this.model = process.env.ULIZA_LLM_MODEL || 'gpt-4o-mini';
    this.configured = Boolean(this.baseUrl && this.apiKey);
  }

  get providerName() {
    return this.configured ? `openai-compatible:${this.model}` : 'rules-engine';
  }

  /**
   * One chat-completions round. Returns the assistant message (may contain tool_calls), or null
   * when the provider cannot answer. Busy (429) and server errors (5xx) are retried twice,
   * honouring Retry-After (capped), before giving up.
   */
  async chat(
    messages: LlmMessage[],
    tools?: unknown[],
    options: { maxTokens?: number } = {},
  ): Promise<LlmMessage | null> {
    if (!this.configured) return null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await fetch(`${this.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
          body: JSON.stringify({
            model: this.model,
            messages,
            tools: tools?.length ? tools : undefined,
            tool_choice: tools?.length ? 'auto' : undefined,
            temperature: 0.2,
            max_tokens: options.maxTokens ?? 1800,
          }),
          signal: controller.signal,
        });
        if (res.status === 429 || res.status >= 500) {
          this.logger.warn(`LLM HTTP ${res.status} (attempt ${attempt + 1}/3)`);
          if (attempt < 2) {
            const retryAfter = Number(res.headers.get('retry-after'));
            await sleep(
              Number.isFinite(retryAfter) && retryAfter > 0
                ? Math.min(retryAfter * 1000, 6000)
                : 1200 * (attempt + 1),
            );
            continue;
          }
          return null;
        }
        if (!res.ok) {
          this.logger.warn(`LLM HTTP ${res.status}`);
          return null;
        }
        const data: any = await res.json();
        const msg = data?.choices?.[0]?.message;
        if (!msg) return null;
        return {
          role: 'assistant',
          content: msg.content ?? null,
          tool_calls: msg.tool_calls?.map((tc: any) => ({
            id: tc.id,
            type: 'function' as const,
            function: { name: tc.function.name, arguments: tc.function.arguments },
          })),
        };
      } catch (e: any) {
        this.logger.warn(`LLM call failed: ${e?.message || e}`);
        if (attempt < 2 && e?.name !== 'AbortError') {
          await sleep(800 * (attempt + 1));
          continue;
        }
        return null;
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  }

  toolSchemas() {
    return TOOLS.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }));
  }
}
