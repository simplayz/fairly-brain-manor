import { NextRequest, NextResponse } from 'next/server';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import { readManorStateFromDb, writeManorStateToDb } from '@/lib/db';
import { ManorState } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const state = await readManorStateFromDb();
    return NextResponse.json(state, { status: 200 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to load manor database';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json()) as Partial<ManorState>;
    if (!body || !Array.isArray(body.rooms) || !Array.isArray(body.items) || !body.workflow || !body.fairy) {
      return NextResponse.json(
        { error: 'Invalid manor state payload.' },
        { status: 400 },
      );
    }

    const sanitized: ManorState = {
      version: typeof body.version === 'number' ? body.version : 1,
      manorName: String(body.manorName || 'Storybook Manor').slice(0, 120),
      roofColor: String(body.roofColor || DEFAULT_MANOR_STATE.roofColor),
      roofAccentColor: String(body.roofAccentColor || DEFAULT_MANOR_STATE.roofAccentColor),
      exteriorWallColor: String(body.exteriorWallColor || DEFAULT_MANOR_STATE.exteriorWallColor),
      shutterColor: String(body.shutterColor || DEFAULT_MANOR_STATE.shutterColor),
      enableFloor3: Boolean(body.enableFloor3),
      rooms: body.rooms,
      items: body.items,
      fairy: body.fairy,
      workflow: body.workflow,
      chatHistory: Array.isArray(body.chatHistory) ? body.chatHistory : [],
    };

    await writeManorStateToDb(sanitized);
    return NextResponse.json({ ok: true, savedAt: new Date().toISOString() });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to save manor database';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { action?: string };
    if (body.action === 'reset') {
      await writeManorStateToDb(DEFAULT_MANOR_STATE);
      return NextResponse.json(DEFAULT_MANOR_STATE, { status: 200 });
    }
    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Database action failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
