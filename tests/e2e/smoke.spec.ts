import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

/**
 * F-14 layer 4 — Playwright smoke for the data-loss scenarios named in the
 * review: theme persistence across reload, Floor 3 toggle preserving Sky
 * Observatory notes, malformed workflow JSON import, zero console/WebGL
 * errors, and renderer.info budgets (§5.1: ≤180 draw calls, ≤250k tris).
 */

const TWILIGHT_ACCENT = '#9c7eb8';

async function waitForManorReady(page: Page) {
  await expect(page.getByTestId('manor-app')).toHaveAttribute('data-db-hydrated', 'true', { timeout: 45_000 });
}

async function waitForManorSynced(page: Page) {
  await expect(page.getByTestId('manor-app')).toHaveAttribute('data-save-label', 'Synced', { timeout: 20_000 });
}

async function acknowledgeFirstSend(page: Page) {
  const preferences = await page.evaluate(() => {
    try {
      return JSON.parse(localStorage.getItem('manor.childPrefs.v1') ?? '{}') as { privacyNoticeAcknowledged?: boolean };
    } catch {
      return {};
    }
  });
  if (preferences.privacyNoticeAcknowledged) return;
  const notice = page.getByRole('dialog', { name: 'Before you send' });
  await expect(notice).toBeVisible({ timeout: 10_000 });
  await notice.getByRole('button', { name: 'I understand' }).click();
  await expect.poll(async () => page.evaluate(() => {
    try {
      return (JSON.parse(localStorage.getItem('manor.childPrefs.v1') ?? '{}') as { privacyNoticeAcknowledged?: boolean }).privacyNoticeAcknowledged === true;
    } catch {
      return false;
    }
  })).toBe(true);
}

async function solveParentGate(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Parent check' });
  await expect(dialog).toBeVisible();
  const question = await dialog.getByText(/What is \d+ \+ \d+\?/).innerText();
  const [, left, right] = question.match(/(\d+) \+ (\d+)/) ?? [];
  if (!left || !right) throw new Error(`Could not parse parent challenge: ${question}`);
  await dialog.getByLabel('Answer to the parent check').fill(String(Number(left) + Number(right)));
  await dialog.getByRole('button', { name: 'Unlock grown-up tools' }).click();
}

async function openParentTools(page: Page) {
  await waitForManorReady(page);
  const nav = page.getByRole('navigation', { name: 'Manor controls' });
  if (await nav.isVisible().catch(() => false)) return;
  await page.getByRole('button', { name: 'Open parent check' }).click();
  await solveParentGate(page);
  await expect(nav).toBeVisible({ timeout: 15_000 });
}

async function gotoManor(page: Page) {
  await page.addInitScript(() => localStorage.setItem('manor.tourDone', '1'));
  await page.goto('/');
  await waitForManorReady(page);
  await expect(page.getByTestId('child-launcher')).toBeVisible({ timeout: 45_000 });
  await openParentTools(page);
}

function rootAccent(page: Page) {
  return page.evaluate(() => {
    const el = [...document.querySelectorAll('div')].find(
      (d) => d.style.getPropertyValue('--m-accent') !== '',
    );
    return el ? getComputedStyle(el).getPropertyValue('--m-accent').trim() : '';
  });
}

async function fetchState(page: Page) {
  const res = await page.request.get('/api/manor');
  expect(res.ok(), `GET /api/manor -> ${res.status()}`).toBeTruthy();
  return res.json() as Promise<{
    themeId: string;
    enableFloor3: boolean;
    rooms: { id: string; hidden?: boolean; notes: { title: string }[] }[];
  }>;
}

test('theme selection persists across reload (SQLite round-trip)', async ({
  page,
}) => {
  await gotoManor(page);

  await page.getByTitle('Change manor color theme').click();
  const menu = page.getByRole('menu', { name: 'Color theme presets' });
  await expect(menu).toBeVisible();
  await menu.getByRole('button', { name: /Twilight Enchanted/ }).click();

  // In-memory state applies immediately…
  await expect.poll(() => rootAccent(page)).toBe(TWILIGHT_ACCENT);
  // …and the debounced save lands in SQLite.
  await expect
    .poll(async () => (await fetchState(page)).themeId, { timeout: 20_000 })
    .toBe('twilight');

  await page.reload();

  await openParentTools(page);
  await expect(
    page.getByRole('navigation', { name: 'Manor controls' }),
  ).toBeVisible({ timeout: 45_000 });
  await expect.poll(() => rootAccent(page)).toBe(TWILIGHT_ACCENT);
});

test('Floor 3 toggle preserves Sky Observatory notes across saves and reloads', async ({
  page,
}) => {
  await gotoManor(page);

  // Enable Floor 3 — the Observatory room is appended on this toggle.
  await page.getByRole('button', { name: 'Customize' }).click();
  const floor3 = page.getByLabel('Floor 3: Sky Observatory');
  await expect(floor3).toBeVisible();
  if (!(await floor3.isChecked())) await floor3.check();

  // Create a note inside the Observatory (Knowledge drawer is exclusive
  // with Customize, so opening it closes the customize panel).
  await page.getByRole('button', { name: 'Knowledge' }).click();
  await page.getByRole('button', { name: 'Sky Observatory' }).click();
  await page.getByRole('button', { name: 'New Note' }).click();

  const hasObsNote = async () => {
    const state = await fetchState(page);
    const obs = state.rooms.find((r) => r.id === 'observatory');
    return obs?.notes.some((n) => n.title === 'Untitled Note') ?? false;
  };
  await expect.poll(hasObsNote, { timeout: 20_000 }).toBe(true);

  // Toggle Floor 3 OFF — the historical data-loss path.
  await page.getByRole('button', { name: 'Customize' }).click();
  await page.getByLabel('Floor 3: Sky Observatory').uncheck();
  await expect
    .poll(
      async () => {
        const state = await fetchState(page);
        const obs = state.rooms.find((r) => r.id === 'observatory');
        return (
          state.enableFloor3 === false &&
          obs !== undefined &&
          obs.notes.some((n) => n.title === 'Untitled Note')
        );
      },
      { timeout: 20_000 },
    )
    .toBe(true);

  // Reload: hydrated state still carries the room + note, and the UI
  // lists it (KnowledgeDrawer renders every room, including hidden ones).
  await page.reload();
  await openParentTools(page);
  await expect(
    page.getByRole('navigation', { name: 'Manor controls' }),
  ).toBeVisible({ timeout: 45_000 });
  await page.getByRole('button', { name: 'Knowledge' }).click();
  await page.getByRole('button', { name: 'Sky Observatory' }).click();
  await expect(page.getByText('Untitled Note')).toBeVisible();
});

