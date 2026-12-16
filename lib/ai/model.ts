/** Server-side OpenCode Go model configuration shared by the workflow. */
import { randomUUID } from 'node:crypto';
import { ChatOpenAI } from '@langchain/openai';
import { tracedProviderFetch } from '@/lib/observability/tracing';

export const DEFAULT_OPENCODE_MODEL = 'deepseek-v4.1-flash';
export const DEFAULT_OPENCODE_BASE_URL = 'https://opencode.ai/inference/go/openai/v1';
export const OPENCODE_REQUEST_TIMEOUT_MS = 30_000;

export function resolveOpenCodeModel(): string {
  return process.env.OPENCODE_MODEL?.trim() || DEFAULT_OPENCODE_MODEL;
}

type ChatModelOverrides = Partial<ConstructorParameters<typeof ChatOpenAI>[0]>;

/** A new session identifier correlates the provider requests in one graph run. */
export function createChatModel(overrides: ChatModelOverrides = {}): ChatOpenAI {
  return new ChatOpenAI({
    model: resolveOpenCodeModel(),
    apiKey: process.env.OPENCODE_API_KEY,
    temperature: 0.2,
    maxTokens: 1600,
    maxRetries: 0,
    timeout: OPENCODE_REQUEST_TIMEOUT_MS,
    streaming: true,
    configuration: {
      baseURL: process.env.OPENCODE_BASE_URL?.trim() || DEFAULT_OPENCODE_BASE_URL,
      fetch: tracedProviderFetch,
      defaultHeaders: {
        'User-Agent': 'storybook-manor/0.1',
        'x-opencode-session': randomUUID(),
      },
    },
    ...overrides,
  });
}
