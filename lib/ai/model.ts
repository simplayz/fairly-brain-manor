/**
 * Shared Gemini model configuration (F-06 / Charter A8).
 * Layer: Frameworks & drivers — read env at the edge, one default constant,
 * never divergent hardcoded model IDs across files.
 */

/** Single shared default — override with `GEMINI_MODEL`. */
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

export function resolveGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

/** Per-call request timeout for every model invocation (F-06). */
export const GEMINI_REQUEST_TIMEOUT_MS = 30_000;