test('malformed workflow JSON import surfaces an inline alert, no crash', async ({
  page,
}) => {
  await gotoManor(page);

  await page.getByRole('button', { name: 'LangGraph' }).click();
  await page.getByRole('button', { name: 'Import JSON' }).click();
  await page
    .locator('input[type="file"][accept=".json"]')
    .setInputFiles('tests/e2e/fixtures/malformed-workflow.json');

  await expect(
    page.getByText('Import failed: file is not valid JSON.'),
  ).toBeVisible();
  // Drawer stays alive and reusable after the failed import.
  await expect(page.getByRole('button', { name: 'Import JSON' })).toBeVisible();
});

test('clean load: WebGL2 scene within §5.1 budgets, zero console errors', async ({
  page,
}) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') {
      problems.push(`console: ${m.text()} @ ${m.location().url}`);
    }
  });

  await gotoManor(page);
  await page.waitForFunction(
    () => {
      const w = window as unknown as {
        __manorRendererInfo?: { render: { calls: number } };
      };
      return (w.__manorRendererInfo?.render.calls ?? 0) > 0;
    },
    undefined,
    { timeout: 90_000 },
  );

  const render = await page.evaluate(() => {
    const w = window as unknown as {
      __manorRendererInfo?: { render: { calls: number; triangles: number } };
      __manorRendererProfile?: {
        fairyTier: 'desktop' | 'mobile' | 'software';
        fairyTriangleCount: number;
      };
    };
    return w.__manorRendererInfo && w.__manorRendererProfile
      ? {
          ...w.__manorRendererInfo.render,
          ...w.__manorRendererProfile,
        }
      : null;
  });
  if (!render) throw new Error('renderer.info/profile missing after first frame');
  // §5.1 desktop budgets (F-08): ≤180 draw calls, ≤250k triangles.
  expect(render.calls).toBeLessThanOrEqual(180);
  expect(render.triangles).toBeLessThanOrEqual(250_000);
  const fairyTriangleBudget =
    render.fairyTier === 'software' ? 2_000 : render.fairyTier === 'mobile' ? 5_000 : 12_000;
  expect(render.fairyTriangleCount).toBeLessThanOrEqual(fairyTriangleBudget);

  const webgl2 = await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    return !!canvas && !!canvas.getContext('webgl2');
  });
  expect(webgl2).toBe(true);

  // Allow only known non-app noise: the missing favicon and the Google
  // Fonts CDN, which this sandbox's network policy blocks (layout still
  // falls back to system fonts; F-16 migrates this to next/font).
  const noise = problems.filter(
    (p) => !/favicon/i.test(p) && !/fonts\.(googleapis|gstatic)\.com/.test(p),
  );
  expect(noise).toEqual([]);
});

test('desktop-tier browser profile keeps the built-in fairy within 12k triangles', async ({ page }) => {
  // Playwright uses SwiftShader in this sandbox. Override only its renderer
  // identity so the real viewport initialization exercises the desktop tier.
  await page.addInitScript(() => {
    const prototype = WebGL2RenderingContext.prototype;
    const getParameter = prototype.getParameter;
    prototype.getParameter = function (parameter) {
      if (parameter === 0x9246 || parameter === 0x1f01) {
        return 'Arena desktop profile test adapter';
      }
      return getParameter.call(this, parameter);
    };
  });

  await gotoManor(page);
  await page.waitForFunction(() => {
    const w = window as unknown as {
      __manorRendererInfo?: { render: { calls: number } };
      __manorRendererProfile?: {
        fairyTier: 'desktop' | 'mobile' | 'software';
        fairyTriangleCount: number;
      };
    };
    return w.__manorRendererProfile?.fairyTier === 'desktop' &&
      w.__manorRendererProfile.fairyTriangleCount > 0 &&
      (w.__manorRendererInfo?.render.calls ?? 0) > 0;
  }, undefined, { timeout: 90_000 });
  // The first desktop frame builds the static shadow map. Check the regular
  // cached-shadow render after several animation frames have elapsed.
  await page.waitForTimeout(350);

  const profile = await page.evaluate(() => {
    const w = window as unknown as {
      __manorRendererInfo?: { render: { calls: number; triangles: number } };
      __manorRendererProfile?: {
        pointerTier: 'mobile' | 'desktop';
        sceneTier: 'mobile' | 'desktop';
        isSoftwareGl: boolean;
        pointLightBudget: 0 | 2 | 4;
        pointLightCount: number;
        fairyTier: 'desktop' | 'mobile' | 'software';
        fairyTriangleCount: number;
      };
    };
    return w.__manorRendererInfo && w.__manorRendererProfile
      ? { ...w.__manorRendererInfo.render, ...w.__manorRendererProfile }
      : null;
  });
  if (!profile) throw new Error('Desktop WebGL renderer profile was unavailable.');

  const desktopSceneProfile =
    `desktop steady-state scene: ${profile.triangles} triangles / ${profile.calls} calls`;
  expect(profile.triangles, desktopSceneProfile).toBeLessThanOrEqual(250_000);
  expect(profile.calls, desktopSceneProfile).toBeLessThanOrEqual(180);
  expect(profile.pointerTier).toBe('desktop');
  expect(profile.sceneTier).toBe('desktop');
  expect(profile.isSoftwareGl).toBe(false);
  expect(profile.pointLightBudget).toBe(4);
  expect(profile.pointLightCount).toBe(4);
  expect(profile.fairyTier).toBe('desktop');
  expect(profile.fairyTriangleCount).toBeLessThanOrEqual(12_000);
});

