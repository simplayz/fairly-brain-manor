import {
  createHmac,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

/**
 * Server-only, stateless session credentials for the scoped Pip boundary.
 *
 * The existing deployment token is used as a key-derivation input; it is never
 * placed in a cookie, a client module, a URL, or a log. There is deliberately
 * no arithmetic/client-role authentication path here.
 */
export const ADULT_SESSION_COOKIE = 'manor_adult_session';
export const CHILD_SESSION_COOKIE = 'manor_child_session';
export const ADULT_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const CHILD_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const SESSION_VERSION = 1;
const SIGNING_DOMAIN = 'storybook-manor/session/v1';
const MAX_CLOCK_SKEW_MS = 60_000;

const claimsSchema = z.strictObject({
  version: z.literal(SESSION_VERSION),
  role: z.enum(['adult', 'child']),
  sessionId: z.uuid(),
  issuedAt: z.number().int().nonnegative(),
  expiresAt: z.number().int().positive(),
});

export type SessionRole = z.infer<typeof claimsSchema>['role'];
export interface SessionClaims {
  version: typeof SESSION_VERSION;
  role: SessionRole;
  sessionId: string;
  issuedAt: number;
  expiresAt: number;
}

export interface IssuedSession {
  value: string;
  claims: SessionClaims;
}

export interface SessionInspection {
  /** Present for a correctly signed cookie, including an expired cookie. */
  claims: SessionClaims | null;
  expired: boolean;
}

export class SessionConfigurationError extends Error {
  constructor() {
    super('Session authentication is not configured.');
    this.name = 'SessionConfigurationError';
  }
}

function configuredToken(): string | null {
  const token = process.env.MANOR_API_TOKEN?.trim();
  return token ? token : null;
}

function signingKey(): Buffer {
  const token = configuredToken();
  if (!token) throw new SessionConfigurationError();
  // Domain separation prevents a session signature from being reused as a
  // signature for another protocol that might use the same deployment token.
  return createHmac('sha256', token).update(SIGNING_DOMAIN).digest();
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function encode(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function signature(payload: string): string {
  return createHmac('sha256', signingKey()).update(payload).digest('base64url');
}

function ttlFor(role: SessionRole): number {
  return role === 'adult' ? ADULT_SESSION_TTL_MS : CHILD_SESSION_TTL_MS;
}

export function issueSession(
  role: SessionRole,
  now = Date.now(),
): IssuedSession {
  const issuedAt = Math.floor(now);
  const claims: SessionClaims = {
    version: SESSION_VERSION,
    role,
    sessionId: randomUUID(),
    issuedAt,
    expiresAt: issuedAt + ttlFor(role),
  };
  const payload = encode(JSON.stringify(claims));
  return { value: `${payload}.${signature(payload)}`, claims };
}

/**
 * Verify a cookie without trusting any of its claims. Expired but correctly
 * signed claims are returned so the caller can lazily clean up that session.
 */
export function verifySessionValue(
  value: string | undefined,
  expectedRole: SessionRole,
  now = Date.now(),
): SessionInspection {
  if (!value) return { claims: null, expired: false };
  try {
    const parts = value.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return { claims: null, expired: false };
    }
    const [payload, providedSignature] = parts;
    if (!safeEqual(providedSignature, signature(payload))) {
      return { claims: null, expired: false };
    }
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as unknown;
    const parsed = claimsSchema.safeParse(decoded);
    if (!parsed.success || parsed.data.role !== expectedRole) {
      return { claims: null, expired: false };
    }
    const claims = parsed.data as SessionClaims;
    const maximumTtl = ttlFor(expectedRole);
    if (
      claims.expiresAt <= claims.issuedAt ||
      claims.expiresAt - claims.issuedAt > maximumTtl ||
      claims.issuedAt > Math.floor(now) + MAX_CLOCK_SKEW_MS
    ) {
      return { claims: null, expired: false };
    }
    return {
      claims,
      expired: claims.expiresAt <= Math.floor(now),
    };
  } catch {
    // Includes an unavailable signing key, malformed base64/JSON, and any
    // unexpected cookie parser input. None of these is an authenticated role.
    return { claims: null, expired: false };
  }
}

export function inspectRequestSession(
  req: NextRequest,
  role: SessionRole,
  now = Date.now(),
): SessionInspection {
  const name = role === 'adult' ? ADULT_SESSION_COOKIE : CHILD_SESSION_COOKIE;
  return verifySessionValue(req.cookies.get(name)?.value, role, now);
}

export function validRequestSession(
  req: NextRequest,
  role: SessionRole,
  now = Date.now(),
): SessionClaims | null {
  const inspected = inspectRequestSession(req, role, now);
  return inspected.claims && !inspected.expired ? inspected.claims : null;
}

export function verifyParentToken(candidate: string): boolean {
  const expected = configuredToken();
  return Boolean(expected && safeEqual(candidate.trim(), expected));
}

function bearerToken(req: NextRequest): string | null {
  const header = req.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

export interface AdultIdentity {
  via: 'cookie' | 'bearer';
  claims: SessionClaims | null;
}

/** Adult credentials are accepted in every environment; there is no dev bypass. */
export function adultIdentity(req: NextRequest): AdultIdentity | null {
  const cookie = validRequestSession(req, 'adult');
  if (cookie) return { via: 'cookie', claims: cookie };
  const bearer = bearerToken(req);
  if (bearer && verifyParentToken(bearer)) return { via: 'bearer', claims: null };
  return null;
}

export function childIdentity(req: NextRequest): SessionClaims | null {
  return validRequestSession(req, 'child');
}

export function anySessionIdentity(req: NextRequest): boolean {
  return Boolean(adultIdentity(req) ?? childIdentity(req));
}

export function authenticationRequired(message = 'Authentication required.'): NextResponse {
  return NextResponse.json(
    { error: message },
    { status: 401, headers: { 'Cache-Control': 'no-store' } },
  );
}

export function sessionConfigurationRequired(): NextResponse {
  return NextResponse.json(
    { error: 'Session authentication is not configured.' },
    { status: 503, headers: { 'Cache-Control': 'no-store' } },
  );
}

/** Apply the same attributes when setting and clearing either session cookie. */
export function setSessionCookie(
  response: NextResponse,
  role: SessionRole,
  session: IssuedSession,
  now = Date.now(),
): void {
  const name = role === 'adult' ? ADULT_SESSION_COOKIE : CHILD_SESSION_COOKIE;
  response.cookies.set({
    name,
    value: session.value,
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
    expires: new Date(session.claims.expiresAt),
    maxAge: Math.max(0, Math.floor((session.claims.expiresAt - Math.floor(now)) / 1000)),
  });
}

export function clearSessionCookie(response: NextResponse, role: SessionRole): void {
  const name = role === 'adult' ? ADULT_SESSION_COOKIE : CHILD_SESSION_COOKIE;
  response.cookies.set({
    name,
    value: '',
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
    expires: new Date(0),
    maxAge: 0,
  });
}

/** Test and direct-API helper; the value still requires the server token. */
export function sessionCookieHeader(role: SessionRole, value: string): string {
  const name = role === 'adult' ? ADULT_SESSION_COOKIE : CHILD_SESSION_COOKIE;
  return `${name}=${value}`;
}
