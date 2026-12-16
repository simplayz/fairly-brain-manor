/**
 * Shared Gemini model configuration (F-06 / Charter A8).
 * Layer: Frameworks & drivers — read env at the edge, one default constant,
 * never divergent hardcoded model IDs across files.
 */

import { ChatGoogleGenerativeAI } from '@langchain/google-genai';

/** Single shared default — override with `GEMINI_MODEL`. */
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

export function resolveGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

/** Per-call request timeout for every model invocation (F-06). */
export const GEMINI_REQUEST_TIMEOUT_MS = 30_000;

type ChatModelOverrides = Partial<
  ConstructorParameters<typeof ChatGoogleGenerativeAI>[0]
>;

/**
 * LangChain chat model bound to the shared Gemini configuration (F-01).
 * Every graph node goes through this factory so `GEMINI_MODEL`, the F-06
 * temperature/token caps, and zero-retry behavior stay in one place.
 */
export function createChatModel(
  overrides: ChatModelOverrides = {},
): ChatGoogleGenerativeAI {
  return new ChatGoogleGenerativeAI({
    model: resolveGeminiModel(),
    apiKey: process.env.GEMINI_API_KEY,
    temperature: 0.2,
    maxOutputTokens: 1600,
    maxRetries: 0,
    ...overrides,
  });
}