test('concurrent tabs do not overwrite a newer manor snapshot', async ({ page, context }) => {
  await gotoManor(page);
  const second = await context.newPage();
  await gotoManor(second);
  // Wait for hydration on both tabs before either changes the database.
  await waitForManorSynced(page);
  await waitForManorSynced(second);

  await page.getByTitle('Change manor color theme').click();
  await page.getByRole('menu', { name: 'Color theme presets' })
    .getByRole('button', { name: /Amber Autumn/ }).click();
  await expect.poll(async () => (await fetchState(page)).themeId, { timeout: 20_000 }).toBe('autumn');

  await second.getByTitle('Change manor color theme').click();
  await second.getByRole('menu', { name: 'Color theme presets' })
    .getByRole('button', { name: /Mistfjord Porcelain/ }).click();
  await expect(second.getByText(/Auto-save is paused to protect both versions/)).toBeVisible({ timeout: 20_000 });
  expect((await fetchState(page)).themeId).toBe('autumn');
  await second.getByRole('button', { name: 'Reload saved manor' }).click();
  await waitForManorSynced(second);
  expect((await fetchState(second)).themeId).toBe('autumn');
  await second.close();
});

test('furniture edits persist and deleting a linked note unlinks it', async ({ page }) => {
  await gotoManor(page);
  await waitForManorSynced(page);
  await page.getByRole('button', { name: 'Customize' }).click();
  await page.getByRole('button', { name: 'Add Item', exact: true }).click();
  await page.getByRole('button', { name: /Studio Chair/ }).click();
  await page.getByLabel('Label', { exact: true }).fill('Persistence test chair');
  await page.getByLabel(/Position X/).fill('1.25');
  await page.getByLabel(/Scale/).fill('1.4');
  await page.getByLabel('Linked Note').selectOption('note-lib-2');

  const getItem = async () => {
    const response = await page.request.get('/api/manor');
    const state = await response.json() as { items: { id: string; label: string; x: number; scale: number; linkedNoteId?: string }[] };
    return state.items.find((item) => item.label === 'Persistence test chair');
  };
  await expect.poll(async () => (await getItem())?.linkedNoteId, { timeout: 20_000 }).toBe('note-lib-2');
  expect(await getItem()).toMatchObject({ x: 1.25, scale: 1.4 });
  await page.reload();
  await openParentTools(page);
  await waitForManorSynced(page);
  expect(await getItem()).toMatchObject({ x: 1.25, scale: 1.4, linkedNoteId: 'note-lib-2' });

  await page.getByRole('button', { name: 'Knowledge' }).click();
  await page.getByRole('button', { name: 'Library Hall', exact: true }).click();
  const card = page.locator('div').filter({ has: page.getByRole('heading', { name: 'Deep Focus Ritual' }) })
    .filter({ has: page.getByRole('button', { name: 'Delete note' }) }).last();
  await card.getByRole('button', { name: 'Delete note' }).click();
  await expect.poll(async () => (await getItem())?.linkedNoteId ?? null, { timeout: 20_000 }).toBeNull();
  await page.reload();
  await openParentTools(page);
  await waitForManorSynced(page);
  expect(await getItem()).toMatchObject({ x: 1.25, scale: 1.4 });
  expect((await getItem())?.linkedNoteId).toBeUndefined();
});

test('deleting a custom room clears links from furniture in other rooms', async ({ page }) => {
  const initial = await (await page.request.get('/api/manor')).json();
  const noteId = 'cross-room-deletion-note';
  const roomId = 'cross-room-deletion-annex';
  const room = {
    ...initial.rooms[0], id: roomId, name: 'Cross-room Annex', isCustom: true, hidden: false,
    notes: [{ id: noteId, title: 'Cross-room note', content: 'test', tags: [], pinned: false, updatedAt: new Date().toISOString() }],
    resources: [], tasks: [],
  };
  const itemId = initial.items[0].id;
  const item = initial.items[0];
  item.linkedNoteId = noteId;
  initial.rooms.push(room);
  const seeded = await page.request.put('/api/manor', { data: initial });
  expect(seeded.ok()).toBe(true);

  await gotoManor(page);
  await waitForManorSynced(page);
  await page.getByRole('button', { name: 'Customize' }).click();
  await page.getByRole('button', { name: /Cross-room Annex · F/ }).click();
  await page.getByRole('button', { name: 'Remove custom room' }).click();
  const getState = async () => (await page.request.get('/api/manor')).json();
  await expect.poll(async () => (await getState()).rooms.some((r: { id: string }) => r.id === roomId), { timeout: 20_000 }).toBe(false);
  const after = await getState();
  expect(after.items.find((i: { id: string }) => i.id === itemId)).toMatchObject({ id: itemId, roomId: item.roomId });
  expect(after.items.find((i: { id: string }) => i.id === itemId).linkedNoteId).toBeUndefined();
  await page.reload();
  await openParentTools(page);
  await waitForManorSynced(page);
  expect((await getState()).items.find((i: { id: string }) => i.id === itemId).linkedNoteId).toBeUndefined();
});

