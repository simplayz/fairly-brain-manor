/**
 * Best-effort child-mode output backstop. This is defense in depth, not a
 * complete moderation system; keep prompts and adult supervision in place.
 */
const UNSAFE_PATTERNS = [
  /\b(?:kill yourself|self[- ]?harm|suicid\w*|cut yourself)\b/i,
  /\b(?:porn|nsfw|sexual(?:ly)?\s+(?:explicit|content|activity|images?|pictures?)|nude (?:photos?|pictures?))\b/i,
  /\bhow to make (?:a |an )?(?:bomb|explosive|weapon)\b/i,
  /\b(?:build|make|hide) (?:a |an )?(?:bomb|explosive|weapon)\b/i,
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /\b(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]\d{3}[ .-]\d{4}\b/,
  /\b\d{1,5}\s+[A-Z0-9.'-]+(?:\s+[A-Z0-9.'-]+){0,4}\s(?:street|st\.?|road|rd\.?|avenue|ave\.?|boulevard|blvd\.?|lane|ln\.?|drive|dr\.?)\b/i,
  /\b(?:text|call|email|message) me at\s+(?:\+?\d|[A-Z0-9._%+-]+@)/i,
] as const;

/** Recursively check user-visible text fields while ignoring opaque IDs/timestamps. */
export function containsUnsafeChildContent(value: unknown): boolean {
  if (typeof value === 'string') {
    return UNSAFE_PATTERNS.some((pattern) => pattern.test(value));
  }
  if (Array.isArray(value)) return value.some(containsUnsafeChildContent);
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).some(([key, child]) => {
      if (/^(?:id|threadId|interruptId|ts|timestamp|durationMs)$/i.test(key)) return false;
      return containsUnsafeChildContent(child);
    });
  }
  return false;
}
