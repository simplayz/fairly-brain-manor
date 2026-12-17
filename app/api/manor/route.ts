import { NextRequest, NextResponse } from 'next/server';
import { readBoundedJson, RequestBodyTooLargeError } from '@/lib/adapters/bounded-json';
import { hydrateManor, resetManor, saveManor } from '@/lib/application/manor-use-cases';
import {
  manorStatePayloadSchema,
  MAX_MANOR_PUT_BYTES,
  resetActionSchema,
} from '@/lib/application/dto/schemas';
import {
  checkAuth,
  checkOrigin,
  checkPayloadSize,
  serverError,
} from '@/lib/adapters/http-guard';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import { RevisionConflictError } from '@/lib/domain/errors';
import { readManorStateFromDb, writeManorStateToDb } from '@/lib/db';
import { ManorState } from '@/lib/types';
import { MANOR_THEMES } from '@/lib/themes';
import { withHttpTrace } from '@/lib/observability/tracing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Composition root: wire the libSQL driver into the application port. */
const manorRepository = {
  read: readManorStateFromDb,
  write: writeManorStateToDb,
};

const THEME_IDS = new Set<string>(MANOR_THEMES.map((t) => t.id));

const VALID_STATE_VERSION_FLOOR = 5;

async function handleGet(req: NextRequest) {
  const auth = checkAuth(req);
  if (!auth.ok) return auth.response;
  try {
    const state = await hydrateManor(manorRepository);
    return NextResponse.json(state, { status: 200 });
  } catch (err) {
    return serverError('api/manor GET', err, 'Failed to load manor database.');
  }
}

async function handlePut(req: NextRequest) {
  try {
    const origin = checkOrigin(req);
    if (!origin.ok) return origin.response;
    const auth = checkAuth(req);
    if (!auth.ok) return auth.response;
    const size = checkPayloadSize(req, MAX_MANOR_PUT_BYTES);
    if (!size.ok) return size.response;

    let raw: unknown;
    try {
      raw = await readBoundedJson(req, MAX_MANOR_PUT_BYTES);
    } catch (err) {
      if (err instanceof RequestBodyTooLargeError) return NextResponse.json({ error: 'Payload too large.' }, { status: 413 });
      return NextResponse.json(
        { error: 'Malformed JSON body.' },
        { status: 400 },
      );
    }

    const parsed = manorStatePayloadSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'Invalid manor state payload.',
          issues: parsed.error.issues.map((i) => ({
            path: i.path.join('.'),
            message: i.message,
          })),
        },
        { status: 400 },
      );
    }
    const body = parsed.data;

    // Never default version below the layout floor — a missing/legacy version
    // must not re-trigger the destructive `< 5` upgrade (F-04 / AGENTS §3.1).
    const version =
      typeof body.version === 'number' &&
      Number.isFinite(body.version) &&
      body.version >= VALID_STATE_VERSION_FLOOR
        ? Math.round(body.version)
        : DEFAULT_MANOR_STATE.version;

    const sanitized: ManorState = {
      version,
      ...(typeof body.revision === 'number' ? { revision: body.revision } : {}),
      manorName: String(body.manorName || 'Storybook Manor').slice(0, 120),
      // Persist the theme (F-03) — validated against the known preset IDs.
      themeId:
        typeof body.themeId === 'string' && THEME_IDS.has(body.themeId)
          ? body.themeId
          : DEFAULT_MANOR_STATE.themeId,
      roofColor: String(body.roofColor || DEFAULT_MANOR_STATE.roofColor),
      roofAccentColor: String(
        body.roofAccentColor || DEFAULT_MANOR_STATE.roofAccentColor,
      ),
      exteriorWallColor: String(
        body.exteriorWallColor || DEFAULT_MANOR_STATE.exteriorWallColor,
      ),
      shutterColor: String(body.shutterColor || DEFAULT_MANOR_STATE.shutterColor),
      enableFloor3: Boolean(body.enableFloor3),
      // zod validated structure/bounds; the sanitizer owns deep semantics.
      rooms: body.rooms as unknown as ManorState['rooms'],
      items: body.items as unknown as ManorState['items'],
      fairy: body.fairy as unknown as ManorState['fairy'],
      workflow: body.workflow as unknown as ManorState['workflow'],
      chatHistory: body.chatHistory as unknown as ManorState['chatHistory'],
    };

    try {
      const result = await saveManor(manorRepository, sanitized);
      return NextResponse.json({
        ok: true,
        savedAt: result.savedAt,
        revision: result.revision,
      });
    } catch (err) {
      if (err instanceof RevisionConflictError) {
        return NextResponse.json(
          {
            error: 'Stale save rejected: the manor changed elsewhere.',
            currentRevision: err.currentRevision,
          },
          { status: 409 },
        );
      }
      throw err;
    }
  } catch (err) {
    return serverError('api/manor PUT', err, 'Failed to save manor database.');
  }
}

async function handlePost(req: NextRequest) {
  try {
    const origin = checkOrigin(req);
    if (!origin.ok) return origin.response;
    const auth = checkAuth(req);
    if (!auth.ok) return auth.response;
    const size = checkPayloadSize(req, 64_000);
    if (!size.ok) return size.response;

    let raw: unknown;
    try {
      raw = await readBoundedJson(req, 64_000);
    } catch (err) {
      if (err instanceof RequestBodyTooLargeError) return NextResponse.json({ error: 'Payload too large.' }, { status: 413 });
      raw = {};
    }

    const parsed = resetActionSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
    }

    // Reset intentionally carries no base revision — it always overwrites.
    const fresh = await resetManor(manorRepository);
    return NextResponse.json(fresh, { status: 200 });
  } catch (err) {
    return serverError('api/manor POST', err, 'Database action failed.');
  }
}

export async function GET(req: NextRequest) {
  const response = await withHttpTrace(req, 'GET', '/api/manor', () => handleGet(req));
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export async function PUT(req: NextRequest) {
  const response = await withHttpTrace(req, 'PUT', '/api/manor', () => handlePut(req));
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export async function POST(req: NextRequest) {
  const response = await withHttpTrace(req, 'POST', '/api/manor', () => handlePost(req));
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