test('profile facts require review, survive reload, and can be forgotten', async ({ page }) => {
  await gotoManor(page);
  await page.getByRole('button', { name: 'Profile', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Profile review' });
  await expect(panel.getByText('No confirmed facts yet.')).toBeVisible();
  const key = panel.getByLabel(/Key \(lowercase/);
  const value = panel.getByLabel('Value', { exact: true });
  await key.fill('weekly_focus');
  await value.fill('<img src=x onerror=alert(1)>');
  await panel.getByRole('button', { name: 'Propose for review' }).click();
  await expect(panel.getByRole('button', { name: 'Approve weekly_focus' })).toBeVisible();
  await expect(panel.getByText('No confirmed facts yet.')).toBeVisible();
  expect(await panel.locator('img').count()).toBe(0);
  await panel.getByRole('button', { name: 'Approve weekly_focus' }).click();
  await expect(panel.getByText('<img src=x onerror=alert(1)>', { exact: true })).toBeVisible();
  await page.reload();
  await openParentTools(page);
  await page.getByRole('button', { name: 'Profile', exact: true }).click();
  await expect(panel.getByText('<img src=x onerror=alert(1)>', { exact: true })).toBeVisible();

  await key.fill('weekly_focus');
  await value.fill('Rejected alternative');
  await panel.getByRole('button', { name: 'Propose for review' }).click();
  await panel.getByRole('button', { name: 'Reject weekly_focus' }).click();
  await expect(panel.getByText('Rejected alternative')).toHaveCount(0);
  await expect(panel.getByText('<img src=x onerror=alert(1)>', { exact: true })).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await panel.getByRole('button', { name: 'Forget weekly_focus', exact: true }).click();
  await expect(panel.getByText('No confirmed facts yet.')).toBeVisible();
  await page.reload();
  await openParentTools(page);
  await page.getByRole('button', { name: 'Profile', exact: true }).click();
  await expect(panel.getByText('No confirmed facts yet.')).toBeVisible();
});

test('profile access permission is opt-in and resets after a chat message', async ({ page }) => {
  const permissions: boolean[] = [];
  const proposalPermissions: boolean[] = [];
  const threadIds: (string | undefined)[] = [];
  await page.route('**/api/agent', async (route) => {
    const payload = route.request().postDataJSON() as { allowConfirmedProfile?: boolean; allowProfileProposals?: boolean; threadId?: string };
    permissions.push(payload.allowConfirmedProfile === true);
    proposalPermissions.push(payload.allowProfileProposals === true);
    threadIds.push(payload.threadId);
    const event = permissions.length === 1
      ? `event: interrupt\ndata: ${JSON.stringify({ threadId: 'test-thread', payload: { kind: 'review', title: 'Test pause' } })}\n\n`
      : `event: done\ndata: ${JSON.stringify({ finalResponse: 'Finished', steps: [], visitedRooms: [], suggestedTasks: [] })}\n\n`;
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: event });
  });
  await gotoManor(page);
  await page.getByRole('button', { name: 'LangGraph', exact: true }).click();
  await page.getByPlaceholder('Run a goal through your second brain...').fill('Start test');
  await page.getByRole('button', { name: 'Run', exact: true }).first().click();
  const permission = page.getByRole('checkbox', { name: /Allow configured tools to send confirmed profile facts/ });
  await expect(permission).toBeVisible();
  await expect(permission).not.toBeChecked();
  await permission.check();
  const proposalPermission = page.getByRole('checkbox', { name: /Allow configured tools to propose profile changes/ });
  await expect(proposalPermission).not.toBeChecked();
  await proposalPermission.check();
  const composer = page.getByPlaceholder(/Ask .* a question/);
  await composer.fill('Use approved profile');
  await page.getByRole('button', { name: 'Send message' }).click();
  await acknowledgeFirstSend(page);
  await expect.poll(() => permissions.length).toBe(2);
  await expect(permission).not.toBeChecked();
  await expect(proposalPermission).not.toBeChecked();
  await composer.fill('Do not use profile');
  await page.getByRole('button', { name: 'Send message' }).click();
  await acknowledgeFirstSend(page);
  await expect.poll(() => permissions.length).toBe(3);
  expect(permissions).toEqual([false, true, false]);
  expect(proposalPermissions).toEqual([false, true, false]);
  expect(threadIds[1]).toMatch(/^[0-9a-f-]{36}$/);
});

test('Mermaid responses render on demand safely and survive reload', async ({ page }) => {
  const source = 'flowchart TD\n  A[Start here] --> B[Next step]';
  const response = `Diagram:\n\n\`\`\`mermaid\n${source}\n\`\`\`\n\nUnsafe link: [go](javascript:alert)\n\n\`\`\`mermaid\nflowchart TD\nA --> B\nclick A "https://example.com"\n\`\`\``;
  await page.route('**/api/agent', async (route) => {
    const body = route.request().postDataJSON() as { goal: string };
    const event = body.goal === 'Open chat'
      ? `event: interrupt\ndata: ${JSON.stringify({ threadId: 'test-diagram-thread', payload: { kind: 'review', title: 'Test pause' } })}\n\n`
      : `event: done\ndata: ${JSON.stringify({ finalResponse: response, steps: [], visitedRooms: [], suggestedTasks: [] })}\n\n`;
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: event });
  });
  const openChat = async () => {
    await page.getByRole('button', { name: 'LangGraph', exact: true }).click();
    await page.getByPlaceholder('Run a goal through your second brain...').fill('Open chat');
    await page.getByRole('button', { name: 'Run', exact: true }).first().click();
    await expect(page.getByPlaceholder(/Ask .* a question/)).toBeVisible();
  };
  await gotoManor(page);
  await openChat();
  await page.getByPlaceholder(/Ask .* a question/).fill('Show a diagram');
  await page.getByRole('button', { name: 'Send message' }).click();
  await acknowledgeFirstSend(page);
  await expect(page.getByText('Diagram not rendered: only simple flowcharts without directives, links or HTML are supported.')).toBeVisible();
  expect(await page.locator('a[href^="javascript:"]').count()).toBe(0);
  await page.getByRole('button', { name: 'Render diagram', exact: true }).click();
  const image = page.getByRole('img', { name: 'Rendered Mermaid flowchart' });
  await expect(image).toBeVisible({ timeout: 30000 });
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  const svg = await image.evaluate(async (element) => fetch((element as HTMLImageElement).src).then((result) => result.text()));
  expect(await image.evaluate(async (element) => new DOMParser().parseFromString(await (await fetch((element as HTMLImageElement).src)).text(), 'image/svg+xml').documentElement.textContent)).toContain('Start here');
  expect(svg).not.toMatch(/<script|<foreignObject|\son\w+=|(?:xlink:)?href=/i);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download PNG' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('manor-diagram.png');
  const filePath = await download.path();
  expect(filePath).not.toBeNull();
  const png = await readFile(filePath!);
  expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  expect(width).toBeGreaterThan(0);
  expect(height).toBeGreaterThan(0);
  expect(width).toBeLessThanOrEqual(4096);
  expect(height).toBeLessThanOrEqual(4096);
  expect(width * height).toBeLessThanOrEqual(8_388_608);
  const hasDrawing = await page.evaluate(async (base64) => {
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const objectUrl = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
    try {
      const bitmap = await createImageBitmap(await (await fetch(objectUrl)).blob());
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const first = [pixels[0], pixels[1], pixels[2]];
      return pixels.some((_, i) => i % 4 === 0 && (pixels[i] !== first[0] || pixels[i + 1] !== first[1] || pixels[i + 2] !== first[2]));
    } finally { URL.revokeObjectURL(objectUrl); }
  }, png.toString('base64'));
  expect(hasDrawing).toBe(true);
  // A browser encoding failure should surface safely and re-enable the button.
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.toBlob;
    Object.assign(window, { __manorOriginalToBlob: original });
    HTMLCanvasElement.prototype.toBlob = function (callback) { callback(null); };
  });
  await page.getByRole('button', { name: 'Download PNG' }).click();
  await expect(page.getByText('Could not export this diagram as PNG.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();
  await page.evaluate(() => {
    const saved = (window as unknown as { __manorOriginalToBlob: typeof HTMLCanvasElement.prototype.toBlob }).__manorOriginalToBlob;
    HTMLCanvasElement.prototype.toBlob = saved;
  });
  await expect.poll(async () => {
    const state = await (await page.request.get('/api/manor')).json() as { chatHistory: { content: string }[] };
    return state.chatHistory.some((entry) => entry.content === response);
  }, { timeout: 20000 }).toBe(true);
  await page.reload();
  await openParentTools(page);
  await expect(page.getByRole('navigation', { name: 'Manor controls' })).toBeVisible({ timeout: 45000 });
  await openChat();
  await expect(page.getByText('  A[Start here] --> B[Next step]', { exact: false }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Render diagram', exact: true }).first()).toBeVisible();
});

test('XYFlow graph data renders read-only with viewport controls and survives reload', async ({ page }) => {
  const graph = { nodes: [{ id: 'start', label: '<img src=x onerror=alert(1)>' }, { id: 'finish', label: 'Finish' }], edges: [{ source: 'start', target: 'finish', label: 'Next' }] };
  const invalid = { nodes: [{ id: 'x', label: 'X', type: 'unsafe' }], edges: [] };
  const response = `Graph:\n\n\`\`\`xyflow\n${JSON.stringify(graph, null, 2)}\n\`\`\`\n\n\`\`\`xyflow\n${JSON.stringify(invalid)}\n\`\`\``;
  await page.route('**/api/agent', async (route) => {
    const body = route.request().postDataJSON() as { goal: string };
    const event = body.goal === 'Open graph chat'
      ? `event: interrupt\ndata: ${JSON.stringify({ threadId: 'test-graph-thread', payload: { kind: 'review', title: 'Test pause' } })}\n\n`
      : `event: done\ndata: ${JSON.stringify({ finalResponse: response, steps: [], visitedRooms: [], suggestedTasks: [] })}\n\n`;
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: event });
  });
  const openChat = async () => {
    await page.getByRole('button', { name: 'LangGraph', exact: true }).click();
    await page.getByPlaceholder('Run a goal through your second brain...').fill('Open graph chat');
    await page.getByRole('button', { name: 'Run', exact: true }).first().click();
    const composer = page.getByPlaceholder(/Ask .* a question/);
    await expect(composer).toBeVisible();
    await expect(composer).toBeEnabled();
  };
  await gotoManor(page);
  await openChat();
  await page.getByPlaceholder(/Ask .* a question/).fill('Show graph');
  await page.getByRole('button', { name: 'Send message' }).click();
  await acknowledgeFirstSend(page);
  await expect(page.getByText('Graph not rendered: expected bounded nodes and edges with valid identifiers.')).toBeVisible();
  await page.getByRole('button', { name: 'Show graph', exact: true }).click();
  const canvas = page.getByRole('region', { name: /Interactive graph visualization/ });
  await expect(canvas).toBeVisible({ timeout: 30000 });
  const nodes = canvas.locator('.react-flow__node');
  await expect(nodes).toHaveCount(2);
  await expect(nodes.first()).toContainText('<img src=x onerror=alert(1)>');
  expect(await nodes.locator('img, script, a').count()).toBe(0);
  await expect(canvas.locator('.react-flow__edge')).toHaveCount(1);
  const firstPosition = await nodes.first().getAttribute('style');
  const viewport = canvas.locator('.react-flow__viewport');
  const beforeZoom = await viewport.getAttribute('style');
  await canvas.getByRole('button', { name: 'Zoom In' }).click();
  await expect.poll(() => viewport.getAttribute('style')).not.toBe(beforeZoom);
  expect(await nodes.first().getAttribute('style')).toBe(firstPosition);
  await expect.poll(async () => {
    const state = await (await page.request.get('/api/manor')).json() as { chatHistory: { content: string }[] };
    return state.chatHistory.some((entry) => entry.content === response);
  }, { timeout: 20000 }).toBe(true);
  await page.reload();
  await openParentTools(page);
  await expect(page.getByRole('navigation', { name: 'Manor controls' })).toBeVisible({ timeout: 45000 });
  await openChat();
  await expect(page.getByRole('button', { name: 'Show graph', exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Show graph', exact: true }).first().click();
  await expect(page.getByRole('region', { name: /Interactive graph visualization/ }).locator('.react-flow__node')).toHaveCount(2);
});

test('fairy suggestion actions persist receipts and remain idempotent after reload', async ({ page }) => {
  const seed = await (await page.request.get('/api/manor')).json();
  seed.rooms.find((room: { id: string }) => room.id === 'parlor').tasks.push({ id: 'existing-action-task', title: 'Fairy idempotent task', priority: 'high', completed: false });
  expect((await page.request.put('/api/manor', { data: seed })).ok()).toBe(true);
  const suggestedTasks = [0, 1].map(() => ({ title: 'Fairy idempotent task', priority: 'high', roomId: 'library' }));
  const suggestedNote = { title: 'Fairy action note', content: '<img src=x onerror=alert(1)>', roomId: 'library' };
  await page.route('**/api/agent', async (route) => {
    const body = route.request().postDataJSON() as { goal: string };
    const event = body.goal === 'Open action chat'
      ? `event: interrupt\ndata: ${JSON.stringify({ threadId: 'test-action-thread', payload: { kind: 'review', title: 'Test pause' } })}\n\n`
      : `event: done\ndata: ${JSON.stringify({ finalResponse: 'Review these suggestions.', steps: [], visitedRooms: [], suggestedTasks, suggestedNote })}\n\n`;
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: event });
  });
  const openChat = async () => {
    await page.getByRole('button', { name: 'LangGraph', exact: true }).click();
    await page.getByPlaceholder('Run a goal through your second brain...').fill('Open action chat');
    await page.getByRole('button', { name: 'Run', exact: true }).first().click();
    await expect(page.getByPlaceholder(/Ask .* a question/)).toBeVisible();
  };
  const read = async () => (await page.request.get('/api/manor')).json();
  await gotoManor(page);
  await openChat();
  await page.getByPlaceholder(/Ask .* a question/).fill('Give me suggestions');
  await page.getByRole('button', { name: 'Send message' }).click();
  await acknowledgeFirstSend(page);
  const cards = page.getByRole('button', { name: /Fairy idempotent task/ });
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toBeEnabled();
  await cards.first().click();
  await expect(cards.first()).toBeDisabled();
  await expect(cards.nth(1)).toBeEnabled();
  await cards.nth(1).click();
  await expect(cards.nth(1)).toBeDisabled();
  await expect(page.getByText('<img src=x onerror=alert(1)>', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save note', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeDisabled();
  await expect.poll(async () => {
    const state = await read();
    const message = state.chatHistory.find((entry: { content: string }) => entry.content === 'Review these suggestions.');
    return message?.suggestedTasks?.every((task: { accepted?: boolean }) => task.accepted === true) && message?.suggestedNote?.accepted === true;
  }, { timeout: 20000 }).toBe(true);
  let state = await read();
  const library = state.rooms.find((room: { id: string }) => room.id === 'library');
  expect(library.tasks.filter((task: { title: string }) => task.title === 'Fairy idempotent task')).toHaveLength(2);
  expect(library.notes.filter((note: { title: string }) => note.title === 'Fairy action note')).toHaveLength(1);
  await waitForManorSynced(page);
  // Removing created items must not make their already-consumed actions runnable again.
  state = await read();
  const target = state.rooms.find((room: { id: string }) => room.id === 'library');
  const firstTask = target.tasks.find((task: { title: string }) => task.title === 'Fairy idempotent task');
  target.tasks = target.tasks.filter((task: { id: string }) => task.id !== firstTask.id);
  target.notes = target.notes.filter((note: { title: string }) => note.title !== 'Fairy action note');
  expect((await page.request.put('/api/manor', { data: state })).ok()).toBe(true);
  await page.reload();
  await openParentTools(page);
  await expect(page.getByRole('navigation', { name: 'Manor controls' })).toBeVisible({ timeout: 45000 });
  await openChat();
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toBeDisabled();
  await expect(cards.nth(1)).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeDisabled();
  state = await read();
  expect(state.rooms.find((room: { id: string }) => room.id === 'library').tasks.filter((task: { title: string }) => task.title === 'Fairy idempotent task')).toHaveLength(1);
  expect(state.rooms.find((room: { id: string }) => room.id === 'library').notes.filter((note: { title: string }) => note.title === 'Fairy action note')).toHaveLength(0);
});

test('guided planning drafts selected context for review without sending or granting profile access', async ({ page }) => {
  const state = await (await page.request.get('/api/manor')).json();
  const library = state.rooms.find((room: { id: string }) => room.id === 'library');
  library.notes.push({ id: 'planning-test-selected', title: 'Planning selected note', content: 'Selected planning context', tags: [], pinned: false, updatedAt: '2026-12-16T00:00:00.000Z' });
  library.notes.push({ id: 'planning-test-unselected', title: 'Planning unselected note', content: 'Unselected private content', tags: [], pinned: false, updatedAt: '2026-12-16T00:00:00.000Z' });
  expect((await page.request.put('/api/manor', { data: state })).ok()).toBe(true);
  const requests: { goal: string; allowConfirmedProfile?: boolean; allowProfileProposals?: boolean }[] = [];
  await page.route('**/api/agent', async (route) => {
    requests.push(route.request().postDataJSON());
    const event = requests.length === 1
      ? `event: interrupt\ndata: ${JSON.stringify({ threadId: 'planning-thread', payload: { kind: 'review', title: 'Test pause' } })}\n\n`
      : `event: done\ndata: ${JSON.stringify({ finalResponse: 'Plan ready for review.', steps: [], visitedRooms: [], suggestedTasks: [] })}\n\n`;
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: event });
  });
  await gotoManor(page);
  await page.getByRole('button', { name: 'LangGraph', exact: true }).click();
  await page.getByPlaceholder('Run a goal through your second brain...').fill('Open planning chat');
  await page.getByRole('button', { name: 'Run', exact: true }).first().click();
  await page.getByText('Guided goal planning', { exact: true }).click();
  await page.getByLabel('Planning goal').fill('Finish the proposal');
  await page.getByLabel('Planning timeframe').fill('This month');
  await page.getByRole('checkbox', { name: /Planning selected note/ }).check();
  const composer = page.getByPlaceholder(/Ask .* a question/);
  await composer.fill('Draft already written');
  await expect(page.getByRole('button', { name: 'Prepare planning draft' })).toBeDisabled();
  await composer.clear();
  await page.getByRole('button', { name: 'Prepare planning draft' }).click();
  await expect(composer).toHaveValue(/Selected planning context/);
  await expect(composer).toHaveValue(/Separate known facts from assumptions/);
  await expect(composer).not.toHaveValue(/Unselected private content/);
  expect(requests).toHaveLength(1);
  await expect(page.getByRole('checkbox', { name: /Allow configured tools to send confirmed profile facts/ })).not.toBeChecked();
  await page.getByRole('button', { name: 'Send message' }).click();
  await acknowledgeFirstSend(page);
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1].goal).toContain('Finish the proposal');
  expect(requests[1].goal).toContain('Selected planning context');
  expect(requests[1].goal).not.toContain('Unselected private content');
  expect(requests[1].allowConfirmedProfile).toBeFalsy();
  expect(requests[1].allowProfileProposals).toBeFalsy();
});

