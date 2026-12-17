/**
 * Size bounds and conservative pre-validation for untrusted SVG diagram
 * fences. Two layers protect rendering (`components/SvgDiagram.tsx`): this
 * module rejects hostile constructs *before* anything touches the DOM, and
 * DOMPurify's SVG profile sanitizes what is left. The sanitized result is
 * only ever displayed as an inert `<img>` blob - never mounted into the
 * page - so scripts would not run even if one slipped through.
 */

/** Absolute cap for an SVG chat fence (matches the xyflow source bound). */
export const MAX_SVG_CHARS = 16_000;
/** Declared width/height/viewBox components above this are rejected outright. */
export const MAX_SVG_DIMENSION = 16_384;

export type SvgValidation = { ok: true } | { ok: false; reason: string };

const HREF_PATTERN = /\b(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const EVENT_HANDLER_PATTERN = /\son[a-z]+\s*=/i;
const EXTERNAL_REF_PATTERN = /(?:url\(\s*['"]?(?:https?:|\/\/|data:)|javascript:|javascript&colon;)/i;
const FORBIDDEN_ELEMENT_PATTERN = /<\s*(?:script|foreignObject)\b/i;
const FORBIDDEN_DECLARATION_PATTERN = /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i;
const SVG_ROOT_PATTERN = /<svg[\s>]/i;

function isInternalReference(value: string): boolean {
  // Only same-document fragment references are allowed; anything else could
  // pull an external resource when the SVG is loaded as an image.
  return value.startsWith('#');
}

/**
 * Rejects a declared width/height/viewBox above `MAX_SVG_DIMENSION` so an
 * image decode or export canvas can never be asked for absurd dimensions.
 * Malformed declarations are ignored (browsers ignore them too).
 */
function declaredSizeExceeds(source: string): boolean {
  const viewBox = /\bviewBox\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(source);
  const rawViewBox = viewBox ? (viewBox[1] ?? viewBox[2]) : null;
  if (rawViewBox) {
    const parts = rawViewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every((part) => Number.isFinite(part))) {
      if (Math.abs(parts[2]) > MAX_SVG_DIMENSION || Math.abs(parts[3]) > MAX_SVG_DIMENSION) return true;
    }
  } else {
    for (const attr of ['width', 'height'] as const) {
      const match = new RegExp(`\\b${attr}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(source);
      const raw = match ? (match[2] ?? match[3]) : null;
      if (raw && /^\d+(?:\.\d+)?(?:px)?$/i.test(raw.trim()) && Number.parseFloat(raw) > MAX_SVG_DIMENSION) return true;
    }
  }
  return false;
}

/**
 * Conservative validation of untrusted SVG source. Returns `ok: false` with
 * a user-facing reason for anything that could execute code, load external
 * resources, or exceed the render bounds. A passing result is necessary but
 * not sufficient - DOMPurify still sanitizes before the inert `<img>` render.
 */
export function validateSvgSource(source: string): SvgValidation {
  if (!source || source.trim().length === 0) return { ok: false, reason: 'SVG source is empty.' };
  if (source.length > MAX_SVG_CHARS) return { ok: false, reason: `SVG must be at most ${MAX_SVG_CHARS.toLocaleString('en-US')} characters.` };
  if (FORBIDDEN_DECLARATION_PATTERN.test(source)) return { ok: false, reason: 'SVG declarations and external stylesheets are not allowed.' };
  if (FORBIDDEN_ELEMENT_PATTERN.test(source)) return { ok: false, reason: 'Scripts and embedded HTML are not allowed in SVG.' };
  if (EVENT_HANDLER_PATTERN.test(source)) return { ok: false, reason: 'Event handler attributes are not allowed in SVG.' };
  if (EXTERNAL_REF_PATTERN.test(source)) return { ok: false, reason: 'External references and URLs are not allowed in SVG.' };
  if (!SVG_ROOT_PATTERN.test(source)) return { ok: false, reason: 'Source does not contain an <svg> root element.' };
  HREF_PATTERN.lastIndex = 0;
  let href: RegExpExecArray | null;
  while ((href = HREF_PATTERN.exec(source)) !== null) {
    const value = href[1] ?? href[2] ?? href[3] ?? '';
    if (!isInternalReference(value)) return { ok: false, reason: 'Only internal # references are allowed in SVG link attributes.' };
  }
  if (declaredSizeExceeds(source)) return { ok: false, reason: `SVG dimensions must not exceed ${MAX_SVG_DIMENSION.toLocaleString('en-US')} pixels.` };
  return { ok: true };
}

/** Sanitizes an `href` attribute value to a same-document fragment (or drops it). */
export function internalHref(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.startsWith('#') ? trimmed : null;
}
