/** Normalize an absolute external link only when its protocol is HTTP or HTTPS. */
export function safeExternalUrl(href: string): string | null {
  try {
    const url = new URL(href);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}