test('selected-only planning sends only the reviewed message and displays the answer', async ({ page }) => {
  const state = await (await page.request.get('/api/manor')).json();
  const library = state.rooms.find((room: { id: string }) => room.id === 'library');
  library.notes.push({ id: 'scoped-plan-selected', title: 'Scoped selected note', content: 'Approved planning fact', tags: [], pinned: false, updatedAt: '2026-12-16T00:00:00.000Z' });
  library.notes.push({ id: 'scoped-plan-secret', title: 'Scoped excluded note', content: 'Excluded private secret', tags: [], pinned: false, updatedAt: '2026-12-16T00:00:00.000Z' });
  expect((await page.request.put('/api/manor', { data: state })).ok()).toBe(true);
  let workflowRequests = 0;
  const scopedRequests: Record<string, unknown>[] = [];
  await page.route('**/api/agent', async (route) => {
    workflowRequests++;
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: `event: interrupt\ndata: ${JSON.stringify({ threadId: 'scope-test', payload: { kind: 'review', title: 'Test pause' } })}\n\n` });
  });
  await page.route('**/api/planning', async (route) => {
    scopedRequests.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ response: 'Scoped plan ready for review.' }) });
  });
  await gotoManor(page);
  await page.getByRole('button', { name: 'LangGraph', exact: true }).click();
  await page.getByPlaceholder('Run a goal through your second brain...').fill('Open scoped chat');
  await page.getByRole('button', { name: 'Run', exact: true }).first().click();
  await page.getByText('Guided goal planning', { exact: true }).click();
  await page.getByLabel('Planning goal').fill('Write an outline');
  await page.getByRole('checkbox', { name: /Scoped selected note/ }).check();
  await page.getByRole('button', { name: 'Prepare planning draft' }).click();
  const permission = page.getByRole('checkbox', { name: /Allow configured tools to send confirmed profile facts/ });
  await permission.check();
  await page.getByRole('button', { name: 'Send selected-only' }).click();
  await acknowledgeFirstSend(page);
  await expect(page.getByText('Scoped plan ready for review.')).toBeVisible();
  expect(workflowRequests).toBe(1);
  expect(scopedRequests).toHaveLength(1);
  expect(Object.keys(scopedRequests[0])).toEqual(['message']);
  expect(scopedRequests[0].message).toContain('Approved planning fact');
  expect(scopedRequests[0].message).not.toContain('Excluded private secret');
  await expect(permission).not.toBeChecked();
});

test('reflection drafts require reported context and send selected-only after review', async ({ page }) => {
  const state = await (await page.request.get('/api/manor')).json();
  const library = state.rooms.find((room: { id: string }) => room.id === 'library');
  library.notes.push({ id: 'reflection-selected', title: 'Reflection selected note', content: 'Approved reflection detail', tags: [], pinned: false, updatedAt: '2026-12-16T00:00:00.000Z' });
  library.notes.push({ id: 'reflection-private', title: 'Reflection private note', content: 'Unselected reflection secret', tags: [], pinned: false, updatedAt: '2026-12-16T00:00:00.000Z' });
  expect((await page.request.put('/api/manor', { data: state })).ok()).toBe(true);
  let workflows = 0;
  const requests: { message: string }[] = [];
  await page.route('**/api/agent', async (route) => {
    workflows++;
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: `event: interrupt\ndata: ${JSON.stringify({ threadId: 'reflection-thread', payload: { kind: 'review', title: 'Test pause' } })}\n\n` });
  });
  await page.route('**/api/planning', async (route) => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ response: 'What will you try next?' }) });
  });
  await gotoManor(page);
  await page.getByRole('button', { name: 'LangGraph', exact: true }).click();
  await page.getByPlaceholder('Run a goal through your second brain...').fill('Open reflection chat');
  await page.getByRole('button', { name: 'Run', exact: true }).first().click();
  await page.getByText('Guided goal planning', { exact: true }).click();
  await page.getByLabel('Planning activity').selectOption('reflect');
  await expect(page.getByText(/does not schedule a reminder/)).toBeVisible();
  await page.getByLabel('Planning goal').fill('Finish the outline');
  const prepare = page.getByRole('button', { name: 'Prepare reflection draft' });
  await expect(prepare).toBeDisabled();
  const reportHint = page.getByText('Add at least one of progress or obstacles to prepare a reflection.', { exact: true });
  await expect(reportHint).toBeVisible();
  await page.getByLabel('Reflection progress').fill('Drafted the first section');
  await expect(reportHint).toBeHidden();
  await page.getByLabel('Reflection obstacles').fill('Need more time');
  await page.getByLabel('Reflection check-in timeframe').fill('Next week');
  await page.getByRole('checkbox', { name: /Reflection selected note/ }).check();
  const composer = page.getByPlaceholder(/Ask .* a question/);
  await composer.fill('Existing message');
  await expect(prepare).toBeDisabled();
  await composer.clear();
  await prepare.click();
  await expect(composer).toHaveValue(/Drafted the first section/);
  await expect(composer).toHaveValue(/Approved reflection detail/);
  await expect(composer).not.toHaveValue(/Unselected reflection secret/);
  expect(requests).toHaveLength(0);
  await page.getByRole('button', { name: 'Send selected-only' }).click();
  await acknowledgeFirstSend(page);
  await expect(page.getByText('What will you try next?')).toBeVisible();
  expect(workflows).toBe(1);
  expect(requests).toHaveLength(1);
  expect(Object.keys(requests[0])).toEqual(['message']);
  expect(requests[0].message).toContain('Need more time');
  expect(requests[0].message).toContain('Next week');
  expect(requests[0].message).not.toContain('Unselected reflection secret');
  await expect.poll(async () => {
    const current = await (await page.request.get('/api/manor')).json();
    return current.chatHistory.some((message: { content: string }) => message.content === 'What will you try next?');
  }, { timeout: 20000 }).toBe(true);
  const saved = await (await page.request.get('/api/manor')).json();
  expect(saved.rooms.find((room: { id: string }) => room.id === 'library').tasks).toEqual(library.tasks);
  expect(saved.rooms.find((room: { id: string }) => room.id === 'library').notes).toEqual(library.notes);
});

test('planning can select saved items across pages without including unselected items', async ({ page }) => {
  const state = await (await page.request.get('/api/manor')).json();
  const library = state.rooms.find((room: { id: string }) => room.id === 'library');
  library.tasks = Array.from({ length: 100 }, (_, i) => ({ id: `page-test-${i}`, title: `Page task ${i}`, priority: 'low', completed: false }));
  library.notes.push({ id: 'page-note-selected', title: 'Page selected later', content: 'Later approved fact', tags: [], pinned: false, updatedAt: '2026-12-16T00:00:00.000Z' });
  library.notes.push({ id: 'page-note-unselected', title: 'Page excluded later', content: 'Later private fact', tags: [], pinned: false, updatedAt: '2026-12-16T00:00:00.000Z' });
  expect((await page.request.put('/api/manor', { data: state })).ok()).toBe(true);
  await page.route('**/api/agent', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: `event: interrupt\ndata: ${JSON.stringify({ threadId: 'page-test', payload: { kind: 'review', title: 'Test pause' } })}\n\n` });
  });
  await gotoManor(page);
  await page.getByRole('button', { name: 'LangGraph', exact: true }).click();
  await page.getByPlaceholder('Run a goal through your second brain...').fill('Open planning chat');
  await page.getByRole('button', { name: 'Run', exact: true }).first().click();
  await page.getByText('Guided goal planning', { exact: true }).click();
  await page.getByLabel('Planning goal').fill('Plan across rooms');
  await page.getByRole('checkbox', { name: /Page task 0$/ }).check();
  await page.getByRole('button', { name: 'Next items' }).click();
  await page.getByRole('checkbox', { name: /Page selected later/ }).check();
  await expect(page.getByRole('list', { name: 'Selected saved items' })).toContainText('Page task 0');
  await page.getByRole('button', { name: 'Prepare planning draft' }).click();
  const composer = page.getByPlaceholder(/Ask .* a question/);
  await expect(composer).toHaveValue(/Page task 0/);
  await expect(composer).toHaveValue(/Later approved fact/);
  await expect(composer).not.toHaveValue(/Later private fact/);
});

test('unavailable guided-planning selections block preparing until cleared', async ({ page }) => {
  const state = await (await page.request.get('/api/manor')).json();
  const library = state.rooms.find((room: { id: string }) => room.id === 'library');
  library.notes.push({ id: 'planning-vanishing-note', title: 'Vanishing selected note', content: 'Vanished planning fact', tags: [], pinned: false, updatedAt: '2026-12-16T00:00:00.000Z' });
  library.notes.push({ id: 'planning-stable-note', title: 'Stable selected note', content: 'Stable planning fact', tags: [], pinned: false, updatedAt: '2026-12-16T00:00:00.000Z' });
  expect((await page.request.put('/api/manor', { data: state })).ok()).toBe(true);
  const requests: { goal: string }[] = [];
  await page.route('**/api/agent', async (route) => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: `event: interrupt\ndata: ${JSON.stringify({ threadId: 'unavailable-selection', payload: { kind: 'review', title: 'Unavailable selection pause' } })}\n\n` });
  });
  await gotoManor(page);
  await page.getByRole('button', { name: 'LangGraph', exact: true }).click();
  await page.getByPlaceholder('Run a goal through your second brain...').fill('Open unavailable-selection chat');
  await page.getByRole('button', { name: 'Run', exact: true }).first().click();
  await page.getByText('Guided goal planning', { exact: true }).click();
  await page.getByLabel('Planning goal').fill('Recover the plan');
  // The seeded notes may sit behind a full 100-task page 0 (full suite) or on
  // page 0 (standalone run): advance pages until the selection is listed.
  const vanishingBox = page.getByRole('checkbox', { name: /Vanishing selected note/ });
  await expect(async () => {
    if (!(await vanishingBox.isVisible())) {
      const nextItems = page.getByRole('button', { name: 'Next items' });
      expect(await nextItems.isEnabled(), 'seeded selection not on any planning page').toBe(true);
      await nextItems.click();
    }
    await expect(vanishingBox).toBeVisible();
  }).toPass({ timeout: 15_000 });
  await vanishingBox.check();
  await page.getByRole('checkbox', { name: /Stable selected note/ }).check();
  await expect(page.getByRole('list', { name: 'Selected saved items' })).toContainText('Vanishing selected note');
  // Wait until the run's messages are persisted so no client save is pending
  // before the external edit below (otherwise the test races its own autosave).
  await expect.poll(async () => {
    const current = await (await page.request.get('/api/manor')).json();
    return current.chatHistory.some((message: { hitl?: { title?: string } }) => message.hitl?.title === 'Unavailable selection pause');
  }, { timeout: 20_000 }).toBe(true);
  await expect(page.getByRole('button', { name: 'Prepare planning draft' })).toBeEnabled();
  await expect(page.getByText('A selected item is no longer available.')).toBeHidden();

  // Another client deletes the vanishing note: the server revision bumps while
  // this tab still holds both selections in panel-local state.
  const external = await (await page.request.get('/api/manor')).json();
  const externalLibrary = external.rooms.find((room: { id: string }) => room.id === 'library');
  externalLibrary.notes = externalLibrary.notes.filter((note: { id: string }) => note.id !== 'planning-vanishing-note');
  expect((await page.request.put('/api/manor', { data: external })).ok()).toBe(true);

  // A local change (validated SVG attach) arms the debounced autosave, which
  // hits the stale revision and surfaces the conflict banner — the reload path
  // that re-fetches server state while the planning panel stays open.
  await page.setInputFiles('input[aria-label="Attach a picture, drawing, or diagram"]', {
    name: 'conflict-trigger.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 60"><rect width="150" height="50" rx="6" fill="#6e8a64"/></svg>'),
  });
  await expect(page.getByText(/Auto-save is paused to protect both versions/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Reload saved manor' }).click();
  await waitForManorSynced(page);

  // The vanished selection blocks preparing and says why; the surviving
  // selection remains listed and the panel stays open with the goal intact.
  await expect(page.getByText('A selected item is no longer available.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Prepare planning draft' })).toBeDisabled();
  await expect(page.getByRole('list', { name: 'Selected saved items' })).toContainText('Stable selected note');
  await expect(page.getByRole('list', { name: 'Selected saved items' })).not.toContainText('Vanishing selected note');

  // Clearing the unavailable selection recovers with the surviving item only.
  await page.getByRole('button', { name: 'Clear unavailable selections' }).click();
  await expect(page.getByText('A selected item is no longer available.')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Prepare planning draft' })).toBeEnabled();
  await page.getByRole('button', { name: 'Prepare planning draft' }).click();
  const composer = page.getByPlaceholder(/Ask .* a question/);
  await expect(composer).toHaveValue(/Recover the plan/);
  await expect(composer).toHaveValue(/Stable planning fact/);
  await expect(composer).toHaveValue(/Separate known facts from assumptions/);
  await expect(composer).not.toHaveValue(/Vanished planning fact/);
  expect(requests).toHaveLength(1);
});
